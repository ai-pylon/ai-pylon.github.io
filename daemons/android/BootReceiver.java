package org.pylon.bridge;

import android.content.*;
import java.io.File;

public final class BootReceiver extends BroadcastReceiver {
    static boolean enabled(Context c) {
        return c.getSharedPreferences("bridge", 0).getBoolean("autostart", false);
    }
    static void set(Context c, boolean enable) {
        c.getSharedPreferences("bridge", 0).edit().putBoolean("autostart", enable).apply();
    }
    @Override public void onReceive(Context c, Intent intent) {
        if (!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        if(NodeService.prefs(c).getBoolean("boot",false) && NodeService.prefs(c).getBoolean("running",false)) {
            try {NodeService.start(c);} catch(IllegalStateException ignored) {}
        }
        if (!enabled(c)
                || !new File(c.getFilesDir(),"registrar-token").isFile()
                || new File(c.getFilesDir(),"lab-token").exists()) return;
        try { c.startForegroundService(new Intent(c, PlaybackService.class)); }
        catch (IllegalStateException ignored) { /* OS background start restrictions. */ }
    }
}
