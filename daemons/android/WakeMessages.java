package org.pylon.bridge;

import android.app.*;
import android.content.*;
import android.os.Build;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.io.File;

public final class WakeMessages extends FirebaseMessagingService {
    static final String WAKE = "org.pylon.bridge.WAKE";
    static final String REFRESH = "org.pylon.bridge.REFRESH";

    static String token(Context context) {
        return context.getSharedPreferences("bridge", 0).getString("push", "");
    }

    static void sync(Context context) {
        if (com.google.firebase.FirebaseApp.getApps(context).isEmpty()) return;
        Context app = context.getApplicationContext();
        FirebaseMessaging.getInstance().getToken().addOnSuccessListener(t -> save(app, t));
    }

    private static void save(Context context, String value) {
        if (value.equals(token(context))) return;
        context.getSharedPreferences("bridge", 0).edit().putString("push",value).apply();
        context.sendBroadcast(new Intent(REFRESH).setPackage(context.getPackageName()));
    }

    @Override public void onNewToken(String value) { save(this,value); }

    @Override public void onMessageReceived(RemoteMessage message) {
        if (!"wake".equals(message.getData().get("pylon")) ||
                !new File(getFilesDir(), "registrar-token").isFile()) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (!nm.areNotificationsEnabled()) return;
        nm.createNotificationChannel(new NotificationChannel("pylon_wake", "Pylon wake requests",
                NotificationManager.IMPORTANCE_HIGH));
        if (nm.getNotificationChannel("pylon_wake").getImportance() == NotificationManager.IMPORTANCE_NONE) return;
        getSharedPreferences("bridge", 0).edit().putLong("lastWake", System.currentTimeMillis()).apply();
        PendingIntent tap = PendingIntent.getActivity(this, 32, new Intent(this,BridgeActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        nm.notify(32, new Notification.Builder(this, "pylon_wake")
            .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Pylon connection requested")
            .setContentText("Your server requested a connection. Tap to open Pylon Bridge.")
            .setAutoCancel(true).setContentIntent(tap).build());
        if (BootReceiver.enabled(this) && message.getPriority() == RemoteMessage.PRIORITY_HIGH) {
            try {
                startForegroundService(new Intent(this, PlaybackService.class).setAction(WAKE));
                return;
            } catch (IllegalStateException | SecurityException blocked) { /* Tap remains available. */ }
        }
        sendBroadcast(new Intent(REFRESH).setPackage(getPackageName()));
    }
}
