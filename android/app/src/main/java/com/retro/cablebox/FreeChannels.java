package com.retro.cablebox;

import android.content.Context;
import android.util.Xml;

import org.json.JSONArray;
import org.json.JSONObject;
import org.xmlpull.v1.XmlPullParser;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.zip.GZIPInputStream;

/**
 * Free live TV channels (Pluto TV and Samsung TV Plus) with their real TV schedules.
 *  - schedules: i.mjh.nz (XMLTV guide files)
 *  - Pluto TV streams: jmp2.uk/plu-ID.m3u8 (redirects to Pluto's own stream)
 *  - Samsung TV Plus streams: the iptv-org list (github.com/iptv-org/iptv)
 * The result is kept in free.json so the app starts instantly; it is refreshed every few hours.
 */
class FreeChannels {
    private static final String PLUTO_EPG = "https://i.mjh.nz/PlutoTV/us.xml.gz";
    private static final String SAM_EPG = "https://i.mjh.nz/SamsungTVPlus/us.xml.gz";
    private static final String[] SAM_M3U = {
            "https://cdn.jsdelivr.net/gh/iptv-org/iptv@master/streams/us_samsung.m3u",
            "https://raw.githubusercontent.com/iptv-org/iptv/master/streams/us_samsung.m3u" };
    private static final long MAX_AGE = 3 * 3600 * 1000L;
    private static volatile boolean busy;
    static volatile String lastError = "";

    static File file(Context c) { return new File(c.getFilesDir(), "free.json"); }

    static String cached(Context c) {
        File f = file(c);
        if (!f.exists()) return "";
        try {
            FileInputStream in = new FileInputStream(f);
            byte[] b = new byte[(int) f.length()];
            int n = 0; while (n < b.length) { int r = in.read(b, n, b.length - n); if (r < 0) break; n += r; }
            in.close();
            return new String(b, 0, n, "UTF-8");
        } catch (Exception e) { return ""; }
    }

    static void refresh(final MainActivity act, boolean force) {
        File f = file(act);
        if (busy || (!force && f.exists() && System.currentTimeMillis() - f.lastModified() < MAX_AGE)) return;
        busy = true;
        new Thread(new Runnable() { public void run() {
            try {
                long now = System.currentTimeMillis() / 1000;
                JSONArray lists = new JSONArray();
                StringBuilder errs = new StringBuilder();
                try { lists.put(pluto(now)); } catch (Exception e) { errs.append("Pluto TV: ").append(e).append(". "); }
                try { lists.put(samsung(now)); } catch (Exception e) { errs.append("Samsung TV Plus: ").append(e).append(". "); }
                lastError = errs.toString();
                if (lists.length() > 0) {
                    JSONObject o = new JSONObject();
                    o.put("t", now);
                    o.put("lists", lists);
                    File tmp = new File(act.getFilesDir(), "free.tmp");
                    FileOutputStream out = new FileOutputStream(tmp);
                    out.write(o.toString().getBytes("UTF-8"));
                    out.close();
                    tmp.renameTo(file(act));
                    act.runOnUiThread(new Runnable() { public void run() { act.js("window.onFreeChannels && window.onFreeChannels()"); } });
                }
            } catch (Throwable t) {
                lastError = String.valueOf(t);
            } finally { busy = false; }
        } }).start();
    }

    // ------------------------------------------------------------------ guide files
    static class Ch { String id, name, logo, url; JSONArray progs = new JSONArray(); }

    private static Map<String, Ch> readGuide(String url, long now) throws Exception {
        LinkedHashMap<String, Ch> chans = new LinkedHashMap<>();
        SimpleDateFormat fmt = new SimpleDateFormat("yyyyMMddHHmmss Z", Locale.US);
        long from = now - 3600, to = now + 9 * 3600;
        HttpURLConnection c = open(url);
        InputStream in = new BufferedInputStream(c.getInputStream(), 65536);
        in.mark(2);
        int b1 = in.read(), b2 = in.read();
        in.reset();
        if (b1 == 0x1f && b2 == 0x8b) in = new GZIPInputStream(in, 65536);
        try {
            XmlPullParser p = Xml.newPullParser();
            p.setInput(in, "UTF-8");
            Ch cur = null; String tag = null; long ps = 0, pe = 0; boolean inProg = false; boolean keep = false;
            for (int ev = p.getEventType(); ev != XmlPullParser.END_DOCUMENT; ev = p.next()) {
                if (ev == XmlPullParser.START_TAG) {
                    tag = p.getName();
                    if ("channel".equals(tag)) {
                        cur = new Ch(); cur.id = p.getAttributeValue(null, "id"); chans.put(cur.id, cur);
                    } else if ("icon".equals(tag) && cur != null && !inProg && cur.logo == null) {
                        cur.logo = p.getAttributeValue(null, "src");
                    } else if ("programme".equals(tag)) {
                        inProg = true;
                        cur = chans.get(p.getAttributeValue(null, "channel"));
                        try {
                            ps = fmt.parse(p.getAttributeValue(null, "start")).getTime() / 1000;
                            pe = fmt.parse(p.getAttributeValue(null, "stop")).getTime() / 1000;
                        } catch (Exception e) { ps = pe = 0; }
                        keep = cur != null && pe > from && ps < to;
                    }
                } else if (ev == XmlPullParser.TEXT && tag != null) {
                    if ("display-name".equals(tag) && cur != null && !inProg && cur.name == null) cur.name = p.getText().trim();
                    else if ("title".equals(tag) && inProg && keep) {
                        JSONArray a = new JSONArray(); a.put(ps); a.put(pe); a.put(p.getText().trim());
                        cur.progs.put(a); keep = false;
                    }
                } else if (ev == XmlPullParser.END_TAG) {
                    if ("programme".equals(p.getName())) { inProg = false; cur = null; }
                    else if ("channel".equals(p.getName())) cur = null;
                    tag = null;
                }
            }
        } finally { in.close(); c.disconnect(); }
        return chans;
    }

    private static JSONObject pluto(long now) throws Exception {
        Map<String, Ch> g = readGuide(PLUTO_EPG, now);
        JSONArray out = new JSONArray();
        for (Ch c : g.values()) {
            if (c.name == null) continue;
            c.url = "https://jmp2.uk/plu-" + c.id + ".m3u8";
            out.put(toJson(c));
        }
        if (out.length() == 0) throw new Exception("no channels");
        JSONObject o = new JSONObject();
        o.put("src", "Pluto TV"); o.put("key", "pluto"); o.put("base", 1000); o.put("ch", out);
        return o;
    }

    private static JSONObject samsung(long now) throws Exception {
        Map<String, Ch> g = readGuide(SAM_EPG, now);
        HashMap<String, Ch> byName = new HashMap<>();
        for (Ch c : g.values()) if (c.name != null) byName.put(norm(c.name), c);
        List<String[]> m3u = null; Exception last = null;
        for (String u : SAM_M3U) { try { m3u = readM3u(u); if (!m3u.isEmpty()) break; } catch (Exception e) { last = e; } }
        if (m3u == null || m3u.isEmpty()) throw last != null ? last : new Exception("no channel list");
        JSONArray out = new JSONArray();
        for (String[] e : m3u) {
            Ch c = byName.get(norm(e[0]));
            if (c == null) { c = new Ch(); c.name = e[0].replaceAll("\\s*[\\(\\[].*?[\\)\\]]", "").trim(); }
            c.url = e[1];
            out.put(toJson(c));
        }
        JSONObject o = new JSONObject();
        o.put("src", "Samsung TV Plus"); o.put("key", "samsung"); o.put("base", 2000); o.put("ch", out);
        return o;
    }

    private static JSONObject toJson(Ch c) throws Exception {
        JSONObject j = new JSONObject();
        j.put("name", c.name); j.put("url", c.url);
        if (c.logo != null) j.put("logo", c.logo);
        j.put("p", c.progs);
        return j;
    }

    private static List<String[]> readM3u(String url) throws Exception {
        HttpURLConnection c = open(url);
        List<String[]> out = new ArrayList<>();
        BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"));
        String line, name = null;
        while ((line = r.readLine()) != null) {
            line = line.trim();
            if (line.startsWith("#EXTINF")) { int k = line.indexOf(','); name = k >= 0 ? line.substring(k + 1).trim() : null; }
            else if (line.startsWith("http") && name != null) { out.add(new String[] { name, line }); name = null; }
        }
        r.close(); c.disconnect();
        return out;
    }

    static String norm(String s) {
        return s.toLowerCase(Locale.US).replaceAll("\\(.*?\\)|\\[.*?\\]", "").replace("&amp;", "&")
                .replaceAll("\\b(by|the|tv|channel)\\b", "").replaceAll("[^a-z0-9]", "");
    }

    private static HttpURLConnection open(String url) throws Exception {
        for (int i = 0; i < 5; i++) {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(20000); c.setReadTimeout(30000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("User-Agent", "RetroDish/1.0 (Fire TV)");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) { url = new URL(new URL(url), c.getHeaderField("Location")).toString(); c.disconnect(); continue; }
            if (code != 200) { c.disconnect(); throw new Exception("HTTP " + code); }
            return c;
        }
        throw new Exception("too many redirects");
    }
}
