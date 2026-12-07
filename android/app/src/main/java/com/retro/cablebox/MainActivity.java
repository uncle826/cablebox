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
    private Updater updater;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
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
        });
        web.addJavascriptInterface(new Bridge(), "AndroidTV");
        web.loadUrl(START_URL);
        setContentView(web);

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
        if (name == null) return super.dispatchKeyEvent(e);
        if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
            web.evaluateJavascript("window.tvKey && window.tvKey('" + name + "')", null);
        }
        return true;
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() { if (web != null) web.destroy(); super.onDestroy(); }

    private class Bridge {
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
