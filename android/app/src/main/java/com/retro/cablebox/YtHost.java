package com.retro.cablebox;

import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/**
 * HD YouTube: the YouTube player runs as its own page in a second WebView (not inside the app's page),
 * which older Fire Sticks show in full HD (proved by HD Test). It sits behind the see-through app page
 * full screen, or in front of it at the guide's / menu's mini-TV spot.
 * The app page controls it with ytLoad / ytCall and hears back through window.onYtHost(...).
 */
class YtHost {
    // runs inside the YouTube page: reports the player's state to the app every half second
    private static final String HOST_SCRIPT =
        "(function(){if(window.__cbHost||window.top!==window||!window.YTHost)return;window.__cbHost=1;" +
        "var last='',hooked=false;function mp(){return document.getElementById('movie_player');}" +
        "function report(force){var p=mp();if(!p||!p.getPlayerState)return;" +
        " if(!hooked){hooked=true;try{p.addEventListener('onStateChange',function(){report(true);});" +
        "  p.addEventListener('onError',function(e){YTHost.event(JSON.stringify({err:(e&&e.data!==undefined)?e.data:e}));});}catch(x){}" +
        "  YTHost.event(JSON.stringify({ready:true}));}" +
        " var d={};try{d=p.getVideoData()||{};}catch(x){}" +
        " var pl=null;try{pl=p.getPlaylist();}catch(x){}" +
        " var v=document.querySelector('video');" +
        " var s={st:p.getPlayerState(),t:p.getCurrentTime(),dur:p.getDuration(),vid:d.video_id,title:d.title,pl:pl?pl.length:0," +
        "  w:v?v.videoWidth:0,h:v?v.videoHeight:0};" +
        " var key=s.st+'|'+s.vid;if(force||key!==last){last=key;s.change=1;}YTHost.event(JSON.stringify(s));}" +
        "setInterval(report,500);report();})();";

    private final MainActivity act;
    private final FrameLayout root;
    private WebView view;

    YtHost(MainActivity act, FrameLayout root) { this.act = act; this.root = root; }

    private void ensure() {
        if (view != null) return;
        view = new WebView(act);
        view.setBackgroundColor(0xFF000000);
        view.setFocusable(false);
        view.setFocusableInTouchMode(false);
        view.setOutlineProvider(null);
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        view.setWebChromeClient(new WebChromeClient());
        view.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return YouTubeFix.wants(r) ? YouTubeFix.fetch(r) : null; }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public void onPageFinished(WebView v, String url) { v.evaluateJavascript(HOST_SCRIPT, null); }
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
                act.noteCrash("YouTube player page process gone");
                root.removeView(view); view = null;
                act.js("window.onYtHost && window.onYtHost({err:'crash'})");
                return true;
            }
        });
        view.addJavascriptInterface(new Object() {
            @JavascriptInterface public void event(final String json) {
                act.runOnUiThread(new Runnable() { public void run() { act.js("window.onYtHost && window.onYtHost(" + json + ")"); } });
            }
        }, "YTHost");
        root.addView(view, 0, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    }

    void load(String url, String referer) {
        ensure();
        view.setVisibility(View.VISIBLE);
        view.onResume();
        Map<String, String> h = new HashMap<>();
        h.put("Referer", referer);
        view.loadUrl(url, h);
    }

    /** Calls a YouTube player function, e.g. call("seekTo", "[30,true]"). */
    void call(String method, String argsJson) {
        if (view == null || !method.matches("[A-Za-z]+")) return;
        try { new JSONArray(argsJson); } catch (Exception e) { return; }
        view.evaluateJavascript("(function(){var p=document.getElementById('movie_player');if(p&&p." + method + ")p." + method + ".apply(p," + argsJson + ");})()", null);
    }

    void stop() {
        if (view == null) return;
        view.loadUrl("about:blank");
        view.setVisibility(View.GONE);
    }

    void pause() { if (view != null) { call("pauseVideo", "[]"); view.onPause(); } }
    void resume() { if (view != null && view.getVisibility() == View.VISIBLE) { view.onResume(); call("playVideo", "[]"); } }
    void release() { if (view != null) { root.removeView(view); view.destroy(); view = null; } }

    /** Same placement as the free-channel player (see NativePlayer.rect). */
    void rect(int x, int y, int w, int h, boolean front) {
        if (view == null) return;
        float d = act.getResources().getDisplayMetrics().density;
        FrameLayout.LayoutParams lp;
        if (w <= 0) lp = new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
        else {
            lp = new FrameLayout.LayoutParams(Math.round(w * d), Math.round(h * d));
            lp.leftMargin = Math.round(x * d);
            lp.topMargin = Math.round(y * d);
        }
        view.setLayoutParams(lp);
        view.setTranslationZ(front ? 2 : 0);
    }
}
