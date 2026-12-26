package com.lenschoose.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;

public class MainActivity extends BridgeActivity {

    private static final String TAG = "LensChooseMain";
    private static final String WEBVIEW_PREFS = "lenschoose_webview_prefs";
    private static final String KEY_LAST_VERSION_CODE = "last_cleaned_version_code";

    private View rootContentView;
    private boolean versionChangedOnLaunch = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(VideoTranscoderPlugin.class);
        versionChangedOnLaunch = cleanupStaleServiceWorkerOnUpgrade();
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);

        rootContentView = findViewById(android.R.id.content);
        if (rootContentView != null) {
            rootContentView.setBackgroundColor(Color.parseColor("#071124"));
            ViewCompat.setOnApplyWindowInsetsListener(rootContentView, (view, windowInsets) -> {
                Insets insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                        | WindowInsetsCompat.Type.ime()
                );
                view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(rootContentView);
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.setBackgroundColor(Color.parseColor("#071124"));
            if (versionChangedOnLaunch) {
                webView.clearCache(true);
            }
            webView.getSettings().setSupportZoom(false);
            webView.getSettings().setBuiltInZoomControls(false);
            webView.addJavascriptInterface(new SystemBarBridge(), "LensChooseSystemBars");
        }

        createNotificationChannel();
    }

    /**
     * Removes Chromium WebView Service Worker registrations and CacheStorage on APK version
     * upgrades before BridgeActivity initializes WebView, while preserving Local Storage,
     * IndexedDB (Firebase Auth), and user preferences.
     */
    private boolean cleanupStaleServiceWorkerOnUpgrade() {
        long currentVersionCode = getCurrentVersionCode();
        if (currentVersionCode < 0) {
            return false;
        }

        SharedPreferences prefs = getSharedPreferences(WEBVIEW_PREFS, MODE_PRIVATE);
        long lastVersionCode = prefs.getLong(KEY_LAST_VERSION_CODE, -1L);
        if (lastVersionCode == currentVersionCode) {
            return false;
        }

        try {
            File dataDir = new File(getApplicationInfo().dataDir);
            String[] relativeCachePaths = new String[] {
                "app_webview/Default/Service Worker",
                "app_webview/Default/CacheStorage",
                "app_webview/Default/Code Cache",
                "app_webview/Default/Cache",
                "app_webview/Service Worker",
                "app_webview/CacheStorage"
            };
            for (String relPath : relativeCachePaths) {
                deleteRecursively(new File(dataDir, relPath));
            }
            deleteRecursively(new File(getCacheDir(), "WebView"));
            prefs.edit().putLong(KEY_LAST_VERSION_CODE, currentVersionCode).apply();
            Log.i(TAG, "Cleared stale WebView Service Worker/cache on upgrade " + lastVersionCode + " -> " + currentVersionCode);
        } catch (Exception e) {
            Log.w(TAG, "Failed to clean WebView Service Worker cache on upgrade", e);
        }
        return true;
    }

    private long getCurrentVersionCode() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return PackageInfoCompat.getLongVersionCode(info);
        } catch (PackageManager.NameNotFoundException e) {
            return -1L;
        }
    }

    private void deleteRecursively(File file) {
        if (file == null || !file.exists()) {
            return;
        }
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                "lenschoose_alerts",
                "LensChoose Clinic Alerts",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Important clinic pricing and staff announcements from LensChoose");
            channel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PRIVATE);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private class SystemBarBridge {
        @JavascriptInterface
        public void setTheme(final String hexColor, final boolean isLight) {
            runOnUiThread(() -> {
                try {
                    int color = Color.parseColor(hexColor);
                    if (rootContentView != null) {
                        rootContentView.setBackgroundColor(color);
                    }
                    Window window = getWindow();
                    View decorView = window.getDecorView();
                    decorView.setBackgroundColor(color);
                    WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
                    controller.setAppearanceLightStatusBars(isLight);
                    controller.setAppearanceLightNavigationBars(isLight);
                } catch (IllegalArgumentException ignored) {
                    // Ignore invalid color strings
                }
            });
        }
    }
}
