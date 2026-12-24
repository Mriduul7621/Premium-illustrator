package com.shantalife.premiumpulse;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.InputStream;
import java.security.MessageDigest;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * In-app update (Mahadi, 2026-12-09): download the new APK inside
 * the app with progress events, then hand it to the Android
 * system installer. Android always shows its own install
 * confirmation sheet, and the first time the user must allow
 * "install unknown apps" for PremiumPulse — install() reports that
 * state so the web layer can guide the user to the setting.
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private static final String UPDATE_DIR = "updates";
    private static final String UPDATE_FILE = "premiumpulse-update.apk";

    private File updateFile() {
        File dir = new File(getContext().getCacheDir(), UPDATE_DIR);
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, UPDATE_FILE);
    }

    private boolean canInstallPackages() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        return getContext().getPackageManager().canRequestPackageInstalls();
    }

    /**
     * Whether the app may trigger installs / a download is
     * ready, plus the APK's own versionName/versionCode — the
     * force-update check compares against these, never the
     * web bundle's baked version (the shell loads the live
     * site, so the baked version tracks web deploys).
     */
    @PluginMethod
    public void getState(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("canInstall", canInstallPackages());
        File f = updateFile();
        ret.put("downloaded", f.exists() && f.length() > 0);
        ret.put("sizeBytes", f.exists() ? f.length() : 0);
        String versionName = "";
        long versionCode = 0;
        try {
            android.content.pm.PackageInfo info = getContext()
                .getPackageManager()
                .getPackageInfo(getContext().getPackageName(), 0);
            versionName = info.versionName != null ? info.versionName : "";
            versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;
        } catch (Exception ignored) {
            // Version unknown — web layer falls back to baked.
        }
        ret.put("versionName", versionName);
        ret.put("versionCode", versionCode);
        call.resolve(ret);
    }

    /**
     * Download the APK, emitting "downloadProgress" events
     * { downloaded, total, percent } (percent -1 when the server
     * sends no Content-Length). Resolves when complete.
     *
     * Robustness (Mahadi 2026-12-11 — "Download failed" on a good
     * connection): the APK is ~13 MB and the old code made ONE
     * attempt with no resume, so any mid-download hiccup (mobile
     * data switch, CDN reset, stall) failed the whole update and
     * the UI blamed the connection. Now: up to 4 attempts,
     * resuming the .part file with an HTTP Range request, a real
     * User-Agent + identity encoding (no gzip surprises), and —
     * when the web layer passes them — size + SHA-256 verified
     * against version.json before the file is accepted. Reject
     * messages carry a stable code prefix (NETWORK / HTTP_nnn /
     * SIZE_MISMATCH / CHECKSUM) so the UI can be honest.
     */
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("BAD_URL: A https download URL is required.");
            return;
        }
        long expectedSize = call.getLong("expectedSize", 0L);
        String expectedSha = call.getString("expectedSha256", "");
        new Thread(() -> {
            File target = updateFile();
            File tmp = new File(target.getParentFile(), UPDATE_FILE + ".part");
            String lastError = "NETWORK: Download failed.";
            for (int attempt = 1; attempt <= 4; attempt++) {
                HttpURLConnection conn = null;
                try {
                    long have = tmp.exists() ? tmp.length() : 0;
                    if (expectedSize > 0 && have > expectedSize) {
                        tmp.delete();
                        have = 0;
                    }
                    conn = (HttpURLConnection) new URL(url).openConnection();
                    conn.setConnectTimeout(20000);
                    conn.setReadTimeout(45000);
                    conn.setInstanceFollowRedirects(true);
                    conn.setRequestProperty("User-Agent", "PremiumPulse-Android-Updater");
                    conn.setRequestProperty("Accept-Encoding", "identity");
                    if (have > 0) conn.setRequestProperty("Range", "bytes=" + have + "-");
                    int code = conn.getResponseCode();
                    boolean append = have > 0 && code == 206;
                    if (code == 416 && expectedSize > 0 && have == expectedSize) {
                        // Already fully downloaded on a prior attempt.
                    } else if (code < 200 || code >= 300) {
                        lastError = "HTTP_" + code + ": Download failed (HTTP " + code + ").";
                        if (code >= 400 && code < 500 && code != 408 && code != 429) break;
                        throw new java.io.IOException(lastError);
                    } else {
                        long total = append
                            ? have + Math.max(0, conn.getContentLengthLong())
                            : conn.getContentLengthLong();
                        if (expectedSize > 0) total = expectedSize;
                        long downloaded = append ? have : 0;
                        int lastPercent = -2;
                        try (InputStream in = conn.getInputStream();
                             FileOutputStream out = new FileOutputStream(tmp, append)) {
                            byte[] buf = new byte[64 * 1024];
                            int n;
                            while ((n = in.read(buf)) != -1) {
                                out.write(buf, 0, n);
                                downloaded += n;
                                int percent = total > 0 ? (int) (downloaded * 100 / total) : -1;
                                if (percent != lastPercent) {
                                    lastPercent = percent;
                                    JSObject ev = new JSObject();
                                    ev.put("downloaded", downloaded);
                                    ev.put("total", total);
                                    ev.put("percent", percent);
                                    notifyListeners("downloadProgress", ev);
                                }
                            }
                        }
                    }
                    if (expectedSize > 0 && tmp.length() != expectedSize) {
                        lastError = "SIZE_MISMATCH: Got " + tmp.length()
                            + " of " + expectedSize + " bytes.";
                        if (tmp.length() > expectedSize) tmp.delete();
                        throw new java.io.IOException(lastError);
                    }
                    if (expectedSha != null && !expectedSha.isEmpty()
                            && !expectedSha.equalsIgnoreCase(sha256Hex(tmp))) {
                        tmp.delete();
                        call.reject("CHECKSUM: Downloaded file did not match. Please try again.");
                        return;
                    }
                    if (target.exists()) target.delete();
                    if (!tmp.renameTo(target)) {
                        call.reject("SAVE: Could not save the downloaded update.");
                        return;
                    }
                    JSObject ret = new JSObject();
                    ret.put("sizeBytes", target.length());
                    call.resolve(ret);
                    return;
                } catch (Exception e) {
                    if (!lastError.startsWith("HTTP_") && !lastError.startsWith("SIZE_")) {
                        lastError = "NETWORK: " + e.getMessage();
                    }
                    if (attempt < 4) {
                        try { Thread.sleep(1500L * attempt); }
                        catch (InterruptedException ignored) { }
                    }
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }
            call.reject(lastError);
        }).start();
    }

    private String sha256Hex(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) != -1) md.update(buf, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    /**
     * Open the system installer for the downloaded APK. When the
     * install-unknown-apps permission is missing, opens that
     * settings page instead and resolves { needsPermission: true }
     * so the UI can explain and let the user tap Install again.
     */
    @PluginMethod
    public void install(PluginCall call) {
        File f = updateFile();
        if (!f.exists() || f.length() == 0) {
            call.reject("No downloaded update found.");
            return;
        }
        if (!canInstallPackages()) {
            Intent settings = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName())
            );
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(settings);
            JSObject ret = new JSObject();
            ret.put("needsPermission", true);
            call.resolve(ret);
            return;
        }
        Uri uri = FileProvider.getUriForFile(
            getContext(),
            getContext().getPackageName() + ".fileprovider",
            f
        );
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        JSObject ret = new JSObject();
        ret.put("needsPermission", false);
        call.resolve(ret);
    }
}
