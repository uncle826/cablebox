package com.retro.cablebox;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.ProgressDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Checks the update URL for version.json; if a newer version exists, asks
 * "Update available" and installs the new APK over the old one (settings and channels are kept).
 *
 * version.json looks like: {"versionCode": 2, "versionName": "1.1", "notes": "...", "apk": "https://.../CableBox.apk"}
 */
class Updater {
    private final Activity act;
    private boolean busy = false;

    Updater(Activity act) { this.act = act; }

    /** @param manual true when the user picked "Check for Updates" (then we also say "you're up to date") */
    void check(final boolean manual) {
        if (busy || BuildConfig.UPDATE_URL.isEmpty()) {
            if (manual && BuildConfig.UPDATE_URL.isEmpty()) toast("No update address is set in this build.");
            return;
        }
        busy = true;
        new Thread(new Runnable() {
            public void run() {
                try {
                    String body = new String(fetch(BuildConfig.UPDATE_URL + "version.json?t=" + System.currentTimeMillis()), "UTF-8");
                    final JSONObject j = new JSONObject(body);
                    final int code = j.getInt("versionCode");
                    act.runOnUiThread(new Runnable() {
                        public void run() {
                            busy = false;
                            if (code > BuildConfig.VERSION_CODE) offer(j);
                            else if (manual) toast("Retro Dish is up to date (v" + BuildConfig.VERSION_NAME + ")");
                        }
                    });
                } catch (Exception e) {
                    busy = false;
                    if (manual) toast("Couldn't check for updates. Is the Fire TV online?");
                }
            }
        }).start();
    }

    private void offer(final JSONObject j) {
        String name = j.optString("versionName", "?");
        String notes = j.optString("notes", "");
        new AlertDialog.Builder(act, AlertDialog.THEME_DEVICE_DEFAULT_DARK)
                .setTitle("Update available")
                .setMessage("Retro Dish " + name + " is ready (you have " + BuildConfig.VERSION_NAME + ")."
                        + (notes.isEmpty() ? "" : "\n\n" + notes))
                .setPositiveButton("Update", (d, w) -> download(j.optString("apk", BuildConfig.UPDATE_URL + "CableBox.apk")))
                .setNegativeButton("Later", null)
                .show();
    }

    private void download(final String apkUrl) {
        if (Build.VERSION.SDK_INT >= 26 && !act.getPackageManager().canRequestPackageInstalls()) {
            askInstallPermission();
            return;
        }
        final ProgressDialog pd = new ProgressDialog(act, AlertDialog.THEME_DEVICE_DEFAULT_DARK);
        pd.setTitle("Downloading update...");
        pd.setProgressStyle(ProgressDialog.STYLE_HORIZONTAL);
        pd.setMax(100);
        pd.setCancelable(false);
        pd.show();
        new Thread(new Runnable() {
            public void run() {
                try {
                    // Android 7+ hands the file to the installer through ApkProvider; older Fire OS reads it directly
                    File dir = Build.VERSION.SDK_INT >= 24 ? new File(act.getCacheDir(), "updates") : act.getExternalCacheDir();
                    dir.mkdirs();
                    final File apk = new File(dir, "CableBox-update.apk");
                    HttpURLConnection c = open(apkUrl);
                    int total = c.getContentLength();
                    InputStream in = c.getInputStream();
                    OutputStream out = new FileOutputStream(apk);
                    byte[] b = new byte[32768];
                    int n; long got = 0;
                    while ((n = in.read(b)) > 0) {
                        out.write(b, 0, n); got += n;
                        if (total > 0) { final int pct = (int) (got * 100 / total); act.runOnUiThread(() -> pd.setProgress(pct)); }
                    }
                    out.close(); in.close();
                    apk.setReadable(true, false);
                    act.runOnUiThread(() -> { pd.dismiss(); install(apk); });
                } catch (Exception e) {
                    act.runOnUiThread(() -> { pd.dismiss(); toast("Download failed: " + e.getMessage()); });
                }
            }
        }).start();
    }

    private void install(File apk) {
        Intent i = new Intent(Intent.ACTION_VIEW);
        Uri uri = Build.VERSION.SDK_INT >= 24
                ? Uri.parse("content://" + act.getPackageName() + ".apk/" + apk.getName())
                : Uri.fromFile(apk);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try { act.startActivity(i); }
        catch (Exception e) { toast("Couldn't open the installer: " + e.getMessage()); }
    }

    private void askInstallPermission() {
        new AlertDialog.Builder(act, AlertDialog.THEME_DEVICE_DEFAULT_DARK)
                .setTitle("One-time setup")
                .setMessage("To update itself, Retro Dish needs permission to install apps.\n\n"
                        + "Turn on Retro Dish on the next screen, press Back, then choose Update again.\n\n"
                        + "If no screen opens: Settings > My Fire TV > Developer Options > Install Unknown Apps > Retro Dish > On.")
                .setPositiveButton("Open Settings", (d, w) -> {
                    try {
                        act.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + act.getPackageName())));
                    } catch (Exception e) {
                        toast("Open Settings > My Fire TV > Developer Options > Install Unknown Apps");
                    }
                })
                .setNegativeButton("Later", null)
                .show();
    }

    private static HttpURLConnection open(String url) throws Exception {
        // follow redirects ourselves (GitHub release links redirect to another https host)
        for (int hops = 0; hops < 6; hops++) {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(10000);
            c.setReadTimeout(20000);
            c.setRequestProperty("User-Agent", "CableBox/" + BuildConfig.VERSION_NAME);
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) { url = new URL(new URL(url), c.getHeaderField("Location")).toString(); c.disconnect(); continue; }
            if (code != 200) throw new Exception("HTTP " + code);
            return c;
        }
        throw new Exception("Too many redirects");
    }

    private static byte[] fetch(String url) throws Exception {
        HttpURLConnection c = open(url);
        InputStream in = c.getInputStream();
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] b = new byte[8192];
        int n;
        while ((n = in.read(b)) > 0 && buf.size() < 100000) buf.write(b, 0, n);
        in.close();
        return buf.toByteArray();
    }

    private void toast(final String msg) {
        act.runOnUiThread(() -> Toast.makeText(act, msg, Toast.LENGTH_LONG).show());
    }
}
