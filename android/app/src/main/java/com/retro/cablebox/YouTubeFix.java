package com.retro.cablebox;

import android.net.Uri;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Loads the YouTube embed page ourselves and adds a small script to it, like the "h264ify"
 * browser extension: it tells YouTube this device can't play VP9/AV1, so YouTube sends
 * H.264 video, which every Fire TV can decode in hardware. (Older Fire Sticks play the
 * audio but show a black picture when YouTube sends VP9.)
 * The script also reports video stats to the app for Menu > Video Info.
 */
class YouTubeFix {
    static final String SCRIPT =
        "<script>(function(){" +
        "var bad=/vp0?9|av0?1|vp8/i;" +
        "try{if(window.MediaSource&&MediaSource.isTypeSupported){var o=MediaSource.isTypeSupported.bind(MediaSource);" +
        "MediaSource.isTypeSupported=function(t){return bad.test(t)?false:o(t);};}}catch(e){}" +
        "try{var c=HTMLMediaElement.prototype.canPlayType;" +
        "HTMLMediaElement.prototype.canPlayType=function(t){return bad.test(t)?'':c.call(this,t);};}catch(e){}" +
        // report stats + the video file address (the app can then play the file in its own page)
        "function send(){try{var v=document.querySelector('video');if(!v)return;" +
        "var q=v.getVideoPlaybackQuality?v.getVideoPlaybackQuality():{};" +
        "var mp=document.getElementById('movie_player'),d=mp&&mp.getVideoData?mp.getVideoData():{};" +
        "parent.postMessage({cbStats:{w:v.videoWidth,h:v.videoHeight,t:v.currentTime," +
        "frames:q.totalVideoFrames,dropped:q.droppedVideoFrames,ready:v.readyState,paused:v.paused," +
        "src:v.currentSrc||'',vid:d&&d.video_id}},'*');}catch(e){}}" +
        "setInterval(send,2000);document.addEventListener('playing',send,true);" +
        "})();</script>";

    /** Added when the app asks for SD: with no MediaSource, YouTube falls back to a plain MP4 file,
     *  which old Fire TV WebViews play through Android's own video player (and actually show). */
    static final String SD_SCRIPT =
        "<script>try{window.MediaSource=undefined;window.WebKitMediaSource=undefined;window.ManagedMediaSource=undefined;}catch(e){}</script>";

    static boolean wants(WebResourceRequest req) {
        if (!"GET".equalsIgnoreCase(req.getMethod())) return false;
        Uri u = req.getUrl();
        String host = u.getHost(), path = u.getPath();
        if (host == null || path == null) return false;
        return (host.equals("www.youtube.com") || host.equals("www.youtube-nocookie.com")) && path.startsWith("/embed/");
    }

    static WebResourceResponse fetch(WebResourceRequest req) {
        try {
            String url = req.getUrl().toString();
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(true);
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            for (Map.Entry<String, String> h : req.getRequestHeaders().entrySet()) {
                if (h.getKey().equalsIgnoreCase("Accept-Encoding")) continue;   // let Java handle compression
                c.setRequestProperty(h.getKey(), h.getValue());
            }
            if (c.getRequestProperty("Referer") == null) c.setRequestProperty("Referer", "https://appassets.androidplatform.net/");
            CookieManager cm = CookieManager.getInstance();
            String cookies = cm.getCookie(url);
            if (cookies != null) c.setRequestProperty("Cookie", cookies);

            int code = c.getResponseCode();
            if (code != 200) return null;   // let the WebView load it normally
            InputStream in = c.getInputStream();
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            in.close();
            String html = buf.toString("UTF-8");

            int head = html.toLowerCase().indexOf("<head");
            int at = head >= 0 ? html.indexOf('>', head) + 1 : 0;
            boolean sd = url.contains("cbsd=1");
            html = html.substring(0, at) + (sd ? SD_SCRIPT : "") + SCRIPT + html.substring(at);

            Map<String, String> out = new HashMap<>();
            for (Map.Entry<String, List<String>> h : c.getHeaderFields().entrySet()) {
                String k = h.getKey();
                if (k == null) continue;
                String kl = k.toLowerCase();
                if (kl.equals("set-cookie")) { for (String v : h.getValue()) cm.setCookie(url, v); continue; }
                // the page's script rules would block our added script, and lengths/encodings changed
                if (kl.startsWith("content-security-policy") || kl.equals("content-length")
                        || kl.equals("content-encoding") || kl.equals("transfer-encoding") || kl.equals("content-type")) continue;
                out.put(k, h.getValue().get(0));
            }
            return new WebResourceResponse("text/html", "utf-8", 200, "OK", out,
                    new ByteArrayInputStream(html.getBytes("UTF-8")));
        } catch (Exception e) {
            return null;
        }
    }
}
