package com.lenschoose.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void getAppVersion(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            JSObject ret = new JSObject();
            ret.put("versionCode", PackageInfoCompat.getLongVersionCode(info));
            ret.put("versionName", info.versionName != null ? info.versionName : "1.0");
            ret.put("packageName", ctx.getPackageName());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Unable to read installed app version: " + e.getMessage());
        }
    }

    @PluginMethod
    public void fetchUpdateMetadata(PluginCall call) {
        final String urlStr = call.getString("url");
        if (urlStr == null || !urlStr.startsWith("https://")) {
            call.reject("Update metadata URL must use HTTPS.");
            return;
        }

        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setUseCaches(false);
                conn.setRequestProperty("Cache-Control", "no-cache");
                conn.setRequestProperty("Accept", "application/json");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(15000);
                conn.connect();

                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    call.reject("Update server returned HTTP " + status);
                    return;
                }

                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                try (InputStream in = new BufferedInputStream(conn.getInputStream())) {
                    byte[] buffer = new byte[4096];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        baos.write(buffer, 0, read);
                        if (baos.size() > 262144) {
                            call.reject("Update metadata response is too large.");
                            return;
                        }
                    }
                }

                String raw = baos.toString(StandardCharsets.UTF_8.name()).trim();
                if (raw.startsWith("\uFEFF")) {
                    raw = raw.substring(1).trim();
                }

                JSObject json = new JSObject(raw);
                call.resolve(json);
            } catch (Exception e) {
                call.reject("Unable to reach update server: " + e.getMessage());
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void downloadAndVerifyApk(PluginCall call) {
        final String urlStr = call.getString("url");
        final String expectedSha256 = call.getString("expectedSha256");
        final Integer expectedVersionCode = call.getInt("expectedVersionCode");

        if (urlStr == null || !urlStr.startsWith("https://")) {
            call.reject("Update URL must use HTTPS.");
            return;
        }
        if (expectedSha256 == null || !expectedSha256.matches("^[a-fA-F0-9]{64}$")) {
            call.reject("Valid SHA-256 checksum is required to verify the update.");
            return;
        }

        executor.execute(() -> {
            File updatesDir = new File(getContext().getCacheDir(), "updates");
            if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                call.reject("Unable to create cache directory for update.");
                return;
            }
            // Clean previous partial/stale APKs
            File[] oldFiles = updatesDir.listFiles();
            if (oldFiles != null) {
                for (File f : oldFiles) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }

            File apkFile = new File(updatesDir, "LensChoose-update.apk");
            HttpURLConnection conn = null;

            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.connect();

                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    call.reject("Download failed with HTTP status " + status);
                    return;
                }

                long totalBytes = conn.getContentLengthLong();
                MessageDigest digest = MessageDigest.getInstance("SHA-256");

                try (
                    InputStream in = new BufferedInputStream(conn.getInputStream());
                    FileOutputStream out = new FileOutputStream(apkFile)
                ) {
                    byte[] buffer = new byte[16384];
                    long downloaded = 0;
                    int lastPercent = -1;
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        digest.update(buffer, 0, read);
                        downloaded += read;

                        int percent = totalBytes > 0 ? (int) Math.min(100, (downloaded * 100L) / totalBytes) : -1;
                        if (percent != lastPercent) {
                            lastPercent = percent;
                            JSObject progress = new JSObject();
                            progress.put("percent", percent);
                            progress.put("bytesDownloaded", downloaded);
                            progress.put("totalBytes", totalBytes);
                            notifyListeners("downloadProgress", progress);
                        }
                    }
                    out.flush();
                }

                String actualSha256 = bytesToHex(digest.digest());
                if (!actualSha256.equalsIgnoreCase(expectedSha256)) {
                    //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();
                    call.reject("APK integrity check failed (SHA-256 mismatch). Existing app is unchanged.");
                    return;
                }

                if (!verifyArchiveIdentity(apkFile, expectedVersionCode)) {
                    //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();
                    call.reject("APK signing certificate, package name, or version verification failed.");
                    return;
                }

                JSObject res = new JSObject();
                res.put("filePath", apkFile.getAbsolutePath());
                res.put("sha256", actualSha256);
                call.resolve(res);
            } catch (Exception e) {
                if (apkFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();
                }
                call.reject("Update download failed: " + e.getMessage());
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        String filePath = call.getString("filePath");
        if (filePath == null || filePath.isEmpty()) {
            call.reject("Missing APK file path.");
            return;
        }

        try {
            Context ctx = getContext();
            File updatesDir = new File(ctx.getCacheDir(), "updates").getCanonicalFile();
            File apkFile = new File(filePath).getCanonicalFile();
            if (!apkFile.getPath().startsWith(updatesDir.getPath() + File.separator) || !apkFile.exists()) {
                call.reject("Invalid or missing update APK file.");
                return;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
                Intent permIntent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(permIntent);

                JSObject res = new JSObject();
                res.put("started", false);
                res.put("needsPermission", true);
                call.resolve(res);
                return;
            }

            Uri apkUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apkFile);
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(installIntent);

            JSObject res = new JSObject();
            res.put("started", true);
            res.put("needsPermission", false);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Unable to launch Android installer: " + e.getMessage());
        }
    }

    @SuppressWarnings("deprecation")
    private boolean verifyArchiveIdentity(File apkFile, Integer expectedVersionCode) {
        try {
            Context ctx = getContext();
            PackageManager pm = ctx.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;

            PackageInfo installed = pm.getPackageInfo(ctx.getPackageName(), flags);
            PackageInfo archive = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);
            if (archive == null) {
                return false;
            }

            if (!ctx.getPackageName().equals(archive.packageName)) {
                return false;
            }

            long installedCode = PackageInfoCompat.getLongVersionCode(installed);
            long archiveCode = PackageInfoCompat.getLongVersionCode(archive);
            if (archiveCode <= installedCode) {
                return false;
            }
            if (expectedVersionCode != null && archiveCode != expectedVersionCode.longValue()) {
                return false;
            }

            String installedCert = getPrimarySignerSha256(installed);
            String archiveCert = getPrimarySignerSha256(archive);
            return installedCert != null && installedCert.equalsIgnoreCase(archiveCert);
        } catch (Exception e) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private String getPrimarySignerSha256(PackageInfo info) throws Exception {
        Signature[] sigs = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            SigningInfo signingInfo = info.signingInfo;
            if (signingInfo != null) {
                sigs = signingInfo.hasMultipleSigners()
                    ? signingInfo.getApkContentsSigners()
                    : signingInfo.getSigningCertificateHistory();
            }
        } else {
            sigs = info.signatures;
        }
        if (sigs == null || sigs.length == 0) {
            return null;
        }
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        return bytesToHex(md.digest(sigs[0].toByteArray()));
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }
}
