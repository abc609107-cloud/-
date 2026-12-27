package com.x.downloader;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** سجل التحميلات، محفوظ على الموبايل. الأحدث في الأول. */
final class Store {
    static final String QUEUED = "queued", RUNNING = "running", PAUSED = "paused",
            DONE = "done", FAILED = "failed";

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("history", Context.MODE_PRIVATE);
    }

    static synchronized JSONArray all(Context c) {
        try {
            return new JSONArray(prefs(c).getString("items", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    static synchronized JSONObject get(Context c, String id) {
        JSONArray items = all(c);
        for (int i = 0; i < items.length(); i++) {
            JSONObject o = items.optJSONObject(i);
            if (o != null && o.optString("id").equals(id)) return o;
        }
        return null;
    }

    static synchronized void add(Context c, String id, String url) {
        try {
            JSONArray items = new JSONArray();
            items.put(new JSONObject().put("id", id).put("url", url).put("status", QUEUED).put("percent", 0));
            JSONArray old = all(c);
            for (int i = 0; i < old.length(); i++) items.put(old.get(i));
            save(c, items);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    static synchronized void set(Context c, String id, String key, Object value) {
        try {
            JSONArray items = all(c);
            for (int i = 0; i < items.length(); i++) {
                JSONObject o = items.getJSONObject(i);
                if (o.optString("id").equals(id)) o.put(key, value);
            }
            save(c, items);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    static synchronized void remove(Context c, String id) {
        JSONArray items = all(c);
        for (int i = items.length() - 1; i >= 0; i--) {
            JSONObject o = items.optJSONObject(i);
            if (o != null && o.optString("id").equals(id)) items.remove(i);
        }
        save(c, items);
    }

    private static void save(Context c, JSONArray items) {
        prefs(c).edit().putString("items", items.toString()).apply();
    }
}
