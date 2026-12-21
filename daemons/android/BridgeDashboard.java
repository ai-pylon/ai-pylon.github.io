package org.pylon.bridge;

import android.app.*;
import android.content.*;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.*;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import org.json.*;

/** Connection and app diagnostics, independent of the lifetime of a media track. */
final class BridgeDashboard {
    private static final int INK = 0xffedf5fc, SOFT = 0xffa1b5c8, MINT = 0xff69ead0,
        AMBER = 0xffffca78, BACK = 0xff0b131e, PANEL = 0xff142231, LINE = 0xff26394b;
    final BridgeActivity host;
    final LinearLayout root, media, tools;
    final TextView headline, hostName, signal, connected, contact, push, lastWake, battery, packages, pending;
    final Button reconnect, notifications;
    private final CheckBox startup;
    private final ScrollView scroll;
    private long nextUpdate, cooldown;
    private int listRequest;
    private TextView history;

    private int dp(int n) { return Math.round(n * host.getResources().getDisplayMetrics().density); }

    private GradientDrawable shape(int color, int radius, int border) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(radius));
        if (border != 0) bg.setStroke(dp(1), border);
        return bg;
    }

    private LinearLayout box(LinearLayout parent, boolean row) {
        LinearLayout view = new LinearLayout(host);
        view.setOrientation(row ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        if (row) view.setGravity(Gravity.CENTER_VERTICAL);
        if (parent != null) parent.addView(view, -1, -2);
        return view;
    }

    private LinearLayout card(int color) {
        LinearLayout card = box(root, false);
        card.setPadding(dp(16),dp(15),dp(16),dp(15));
        card.setBackground(shape(color,20,LINE));
        ((LinearLayout.LayoutParams)card.getLayoutParams()).topMargin = dp(12);
        return card;
    }

    TextView text(LinearLayout parent, String value, int sp, int color, boolean bold) {
        TextView label = new TextView(host);
        label.setText(value);
        label.setTextSize(sp);
        label.setTextColor(color);
        if (bold) label.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        label.setPadding(0,dp(2),0,dp(2));
        parent.addView(label, -2, -2);
        return label;
    }

    private TextView fill(TextView label) {
        label.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1));
        return label;
    }

    private TextView metric(LinearLayout group, String name) {
        LinearLayout col = box(group,false);
        col.setLayoutParams(new LinearLayout.LayoutParams(0,-2,1));
        text(col,name,12,SOFT,false);
        return text(col,"\u2014",16,INK,true);
    }

    private TextView row(LinearLayout section, String name) {
        LinearLayout line = box(section,true);
        line.setPadding(0,dp(5),0,dp(4));
        fill(text(line,name,14,SOFT,false));
        TextView value = text(line,"\u2014",14,INK,true);
        value.setGravity(Gravity.END);
        value.setMaxWidth(dp(157));
        return value;
    }

    Button action(LinearLayout group, String title, boolean primary) {
        Button b = new Button(host);
        b.setText(title);
        b.setAllCaps(false);
        b.setTextSize(14);
        b.setMinHeight(dp(48));
        b.setMinWidth(0);
        b.setPadding(dp(10),dp(6),dp(10),dp(6));
        b.setTextColor(primary ? BACK : INK);
        android.graphics.drawable.StateListDrawable bg = new android.graphics.drawable.StateListDrawable();
        bg.addState(new int[]{android.R.attr.state_pressed},shape(primary ? 0xff41b69f : 0xff365169,13,0));
        bg.addState(new int[]{},shape(primary ? MINT : LINE,13,0));
        b.setBackground(bg);
        b.setStateListAnimator(null);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1,-2);
        lp.topMargin=dp(9);
        group.addView(b,lp);
        return b;
    }

    BridgeDashboard(BridgeActivity activity) {
        host = activity;
        scroll = new ScrollView(host);
        scroll.setBackgroundColor(BACK);
        scroll.setFillViewport(true);
        root = box(null,false);
        root.setPadding(dp(16),dp(14),dp(16),dp(32));
        scroll.addView(root,-1,-2);
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            return insets;
        });
        LinearLayout header=box(root,true);
        fill(text(header,"Pylon Bridge",23,INK,true));
        text(header,"BUILD " + BuildConfig.VERSION_CODE,11,SOFT,true).setLetterSpacing(0.08f);

        LinearLayout hero=card(PANEL);
        hero.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,
            new int[]{0xff183747,0xff132331}) {{ setCornerRadius(dp(20)); }});
        LinearLayout top = box(hero,true);
        signal=text(top,"\u25cf  ",20,MINT,true);
        headline=fill(text(top,"Connecting",26,INK,true));
        hostName=text(hero,"ai-pylon.duckdns.org",14,SOFT,false);
        LinearLayout stats=box(hero,true);
        stats.setPadding(0,dp(12),0,dp(5));
        connected=metric(stats,"Connected for");
        contact=metric(stats,"Last response");
        reconnect=action(hero,"Reconnect",true);
        reconnect.setOnClickListener(v -> {
            cooldown=SystemClock.elapsedRealtime()+3000;
            reconnect.setEnabled(false);
            host.retryConnection();
        });
        pending = text(root,"",14,AMBER,true);
        pending.setVisibility(View.GONE);
        media = card(PANEL);
        media.setVisibility(View.GONE);
        text(media,"Now playing",17,INK,true);
        LinearLayout wake = card(PANEL);
        text(wake,"Background access",17,INK,true);
        push=row(wake,"Wake requests");
        lastWake=row(wake,"Last wake");
        battery=row(wake,"Battery use");
        startup = new CheckBox(host);
        startup.setText("Start bridge after reboot");
        startup.setTextColor(INK);
        startup.setTextSize(14);
        startup.setMinHeight(dp(48));
        startup.setButtonTintList(ColorStateList.valueOf(MINT));
        startup.setChecked(BootReceiver.enabled(host));
        startup.setOnCheckedChangeListener((v,yes) -> BootReceiver.set(host,yes));
        wake.addView(startup,-1,-2);
        notifications=action(wake,"Notification settings",false);
        notifications.setOnClickListener(v -> {
            if (Build.VERSION.SDK_INT >= 33 && host.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED
                    && !host.getSharedPreferences("bridge",0).getBoolean("askedAlerts",false)) {
                host.getSharedPreferences("bridge",0).edit().putBoolean("askedAlerts",true).apply();
                host.requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},74);
            } else {
                host.startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE,host.getPackageName()));
            }
        });
        LinearLayout apps=card(PANEL);
        text(apps,"Python packages",17,INK,true);
        packages=text(apps,"Checking installed packages...",14,SOFT,false);
        action(apps,"Refresh packages",false).setOnClickListener(v -> loadPackages());
        tools=card(PANEL);
        text(tools,"Files and music",17,INK,true);
    }

    void finishLayout() {
        LinearLayout controls=card(PANEL);
        text(controls,"Bridge controls",17,INK,true);
        Button log = action(controls,"View connection history",false);
        history=text(controls,"",13,SOFT,false);
        history.setTextIsSelectable(true);
        history.setLineSpacing(dp(4),1);
        history.setVisibility(View.GONE);
        log.setOnClickListener(v -> {
            boolean open=history.getVisibility()!=View.VISIBLE;
            history.setVisibility(open ? View.VISIBLE : View.GONE);
            log.setText(open ? "Hide connection history" : "View connection history");
        });
        action(controls,"App and battery settings",false).setOnClickListener(v ->
            host.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package",host.getPackageName(),null))));
        Button stop=action(controls,"Disconnect bridge",false);
        stop.setTextColor(0xffffabab);
        stop.setOnClickListener(v -> new AlertDialog.Builder(host)
            .setTitle("Disconnect this phone?")
            .setMessage("Playback and file sharing will stop. Startup after reboot will be turned off.")
            .setNegativeButton("Cancel",null).setPositiveButton("Disconnect",(d,w) -> host.disconnect()).show());
        host.setContentView(scroll);
    }

    void loadPackages() {
        int request = ++listRequest;
        packages.setText("Checking installed packages...");
        Context app=host.getApplicationContext();
        new Thread(() -> {
            StringBuilder lines = new StringBuilder();
            try {
                JSONObject inventory = PythonApps.invoke(app,"android/packages","list",new JSONObject(),new JSONObject());
                JSONArray items=inventory.getJSONArray("packages");
                for (int i=0;i<items.length();i++) {
                    JSONObject info=items.getJSONObject(i);
                    if (i>0) lines.append("\n\n");
                    lines.append(info.getString("id")).append("   v").append(info.getInt("version"))
                        .append("\n").append(info.getJSONArray("operations").join(", ").replace("\"",""));
                }
                if (items.length()==0) lines.append("No packages installed");
                if (inventory.optInt("invalid")>0) lines.append("\nSome packages could not be read.");
            } catch (Exception | LinkageError e) { lines.setLength(0); lines.append("Package list unavailable"); }
            host.runOnUiThread(() -> {
                if (!host.isDestroyed() && request == listRequest) packages.setText(lines.toString());
            });
        },"pylon-inventory").start();
    }

    private String age(long seconds) {
        if (seconds<0) return "\u2014";
        if (seconds<60) return seconds+"s";
        if (seconds<3600) return seconds/60+"m "+seconds%60+"s";
        return seconds/3600+"h "+seconds/60%60+"m";
    }

    void update(PlaybackService s) {
        boolean live=s!=null && s.online();
        if (history.getVisibility()==View.VISIBLE) {
            String events=s==null ? "" : s.connectionLog();
            String display=events.isEmpty() ? "No events in this session" : events;
            if (!display.contentEquals(history.getText())) history.setText(display);
        }
        boolean lab=s!=null && !s.canReconnect();
        headline.setText(live ? "Connected" : s==null ? "Disconnected" : "Connecting");
        signal.setTextColor(live ? MINT : AMBER);
        hostName.setText(lab ? s.status() : "ai-pylon.duckdns.org");
        connected.setText(live ? age(s.secondsOnline()) : "\u2014");
        contact.setText(live ? age(s.secondsSilent())+" ago" : "\u2014");
        long now=SystemClock.elapsedRealtime();
        reconnect.setEnabled(!lab && now>=cooldown);
        reconnect.setAlpha(reconnect.isEnabled() ? 1 : 0.55f);
        reconnect.setText(lab ? "Local playback" : now<cooldown ? "Reconnecting..." : live ? "Reconnect" : "Retry connection");
        media.setVisibility(s!=null && s.hasTrack() ? View.VISIBLE : View.GONE);
        if(now<nextUpdate) return;
        nextUpdate=now+1000;
        NotificationManager nm=host.getSystemService(NotificationManager.class);
        NotificationChannel channel=nm.getNotificationChannel("pylon_wake");
        boolean alerts=nm.areNotificationsEnabled() && (channel==null || channel.getImportance()!=NotificationManager.IMPORTANCE_NONE);
        boolean registered=!WakeMessages.token(host).isEmpty();
        push.setText(!alerts ? "Alerts off" : !registered ? "Not registered" : startup.isChecked() ? "Ready" : "Tap to open");
        push.setTextColor(alerts && registered ? MINT : AMBER);
        long wake=host.getSharedPreferences("bridge",0).getLong("lastWake",0);
        lastWake.setText(wake==0 ? "None recorded" : android.text.format.DateUtils.getRelativeTimeSpanString(
            wake,System.currentTimeMillis(),60000,android.text.format.DateUtils.FORMAT_ABBREV_RELATIVE));
        PowerManager pm=host.getSystemService(PowerManager.class);
        battery.setText(pm.isDeviceIdleMode() ? "Deep idle" : pm.isIgnoringBatteryOptimizations(host.getPackageName()) ? "Unrestricted" : "Optimized");
    }
}
