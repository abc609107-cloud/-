package com.x.downloader;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

/** الشاشة الرئيسية: لزق لينك + سجل التحميلات. */
public class MainActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private LinearLayout list;
    private String shown;

    private final Runnable refresh = new Runnable() {
        @Override
        public void run() {
            render();
            handler.postDelayed(this, 700);
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout box = column();
        box.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        int pad = dp(16);
        box.setPadding(pad, pad, pad, pad);
        box.setFitsSystemWindows(true);

        box.addView(text("من أي تطبيق دوس مشاركة واختار اكس، أو الزق اللينك هنا.", 16));
        EditText input = new EditText(this);
        input.setHint("https://");
        input.setSingleLine();
        box.addView(input);
        box.addView(button("تنزيل", () -> {
            startActivity(new Intent(this, ShareActivity.class).putExtra(Intent.EXTRA_TEXT, input.getText().toString()));
            input.setText("");
        }));
        box.addView(button("🎵 ملصق صوتي من فيديو على الموبايل", () ->
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("video/*"), 1)));
        box.addView(text("سجل التحميلات", 20));

        list = column();
        ScrollView scroll = new ScrollView(this);
        scroll.addView(list);
        box.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        TextView rights = text("© 2026 اكس. يستخدم youtubedl-android برخصة GPL-3.0\nالكود: github.com/abc609107-cloud/- (فرع x-app)", 12);
        rights.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        box.addView(rights);
        setContentView(box);
    }

    @Override
    protected void onResume() {
        super.onResume();
        handler.post(refresh);
    }

    @Override
    protected void onPause() {
        handler.removeCallbacks(refresh);
        super.onPause();
    }

    private void render() {
        JSONArray items = Store.all(this);
        String now = items.toString() + DownloadService.LIVE.keySet();
        if (now.equals(shown)) return;
        shown = now;
        list.removeAllViews();
        if (items.length() == 0) list.addView(text("لسه مفيش تحميلات.", 16));
        for (int i = 0; i < items.length(); i++) {
            JSONObject o = items.optJSONObject(i);
            if (o != null) list.addView(row(o));
        }
    }

    private View row(JSONObject o) {
        String id = o.optString("id");
        String status = o.optString("status");
        boolean active = (status.equals(Store.QUEUED) || status.equals(Store.RUNNING))
                && DownloadService.LIVE.containsKey(id);
        int percent = o.optInt("percent");

        String label;
        if (status.equals(Store.DONE)) label = "✅ تم التنزيل";
        else if (status.equals(Store.FAILED)) label = "❌ فشل";
        else if (active && status.equals(Store.RUNNING)) label = "⬇️ جاري التنزيل " + percent + "%";
        else if (active) label = "⏳ مستني دوره";
        else label = "⏸️ متوقف عند " + percent + "%";

        LinearLayout row = column();
        row.setPadding(0, dp(12), 0, dp(12));
        TextView title = text(o.optString("title", o.optString("url")), 14);
        title.setMaxLines(2);
        row.addView(title);
        row.addView(text(label, 16));

        LinearLayout buttons = new LinearLayout(this);
        if (status.equals(Store.DONE)) {
            buttons.addView(button("فتح", () -> open(o.optString("uri"))));
            buttons.addView(button("🎵 ملصق", () -> sticker(Uri.parse(o.optString("uri")))));
        }
        else if (active) buttons.addView(button("إيقاف", () -> send(DownloadService.PAUSE, id)));
        else buttons.addView(button("استمرار", () -> send(DownloadService.RESUME, id)));
        buttons.addView(button("مسح من السجل", () -> send(DownloadService.DELETE, id)));
        row.addView(buttons);
        return row;
    }

    private void sticker(Uri video) {
        startActivity(new Intent(this, StickerActivity.class).setData(video));
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == 1 && result == RESULT_OK && data != null) sticker(data.getData());
    }

    private void send(String action, String id) {
        startForegroundService(new Intent(this, DownloadService.class).setAction(action).putExtra("id", id));
    }

    private void open(String uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(Uri.parse(uri), "video/*")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        } catch (Exception e) {
            Toast.makeText(this, "الفيديو مش موجود", Toast.LENGTH_SHORT).show();
        }
    }

    private LinearLayout column() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        return l;
    }

    private TextView text(String value, int size) {
        TextView t = new TextView(this);
        t.setText(value);
        t.setTextSize(size);
        return t;
    }

    private Button button(String value, Runnable action) {
        Button b = new Button(this);
        b.setText(value);
        b.setOnClickListener(v -> action.run());
        return b;
    }

    private int dp(int value) {
        return (int) (value * getResources().getDisplayMetrics().density);
    }
}
