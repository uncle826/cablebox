package com.retro.cablebox;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Fire TV wrapper for the CableBox web app.
 * The web app (www/) is served from https://appassets.androidplatform.net/ so YouTube
 * embeds see a normal https origin, and remote buttons the page can't see on its own
 * (Back, Menu, Play/Pause, Rewind/Fast-forward) are forwarded to window.tvKey().
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private WebView web;
    private WebView hdView;            // HD Test: YouTube player as its own page
    private android.widget.FrameLayout root;
    private Updater updater;
    private NativePlayer nat;
    private YtHost yth;
    private android.widget.ImageView bugView;   // corner logo drawn over full-screen video                // YouTube's player as its own page (HD)          // Android's own video player, for the free live channels

    /** Run JavaScript in the app's page (UI thread only). */
    void js(String code) { if (web != null) web.evaluateJavascript(code, null); }

    /** Remembers why the app last closed unexpectedly (shown in Menu > Video Info). */
    void noteCrash(String what) {
        try {
            java.io.FileWriter w = new java.io.FileWriter(new java.io.File(getFilesDir(), "lastcrash.txt"));
            w.write(new java.text.SimpleDateFormat("M/d h:mma", java.util.Locale.US).format(new java.util.Date()) + " " + what);
            w.close();
        } catch (Exception ignored) { }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        final Thread.UncaughtExceptionHandler dflt = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            public void uncaughtException(Thread t, Throwable ex) {
                java.io.StringWriter sw = new java.io.StringWriter();
                ex.printStackTrace(new java.io.PrintWriter(sw));
                String st = sw.toString();
                noteCrash("app error: " + st.substring(0, Math.min(400, st.length())));
                if (dflt != null) dflt.uncaughtException(t, ex);
            }
        });
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_FULLSCREEN);

        // black window behind a see-through WebView: some Fire TV models draw video
        // underneath the page, and an opaque page background would hide it
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0xFF000000));
        web = new WebView(this);
        web.setBackgroundColor(0x00000000);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        WebView.setWebContentsDebuggingEnabled(true);

        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (YouTubeFix.wants(req)) return YouTubeFix.fetch(req);
                if (!HOST.equals(u.getHost())) return null;
                String path = u.getPath();
                if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
                try {
                    InputStream in = getAssets().open(path.substring(1));
                    return new WebResourceResponse(mime(path), "utf-8", in);
                } catch (IOException e) {
                    Map<String, String> h = new HashMap<>();
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h,
                            new ByteArrayInputStream(new byte[0]));
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                // keep the app on its own page; ignore clicks that would navigate away
                return !HOST.equals(req.getUrl().getHost());
            }

            // Newer Fire OS closes the whole app when the page process dies (often low memory).
            // Restart the page instead of letting that happen.
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                noteCrash(detail.didCrash() ? "page process crashed" : "page process stopped by Fire OS (low memory)");
                recreate();
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "AndroidTV");
        web.loadUrl(START_URL);
        root = new android.widget.FrameLayout(this);
        root.addView(web);
        web.setTranslationZ(1);   // native video goes behind (0) or, as a mini-TV, in front (2)
        setContentView(root);
        nat = new NativePlayer(this, root, web);
        yth = new YtHost(this, root);

        // On every launch, quietly check GitHub for a newer version
        updater = new Updater(this);
        web.postDelayed(new Runnable() { public void run() { updater.check(false); } }, 4000);
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".mp4")) return "video/mp4";
        return "application/octet-stream";
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        String name = null;
        switch (e.getKeyCode()) {
            case KeyEvent.KEYCODE_BACK: name = "back"; break;
            case KeyEvent.KEYCODE_MENU: name = "menu"; break;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_PLAY:
            case KeyEvent.KEYCODE_MEDIA_PAUSE: name = "playpause"; break;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
            case KeyEvent.KEYCODE_MEDIA_NEXT:
            case KeyEvent.KEYCODE_CHANNEL_UP:
            case KeyEvent.KEYCODE_PAGE_UP: name = "chup"; break;
            case KeyEvent.KEYCODE_MEDIA_REWIND:
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
            case KeyEvent.KEYCODE_CHANNEL_DOWN:
            case KeyEvent.KEYCODE_PAGE_DOWN: name = "chdown"; break;
            case KeyEvent.KEYCODE_GUIDE: name = "guide"; break;
            case KeyEvent.KEYCODE_INFO: name = "info"; break;
        }
        if (hdView != null && name != null) {   // any of these buttons closes the HD Test
            if (e.getAction() == KeyEvent.ACTION_UP) closeHdTest();
            return true;
        }
        if (name == null) return super.dispatchKeyEvent(e);
        if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
            web.evaluateJavascript("window.tvKey && window.tvKey('" + name + "')", null);
        }
        return true;
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); if (nat != null) nat.pause(); if (yth != null) yth.pause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); if (nat != null) nat.resume(); if (yth != null) yth.resume(); }
    @Override protected void onDestroy() { closeHdTest(); if (nat != null) nat.release(); if (yth != null) yth.release(); if (web != null) web.destroy(); super.onDestroy(); }
    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_RUNNING_CRITICAL) noteCrash("warning: Fire OS reported very low memory (level " + level + ")");
    }

    void closeHdTest() {
        if (hdView == null) return;
        root.removeView(hdView); hdView.destroy(); hdView = null;
        web.evaluateJavascript("window.hdTestClosed && window.hdTestClosed()", null);
    }

    /** HD Test: the YouTube player as its own full-screen page (no embedding), in normal HD streaming. */
    void openHdTest(String videoId, int start) {
        closeHdTest();
        hdView = new WebView(this);
        hdView.setBackgroundColor(0xFF000000);
        WebSettings s = hdView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        hdView.setWebChromeClient(new WebChromeClient());
        hdView.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return YouTubeFix.wants(r) ? YouTubeFix.fetch(r) : null; }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { noteCrash("HD Test page process gone"); closeHdTest(); return true; }
        });
        Map<String, String> h = new HashMap<>();
        h.put("Referer", "https://" + HOST + "/");
        hdView.loadUrl("https://www.youtube.com/embed/" + videoId + "?autoplay=1&controls=0&rel=0&iv_load_policy=3&playsinline=1&start=" + start, h);
        root.addView(hdView);
        hdView.setTranslationZ(3);
        if (nat != null) nat.pause();
        if (yth != null) yth.pause();
    }

    private class Bridge {
        // ---- native player for the free live channels
        @JavascriptInterface
        public void nplay(final String url) { runOnUiThread(new Runnable() { public void run() { nat.play(url); } }); }
        @JavascriptInterface
        public void nstop() { runOnUiThread(new Runnable() { public void run() { nat.stop(); } }); }
        @JavascriptInterface
        public void npause() { runOnUiThread(new Runnable() { public void run() { nat.togglePause(); } }); }
        @JavascriptInterface
        public void nrect(final int x, final int y, final int w, final int h, final boolean front) {
            runOnUiThread(new Runnable() { public void run() { nat.rect(x, y, w, h, front); yth.rect(x, y, w, h, front); } });
        }

        /**
         * Layering. Some Fire Sticks draw the app page solid black, so video BEHIND it never shows.
         * So the video always sits in front (Z 2). The page goes behind it when the video is a mini-TV (pip),
         * otherwise in front (Z 3) but cut down to the rectangle (cx,cy,cw,ch) that holds the banner, messages, etc.
         * cw < 0 = whole page, cw = 0 = none of it. All values are page pixels.
         */
        @JavascriptInterface
        public void layers(final int vx, final int vy, final int vw, final int vh, final boolean pip,
                           final int cx, final int cy, final int cw, final int ch) {
            runOnUiThread(new Runnable() { public void run() {
                nat.rect(vx, vy, vw, vh, true);
                yth.rect(vx, vy, vw, vh, true);
                web.setTranslationZ(pip ? 1 : 3);
                if (pip || cw < 0) web.setClipBounds(null);
                else {
                    float d = getResources().getDisplayMetrics().density;
                    web.setClipBounds(new android.graphics.Rect(Math.round(cx * d), Math.round(cy * d), Math.round((cx + cw) * d), Math.round((cy + ch) * d)));
                }
            } });
        }

        /** Corner logo over full-screen video (an image from the app's files, e.g. img/dish-logo.webp). */
        @JavascriptInterface
        public void bug(final boolean show, final String asset, final int x, final int y, final int w, final int h) {
            runOnUiThread(new Runnable() { public void run() {
                if (!show || asset == null || asset.isEmpty()) { if (bugView != null) bugView.setVisibility(View.GONE); return; }
                if (bugView == null || !asset.equals(bugView.getTag())) {
                    try {
                        InputStream in = getAssets().open(asset);
                        android.graphics.Bitmap bm = android.graphics.BitmapFactory.decodeStream(in); in.close();
                        if (bugView == null) { bugView = new android.widget.ImageView(MainActivity.this); root.addView(bugView); bugView.setTranslationZ(4); bugView.setAlpha(0.85f); }
                        bugView.setImageBitmap(bm); bugView.setTag(asset);
                        bugView.setScaleType(android.widget.ImageView.ScaleType.FIT_END);
                    } catch (Exception e) { return; }
                }
                float d = getResources().getDisplayMetrics().density;
                android.widget.FrameLayout.LayoutParams lp = new android.widget.FrameLayout.LayoutParams(Math.round(w * d), Math.round(h * d));
                lp.leftMargin = Math.round(x * d); lp.topMargin = Math.round(y * d);
                bugView.setLayoutParams(lp);
                bugView.setVisibility(View.VISIBLE);
            } });
        }

        // ---- HD YouTube (see YtHost)
        @JavascriptInterface
        public void ytLoad(final String url) {
            if (url == null || !url.startsWith("https://www.youtube.com/embed/")) return;
            runOnUiThread(new Runnable() { public void run() { yth.load(url, "https://" + HOST + "/"); } });
        }
        @JavascriptInterface
        public void ytCall(final String method, final String args) { runOnUiThread(new Runnable() { public void run() { yth.call(method, args); } }); }
        @JavascriptInterface
        public void ytStop() { runOnUiThread(new Runnable() { public void run() { yth.stop(); } }); }
        private volatile String natInfo = "";
        @JavascriptInterface
        public String ninfo() {
            runOnUiThread(new Runnable() { public void run() { natInfo = nat.info(); } });
            return natInfo;
        }

        // ---- free channels (Pluto TV, Samsung TV Plus) with their TV schedules
        @JavascriptInterface
        public String freeChannels() { return FreeChannels.cached(MainActivity.this); }
        @JavascriptInterface
        public void loadFree(boolean force) { FreeChannels.refresh(MainActivity.this, force); }
        @JavascriptInterface
        public String freeError() { return FreeChannels.lastError; }

        @JavascriptInterface
        public void exit() { runOnUiThread(new Runnable() { public void run() { finish(); } }); }

        @JavascriptInterface
        public void checkUpdate() { runOnUiThread(new Runnable() { public void run() { updater.check(true); } }); }

        @JavascriptInterface
        public String version() { return BuildConfig.VERSION_NAME; }

        /** "solid" = opaque black page (old behaviour); anything else = see-through */
        @JavascriptInterface
        public void setVideoMode(final String mode) {
            runOnUiThread(new Runnable() { public void run() {
                web.setBackgroundColor("solid".equals(mode) ? 0xFF000000 : 0x00000000);
            } });
        }

        @JavascriptInterface
        public void hdTest(final String videoId, final int start) {
            if (videoId == null || !videoId.matches("[A-Za-z0-9_-]{11}")) return;
            runOnUiThread(new Runnable() { public void run() { openHdTest(videoId, start); } });
        }

        @JavascriptInterface
        public String lastCrash() {
            try {
                java.io.File f = new java.io.File(getFilesDir(), "lastcrash.txt");
                if (!f.exists()) return "";
                byte[] b = new byte[(int) Math.min(f.length(), 600)];
                java.io.FileInputStream in = new java.io.FileInputStream(f); in.read(b); in.close();
                return new String(b, "UTF-8");
            } catch (Exception e) { return ""; }
        }

        @JavascriptInterface
        public int sdk() { return android.os.Build.VERSION.SDK_INT; }

        @JavascriptInterface
        public String device() { return android.os.Build.MODEL + " / Android " + android.os.Build.VERSION.RELEASE; }

        /** Look up which video a YouTube channel is streaming live right now; answers via window.onLiveResolved. */
        @JavascriptInterface
        public void resolveLive(final String channelId) {
            if (channelId == null || !channelId.matches("[A-Za-z0-9_-]{10,40}")) { answer(channelId, null); return; }
            new Thread(new Runnable() {
                public void run() {
                    String vid = null;
                    try {
                        HttpURLConnection c = (HttpURLConnection) new URL("https://www.youtube.com/channel/" + channelId + "/live").openConnection();
                        c.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36");
                        c.setRequestProperty("Accept-Language", "en-US,en");
                        c.setRequestProperty("Cookie", "CONSENT=YES+1");
                        c.setConnectTimeout(8000);
                        c.setReadTimeout(8000);
                        InputStream in = c.getInputStream();
                        ByteArrayOutputStream buf = new ByteArrayOutputStream();
                        byte[] b = new byte[16384];
                        int n;
                        while ((n = in.read(b)) > 0 && buf.size() < 3_000_000) buf.write(b, 0, n);
                        in.close();
                        String html = buf.toString("UTF-8");
                        Matcher m = Pattern.compile("<link rel=\"canonical\" href=\"https://www\\.youtube\\.com/watch\\?v=([A-Za-z0-9_-]{11})\"").matcher(html);
                        if (m.find()) vid = m.group(1);
                    } catch (Exception ignored) { }
                    answer(channelId, vid);
                }
            }).start();
        }

        private void answer(final String cid, final String vid) {
            runOnUiThread(new Runnable() {
                public void run() {
                    String js = "window.onLiveResolved && window.onLiveResolved('" + (cid == null ? "" : cid) + "', "
                            + (vid == null ? "null" : "'" + vid + "'") + ")";
                    web.evaluateJavascript(js, null);
                }
            });
        }
    }
}
