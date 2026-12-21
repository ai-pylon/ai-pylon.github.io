package org.pylon.bridge;

import android.app.Instrumentation;
import android.net.Uri;
import android.os.Bundle;
import androidx.media3.common.*;
import androidx.media3.datasource.DataSpec;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import java.io.*;
import java.net.*;
import java.util.Arrays;
import java.util.concurrent.*;
import org.json.JSONObject;

/** Test APK only. Mimic Drive responses while using the real extractor and Android decoder. */
public class DriveTest extends Instrumentation {
    private byte[] wave;
    private JSONObject descriptor;
    private volatile int ranges, checks;
    private volatile String fault = "";
    private ExoPlayer player;

    private boolean testCapacity, testVfs, testNode;
    @Override public void onCreate(Bundle options) {
        super.onCreate(options);
        testNode = options!=null && "true".equals(options.getString("node"));
        testVfs = options != null && "true".equals(options.getString("vfs"));
        testCapacity = options != null && "true".equals(options.getString("capacity"));
        start();
    }

    private DriveSource source() {
        return new DriveSource(getTargetContext(), descriptor) {
            @Override String authorize() { return "fixture"; }
            @Override HttpURLConnection connect(String suffix, String token) throws IOException {
                boolean media = suffix.equals("alt=media");
                return new HttpURLConnection(new URL("https://example.invalid")) {
                    int a,b;
                    public void connect() {}
                    public void disconnect() {}
                    public boolean usingProxy() { return false; }
                    public int getResponseCode() {
                        if (!media) return 200;
                        String[] span = getRequestProperty("Range").substring(6).split("-");
                        a = Integer.parseInt(span[0]);
                        b = Integer.parseInt(span[1]);
                        return fault.equals("status") ? 200 : 206;
                    }
                    public String getHeaderField(String key) {
                        return fault.equals("span") ? "bad" : "bytes " + a + "-" + b + "/" + wave.length;
                    }
                    public InputStream getInputStream() throws IOException {
                        if (media) {
                            ranges++;
                            return new ByteArrayInputStream(wave, a, b-a+(fault.equals("short") ? 0 : 1));
                        }
                        checks++;
                        try {
                            JSONObject meta = new JSONObject(descriptor.toString())
                                    .put("id","fixture").put("md5Checksum",descriptor.get("md5"))
                                    .put("trashed",false).put("capabilities",new JSONObject().put("canDownload",!fault.equals("denied")));
                            if (fault.equals("changed") && checks == 2) meta.put("version","2");
                            return new ByteArrayInputStream(meta.toString().getBytes("UTF-8"));
                        } catch (Exception e) { throw new IOException(e); }
                    }
                };
            }
        };
    }

    private String nodeRequest(LocalNode local,int port,String path,String token,JSONObject body,int expected)throws Exception{
        javax.net.ssl.HttpsURLConnection con=(javax.net.ssl.HttpsURLConnection)new URL("https://"+local.host+":"+port+path).openConnection();
        con.setSSLSocketFactory(local.tls.getSocketFactory());
        con.setConnectTimeout(5000);con.setReadTimeout(10000);
        if(token!=null) con.setRequestProperty("Authorization","Bearer "+token);
        try{
            if(body!=null){
                con.setDoOutput(true);con.setRequestProperty("Content-Type","application/json");
                try(OutputStream out=con.getOutputStream()){out.write(body.toString().getBytes("UTF-8"));}
            }
            if(con.getResponseCode()!=expected) throw new AssertionError(path+" status "+con.getResponseCode());
            if(expected!=200) return "";
            try(InputStream in=con.getInputStream()){return new String(NativeApps.readSelection(in),"UTF-8");}
        } finally {con.disconnect();}
    }
    private void checkNode(android.content.Context c,Bundle report)throws Exception{
        String name="test-"+System.currentTimeMillis();
        NodeService.start(c);
        com.neovisionaries.ws.client.WebSocket ws=null;
        try{
            for(int i=0;i<100 && NodeService.address.isEmpty();i++) Thread.sleep(100);
            if(NodeService.address.isEmpty()) throw new AssertionError(NodeService.status);
            JSONObject devStatus=NativeApps.invoke(c,"android/device","status",new JSONObject());
            JSONObject hosting=devStatus.getJSONObject("hosting");
            if(!hosting.getBoolean("running") || !hosting.getString("website").equals("https://"+NodeService.address+":8444/"))
                throw new AssertionError("Invalid HTTPS listener status");
            boolean home=NodeService.runtime.get("node").get("home")!=null;
            JSONObject homeInfo=devStatus.getJSONObject("home");
            if(homeInfo.getBoolean("available")!=home || homeInfo.getBoolean("ready")!=home
                || homeInfo.getInt("api_version")!=1 || homeInfo.getInt("build")!=BuildConfig.VERSION_CODE
                || !(home?"ready":"missing_payload").equals(homeInfo.getString("reason"))
                || homeInfo.getJSONArray("ops").length()!=(home?4:0))
                throw new AssertionError("Invalid home status: "+homeInfo);
            if(PhoneServices.homeCall(c,new JSONObject().put("op","project_list")).optBoolean("ok")
                || PhoneServices.homeCall(c,new JSONObject().put("op","catalog").put("url","http://x")).optBoolean("ok"))
                throw new AssertionError("Disallowed home_call accepted");
            NodeService.recordLog("Test Bearer secret123 token pylon-device-v1-0123456789abcdef0123456789abcdef");
            JSONObject diag=PhoneServices.invoke(c,"diagnostics",new JSONObject());
            if(!diag.optBoolean("ok") || diag.getInt("build")!=BuildConfig.VERSION_CODE
                || diag.getLong("last_success_ms")<=0
                || diag.getJSONArray("logs").toString().contains("secret123")
                || diag.getJSONArray("logs").toString().contains("0123456789abcdef"))
                throw new AssertionError("Diagnostics redaction/contract failed: "+diag);
            LocalNode local=new LocalNode(new JSONObject().put("node",NodeService.address).put("certificate",NodeService.certificate));
            String content=nodeRequest(local,8444,"/",null,null,200);
            JSONObject page=PhoneServices.websiteRead(new JSONObject());
            if(!content.equals(new String(android.util.Base64.decode(page.getString("data"),0),"UTF-8")))
                throw new AssertionError("Relayed page differs from website");
            for(String bad:new String[]{"../a","%2e%2e/a","https://localhost","/absolute",".hidden","a\\b"})
                if(PhoneServices.websiteRead(new JSONObject().put("path",bad)).optBoolean("ok"))
                    throw new AssertionError("Unsafe website path");
            if(!content.trim().equals("PYLON_NODE_OK") && !content.contains("Built-in welcome page")) throw new AssertionError("Site mismatch");
            nodeRequest(local,8444,"/%2e%2e/large.bin",null,null,404);
            String api="/v1/apps/providers/pylon/";
            nodeRequest(local,8444,api+"whoami",null,new JSONObject(),405);
            nodeRequest(local,8443,api+"whoami",null,new JSONObject(),401);
            String owner=NodeService.secret(c);
            nodeRequest(local,8443,api+"whoami",owner,new JSONObject(),200);
            String summary="/v1/apps/platform/home/summary";
            if(home){
                nodeRequest(local,8443,"/apps/platform/home/",null,null,401);
                nodeRequest(local,8444,"/apps/platform/home/",null,null,404);
                nodeRequest(local,8443,summary,null,new JSONObject(),401);
                nodeRequest(local,8443,"/v1/apps/platform/home/project_list",owner,new JSONObject(),404);
                JSONObject info=new JSONObject(nodeRequest(local,8443,summary,owner,new JSONObject(),200));
                if(info.getInt("apps")!=2 || info.getInt("ops")!=2 || info.getInt("pages")!=2)
                    throw new AssertionError("Home catalog mismatch");
                JSONObject status=new JSONObject(nodeRequest(local,8443,"/v1/apps/android/device/status",owner,null,200));
                if(!status.optBoolean("ok") || !status.has("python") || status.getLong("total_bytes")<=0)
                    throw new AssertionError("Android status unavailable");
            }
            String pin=new JSONObject(NodeService.runtime.callAttr("admin","invite","").toString()).getString("code");
            byte[] entropy=new byte[32];new java.security.SecureRandom().nextBytes(entropy);
            String token="pylon-device-v1-"+Registrar.hex(entropy);
            String key=Registrar.hex(java.security.MessageDigest.getInstance("SHA-256").digest(token.getBytes("UTF-8")));
            JSONObject data=new JSONObject().put("platform","android").put("name",name).put("code",pin).put("digest",key);
            String path="/_pylon/devices/claim";
            JSONObject row=new JSONObject(nodeRequest(local,8443,path,null,data,200));
            nodeRequest(local,8443,path,null,data,403);
            Registrar r=new Registrar(token,row.getString("endpoint"),null);
            r.local=local;
            CountDownLatch ready=new CountDownLatch(1);
            ws=r.socket().addHeader("Authorization","Bearer "+token)
                .addListener(new com.neovisionaries.ws.client.WebSocketAdapter(){
                    @Override public void onTextMessage(com.neovisionaries.ws.client.WebSocket socket,String text)throws Exception{
                        JSONObject msg=new JSONObject(text);
                        if(msg.getString("type").equals("registered")){ready.countDown();return;}
                        JSONObject reply=new JSONObject().put("type","result").put("id",msg.get("id"));
                        JSONObject body=msg.optJSONObject("args");
                        if(body!=null && "android/device".equals(body.optString("app")) && "home_call".equals(body.optString("op"))) {
                            Registrar.finish(reply,PhoneServices.homeCall(c,body.optJSONObject("args")));
                        } else {
                            r.invoke(null,msg,reply);
                        }
                        socket.sendText(reply.toString());
                    }
                }).connect();
            ws.sendText(r.registration("").toString());
            if(!ready.await(6,TimeUnit.SECONDS))throw new AssertionError("Registration timed out");
            JSONObject call=new JSONObject().put("app","providers/pylon").put("op","whoami").put("host",name);
            JSONObject answer=new JSONObject(nodeRequest(local,8443,api+"call",owner,call,200));
            if(!answer.optBoolean("ok") || !"android".equals(answer.optString("platform"))) throw new AssertionError("Relay failed");
            if(home) {
                JSONObject info=new JSONObject(nodeRequest(local,8443,summary,owner,new JSONObject(),200));
                if(info.getJSONArray("endpoints").length()!=1 || info.getInt("capabilities_online")!=1)
                    throw new AssertionError("Home registry mismatch");
                JSONObject homeCat=new JSONObject(nodeRequest(local,8443,api+"call",owner,
                    new JSONObject().put("app","android/device").put("op","home_call").put("host",name)
                        .put("args",new JSONObject().put("op","catalog")),200));
                if(!homeCat.optBoolean("ok") || homeCat.getJSONObject("data").getJSONArray("apps").length()<6)
                    throw new AssertionError("Relayed home catalog mismatch: "+homeCat);
                JSONObject homeSum=new JSONObject(nodeRequest(local,8443,api+"call",owner,
                    new JSONObject().put("app","android/device").put("op","home_call").put("host",name)
                        .put("args",new JSONObject().put("op","summary")),200));
                if(!homeSum.optBoolean("ok") || homeSum.getJSONObject("data").getInt("apps")!=2
                    || homeSum.getJSONObject("data").getJSONArray("endpoints").length()!=1)
                    throw new AssertionError("Relayed home summary mismatch: "+homeSum);
                JSONObject homeBad=new JSONObject(nodeRequest(local,8443,api+"call",owner,
                    new JSONObject().put("app","android/device").put("op","home_call").put("host",name)
                        .put("args",new JSONObject().put("op","project_list")),200));
                if(homeBad.optBoolean("ok")) throw new AssertionError("Relayed disallowed home_call accepted");
                report.putString("embedded_home","PASS");
            }
            NodeService.runtime.callAttr("admin","revoke",name);
            if(!new JSONObject(nodeRequest(local,8443,api+"call",owner,call,200)).optBoolean("offline"))
                throw new AssertionError("Still connected");
            if(home && !new JSONObject(nodeRequest(local,8443,api+"call",owner,
                new JSONObject().put("app","android/device").put("op","home_call").put("host",name)
                    .put("args",new JSONObject().put("op","catalog")),200)).optBoolean("offline"))
                throw new AssertionError("Revoked home_call still connected");
            report.putString("node","PASS");
        } finally {
            if(ws!=null)ws.disconnect();
            if(NodeService.runtime!=null) NodeService.runtime.callAttr("admin","revoke",name);
            NodeService.stop(c);
        }
    }
    @Override public void onStart() {
        Bundle report = new Bundle();
        int outcome = -1;
        try {
            android.content.Context c = getTargetContext();
            if(testNode){checkNode(c,report);return;}
            JSONObject blank = new JSONObject();
            JSONObject state = NativeApps.invoke(c,"android/device","status",blank);
            if (!state.getBoolean("ok") || state.getLong("total_bytes") < 1 ||
                NativeApps.invoke(c,"android/device","shell",blank) != null ||
                NativeApps.invoke(c,"android/device","vibrate",blank).getBoolean("ok"))
                throw new AssertionError("Device contract");
            NativeApps.share(new byte[33000]);
            String id = NativeApps.invoke(c,"android/files","list",blank).getJSONArray("files").getJSONObject(0).getString("id");
            JSONObject request = new JSONObject().put("id",id);
            if (NativeApps.invoke(c,"android/files","read",request).getInt("next") != 32768 ||
                !NativeApps.invoke(c,"android/files","read",request.put("offset",32768)).getBoolean("eof"))
                throw new AssertionError("Shared file ranges");
            NativeApps.clear();
            if (NativeApps.invoke(c,"android/files","read",request).getBoolean("ok"))
                throw new AssertionError("Revocation");
            report.putString("device_and_files","PASS");
            if (testVfs) {
                String base="vfs:///PylonTest/";
                JSONObject range=new JSONObject().put("url",base+"large.bin").put("offset",2147483648L);
                JSONObject tail=DocumentVfs.invoke(c,"read_bytes",range);
                if (!tail.optBoolean("eof") || tail.optInt("bytes")!=8 || !"AAAAAAAAAAA=".equals(tail.optString("b64")))
                    throw new AssertionError("Large file range "+tail);
                JSONObject file=new JSONObject().put("url",base+"check-"+System.currentTimeMillis()+".txt").put("content","hello");
                if(DocumentVfs.invoke(c,"write",file).optBoolean("ok") ||
                   !DocumentVfs.invoke(c,"write",file.put("confirm",true)).optBoolean("ok") ||
                   DocumentVfs.invoke(c,"write",file).optBoolean("ok") ||
                   !"hello".equals(DocumentVfs.invoke(c,"read",file).optString("content")) ||
                   DocumentVfs.invoke(c,"stat",file.put("url",base+"../Music")).optBoolean("ok"))
                    throw new AssertionError("Folder access");
                report.putString("vfs","PASS");
            }
            if (testVfs) {
                JSONObject yes=new JSONObject().put("confirm",true);
                if(PhoneServices.invoke(c,"request",new JSONObject().put("kind","location")).optBoolean("ok")
                    || PhoneServices.invoke(c,"link",yes).optBoolean("ok")
                    || PhoneServices.invoke(c,"server",blank).optBoolean("ok"))
                    throw new AssertionError("Consent checks");
                JSONObject write=new JSONObject().put("confirm",true).put("action","put").put("key","test").put("value","fixture");
                JSONObject db=PhoneServices.invoke(c,"storage",write);
                if(!db.optBoolean("ok") || !"fixture".equals(PhoneServices.invoke(c,"storage",write.put("action","get")).optString("value")))
                    throw new AssertionError("SQLite "+db);
                JSONObject task=new JSONObject().put("confirm",true).put("type","status").put("action","schedule");
                if(!PhoneServices.invoke(c,"tasks",task).optBoolean("scheduled") ||
                    PhoneServices.invoke(c,"tasks",task.put("action","cancel")).optBoolean("scheduled"))
                    throw new AssertionError("JobScheduler");
                JSONObject server=PhoneServices.invoke(c,"server",yes.put("action","start"));
                if(!server.optBoolean("ok")) throw new AssertionError("HTTP server "+server);
                try {
                    for(boolean auth:new boolean[]{false,true}) {
                        HttpURLConnection con=(HttpURLConnection)new URL(server.getString("url")).openConnection();
                        con.setReadTimeout(6000);
                        con.setDoOutput(true);
                        if(auth) con.setRequestProperty("Authorization","Bearer "+server.getString("token"));
                        try(OutputStream body=con.getOutputStream()){body.write("{}".getBytes("UTF-8"));}
                        if(con.getResponseCode()!=(auth?200:403)) throw new AssertionError("HTTP access");
                        con.disconnect();
                    }
                } finally { PhoneServices.invoke(c,"server",yes.put("action","stop")); }
                String root="vfs:///PylonTest/fixture-"+System.currentTimeMillis();
                for(String suffix:new String[]{"-src","-dst"})
                    if(!DocumentVfs.invoke(c,"mkdir",yes.put("url",root+suffix)).optBoolean("ok"))
                        throw new AssertionError("Fixture folder");
                if(!DocumentVfs.invoke(c,"write",yes.put("url",root+"-src/test.txt").put("content","copy")).optBoolean("ok"))
                    throw new AssertionError("Fixture file");
                JSONObject copy=yes.put("source",root+"-src").put("destination",root+"-dst");
                if(PhoneServices.invoke(c,"backup",copy).optInt("copied")!=1 ||
                    PhoneServices.invoke(c,"backup",copy).optInt("copied")!=0 ||
                    !"copy".equals(DocumentVfs.invoke(c,"read",yes.put("url",root+"-dst/test.txt")).optString("content")))
                    throw new AssertionError("Backup");
                LocalLink.enabledUntil=android.os.SystemClock.elapsedRealtime()+30000;
                try {
                    JSONObject link=PhoneServices.invoke(c,"link",new JSONObject().put("confirm",true).put("url",root+"-dst/test.txt"));
                    if(!link.optBoolean("ok")) throw new AssertionError("Wi-Fi link "+link);
                    URL target=new URL(link.getString("url"));
                    try(Socket socket=new Socket(target.getHost(),target.getPort())){
                        socket.setSoTimeout(5000);
                        socket.getOutputStream().write(("GET "+target.getPath()+" HTTP/1.1\r\nHost: test\r\n\r\n").getBytes("US-ASCII"));
                        String data=new String(NativeApps.readSelection(socket.getInputStream()),"UTF-8");
                        if(!data.endsWith("\r\n\r\ncopy")) throw new AssertionError("Download mismatch");
                    }
                    report.putString("wifi_link","PASS");
                } finally {LocalLink.stop();}
                report.putString("services","PASS");
            }
            JSONObject python = PythonApps.invoke(c, "android/device", "status",
                    new JSONObject().put("low_storage_pct", 100), state);
            if (!python.getBoolean("ok") || !python.getJSONArray("warnings").toString().contains("low_storage")
                    || PythonApps.invoke(c, "android/device", "eval", blank, state).getBoolean("ok"))
                throw new AssertionError("Python dispatch");
            report.putString("python", python.getJSONObject("runtime").toString());
            if (PythonApps.invoke(c, "android/packages", "stage", blank, state).getBoolean("ok"))
                throw new AssertionError("Unsigned package accepted");
            if (testCapacity) {
                JSONObject packageRequest = new JSONObject().put("package","tools/capacity").put("operation","estimate");
                JSONObject answer = PythonApps.invoke(c, "android/packages", "call", packageRequest, state);
                if (!answer.getBoolean("ok") || answer.getLong("count") < 0)
                    throw new AssertionError("Package invocation failed");
                report.putInt("package_version", answer.getJSONObject("package").getInt("version"));
            }
            try (InputStream in = getTargetContext().getResources().openRawResource(R.raw.demo)) {
                wave = new byte[in.available()];
                new DataInputStream(in).readFully(wave);
            }
            descriptor = new JSONObject().put("file_id","fixture").put("size",wave.length)
                    .put("version","1").put("md5","0123456789abcdef0123456789abcdef");
            Uri uri = Uri.parse("drive://track");
            for (String failure : Arrays.asList("status","span","short","denied","changed")) {
                fault = failure;
                checks = ranges = 0;
                DriveSource ds = source();
                ds.open(new DataSpec(uri));
                try {
                    ds.read(new byte[4],0,4);
                    throw new AssertionError(failure);
                } catch (IOException expected) {
                    if (failure.equals("changed") && checks != 2) throw new AssertionError("post-read check");
                } finally { ds.close(); }
            }
            fault = "";
            checks = ranges = 0;
            CountDownLatch playing = new CountDownLatch(1);
            runOnMainSync(() -> {
                player = new ExoPlayer.Builder(getTargetContext()).build();
                player.setVolume(0);
                player.addListener(new Player.Listener() {
                    @Override public void onIsPlayingChanged(boolean value) {
                        if (value) playing.countDown();
                    }
                });
                player.setMediaSource(new ProgressiveMediaSource.Factory(this::source)
                        .createMediaSource(MediaItem.fromUri(uri)));
                player.prepare();
                player.play();
            });
            if (!playing.await(15,TimeUnit.SECONDS)) throw new AssertionError("Playback timeout");
            Thread.sleep(2000);
            runOnMainSync(() -> {
                report.putLong("position_ms",player.getCurrentPosition());
                report.putLong("buffered_ms",player.getBufferedPosition());
            });
            if (report.getLong("position_ms") < 500 || ranges < 2 || checks != 2*ranges)
                throw new AssertionError("Playback or validation failed");
            report.putInt("ranges",ranges);
            report.putString("result","PASS");
        } catch (Throwable e) {
            outcome = 0;
            report.putString("failure", e.toString());
        } finally {
            runOnMainSync(() -> { if (player != null) player.release(); });
            finish(outcome,report);
        }
    }
}
