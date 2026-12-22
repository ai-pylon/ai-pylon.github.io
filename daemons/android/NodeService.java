package org.pylon.bridge;

import android.app.*;
import android.content.*;
import android.net.*;
import android.os.*;
import android.util.Base64;
import com.chaquo.python.PyObject;
import com.chaquo.python.Python;
import okhttp3.tls.HeldCertificate;
import java.io.*;
import java.net.Inet4Address;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.*;
import java.util.concurrent.*;
import org.json.*;

public final class NodeService extends Service {
    static final String CHANNEL="phone_node";
    static final ExecutorService queue=Executors.newSingleThreadExecutor();
    static volatile NodeService live;
    static volatile String status="Server stopped";
    static volatile String address="",certificate="",fingerprint="";
    private static volatile boolean origin;
    private static volatile long startedAtMs = 0L;
    private static volatile long lastSuccessMs = 0L;
    private static volatile int listenerFailures = 0;
    private static final int MAX_LOGS = 32;
    private static final java.util.ArrayDeque<String> LOGS = new java.util.ArrayDeque<>();
    static final int HOME_API_VERSION = 1;
    static final String[] HOME_OPS = {"catalog", "summary", "status", "endpoints"};
    static String redact(String text) {
        if (text == null) return "";
        String cleaned = text
            .replaceAll("(?i)pylon-device-v1-[0-9a-f]{16,}", "[redacted-token]")
            .replaceAll("(?i)Bearer\\s+[A-Za-z0-9._~+/=-]+", "Bearer [redacted]")
            .replaceAll("(?i)Basic\\s+[A-Za-z0-9+/=]+", "Basic [redacted]")
            .replaceAll("[\\r\\n\\t]+", " ").trim();
        return cleaned.length() > 160 ? cleaned.substring(0, 160) : cleaned;
    }
    static void recordLog(String event) {
        String entry = System.currentTimeMillis() + " " + redact(event);
        synchronized (LOGS) {
            while (LOGS.size() >= MAX_LOGS) LOGS.removeFirst();
            LOGS.addLast(entry);
        }
    }
    static void noteSuccess() {
        lastSuccessMs = System.currentTimeMillis();
    }
    static JSONObject diagnostics(Context c) throws JSONException {
        long up = startedAtMs > 0L && live != null && runtime != null
            ? Math.max(0L, SystemClock.elapsedRealtime() - startedAtMs) : 0L;
        JSONArray logArray = new JSONArray();
        synchronized (LOGS) {
            for (String item : LOGS) logArray.put(item);
        }
        return new JSONObject()
            .put("ok", true)
            .put("build", BuildConfig.VERSION_CODE)
            .put("version", BuildConfig.VERSION_NAME)
            .put("service_uptime_ms", up)
            .put("last_success_ms", lastSuccessMs)
            .put("listener_failures", listenerFailures)
            .put("hosting", hostingStatus())
            .put("home", homeStatus(c))
            .put("logs", logArray);
    }
    static JSONObject hostingStatus() throws JSONException {
        String host = address;
        boolean running = live != null && runtime != null && !host.isEmpty();
        JSONObject result = new JSONObject().put("running", running);
        if (running) {
            result.put("owner", "https://" + host + ":8443/");
            result.put("website", "https://" + host + ":8444/");
            result.put("loopback_origin", origin);
        }
        return result;
    }
    static JSONObject homeStatus(Context c) throws JSONException {
        boolean available = hasHome(c);
        boolean running = live != null && runtime != null && !address.isEmpty();
        boolean ready = available && running;
        String reason = !available ? "missing_payload" : (!running ? "server_stopped" : "ready");
        return new JSONObject()
            .put("available", available)
            .put("ready", ready)
            .put("reason", reason)
            .put("build", BuildConfig.VERSION_CODE)
            .put("version", BuildConfig.VERSION_NAME)
            .put("api_version", HOME_API_VERSION)
            .put("ops", available ? new JSONArray(HOME_OPS) : new JSONArray());
    }
    static volatile PyObject runtime;
    static JSONObject loadedHomeApps() {
        PyObject rt = runtime;
        if (live == null || rt == null || address.isEmpty()) return new JSONObject();
        try {
            return new JSONObject(rt.callAttr("loaded_apps").toString());
        } catch (Exception | LinkageError ignored) {
            return new JSONObject();
        }
    }
    static JSONObject invokeHomeApp(String app, String op, JSONObject args) {
        NodeService node = live;
        PyObject rt = runtime;
        if (node == null || rt == null || address.isEmpty()) {
            try { return new JSONObject().put("ok", false).put("reason", "server_stopped").put("error", "Start Pylon Server on the phone first."); }
            catch (JSONException ignored) { return null; }
        }
        try {
            String raw = rt.callAttr("invoke_app", app, op, args == null ? "{}" : args.toString()).toString();
            if (node != live || runtime != rt || address.isEmpty()) {
                return new JSONObject().put("ok", false).put("reason", "server_stopped").put("error", "Pylon Server stopped during request.");
            }
            if (raw.length() > 524288) {
                return new JSONObject().put("ok", false).put("reason", "too_large").put("error", "App response exceeds 512 KiB limit.");
            }
            noteSuccess();
            return new JSONObject(raw);
        } catch (Exception | LinkageError e) {
            try { return new JSONObject().put("ok", false).put("error", "Embedded app invocation failed"); }
            catch (JSONException ignored) { return null; }
        }
    }
    static SharedPreferences prefs(Context c){return c.getSharedPreferences("node",0);}
    private volatile boolean closed;
    private String website;
    private ConnectivityManager.NetworkCallback monitor;
    private Network network;

    @Override public IBinder onBind(Intent i){return null;}
    static void start(Context c){c.startForegroundService(new Intent(c,NodeService.class));}
    static void stop(Context c) {
        prefs(c).edit().putBoolean("running",false).apply();
        c.stopService(new Intent(c,NodeService.class));
    }
    static String ip(Context c,Network net) {
        ConnectivityManager cm=c.getSystemService(ConnectivityManager.class);
        NetworkCapabilities caps=cm.getNetworkCapabilities(net);
        LinkProperties props=cm.getLinkProperties(net);
        if(caps==null || props==null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return null;
        for(LinkAddress item:props.getLinkAddresses()) {
            if(item.getAddress() instanceof Inet4Address && item.getAddress().isSiteLocalAddress())
                return item.getAddress().getHostAddress();
        }
        return null;
    }
    static String secret(Context c) { return credential(c,"secret"); }
    public String homePassword() {return credential(this,"home_password");}
    static synchronized String credential(Context c,String pref) {
        SharedPreferences p=prefs(c);
        String key=p.getString(pref,null);
        if(key==null) {
            byte[] data=new byte[32];new SecureRandom().nextBytes(data);
            key=Base64.encodeToString(data,Base64.NO_WRAP|Base64.NO_PADDING|Base64.URL_SAFE);
            p.edit().putString(pref,key).apply();
        }
        return key;
    }
    private void foreground(String detail) {
        NotificationManager nm=getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Pylon Server",NotificationManager.IMPORTANCE_LOW));
        PendingIntent open=PendingIntent.getActivity(this,64,new Intent(this,NodeActivity.class),PendingIntent.FLAG_IMMUTABLE);
        PendingIntent halt=PendingIntent.getService(this,65,new Intent(this,NodeService.class).setAction("stop"),PendingIntent.FLAG_IMMUTABLE);
        startForeground(65,new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Pylon Server").setContentText(detail).setContentIntent(open).setOngoing(true)
            .addAction(new Notification.Action.Builder(null,"Stop",halt).build()).build());
    }
    @Override public int onStartCommand(Intent intent,int flags,int id) {
        if(intent!=null && "stop".equals(intent.getAction())){stop(this);return START_NOT_STICKY;}
        if(live==this) return START_STICKY;
        live=this;
        status="Starting server...";
        foreground(status);
        SharedPreferences p=prefs(this);
        website=p.getString("website","");
        if(p.getBoolean("lan",false)) {
            ConnectivityManager cm=getSystemService(ConnectivityManager.class);
            monitor=new ConnectivityManager.NetworkCallback(){
                @Override public void onLinkPropertiesChanged(Network n,LinkProperties lp){queue.execute(()->rebind(n));}
                @Override public void onLost(Network n){queue.execute(()->{
                    if(!closed && n.equals(network)) rebind(null);
                });}
            };
            cm.registerDefaultNetworkCallback(monitor);
            queue.execute(()->rebind(cm.getActiveNetwork()));
        } else queue.execute(()->rebind(null));
        return START_STICKY;
    }
    private void reset(){
        PyObject r=runtime;
        runtime=null;
        if(r!=null) { try {r.callAttr("stop");}catch(Exception ignored){} r.close(); }
        address="";certificate="";fingerprint="";startedAtMs=0L;
    }
    private void rebind(Network n) {
        if(closed) return;
        boolean lan=prefs(this).getBoolean("lan",false);
        String host=lan?(n==null?null:ip(this,n)):"127.0.0.1";
        if(host!=null && host.equals(address) && runtime!=null && (!lan || n.equals(network))) return;
        network=n;
        reset();
        if(host==null) {show("Waiting for private Wi-Fi");return;}
        try {
            File root=new File(getNoBackupFilesDir(),"server");
            if(!root.isDirectory() && !root.mkdirs()) throw new IOException();
            File pem=new File(root,"node-"+host+".pem");
            HeldCertificate cert;
            if(pem.isFile() && prefs(this).getLong("expires-"+host,0)>System.currentTimeMillis()+86400000) {
                cert=HeldCertificate.decode(new String(Files.readAllBytes(pem.toPath()),StandardCharsets.US_ASCII));
            } else {
                cert=new HeldCertificate.Builder().commonName("Pylon Server").addSubjectAlternativeName(host)
                    .duration(365,TimeUnit.DAYS).ecdsa256().build();
                Files.write(pem.toPath(),(cert.certificatePem()+cert.privateKeyPkcs8Pem()).getBytes(StandardCharsets.US_ASCII));
                prefs(this).edit().putLong("expires-"+host,cert.certificate().getNotAfter().getTime()).apply();
            }
            String pin=Registrar.hex(MessageDigest.getInstance("SHA-256").digest(cert.certificate().getEncoded()));
            PythonApps.initialize(this);
            boolean site=true;
            boolean tunnel=site && prefs(this).getBoolean("tunnel",false);
            PyObject r=Python.getInstance().getModule("phone_node").callAttr("Runtime",root.getAbsolutePath(),this,
                host,secret(this),pem.getAbsolutePath(),site,tunnel);
            runtime=r;
            certificate=Base64.encodeToString(cert.certificate().getEncoded(),Base64.NO_WRAP);
            fingerprint=pin; origin=tunnel; address=host; startedAtMs=SystemClock.elapsedRealtime();
            recordLog("Listeners started (host=" + (lan ? "lan" : "loopback") + ", home=" + hasHome(this) + ", tunnel=" + tunnel + ")");
            prefs(this).edit().putBoolean("running",true).apply();
            show("Owner API   https://"+host+":8443"+
                    (hasHome(this)?"\nHome   https://"+host+":8443/apps/platform/home/":"")+(site?"\nWebsite   https://"+host+":8444/":"")+
                    (tunnel?"\nTunnel origin   http://127.0.0.1:8080/":""));
        } catch(Exception | LinkageError e) {
            reset();
            listenerFailures++;
            recordLog("Listener startup failed: " + e.getClass().getSimpleName());
            android.util.Log.e("PylonNode","Start failed: "+e.getClass().getSimpleName());
            show("Server startup failed. Check ports and restart.");
        }
    }
    private void show(String message) {
        if(!closed) {status=message;foreground(message);}
    }
    static boolean hasHome(Context context) {
        try(InputStream ignored=context.getAssets().open("embedded-home.zip")) {return true;}
        catch(IOException missing) {return false;}
    }
    public String homePack() throws IOException {
        try(InputStream input=getAssets().open("embedded-home.zip");
                ByteArrayOutputStream output=new ByteArrayOutputStream()) {
            byte[] block=new byte[16384];
            int n;
            while((n=input.read(block))!=-1) output.write(block,0,n);
            return Base64.encodeToString(output.toByteArray(),Base64.NO_WRAP);
        } catch(FileNotFoundException missing) {return null;}
    }
    public String page(String path){
        if(closed) return null;
        if(website.isEmpty()) {
            if(!path.equals("index.html")) return null;
            try(InputStream input=getAssets().open("welcome.html")) {
                return Base64.encodeToString(NativeApps.readSelection(input),Base64.NO_WRAP);
            }catch(IOException e){return null;}
        }
        try {
            ContentResolver cr=getContentResolver();
            DocumentVfs.Entry e=DocumentVfs.get(cr,DocumentVfs.root(Uri.parse(website)));
            for(String part:path.split("/",-1)) {
                if(!DocumentVfs.safe(part) || part.startsWith(".")) return null;
                e=DocumentVfs.children(cr,e).get(part);
                if(e==null) return null;
            }
            if(e.dir || e.size<0 || e.size>4194304) return null;
            byte[] bytes=new byte[(int)e.size];
            try(DataInputStream input=new DataInputStream(cr.openInputStream(e.uri))){input.readFully(bytes);}
            return Base64.encodeToString(bytes,Base64.NO_WRAP);
        } catch(Exception e){return null;}
    }
    public String invoke(String path,String body){
        try {
            JSONObject args=new JSONObject(body);
            if(path.equals("providers/pylon/whoami")) return new JSONObject().put("ok",true)
                .put("platform","android").put("build","android-server-16").put("apps",4).put("apps_loaded",4).toString();
            if(path.equals("android/device/status")) return NativeApps.invoke(this,"android/device","status",args).toString();
            if(path.equals("android/device/storage") || path.equals("android/packages/call") || path.equals("android/packages/list")){
                int split=path.lastIndexOf('/');
                return PythonApps.invoke(this,path.substring(0,split),path.substring(split+1),args,
                    NativeApps.invoke(this,"android/device","status",new JSONObject())).toString();
            }
            if(path.startsWith("file/vfs/") && prefs(this).getBoolean("vfs",false)) {
                String op=path.substring(9);
                if(!op.equals("mkdir") && !op.equals("write")) return DocumentVfs.invoke(this,op,args).toString();
            }
        } catch(Exception ignored){}
        return DocumentVfs.error("Operation unavailable").toString();
    }
    @Override public void onDestroy(){
        closed=true;
        if(monitor!=null) getSystemService(ConnectivityManager.class).unregisterNetworkCallback(monitor);
        live=null;status="Server stopped";
        queue.execute(this::reset);
        super.onDestroy();
    }
}
