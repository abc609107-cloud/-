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

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import kotlin.Unit;
import kotlin.jvm.functions.Function3;

/** بيحمّل الفيديوهات واحد ورا التاني ويحفظها في معرض الصور (Movies/X). */
public class DownloadService extends Service {
    private static final String CHANNEL = "downloads";
    private static final int PROGRESS_ID = 1;

    private final ExecutorService queue = Executors.newSingleThreadExecutor();
    private NotificationManager notifications;

    @Override
    public void onCreate() {
        super.onCreate();
        notifications = getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(
                new NotificationChannel(CHANNEL, "التحميلات", NotificationManager.IMPORTANCE_LOW));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForeground(PROGRESS_ID, progress(0), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        String url = intent == null ? null : intent.getStringExtra("url");
        queue.execute(() -> {
            if (url != null) run(url, startId);
            stopSelf(startId);
        });
        return START_NOT_STICKY;
    }

    private void run(String url, int id) {
        File dir = new File(getCacheDir(), "job" + id + "-" + System.currentTimeMillis());
        try {
            YoutubeDL.getInstance().init(getApplicationContext());
            FFmpeg.getInstance().init(getApplicationContext());
            update(false);
            try {
                download(url, dir);
            } catch (Exception first) {
                // غالبا الموقع غيّر حاجة: حدّث yt-dlp وجرب تاني
                update(true);
                download(url, dir);
            }
            Uri saved = null;
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) {
                    if (f.getName().endsWith(".mp4") || f.getName().endsWith(".webm") || f.getName().endsWith(".mkv")) {
                        saved = save(f);
                    }
                }
            }
            if (saved == null) throw new IllegalStateException("no video file");
            done(id, "تم التنزيل", "الفيديو في المعرض، فولدر X", saved);
        } catch (Exception e) {
            Log.e("X", "download failed", e);
            done(id, "فشل التنزيل", "اتأكد إن الفيديو عام والنت شغال", null);
        } finally {
            File[] files = dir.listFiles();
            if (files != null) for (File f : files) f.delete();
            dir.delete();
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

    private void download(String url, File dir) throws Exception {
        YoutubeDLRequest request = new YoutubeDLRequest(url);
        request.addOption("-f", "bv*+ba/b");
        request.addOption("-S", "res:1080,vcodec:h264,acodec:aac");
        request.addOption("--merge-output-format", "mp4");
        request.addOption("--no-playlist");
        request.addOption("--no-mtime");
        request.addOption("-o", dir.getAbsolutePath() + "/%(title).50B [%(id)s].%(ext)s");
        Function3<Float, Long, String, Unit> onProgress = (percent, eta, line) -> {
            notifications.notify(PROGRESS_ID, progress(Math.max(0, percent.intValue())));
            return Unit.INSTANCE;
        };
        YoutubeDL.getInstance().execute(request, (String) null, onProgress);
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

    private Notification progress(int percent) {
        return new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("جاري التنزيل")
                .setProgress(100, percent, percent == 0)
                .setOnlyAlertOnce(true)
                .build();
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
