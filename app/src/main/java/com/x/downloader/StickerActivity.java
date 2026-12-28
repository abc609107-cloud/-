package com.x.downloader;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.util.Log;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;
import android.widget.VideoView;

import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.Transformer;

import java.io.File;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.util.Locale;

/** ملصق صوتي: المستخدم يحدد بداية ونهاية، والصوت في الجزء ده يتحفظ ويتشارك. */
public class StickerActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Uri source;
    private VideoView video;
    private SeekBar from, to;
    private TextView range;
    private Button save, saveVideo;
    private Transformer transformer;

    private final Runnable stopAtEnd = new Runnable() {
        @Override
        public void run() {
            if (!video.isPlaying()) return;
            if (video.getCurrentPosition() >= to.getProgress()) video.pause();
            else handler.postDelayed(this, 50);
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        source = getIntent().getData();
        if (source == null) source = getIntent().getParcelableExtra(Intent.EXTRA_STREAM);
        if (source == null) {
            toast("مفيش فيديو");
            finish();
            return;
        }

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setFitsSystemWindows(true);
        int pad = (int) (16 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad, pad, pad);

        video = new VideoView(this);
        box.addView(video, new LinearLayout.LayoutParams(-1, 0, 1));

        range = new TextView(this);
        range.setTextSize(16);
        range.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        box.addView(range);

        box.addView(label("بداية الملصق"));
        from = bar(box);
        box.addView(label("نهاية الملصق"));
        to = bar(box);

        Button play = new Button(this);
        play.setText("▶ اسمع الجزء");
        play.setOnClickListener(v -> {
            handler.removeCallbacks(stopAtEnd);
            video.seekTo(from.getProgress());
            video.start();
            handler.postDelayed(stopAtEnd, 200);
        });
        box.addView(play);

        saveVideo = new Button(this);
        saveVideo.setText("حفظ ومشاركة: فيديو بالصوت");
        saveVideo.setEnabled(false);
        saveVideo.setOnClickListener(v -> exportVideo());
        box.addView(saveVideo);

        save = new Button(this);
        save.setText("حفظ ومشاركة: صوت بس");
        save.setEnabled(false);
        save.setOnClickListener(v -> export());
        box.addView(save);
        setContentView(box);

        video.setOnPreparedListener(player -> {
            int length = video.getDuration();
            if (length <= 0) return;
            from.setMax(length);
            to.setMax(length);
            from.setProgress(0);
            to.setProgress(Math.min(length, 10000));
            video.seekTo(1);
            save.setEnabled(true);
            saveVideo.setEnabled(true);
            show();
        });
        video.setOnErrorListener((player, what, extra) -> {
            toast("معرفتش أفتح الفيديو");
            finish();
            return true;
        });
        video.setVideoURI(source);
    }

    @Override
    protected void onPause() {
        handler.removeCallbacks(stopAtEnd);
        if (video != null) video.pause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (transformer != null) transformer.cancel();
        super.onDestroy();
    }

    private TextView label(String value) {
        TextView t = new TextView(this);
        t.setText(value);
        t.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        return t;
    }

    private SeekBar bar(LinearLayout box) {
        SeekBar s = new SeekBar(this);
        s.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        s.setPadding(s.getPaddingLeft(), 24, s.getPaddingRight(), 24);
        s.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar bar, int value, boolean byUser) {
                if (byUser) {
                    video.pause();
                    video.seekTo(value);
                }
                show();
            }

            @Override
            public void onStartTrackingTouch(SeekBar bar) { }

            @Override
            public void onStopTrackingTouch(SeekBar bar) { }
        });
        box.addView(s);
        return s;
    }

    private static String time(int ms) {
        return String.format(Locale.US, "%d:%04.1f", ms / 60000, (ms % 60000) / 1000.0);
    }

    private void show() {
        range.setText("من " + time(from.getProgress()) + " إلى " + time(to.getProgress()));
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }

    private void export() {
        int start = from.getProgress(), end = to.getProgress();
        if (end - start < 500) {
            toast("خلي النهاية بعد البداية بنص ثانية على الأقل");
            return;
        }
        video.pause();
        save.setEnabled(false);
        new Thread(() -> {
            try {
                String[] type = new String[1];
                Uri clip = cut(start * 1000L, end * 1000L, type);
                runOnUiThread(() -> {
                    save.setEnabled(true);
                    toast("اتحفظ في Music/X");
                    share(clip, type[0]);
                });
            } catch (Exception e) {
                Log.e("X", "sticker failed", e);
                runOnUiThread(() -> {
                    save.setEnabled(true);
                    toast("معرفتش أقص الصوت من الفيديو ده");
                });
            }
        }).start();
    }

    private void share(Uri clip, String type) {
        Intent send = new Intent(Intent.ACTION_SEND)
                .setType(type)
                .putExtra(Intent.EXTRA_STREAM, clip)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        send.setClipData(ClipData.newRawUri(null, clip));
        startActivity(Intent.createChooser(send, "مشاركة الملصق"));
    }

    private void busy(boolean busy) {
        save.setEnabled(!busy);
        saveVideo.setEnabled(!busy);
        saveVideo.setText(busy ? "جاري التجهيز..." : "حفظ ومشاركة: فيديو بالصوت");
    }

    /** يقص الجزء المحدد صورة وصوت في ملف mp4. */
    private void exportVideo() {
        int start = from.getProgress(), end = to.getProgress();
        if (end - start < 500) {
            toast("خلي النهاية بعد البداية بنص ثانية على الأقل");
            return;
        }
        video.pause();
        busy(true);
        File temp = new File(getCacheDir(), "sticker-" + System.currentTimeMillis() + ".mp4");
        MediaItem item = new MediaItem.Builder()
                .setUri(source)
                .setClippingConfiguration(new MediaItem.ClippingConfiguration.Builder()
                        .setStartPositionMs(start)
                        .setEndPositionMs(end)
                        .build())
                .build();
        transformer = new Transformer.Builder(this)
                .setVideoMimeType(MimeTypes.VIDEO_H264)
                .setAudioMimeType(MimeTypes.AUDIO_AAC)
                .addListener(new Transformer.Listener() {
                    @Override
                    public void onCompleted(Composition composition, ExportResult result) {
                        busy(false);
                        try {
                            Uri clip = keep(temp);
                            toast("اتحفظ في المعرض، فولدر X");
                            share(clip, "video/mp4");
                        } catch (Exception e) {
                            failed(e);
                        } finally {
                            temp.delete();
                        }
                    }

                    @Override
                    public void onError(Composition composition, ExportResult result, ExportException e) {
                        busy(false);
                        temp.delete();
                        failed(e);
                    }
                })
                .build();
        transformer.start(item, temp.getAbsolutePath());
    }

    private void failed(Exception e) {
        Log.e("X", "video sticker failed", e);
        toast("معرفتش أقص الفيديو ده");
    }

    private Uri keep(File file) throws Exception {
        ContentResolver resolver = getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, "x-" + file.getName());
        values.put(MediaStore.MediaColumns.MIME_TYPE, "video/mp4");
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/X");
        Uri uri = resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IllegalStateException("cannot create file");
        try (OutputStream out = resolver.openOutputStream(uri)) {
            Files.copy(file.toPath(), out);
        } catch (Exception e) {
            resolver.delete(uri, null, null);
            throw e;
        }
        return uri;
    }

    /** ينسخ الصوت بين start و end (ميكروثانية) في ملف جديد من غير إعادة ضغط. */
    private Uri cut(long start, long end, String[] type) throws Exception {
        MediaExtractor in = new MediaExtractor();
        ContentResolver resolver = getContentResolver();
        Uri clip = null;
        try {
            in.setDataSource(this, source, null);
            MediaFormat format = null;
            for (int i = 0; i < in.getTrackCount(); i++) {
                MediaFormat f = in.getTrackFormat(i);
                if (f.getString(MediaFormat.KEY_MIME).startsWith("audio/")) {
                    format = f;
                    in.selectTrack(i);
                    break;
                }
            }
            if (format == null) throw new IllegalStateException("no audio");
            boolean opus = format.getString(MediaFormat.KEY_MIME).equals(MediaFormat.MIMETYPE_AUDIO_OPUS);
            type[0] = opus ? "audio/ogg" : "audio/mp4";

            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, "x-sticker-" + System.currentTimeMillis() + (opus ? ".ogg" : ".m4a"));
            values.put(MediaStore.MediaColumns.MIME_TYPE, type[0]);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MUSIC + "/X");
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            clip = resolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values);
            if (clip == null) throw new IllegalStateException("cannot create file");

            try (ParcelFileDescriptor out = resolver.openFileDescriptor(clip, "rw")) {
                MediaMuxer muxer = new MediaMuxer(out.getFileDescriptor(),
                        opus ? MediaMuxer.OutputFormat.MUXER_OUTPUT_OGG : MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
                try {
                    int track = muxer.addTrack(format);
                    muxer.start();
                    ByteBuffer buffer = ByteBuffer.allocate(1024 * 1024);
                    MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
                    in.seekTo(start, MediaExtractor.SEEK_TO_CLOSEST_SYNC);
                    long first = -1;
                    while (true) {
                        int size = in.readSampleData(buffer, 0);
                        long time = in.getSampleTime();
                        if (size < 0 || time > end) break;
                        if (time >= start) {
                            if (first < 0) first = time;
                            info.set(0, size, time - first, MediaCodec.BUFFER_FLAG_KEY_FRAME);
                            muxer.writeSampleData(track, buffer, info);
                        }
                        in.advance();
                    }
                    if (first < 0) throw new IllegalStateException("empty clip");
                    muxer.stop();
                } finally {
                    muxer.release();
                }
            }
            values.clear();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(clip, values, null, null);
            return clip;
        } catch (Exception e) {
            if (clip != null) resolver.delete(clip, null, null);
            throw e;
        } finally {
            in.release();
        }
    }
}
