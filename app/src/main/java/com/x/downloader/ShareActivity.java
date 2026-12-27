package com.x.downloader;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.widget.Toast;

/** شاشة شفافة: تاخد اللينك من زرار المشاركة وتبدأ التحميل وتقفل. */
public class ShareActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            if (state == null) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        } else {
            begin();
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        begin(); // التحميل يشتغل حتى لو الإشعارات اترفضت
    }

    private void begin() {
        String url = Links.find(getIntent().getCharSequenceExtra(Intent.EXTRA_TEXT));
        if (url == null) {
            Toast.makeText(this, "مفيش لينك", Toast.LENGTH_LONG).show();
        } else {
            startForegroundService(new Intent(this, DownloadService.class).setAction(DownloadService.ADD).putExtra("url", url));
            Toast.makeText(this, "بدأ التحميل", Toast.LENGTH_SHORT).show();
        }
        finish();
    }
}
