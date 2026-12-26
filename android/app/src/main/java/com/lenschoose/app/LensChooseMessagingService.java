package com.lenschoose.app;

import android.app.ActivityManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.widget.RemoteViews;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.List;
import java.util.Map;

/**
 * Custom FCM handler extending Capacitor's MessagingService so Capacitor JS push listeners
 * continue working while system notifications use the white-background Krishna Eye Care
 * large icon and BigTextStyle (without BigPictureStyle banners).
 */
public class LensChooseMessagingService extends MessagingService {

    private static final String CHANNEL_ID = "lenschoose_alerts";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        // Forward to Capacitor PushNotificationsPlugin for foreground JS handling
        super.onMessageReceived(remoteMessage);

        // If app is in foreground, Capacitor's pushNotificationReceived handles in-app banner
        if (isAppInForeground()) {
            return;
        }

        Map<String, String> data = remoteMessage.getData();
        RemoteMessage.Notification notif = remoteMessage.getNotification();

        String title = notif != null && notif.getTitle() != null
            ? notif.getTitle()
            : data.get("title");
        String body = notif != null && notif.getBody() != null
            ? notif.getBody()
            : data.get("body");

        if (title == null || title.trim().isEmpty()) {
            title = "LensChoose";
        }
        if (body == null || body.trim().isEmpty()) {
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, android.Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                return;
            }
        }

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        Bundle extras = new Bundle();
        for (Map.Entry<String, String> entry : data.entrySet()) {
            extras.putString(entry.getKey(), entry.getValue());
        }
        launchIntent.putExtras(extras);

        String dedupKey = data.get("notificationId");
        if (dedupKey == null || dedupKey.isEmpty()) {
            dedupKey = data.get("feedbackId");
        }
        int notificationId = dedupKey != null && !dedupKey.isEmpty()
            ? dedupKey.hashCode()
            : (int) (System.currentTimeMillis() & 0x7fffffff);

        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            notificationId,
            launchIntent,
            pendingFlags
        );

        Bitmap rawLogo = BitmapFactory.decodeResource(
            getResources(),
            R.drawable.krishna_notification_logo
        );
        Bitmap largeIcon = createCircularSafeLargeIcon(rawLogo);

        long sentTime = remoteMessage.getSentTime();
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_lenschoose)
            .setColor(ContextCompat.getColor(this, R.color.colorAccent))
            .setContentTitle(title)
            .setContentText(body)
            .setWhen(sentTime > 0 ? sentTime : System.currentTimeMillis())
            .setShowWhen(true)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setContentIntent(contentIntent);

        if (largeIcon != null) {
            builder.setLargeIcon(largeIcon);
        }

        // DecoratedCustomViewStyle preserves the native header (LensChoose + small eye icon)
        // while rendering the full-colour Krishna Eye Care logo on Xiaomi/MIUI and Android 8+ tablets
        // where BigTextStyle suppresses setLargeIcon().
        try {
            RemoteViews collapsedView = new RemoteViews(getPackageName(), R.layout.notification_krishna_collapsed);
            collapsedView.setTextViewText(R.id.notif_title, title);
            collapsedView.setTextViewText(R.id.notif_body, body);

            RemoteViews expandedView = new RemoteViews(getPackageName(), R.layout.notification_krishna_expanded);
            expandedView.setTextViewText(R.id.notif_title_expanded, title);
            expandedView.setTextViewText(R.id.notif_body_expanded, body);

            builder
                .setCustomContentView(collapsedView)
                .setCustomBigContentView(expandedView)
                .setStyle(new NotificationCompat.DecoratedCustomViewStyle());
        } catch (Exception ignored) {
            builder.setStyle(new NotificationCompat.BigTextStyle().bigText(body));
        }

        NotificationManagerCompat.from(this).notify(notificationId, builder.build());
    }

    /**
     * Places the original Krishna Eye Care logo centered inside a 256x256 white square
     * with circular-safe padding (72% max width) so circular OS masks on Android 12+
     * phones and tablets never clip the eye emblem or typography.
     */
    private Bitmap createCircularSafeLargeIcon(Bitmap src) {
        if (src == null) return null;
        int w = src.getWidth();
        int h = src.getHeight();
        if (w <= 0 || h <= 0) return src;
        final int targetSize = 256;
        final float maxContentWidth = targetSize * 0.72f;
        final float maxContentHeight = targetSize * 0.72f;
        float scale = Math.min(maxContentWidth / w, maxContentHeight / h);
        int drawW = Math.max(1, Math.round(w * scale));
        int drawH = Math.max(1, Math.round(h * scale));
        Bitmap scaled = Bitmap.createScaledBitmap(src, drawW, drawH, true);

        Bitmap square = Bitmap.createBitmap(targetSize, targetSize, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(square);
        canvas.drawColor(Color.WHITE);
        float left = (targetSize - drawW) / 2f;
        float top = (targetSize - drawH) / 2f;
        canvas.drawBitmap(scaled, left, top, null);
        if (scaled != src && !scaled.isRecycled()) {
            scaled.recycle();
        }
        return square;
    }

    private boolean isAppInForeground() {
        ActivityManager am = (ActivityManager) getSystemService(ACTIVITY_SERVICE);
        if (am == null) return false;
        List<ActivityManager.RunningAppProcessInfo> procs = am.getRunningAppProcesses();
        if (procs == null) return false;
        String pkg = getPackageName();
        for (ActivityManager.RunningAppProcessInfo proc : procs) {
            if (proc.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
                && pkg.equals(proc.processName)) {
                return true;
            }
        }
        return false;
    }
}
