package com.x.downloader;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Environment;
import android.os.IBinder;
import android.provider.MediaStore;
import android.util.Log;

import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import kotlin.Unit;
import kotlin.jvm.functions.Function3;

/** بيحمّل الفيديوهات واحد ورا التاني ويحفظها في معرض الصور (Movies/X). */
public class DownloadService extends Service {
    private static final String CHANNEL = "downloads";
    private static final int PROGRESS_ID = 1;

    static final String ADD = "add", PAUSE = "pause", RESUME = "resume", DELETE = "delete";

    /** التحميلات الشغالة أو المستنية: رقم التحميل -> رقم المحاولة الحالية. */
    static final Map<String, Integer> LIVE = new ConcurrentHashMap<>();

    private final ExecutorService queue = Executors.newSingleThreadExecutor();
    private final AtomicInteger pending = new AtomicInteger();
    private NotificationManager notifications;
    private volatile int lastStartId;
    private int attempts;

    @Override
    public void onCreate() {
        super.onCreate();
        notifications = getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(
                new NotificationChannel(CHANNEL, "التحميلات", NotificationManager.IMPORTANCE_LOW));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForeground(PROGRESS_ID, progress(null, 0), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        lastStartId = startId;
        String action = intent == null ? null : intent.getAction();
        if (ADD.equals(action)) {
            String id = String.valueOf(System.currentTimeMillis());
            Store.add(this, id, intent.getStringExtra("url"));
            enqueue(id);
        } else if (RESUME.equals(action)) {
            String id = intent.getStringExtra("id");
            if (Store.get(this, id) != null && !LIVE.containsKey(id)) {
                Store.set(this, id, "status", Store.QUEUED);
                enqueue(id);
            }
        } else if (PAUSE.equals(action) || DELETE.equals(action)) {
            String id = intent.getStringExtra("id");
            boolean wasLive = LIVE.remove(id) != null;
            if (wasLive) YoutubeDL.getInstance().destroyProcessById(id);
            if (DELETE.equals(action)) {
                Store.remove(this, id);
                // لو لسه شغال، مسح الملفات بيتم على نفس طابور التحميل
                pending.incrementAndGet();
                queue.execute(() -> {
                    clean(folder(id));
                    finishJob();
                });
            } else {
                Store.set(this, id, "status", Store.PAUSED);
            }
        }
        if (pending.get() == 0) stopSelf(startId);
        return START_NOT_STICKY;
    }

    private void enqueue(String id) {
        int attempt = ++attempts;
        LIVE.put(id, attempt);
        pending.incrementAndGet();
        queue.execute(() -> {
            run(id, attempt);
            finishJob();
        });
    }

    private void finishJob() {
        if (pending.decrementAndGet() == 0) stopSelf(lastStartId);
    }

    private boolean current(String id, int attempt) {
        Integer now = LIVE.get(id);
        return now != null && now == attempt;
    }

    private File folder(String id) {
        return new File(getFilesDir(), "jobs/" + id);
    }

    private static void clean(File dir) {
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) f.delete();
        dir.delete();
    }

    private void run(String id, int attempt) {
        JSONObject item = Store.get(this, id);
        if (item == null || !current(id, attempt)) return;
        String url = item.optString("url");
        File dir = folder(id);
        int note = (int) (Long.parseLong(id) % 1000000) + 100;
        try {
            Store.set(this, id, "status", Store.RUNNING);
            YoutubeDL.getInstance().init(getApplicationContext());
            FFmpeg.getInstance().init(getApplicationContext());
            update(false);
            if (!current(id, attempt)) return;
            try {
                download(id, attempt, url, dir);
            } catch (Exception first) {
                if (!current(id, attempt)) return;
                // غالبا الموقع غيّر حاجة: حدّث yt-dlp وجرب تاني
                update(true);
                if (!current(id, attempt)) return;
                download(id, attempt, url, dir);
            }
            if (!current(id, attempt)) return;
            Uri saved = null;
            String title = url;
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) {
                    if (f.getName().endsWith(".mp4") || f.getName().endsWith(".webm") || f.getName().endsWith(".mkv")) {
                        saved = save(f);
                        title = f.getName();
                    }
                }
            }
            if (saved == null) throw new IllegalStateException("no video file");
            Store.set(this, id, "title", title);
            Store.set(this, id, "uri", saved.toString());
            Store.set(this, id, "status", Store.DONE);
            clean(dir);
            done(note, "تم التنزيل", "الفيديو في المعرض، فولدر X", saved);
        } catch (Exception e) {
            if (!current(id, attempt)) return; // اتوقف بإيد المستخدم
            Log.e("X", "download failed", e);
            Store.set(this, id, "status", Store.FAILED);
            done(note, "فشل التنزيل", "افتح اكس ودوس استمرار", null);
        } finally {
            LIVE.remove(id, attempt);
        }
    }

    /** تحديث yt-dlp مرة في اليوم، أو فورا لو force. فشل التحديث مايوقفش التحميل. */
    private void update(boolean force) {
        long last = getSharedPreferences("x", MODE_PRIVATE).getLong("updated", 0);
        if (!force && System.currentTimeMillis() - last < 24 * 60 * 60 * 1000L) return;
        try {
            YoutubeDL.getInstance().updateYoutubeDL(getApplicationContext(), YoutubeDL.UpdateChannel._STABLE);
            getSharedPreferences("x", MODE_PRIVATE).edit().putLong("updated", System.currentTimeMillis()).apply();
        } catch (Exception e) {
            Log.w("X", "update failed", e);
        }
    }

    private void download(String id, int attempt, String url, File dir) throws Exception {
        YoutubeDLRequest request = new YoutubeDLRequest(url);
        request.addOption("-f", "bv*+ba/b");
        request.addOption("-S", "res:1080,vcodec:h264,acodec:aac");
        request.addOption("--merge-output-format", "mp4");
        request.addOption("--no-playlist");
        request.addOption("--no-mtime");
        request.addOption("-o", dir.getAbsolutePath() + "/%(title).50B [%(id)s].%(ext)s");
        request.addOption("--continue");
        int[] shown = {-1};
        Function3<Float, Long, String, Unit> onProgress = (percent, eta, line) -> {
            if (!current(id, attempt)) {
                YoutubeDL.getInstance().destroyProcessById(id);
                return Unit.INSTANCE;
            }
            int p = Math.max(0, percent.intValue());
            if (p != shown[0]) {
                shown[0] = p;
                Store.set(this, id, "percent", p);
                notifications.notify(PROGRESS_ID, progress(id, p));
            }
            return Unit.INSTANCE;
        };
        YoutubeDL.getInstance().execute(request, id, onProgress);
    }

    private Uri save(File file) throws Exception {
        String name = file.getName();
        String type = name.endsWith(".webm") ? "video/webm" : name.endsWith(".mkv") ? "video/x-matroska" : "video/mp4";
        ContentResolver resolver = getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, type);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/X");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IllegalStateException("cannot create file");
        try (InputStream in = new FileInputStream(file); OutputStream out = resolver.openOutputStream(uri)) {
            byte[] buffer = new byte[65536];
            int n;
            while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
        } catch (Exception e) {
            resolver.delete(uri, null, null);
            throw e;
        }
        values.clear();
        values.put(MediaStore.MediaColumns.IS_PENDING, 0);
        resolver.update(uri, values, null, null);
        return uri;
    }

    private Notification progress(String id, int percent) {
        Notification.Builder b = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("جاري التنزيل")
                .setProgress(100, percent, percent == 0)
                .setContentIntent(PendingIntent.getActivity(this, 0,
                        new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE))
                .setOnlyAlertOnce(true);
        if (id != null) {
            Intent pause = new Intent(this, DownloadService.class).setAction(PAUSE).putExtra("id", id);
            b.addAction(new Notification.Action.Builder(null, "إيقاف",
                    PendingIntent.getForegroundService(this, (int) (Long.parseLong(id) % 1000000), pause,
                            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
        }
        return b.build();
    }

    private void done(int id, String title, String text, Uri video) {
        Notification.Builder b = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle(title)
                .setContentText(text)
                .setAutoCancel(true);
        if (video != null) {
            Intent view = new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(video, "video/*")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            b.setContentIntent(PendingIntent.getActivity(this, id, view, PendingIntent.FLAG_IMMUTABLE));
        }
        notifications.notify(100 + id, b.build());
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
