package com.retro.cablebox;

import android.view.TextureView;
import android.view.View;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.VideoSize;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;

import org.json.JSONObject;

/**
 * Android's own video player (ExoPlayer) for the free live channels.
 * The video is drawn in a TextureView behind the see-through web page (full screen),
 * or in front of it at the guide's / menu's mini-TV spot.
 */
class NativePlayer {
    private static final String UA = "Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
    private final MainActivity act;
    private final FrameLayout root;
    private final WebView web;
    private ExoPlayer player;
    private TextureView view;
    private String err = "";

    NativePlayer(MainActivity act, FrameLayout root, WebView web) { this.act = act; this.root = root; this.web = web; }

    private void ensure() {
        if (player != null) return;
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setUserAgent(UA).setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(15000).setReadTimeoutMs(20000);
        player = new ExoPlayer.Builder(act).setMediaSourceFactory(new DefaultMediaSourceFactory(http)).build();
        view = new TextureView(act);
        view.setOutlineProvider(null);
        root.addView(view, 0, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        player.setVideoTextureView(view);
        player.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int s) { send(); }
            @Override public void onIsPlayingChanged(boolean p) { send(); }
            @Override public void onVideoSizeChanged(VideoSize v) { send(); }
            @Override public void onPlayerError(PlaybackException e) { err = e.getErrorCodeName(); send(); }
        });
    }

    void play(String url) {
        ensure();
        err = "";
        view.setVisibility(View.VISIBLE);
        MediaItem.Builder b = new MediaItem.Builder().setUri(url);
        if (url.contains(".m3u8")) b.setMimeType(MimeTypes.APPLICATION_M3U8);
        player.setMediaItem(b.build());
        player.prepare();
        player.setPlayWhenReady(true);
    }

    void stop() {
        if (player == null) return;
        player.stop();
        player.clearMediaItems();
        view.setVisibility(View.INVISIBLE);
    }

    void togglePause() { if (player != null) player.setPlayWhenReady(!player.getPlayWhenReady()); }
    void pause() { if (player != null) player.pause(); }
    void resume() { if (player != null && player.getMediaItemCount() > 0) player.play(); }

    void release() { if (player != null) { player.release(); player = null; root.removeView(view); view = null; } }

    /** Position in web page pixels; w <= 0 means full screen. front = draw over the web page (mini-TV). */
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
        // children are drawn in order of Z: web page is at 1
        view.setTranslationZ(front ? 2 : 0);
    }

    String info() {
        if (player == null) return "not started";
        VideoSize v = player.getVideoSize();
        return stateName() + " " + v.width + "x" + v.height + (err.isEmpty() ? "" : " error " + err);
    }

    private String stateName() {
        if (player == null) return "idle";
        if (!err.isEmpty() && player.getPlaybackState() == Player.STATE_IDLE) return "error";
        switch (player.getPlaybackState()) {
            case Player.STATE_BUFFERING: return "buffering";
            case Player.STATE_READY: return player.isPlaying() ? "playing" : "paused";
            case Player.STATE_ENDED: return "ended";
            default: return "idle";
        }
    }

    private void send() {
        if (player == null) return;
        try {
            JSONObject o = new JSONObject();
            o.put("st", stateName());
            o.put("w", player.getVideoSize().width);
            o.put("h", player.getVideoSize().height);
            o.put("err", err);
            web.evaluateJavascript("window.onNative && window.onNative(" + o + ")", null);
        } catch (Exception ignored) { }
    }
}
