package org.pylon.bridge;

import android.app.*;
import android.content.Intent;
import android.media.*;
import android.media.session.*;
import android.os.Binder;
import android.os.PowerManager;
import android.media.MediaPlayer;
import android.os.Bundle;
import android.os.Handler;

import com.neovisionaries.ws.client.*;
import java.io.File;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.C;
import java.nio.file.Files;
import java.util.List;
import java.util.Map;
import org.json.*;

public class PlaybackService extends Service {
    private static final String ENDPOINT = "managed-android-lab";
    private Registrar registrar;
    private static final String CAP = "cap:android.media";
    private final Handler main = new Handler(android.os.Looper.getMainLooper());
    private WebSocket socket;
    private long lastContact;
    private String deviceCredential;
    private final android.content.BroadcastReceiver refresh = new android.content.BroadcastReceiver() {
        @Override public void onReceive(android.content.Context context, Intent intent) { reconnect("Push registration refreshed"); }
    };

    private long connectedAt;
    private final java.util.ArrayDeque<String> events = new java.util.ArrayDeque<>();
    private void event(String message) {
        if (events.size() >= 8) events.removeLast();
        events.addFirst(java.time.LocalTime.now().format(java.time.format.DateTimeFormatter.ofPattern("HH:mm:ss"))
                + "   " + message);
    }
    String connectionLog() { return String.join("\n", events); }
    boolean online() { return registered; }
    boolean canReconnect() { return deviceCredential != null && session != null; }
    boolean hasTrack() { return player != null || direct != null; }
    long secondsOnline() { return registered ? (android.os.SystemClock.elapsedRealtime() - connectedAt) / 1000 : 0; }
    long secondsSilent() { return lastContact == 0 ? -1 : (android.os.SystemClock.elapsedRealtime() - lastContact) / 1000; }
    int buffered() { return direct == null ? position() : (int)direct.getBufferedPosition(); }

    void reconnect() { reconnect("Manual reconnect"); }
    private void reconnect(String reason) {
        if (registrar == null || session == null || deviceCredential == null) return;
        if (socket != null) interrupted(socket, deviceCredential, reason);
        else event(reason);
        openChannel(deviceCredential);
    }
    private android.net.ConnectivityManager.NetworkCallback network;
    private static final long SILENT_MS = 65000;

    private void monitorNetwork(String token) {
        android.net.ConnectivityManager cm = getSystemService(android.net.ConnectivityManager.class);
        network = new android.net.ConnectivityManager.NetworkCallback() {
            private android.net.Network previous;
            @Override public void onAvailable(android.net.Network current) {
                if (network != this || session == null) return;
                boolean changed = previous != null && !previous.equals(current);
                previous = current;
                if (changed && socket != null) interrupted(socket, token, "Network changed");
                if (socket == null) openChannel(token);
            }
            @Override public void onLost(android.net.Network lost) {
                if (network == this && lost.equals(previous) && socket != null) interrupted(socket, token, "Network lost");
            }
        };
        cm.registerDefaultNetworkCallback(network, main);
    }

    private void monitorSocket(WebSocket ws, String token) {
        if (session == null || ws != socket) return;
        long limit = registered ? SILENT_MS : 30000;
        if (android.os.SystemClock.elapsedRealtime() - lastContact >= limit) {
            interrupted(ws, token, "Response timed out");
            return;
        }
        main.postDelayed(() -> monitorSocket(ws, token), 5000);
    }
    private MediaPlayer player;
    private ExoPlayer direct;
    private String directId;
    private String directError;
    private MediaSession session;
    private AudioFocusRequest focus;
    private LabConnection connection;
    private boolean focused;
    private String status = "Starting";
    private String title = "Pylon Bridge";
    private final LocalBinder binder = new LocalBinder();

    final class LocalBinder extends Binder {
        PlaybackService service() { return PlaybackService.this; }
    }
    @Override public Binder onBind(Intent intent) { return binder; }

    String status() { return status; }
    String title() { return title; }
    boolean ready() { return (registered && player != null || direct != null) && !buffering && !failed; }
    boolean playing() { return ready() && (direct != null ? direct.isPlaying() : player.isPlaying()); }
    int position() { return direct != null ? (int)direct.getCurrentPosition() : ready() ? player.getCurrentPosition() : 0; }
    int duration() { return direct != null ? (int)Math.max(0L,direct.getDuration()) : ready() ? player.getDuration() : 0; }
    private boolean registered;
    private int retries;
    private final Runnable beat = this::heartbeat;
    private RelayAudio relay;
    private boolean buffering, ended, failed, autoplay;

    private void discard() {
        if (direct != null) {
            ExoPlayer old = direct;
            direct = null;
            old.release();
        }
        directId = directError = null;
        if (relay != null) relay.close();
        if (player != null) player.release();
        player = null;
        relay = null;
        if (focused) getSystemService(AudioManager.class).abandonAudioFocusRequest(focus);
        focused = false;
    }

    private ExoPlayer upcoming;
    private String upcomingId;
    private final Runnable expireUpcoming = this::clearUpcoming;

    private void clearUpcoming() {
        main.removeCallbacks(expireUpcoming);
        if (upcoming != null) upcoming.release();
        upcoming = null;
        upcomingId = null;
    }

    private ExoPlayer createDirect(JSONObject handle) {

        DefaultLoadControl buffer = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(30000, 90000, 3000, 6000)
                .setPrioritizeTimeOverSizeThresholds(true).build();
        ExoPlayer p = new ExoPlayer.Builder(this).setLoadControl(buffer).build();
        p.setWakeMode(C.WAKE_MODE_LOCAL);
        ProgressiveMediaSource.Factory factory = new ProgressiveMediaSource.Factory(() -> new DriveSource(this, handle));
        p.setMediaSource(factory.createMediaSource(MediaItem.fromUri("drive://track")));
        return p;
    }

    private void loadDirect(String id, JSONObject handle) {
        directId = id;
        boolean reuse = id.equals(upcomingId) && upcoming != null && upcoming.getPlayerError() == null;
        ExoPlayer p = reuse ? upcoming : createDirect(handle);
        if (reuse) upcoming = null;
        clearUpcoming();
        direct = p;
        Player.Listener listener = new Player.Listener() {
            @Override public void onPlaybackStateChanged(int state) {
                if (direct != p || failed) return;
                buffering = state == Player.STATE_BUFFERING;
                if (buffering) show("Buffering from Drive");
                if (state == Player.STATE_READY) {
                    session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title)
                            .putLong(MediaMetadata.METADATA_KEY_DURATION, duration()).build());
                    control(autoplay ? "Play" : "Pause");
                } else if (state == Player.STATE_ENDED) {
                    ended = true;
                    control("Pause");
                    show("Finished");
                }
            }
            @Override public void onIsPlayingChanged(boolean active) {
                if (direct == p && !failed && !ended && !buffering) show(active ? "Playing from Drive" : "Paused");
            }
            @Override public void onPlayerError(PlaybackException e) {
                if (direct != p) return;
                failed = true;
                buffering = false;
                directError = "Check Android Drive authorization, access and file format";
                show(directError);
            }
        };
        p.addListener(listener);
        show("Buffering from Drive");
        if (reuse) listener.onPlaybackStateChanged(p.getPlaybackState());
        else p.prepare();
    }

    JSONObject media(String op, JSONObject args) throws JSONException {
        String id = args.optString("stream");
        if ("load".equals(op) && args.has("next")) {
            JSONObject next = args.getJSONObject("next");
            String nextId = next.optString("stream");
            if (direct == null || !id.equals(directId) || ended || failed ||
                    !nextId.matches("[a-f0-9]{32}") || nextId.equals(directId) || next.optLong("bytes") <= 0 ||
                    next.optLong("bytes") > 2147483648L || next.optJSONObject("drive") == null ||
                    next.getJSONObject("drive").optLong("size") != next.optLong("bytes"))
                return new JSONObject().put("ok", false);
            clearUpcoming();
            upcoming = createDirect(next.getJSONObject("drive"));
            upcomingId = nextId;
            upcoming.prepare();
            main.postDelayed(expireUpcoming, 60000);
            return new JSONObject().put("ok", true).put("direct", true);
        }
        if ("load".equals(op)) {
            long bytes = args.optLong("bytes");
            if (bytes <= 0 || bytes > 2147483648L || !id.matches("[a-f0-9]{32}"))
                return new JSONObject().put("ok", false).put("error", "Invalid track");
            discard();
            title = args.optString("title", "Music");
            buffering = autoplay = true;
            failed = ended = false;
            if (args.has("drive")) {
                try {
                    JSONObject handle = args.getJSONObject("drive");
                    if (handle.getLong("size") != bytes) throw new IllegalArgumentException();
                    new DriveSource(this, handle);
                    loadDirect(id, handle);
                } catch (Exception e) {
                    failed = true;
                    buffering = false;
                    directError = "Invalid Google Drive track";
                }
            } else {
                clearUpcoming();
                relay = new RelayAudio(id, bytes);
                player = new MediaPlayer();
                player.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
                player.setOnPreparedListener(p -> {
                    if (p != player) return;
                    buffering = false;
                    session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title)
                            .putLong(MediaMetadata.METADATA_KEY_DURATION, p.getDuration()).build());
                    if (autoplay) control("Play"); else show("Paused");
                });
                player.setOnCompletionListener(p -> {
                    if (p == player) { ended = true; control("Pause"); show("Finished"); }
                });
                player.setOnErrorListener((p, what, extra) -> {
                    if (p == player) { failed = true; buffering = false; show("Stream failed"); }
                    return true;
                });
                try {
                    player.setDataSource(relay);
                    player.prepareAsync();
                    show("Buffering");
                } catch (Exception e) { failed = true; buffering = false; }
            }
        } else {
            if (!id.isEmpty() && !id.equals(directId) && (relay == null || !relay.id.equals(id)))
                return new JSONObject().put("ok", false).put("error", "Track changed");
            if ("range".equals(op) && relay != null && !id.isEmpty()) relay.supply(args);
            if ("play".equals(op)) control("Play");
            if ("pause".equals(op)) {
                control("Pause");
                if (args.optBoolean("release") && (relay != null || direct != null) && !id.isEmpty()) {
                    if (!ended) clearUpcoming();
                    discard();
                    buffering = ended = failed = false;
                    show("Ready");
                }
            }
        }
        JSONObject result = new JSONObject().put("ok", !failed).put("playing", playing())
                .put("position_ms", position()).put("duration_ms", duration())
                .put("buffering", buffering).put("ended", ended);
        if (direct != null) result.put("direct", true).put("buffered_ms", direct.getBufferedPosition());
        if (failed) result.put("error", directError != null ? directError : "Android could not decode or read the stream");
        if (relay != null) relay.request(result);
        return result;
    }

    private Notification notification() {
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, BridgeActivity.class),
                PendingIntent.FLAG_IMMUTABLE);
        if (!hasTrack()) {
            Notification.Builder notice = new Notification.Builder(this, "connection")
                .setSmallIcon(android.R.drawable.stat_notify_sync)
                .setContentTitle(registered ? "Pylon Bridge connected" : "Pylon Bridge")
                .setContentText(registered ? "Ready for commands" : status)
                .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false);
            if (canReconnect()) notice.addAction(action("Reconnect", android.R.drawable.ic_popup_sync));
            return notice.build();
        }
        return new Notification.Builder(this, "music")
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle(title).setContentText(status).setContentIntent(open)
                .setOnlyAlertOnce(true).setOngoing(true)
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken())
                        .setShowActionsInCompactView(0, 1))
                .addAction(action(playing() ? "Pause" : "Play", playing() ?
                        android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play))
                .addAction(action("Disconnect", android.R.drawable.ic_menu_close_clear_cancel))
                .build();
    }

    private Notification.Action action(String name, int icon) {
        Intent intent = new Intent(this, PlaybackService.class).setAction(name);
        return new Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this, icon),
                name, PendingIntent.getService(this, 0, intent, PendingIntent.FLAG_IMMUTABLE)).build();
    }

    private void show(String value) {
        status = value;
        if (session == null) return;
        int state = !registered ? PlaybackState.STATE_CONNECTING :
                playing() ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        session.setActive(hasTrack());
        session.setPlaybackState(new PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY |
                PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP)
                .setState(state, position(), playing() ? 1f : 0f).build());
        getSystemService(NotificationManager.class).notify(1, notification());
    }

    void control(String action) {
        if ("Reconnect".equals(action)) { reconnect(); return; }
        if ("Disconnect".equals(action)) { BootReceiver.set(this,false); shutdown("Disconnected"); return; }
        if (!registered && direct == null) return;
        autoplay = "Play".equals(action);
        if (!ready()) return;
        AudioManager audio = getSystemService(AudioManager.class);
        if ("Play".equals(action)) {
            if (!focused && audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                show("Audio focus unavailable");
                return;
            }
            focused = true;
            if (direct != null) direct.play(); else player.start();
        } else if ("Pause".equals(action)) {
            if (direct != null) direct.pause(); else if (player.isPlaying()) player.pause();
            if (focused) audio.abandonAudioFocusRequest(focus);
            focused = false;
        }
        show(playing() ? "Playing" : "Paused");
    }

    @Override public void onCreate() {
        super.onCreate();
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel("music", "Playback", NotificationManager.IMPORTANCE_LOW));
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel("connection", "Bridge connection", NotificationManager.IMPORTANCE_LOW));
        session = new MediaSession(this, "Pylon");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { control("Play"); }
            @Override public void onPause() { control("Pause"); }
            @Override public void onStop() { control("Pause"); }
        });
        session.setActive(false);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                .setOnAudioFocusChangeListener(change -> {
                    if (change < 0 && focused) control("Pause");
                }).build();
        if (android.os.Build.VERSION.SDK_INT >= 34)
            startForeground(1, notification(), android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, notification());
        initialize();
    }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        if (intent != null && WakeMessages.WAKE.equals(intent.getAction())) {
            if (id > 1) reconnect("Wake notification");
            else event("Started by wake notification");
        } else if (intent != null && intent.getAction() != null) control(intent.getAction());
        return registrar != null && session != null ? START_STICKY : START_NOT_STICKY;
    }

    private static JSONObject registration() throws JSONException {
        JSONObject capability = new JSONObject().put("name", CAP).put("variant","android")
            .put("attrs",new JSONObject());
        return new JSONObject().put("type","register").put("platform","android")
            .put("endpoint",ENDPOINT).put("capabilities",new JSONArray().put(capability));
    }

    private void paired(JSONObject pair) throws Exception {
        String token = pair.getString("token");
        connection = new LabConnection(pair);
        show("Contacting laptop");
        new Thread(() -> {
            try {
                JSONObject info = connection.session(token, registration());
                String name = info.getString("title");
                long size = info.getLong("bytes");
                main.post(() -> {
                    if (session == null) return;
                    title = name;
                    try {
                        prepare(token, size, null);
                    } catch (Exception e) { shutdown("Track unavailable"); }
                });
            } catch (Exception e) {
                main.post(() -> { if (session != null) shutdown("Start Wi-Fi playback on the laptop"); });
            }
        }, "pylon-session").start();
    }

    private void initialize() {
        try {
            File credential = new File(getFilesDir(), "registrar-token");
            if (credential.isFile() && !new File(getFilesDir(), "lab-token").exists()) {
                String deviceToken = new String(Files.readAllBytes(credential.toPath()), "UTF-8").trim();
                String endpoint = "managed-android-samsung";
                JSONArray enabledApps=null;
                LocalNode localNode=null;
                if (deviceToken.startsWith("{")) {
                    JSONObject identity = new JSONObject(deviceToken);
                    endpoint = identity.getString("endpoint");
                    enabledApps=identity.optJSONArray("apps");
                    if(identity.has("localNode")) localNode=new LocalNode(identity.getJSONObject("localNode"));
                    deviceToken = identity.getString("token");
                }
                registrar = new Registrar(deviceToken,endpoint,enabledApps);
                registrar.local=localNode;
                title = endpoint;
                show("Connecting");
                event("Bridge started");
                monitorNetwork(deviceToken);
                deviceCredential = deviceToken;
                androidx.core.content.ContextCompat.registerReceiver(this, refresh,
                        new android.content.IntentFilter(WakeMessages.REFRESH),
                        androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED);
                WakeMessages.sync(this);
                openChannel(deviceToken);
                return;
            }
            File pairing = new File(getFilesDir(), "wifi.json");
            if (pairing.isFile() && !new File(getFilesDir(), "lab-token").exists()) {
                paired(new JSONObject(new String(Files.readAllBytes(pairing.toPath()), "UTF-8")));
                return;
            }
            String token = new String(Files.readAllBytes(new File(getFilesDir(), "lab-token").toPath()), "UTF-8").trim();
            if (!token.matches("pylon-device-v1-[a-f0-9]{64}")) throw new IllegalArgumentException();
            connection = new LabConnection(getFilesDir());
            File name = new File(getFilesDir(), "title");
            if (name.isFile()) title = new String(Files.readAllBytes(name.toPath()), "UTF-8").trim();
            File track = new File(getFilesDir(), "track");
            File size = new File(getFilesDir(), "stream-size");
            long bytes = size.isFile() ? Long.parseLong(new String(Files.readAllBytes(size.toPath()), "UTF-8").trim()) : 0;
            prepare(token, bytes, track);
        } catch (Exception e) {
            shutdown("Start playback on the laptop");
        }
    }

    private void prepare(String token, long bytes, File track) {
        try {
            if (bytes > 0) {
                player = new MediaPlayer();
                player.setDataSource(new RangeAudio(token, bytes, connection));
                player.setOnPreparedListener(p -> {
                    if (player == p) connect(token);
                });
                player.setOnErrorListener((p, what, extra) -> {
                    if (player == p) shutdown("Stream unavailable");
                    return true;
                });
                show("Buffering library track");
                player.prepareAsync();
                return;
            } else if (track != null && track.isFile()) {
                player = new MediaPlayer();
                player.setDataSource(track.getAbsolutePath());
                player.prepare();
            } else {
                player = MediaPlayer.create(this, R.raw.demo);
            }
            connect(token);
        } catch (Exception e) {
            shutdown("Check audio file");
        }
    }

    private void connect(String token) {
        try {
            player.setLooping(true);
            player.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
            session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title)
                    .putLong(MediaMetadata.METADATA_KEY_DURATION, player.getDuration()).build());
            show("Connecting");
            openChannel(token);
        } catch (Exception e) { shutdown("Connection failed"); }
    }

    private void interrupted(WebSocket ws, String token, String reason) {
        if (session == null || ws != socket) return;
        event(reason);
        socket = null;
        if (ws != null) ws.disconnect();
        registered = false;
        main.removeCallbacks(beat);
        if (registrar == null && (direct == null || failed || ended)) {
            shutdown("Disconnected");
            return;
        }
        show("Reconnecting to Pylon");
        main.postDelayed(() -> {
            if (session != null && socket == null) openChannel(token);
        }, Math.min(30000, 1000L << Math.min(5, retries++)));
    }

    private void openChannel(String token) {
        try {
            socket = (registrar == null ? connection.socket() : registrar.socket())
                .addHeader("Authorization", "Bearer " + token)
                .addListener(new WebSocketAdapter() {
                    @Override public void onConnectError(WebSocket ws, WebSocketException error) {
                        main.post(() -> interrupted(ws, token, "Connection failed"));
                    }
                    @Override public void onPongFrame(WebSocket ws, WebSocketFrame frame) {
                        main.post(() -> { if (ws == socket) lastContact = android.os.SystemClock.elapsedRealtime(); });
                    }
                    @Override public void onConnected(WebSocket ws, Map<String,List<String>> headers) throws Exception {
                        ws.sendText((registrar == null ? registration() : registrar.registration(WakeMessages.token(PlaybackService.this))).toString());
                    }
                    @Override public void onTextMessage(WebSocket ws, String message) {
                        main.post(() -> receive(ws, message));
                    }
                    @Override public void onError(WebSocket ws, WebSocketException error) {
                        main.post(() -> interrupted(ws, token, "Socket error"));
                    }
                    @Override public void onDisconnected(WebSocket ws, WebSocketFrame s, WebSocketFrame c, boolean remote) {
                        main.post(() -> interrupted(ws, token, "Connection closed"));
                    }
                });
            socket.setPingInterval(25000);
            socket.connectAsynchronously();
            if (registrar != null) {
                lastContact = android.os.SystemClock.elapsedRealtime();
                monitorSocket(socket, token);
            }
        } catch (Exception e) {
            interrupted(socket, token, "Cannot open connection");
        }
    }

    private void receive(WebSocket ws, String text) {
        if (ws != socket) return;
        lastContact = android.os.SystemClock.elapsedRealtime();
        try {
            JSONObject msg = new JSONObject(text);
            String type = msg.getString("type");
            if (!registered) {
                if (!"registered".equals(type)) { shutdown("Registration refused"); return; }
                registered = true;
                event("Connected to registrar");
                connectedAt = android.os.SystemClock.elapsedRealtime();
                retries = 0;
                show(direct == null ? "Ready" : playing() ? "Playing from Drive" : "Paused");
                main.postDelayed(beat, 5000);
                return;
            }
            if (!"invoke".equals(type)) return;
            JSONObject reply = new JSONObject().put("type","result").put("id", msg.get("id"));
            if (registrar != null) {
                registrar.invoke(this, msg, reply);
                if (reply.has("ok")) ws.sendText(reply.toString());
                return;
            }
            String method = msg.optString("method");
            if (!CAP.equals(msg.optString("cap")) ||
                    !("play".equals(method) || "pause".equals(method) || "status".equals(method))) {
                reply.put("ok",false).put("error","Unsupported command").put("error_category","unavailable");
            } else {
                if ("play".equals(method)) control("Play");
                if ("pause".equals(method)) control("Pause");
                boolean playing = player.isPlaying();

                reply.put("ok",true).put("result",new JSONObject().put("playing",playing)
                    .put("position_ms",player.getCurrentPosition()));
            }
            ws.sendText(reply.toString());
        } catch (JSONException | IllegalStateException e) { shutdown("Session error"); }
    }

    private final java.util.concurrent.ThreadPoolExecutor documents =
        new java.util.concurrent.ThreadPoolExecutor(1, 1, 20, java.util.concurrent.TimeUnit.SECONDS,
            new java.util.concurrent.ArrayBlockingQueue<>(4), r -> new Thread(r, "pylon-documents"));

    void runDocuments(String op, JSONObject args, JSONObject reply) throws JSONException {
        WebSocket origin = socket;
        try {
            documents.execute(() -> {
                JSONObject result = op.startsWith("device/") ? PhoneServices.invoke(this,op.substring(7),args)
                        : DocumentVfs.invoke(this, op, args);
                main.post(() -> {
                    if (origin != socket || !registered) return;
                    try {
                        Registrar.finish(reply, result);
                        origin.sendText(reply.toString());
                    } catch (JSONException | IllegalStateException ignored) { }
                });
            });
        } catch (java.util.concurrent.RejectedExecutionException busy) {
            Registrar.finish(reply, new JSONObject().put("ok", false).put("error", "Document provider busy"));
        }
    }

    private final java.util.concurrent.ThreadPoolExecutor pythonWorker =
        new java.util.concurrent.ThreadPoolExecutor(1, 1, 30, java.util.concurrent.TimeUnit.SECONDS,
            new java.util.concurrent.ArrayBlockingQueue<>(4), r -> new Thread(r, "pylon-python"));

    void runPython(String app, String op, JSONObject args, JSONObject snapshot, JSONObject reply) throws JSONException {
        WebSocket origin = socket;
        try {
            pythonWorker.execute(() -> {
                JSONObject output;
                try {
                    output = PythonApps.invoke(this, app, op, args, snapshot);
                } catch (RuntimeException | LinkageError | JSONException e) {
                    output = null;
                }
                JSONObject result = output;
                main.post(() -> {
                    if (origin != socket || !registered) return;
                    try {
                        Registrar.finish(reply, result != null ? result : new JSONObject()
                            .put("ok", false).put("error", "Python backend failed"));
                        origin.sendText(reply.toString());
                    } catch (JSONException | IllegalStateException ignored) { }
                });
            });
        } catch (java.util.concurrent.RejectedExecutionException busy) {
            Registrar.finish(reply, new JSONObject().put("ok", false).put("error", "Python worker busy"));
        }
    }

    void runHomeApp(String app, String op, JSONObject args, JSONObject reply) throws JSONException {
        WebSocket origin = socket;
        try {
            pythonWorker.execute(() -> {
                JSONObject result = NodeService.invokeHomeApp(app, op, args);
                main.post(() -> {
                    if (origin != socket || !registered) return;
                    try {
                        Registrar.finish(reply, result != null ? result : new JSONObject()
                            .put("ok", false).put("error", "Embedded app failed"));
                        origin.sendText(reply.toString());
                    } catch (JSONException | IllegalStateException ignored) { }
                });
            });
        } catch (java.util.concurrent.RejectedExecutionException busy) {
            Registrar.finish(reply, new JSONObject().put("ok", false).put("error", "Python worker busy"));
        }
    }

    private void heartbeat() {
        if (!registered) return;
        try {
            socket.sendText(new JSONObject().put("type","heartbeat").put("endpoint",registrar == null ? ENDPOINT : registrar.endpoint).put("next_s",5).toString());
            main.postDelayed(beat,5000);
        } catch (JSONException e) { shutdown("Heartbeat error"); }
    }

    private void shutdown(String status) {
        registered = false;
        if (network != null) {
            getSystemService(android.net.ConnectivityManager.class).unregisterNetworkCallback(network);
            network = null;
        }
        if (deviceCredential != null) {
            unregisterReceiver(refresh);
            deviceCredential = null;
        }
        NativeApps.clear();
        main.removeCallbacksAndMessages(null);
        if (socket != null) socket.disconnect();
        socket = null;
        clearUpcoming();
        discard();
        this.status = status;
        if (focused) getSystemService(AudioManager.class).abandonAudioFocusRequest(focus);
        focused = false;
        if (session != null) session.release();
        session = null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override public void onDestroy() {
        if (session != null) shutdown("Disconnected");
        LocalLink.stop();
        documents.shutdownNow();
        pythonWorker.shutdownNow();
        super.onDestroy();
    }
}
