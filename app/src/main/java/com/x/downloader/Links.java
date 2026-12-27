package com.x.downloader;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class Links {
    private static final Pattern URL = Pattern.compile("https?://\\S+");

    /** أول لينك في النص المشارك، أو null. */
    static String find(CharSequence text) {
        if (text == null) return null;
        Matcher m = URL.matcher(text);
        return m.find() ? m.group() : null;
    }
}
