package com.x.downloader;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

/** الشاشة الرئيسية: لو حبيت تلزق اللينك بإيدك. */
public class MainActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad, pad, pad);
        box.setFitsSystemWindows(true);

        TextView help = new TextView(this);
        help.setText("من أي تطبيق دوس مشاركة واختار اكس، أو الزق اللينك هنا.");
        help.setTextSize(18);
        EditText input = new EditText(this);
        input.setHint("https://");
        input.setSingleLine();
        Button button = new Button(this);
        button.setText("تنزيل");
        button.setOnClickListener(v -> {
            startActivity(new Intent(this, ShareActivity.class).putExtra(Intent.EXTRA_TEXT, input.getText().toString()));
            input.setText("");
        });

        box.addView(help);
        box.addView(input);
        box.addView(button);
        setContentView(box);
    }
}
