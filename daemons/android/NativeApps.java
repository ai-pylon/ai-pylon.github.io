package org.pylon.bridge;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.util.Base64;
import java.io.*;
import java.util.UUID;
import org.json.*;

final class NativeApps {
    private static final int LIMIT = 1024 * 1024;
    private static final String CHANNEL = "pylon_messages";
    private static volatile Shared selected;
    private static final class Shared {
        final String id = UUID.randomUUID().toString();
        final byte[] bytes;
        Shared(byte[] bytes) { this.bytes = bytes; }
        JSONObject info() throws JSONException {
            return new JSONObject().put("id", id).put("size", bytes.length);
        }
    }

    static void clear() { selected = null; }
    static boolean shared() { return selected != null; }

    static byte[] readSelection(InputStream source) throws IOException {
        if (source == null) throw new IOException();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] block = new byte[8192];
        for (int n; (n = source.read(block)) != -1;) {
            if (out.size() + n > LIMIT) throw new IOException();
            out.write(block, 0, n);
        }
        return out.toByteArray();
    }
    static void share(byte[] bytes) {
        if (bytes.length > LIMIT) throw new IllegalArgumentException();
        selected = new Shared(bytes);
    }

    static JSONObject describe() throws JSONException {
        return new JSONObject()
            .put("file/vfs", new JSONArray(DocumentVfs.OPS))
            .put("android/device", new JSONArray(PhoneServices.OPS).put("status").put("notify").put("vibrate").put("open_app"))
            .put("android/packages", new JSONArray().put("list").put("call").put("stage"))
            .put("android/files", new JSONArray().put("list").put("read"))
            .put("personal/library/music", new JSONArray().put("load").put("range").put("play").put("pause").put("status"));
    }
    private static JSONObject error(String message) throws JSONException {
        return new JSONObject().put("ok", false).put("error", message);
    }
    static JSONObject invoke(Context c, String app, String op, JSONObject args) throws JSONException {
        JSONObject result = new JSONObject().put("ok", true);
        if ("android/files".equals(app)) {
            Shared file = selected;
            if ("list".equals(op)) {
                JSONArray files = new JSONArray();
                if (file != null) files.put(file.info());
                return result.put("files", files);
            }
            if (!"read".equals(op)) return null;
            if (file == null || !file.id.equals(args.optString("id"))) return error("Select a file on the phone first");
            int offset = args.optInt("offset", 0);
            if (offset < 0 || offset > file.bytes.length) return error("Invalid offset");
            int n = Math.min(32768, file.bytes.length - offset);
            return result.put("data", Base64.encodeToString(file.bytes, offset, n, Base64.NO_WRAP))
                    .put("next", offset+n).put("eof", offset+n == file.bytes.length);
        }
        if (!"android/device".equals(app)) return null;
        try {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if ("status".equals(op)) {
                NodeService.noteSuccess();
                BatteryManager battery = c.getSystemService(BatteryManager.class);
                File disk = c.getFilesDir();
                return result.put("model", Build.MODEL).put("android", Build.VERSION.RELEASE)
                    .put("build", BuildConfig.VERSION_CODE).put("version", BuildConfig.VERSION_NAME)
                    .put("hosting", NodeService.hostingStatus())
                    .put("home", NodeService.homeStatus(c))
                    .put("battery_pct", battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY))
                    .put("charging", battery.isCharging()).put("free_bytes", disk.getUsableSpace())
                    .put("total_bytes", disk.getTotalSpace()).put("uptime_ms", SystemClock.elapsedRealtime())
                    .put("device_idle", c.getSystemService(PowerManager.class).isDeviceIdleMode())
                    .put("push_registered", !WakeMessages.token(c).isEmpty())
                    .put("battery_exempt", c.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(c.getPackageName()))
                    .put("interactive", c.getSystemService(PowerManager.class).isInteractive())
                    .put("autostart", BootReceiver.enabled(c)).put("notifications", nm.areNotificationsEnabled());
            }
            if (!"notify".equals(op) && !"vibrate".equals(op) && !"open_app".equals(op)) return null;
            if (!Boolean.TRUE.equals(args.opt("confirm"))) return error("Confirmation required");
            if ("vibrate".equals(op)) {
                int ms = args.optInt("ms", 250);
                if (ms < 1 || ms > 2000) return error("Duration must be 1 to 2000 ms");
                Vibrator vib = c.getSystemService(Vibrator.class);
                if (!vib.hasVibrator()) return error("No vibrator");
                vib.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
                return result.put("requested_ms", ms);
            }
            if (!nm.areNotificationsEnabled()) return error("Enable notifications in Pylon Bridge on the phone");
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Pylon messages", NotificationManager.IMPORTANCE_DEFAULT));
            if (nm.getNotificationChannel(CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE)
                return error("Enable the Pylon messages channel");
            boolean launch = "open_app".equals(op);
            String message = args.optString("message", "").trim();
            Intent intent = new Intent(c, BridgeActivity.class);
            if (launch) {
                String pkg = args.optString("package");
                if (!pkg.matches("[A-Za-z][A-Za-z0-9_.]{1,180}")) return error("Invalid package");
                intent = c.getPackageManager().getLaunchIntentForPackage(pkg);
                if (intent == null) return error("No launcher for this package");
                message = "Tap to open " + pkg;
            }
            if (message.isEmpty() || message.length() > 500) return error("Message must be 1 to 500 characters");
            int id = launch ? 12 : 11;
            PendingIntent tap = PendingIntent.getActivity(c, id, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            nm.notify(id, new Notification.Builder(c, CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("Pylon Bridge").setContentText(message).setAutoCancel(true)
                .setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(tap)
                .setStyle(new Notification.BigTextStyle().bigText(message)).build());
            return result.put("posted", true).put("tap_required", launch);
        } catch (RuntimeException e) { return error("Android could not complete this operation"); }
    }
}
