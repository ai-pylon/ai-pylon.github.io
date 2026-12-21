package org.pylon.bridge;

import android.app.Activity;
import android.content.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.util.Locale;
import com.google.android.gms.auth.api.identity.*;
import com.google.android.gms.common.api.ApiException;

public class BridgeActivity extends Activity implements ServiceConnection {
    private PlaybackService service;
    private TextView title, state, time;
    private ProgressBar progress;
    private Button toggle, authorize;
    private TextView drive;
    private Button share, review;
    private PackageReview shown;
    private boolean importing;
    private boolean bound;
    private final Handler main = new Handler(Looper.getMainLooper());

    private BridgeDashboard dashboard;
    private FolderAccess folders;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (PairActivity.needed(this)) {
            startActivity(new Intent(this,PairActivity.class));
            finish();
            return;
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(0xff0b131e);
        getWindow().setNavigationBarColor(0xff0b131e);
        dashboard = new BridgeDashboard(this);
        title = dashboard.text(dashboard.media,"Music",16,0xffedf5fc,true);
        state = dashboard.text(dashboard.media,"",13,0xff69ead0,false);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setProgressTintList(android.content.res.ColorStateList.valueOf(0xff69ead0));
        dashboard.media.addView(progress, -1,-2);
        time = dashboard.text(dashboard.media,"",13,0xffa1b5c8,false);
        toggle = dashboard.action(dashboard.media,"Play",true);
        toggle.setEnabled(false);
        toggle.setOnClickListener(v -> {
            if (service != null) service.control(service.playing() ? "Pause" : "Play");
        });
        review = dashboard.action(dashboard.root,"Review update",true);
        dashboard.root.removeView(review);
        dashboard.root.addView(review, dashboard.root.indexOfChild(dashboard.pending)+1);
        review.setVisibility(View.GONE);
        review.setFilterTouchesWhenObscured(true);
        review.setOnClickListener(v -> reviewPackage(shown));
        authorize = dashboard.action(dashboard.tools,"Authorize Google Drive",false);
        authorize.setOnClickListener(v -> {
            drive.setText("Checking Google account...");
            Identity.getAuthorizationClient(this).authorize(DriveSource.request())
                .addOnSuccessListener(this, result -> {
                    if (!result.hasResolution()) { granted(result); return; }
                    try {
                        startIntentSenderForResult(result.getPendingIntent().getIntentSender(), 72, null, 0, 0, 0);
                    } catch (Exception e) { drive.setText("Cannot open Google consent"); }
                }).addOnFailureListener(this, e -> drive.setText(e instanceof ApiException ?
                    "Google authorization failed (" + ((ApiException)e).getStatusCode() + ")" : "Drive unavailable"));
        });
        drive = dashboard.text(dashboard.tools,"Read-only access for direct playback",13,0xffa1b5c8,false);
        share = dashboard.action(dashboard.tools,"Share file",false);
        updateShare();
        share.setOnClickListener(v -> {
            if (NativeApps.shared()) {
                NativeApps.clear();
                updateShare();
            } else {
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*"), 73);
            }
        });
        folders = new FolderAccess(this,dashboard);
        Button lan=dashboard.action(dashboard.tools,"Temporary Wi-Fi sharing",false);
        lan.setOnClickListener(v -> {
            if (LocalLink.enabledUntil>SystemClock.elapsedRealtime()) {
                LocalLink.stop();
                lan.setText("Temporary Wi-Fi sharing");
                return;
            }
            new android.app.AlertDialog.Builder(this).setTitle("Allow a local download link?")
                .setMessage("For 10 minutes the owner can share one connected file over unencrypted HTTP. Anyone on the network with the link can download it. Only enable this on trusted Wi-Fi.")
                .setNegativeButton("Cancel",null).setPositiveButton("Allow",(d,w)->{
                    LocalLink.enabledUntil=SystemClock.elapsedRealtime()+600000;
                    lan.setText("Stop Wi-Fi sharing");
                    lan.postDelayed(()->lan.setText("Temporary Wi-Fi sharing"),600000);
                }).show();
        });
        if(LocalLink.enabledUntil>SystemClock.elapsedRealtime()) lan.setText("Stop Wi-Fi sharing");
        dashboard.action(dashboard.tools,"Cancel scheduled job",false).setOnClickListener(v->{
            getSystemService(android.app.job.JobScheduler.class).cancel(7529);
            Toast.makeText(this,"Scheduled job cancelled",Toast.LENGTH_SHORT).show();
        });
        dashboard.action(dashboard.tools,"Pylon Server",false).setOnClickListener(v->
            startActivity(new Intent(this,NodeActivity.class)));
        dashboard.finishLayout();
        dashboard.update(null);
        if (saved == null) startForegroundService(new Intent(this, PlaybackService.class));
    }

    void retryConnection() {
        if (service != null && service.canReconnect()) {
            service.reconnect();
            return;
        }
        if (bound) unbindService(this);
        service = null;
        startForegroundService(new Intent(this, PlaybackService.class));
        bound = bindService(new Intent(this, PlaybackService.class), this, 0);
    }

    void disconnect() {
        BootReceiver.set(this,false);
        if (service != null) service.control("Disconnect");
        stopService(new Intent(this, PlaybackService.class));
        finish();
    }

    private void reviewPackage(PackageReview item) {
        if (item == null || PackageReview.current() != item) return;
        String details = item.info.optString("id") + " v" + item.info.optInt("version")
            + "\nOperations " + item.info.optString("operations")
            + "\n\nSHA-256\n" + item.info.optString("sha256")
            + "\n\nOnly install code you trust. It runs with the bridge's permissions.";
        android.app.AlertDialog dialog = new android.app.AlertDialog.Builder(this)
            .setTitle("Install signed Pylon package?").setMessage(details)
            .setNegativeButton("Reject", (d, which) -> PackageReview.reject(item))
            .setPositiveButton("Install", (d, which) -> new Thread(() -> {
                boolean ok = PackageReview.approve(getApplicationContext(), item);
                runOnUiThread(() -> {
                    if (isDestroyed()) return;
                    if (ok) dashboard.loadPackages();
                    Toast.makeText(this, ok ? "Installed" : "Expired or failed", Toast.LENGTH_LONG).show();
                });
            }, "pylon-install").start()).show();
        dialog.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
    }

    private void updateShare() {
        share.setText(NativeApps.shared() ? "Stop sharing file" : "Share one file with Pylon (up to 1 MiB)");
        share.setEnabled(!importing);
    }

    private void granted(AuthorizationResult result) {
        drive.setText(result.getAccessToken() != null && result.getGrantedScopes().contains(DriveSource.SCOPE)
                ? "Google Drive connected" : "Drive read permission required");
    }

    @Override protected void onActivityResult(int code, int outcome, Intent data) {
        super.onActivityResult(code, outcome, data);
        if (code == 75 && outcome == RESULT_OK && data != null) folders.picked(data);
        if (code == 73 && outcome == RESULT_OK && data != null && data.getData() != null) {
            importing = true;
            updateShare();
            new Thread(() -> {
                try (java.io.InputStream input = getContentResolver().openInputStream(data.getData())) {
                    byte[] bytes = NativeApps.readSelection(input);
                    runOnUiThread(() -> {
                        if (service != null && !isFinishing()) NativeApps.share(bytes);
                        else Toast.makeText(this, "Return to the bridge and select again", Toast.LENGTH_LONG).show();
                    });
                } catch (Exception unavailable) {
                    runOnUiThread(() -> Toast.makeText(this, "Cannot share file. Limit is 1 MiB.", Toast.LENGTH_LONG).show());
                } finally {
                    runOnUiThread(() -> { importing = false; updateShare(); });
                }
            }, "pylon-file").start();
            return;
        }
        if (code != 72) return;
        if (outcome != RESULT_OK || data == null) { drive.setText("Authorization canceled"); return; }
        try { granted(Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(data)); }
        catch (ApiException e) { drive.setText("Drive authorization failed (" + e.getStatusCode() + ")"); }
    }

    private String clock(int ms) {
        return String.format(Locale.ROOT, "%d:%02d", ms / 60000, ms / 1000 % 60);
    }

    private void refresh() {
        dashboard.update(service);
        PackageReview item = PackageReview.current();
        if (shown != item) {
            shown = item;
            review.setVisibility(item == null ? View.GONE : View.VISIBLE);
            if (item != null) review.setText("Review " + item.info.optString("id") + " v" + item.info.optInt("version"));
        }
        dashboard.pending.setVisibility(item == null ? View.GONE : View.VISIBLE);
        if (item != null) dashboard.pending.setText("Signed update expires in " + clock((int)item.secondsLeft()*1000));
        if (service == null || !service.hasTrack()) {
            main.postDelayed(this::refresh,1000);
            return;
        }
        title.setText(service.title());
        state.setText(service.status());
        toggle.setEnabled(service.ready());
        toggle.setText(service.playing() ? "Pause" : "Play");
        int duration = service.duration();
        int pos = service.position();
        progress.setMax(Math.max(1, duration));
        progress.setSecondaryProgress(service.buffered());
        progress.setProgress(pos);
        time.setText(clock(pos) + "   /   " + clock(duration));
        main.postDelayed(this::refresh, 400);
    }

    @Override protected void onStart() {
        super.onStart();
        if (dashboard == null) return;
        bound = bindService(new Intent(this, PlaybackService.class), this, 0);
        dashboard.loadPackages();
        refresh();
    }

    @Override public void onServiceConnected(ComponentName name, IBinder binder) {
        service = ((PlaybackService.LocalBinder)binder).service();
        updateShare();
        dashboard.update(service);
    }

    @Override public void onServiceDisconnected(ComponentName name) {
        service = null;
        dashboard.update(null);
        toggle.setEnabled(false);
    }

    @Override protected void onStop() {
        main.removeCallbacksAndMessages(null);
        if (bound) unbindService(this);
        service = null;
        super.onStop();
    }
}
