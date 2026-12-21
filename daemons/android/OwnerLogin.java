package org.pylon.bridge;

import android.content.Context;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

final class OwnerLogin {
    static final String SITE="https://ai-pylon.duckdns.org";
    private String cookie;
    private JSONObject post(String path,String body,boolean login) throws Exception {
        HttpsURLConnection conn=(HttpsURLConnection)new URL(SITE+path).openConnection();
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(25000);
            conn.setUseCaches(false);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Origin",SITE);
            conn.setRequestProperty("Content-Type",login?"application/x-www-form-urlencoded":"application/json");
            if(cookie!=null) conn.setRequestProperty("Cookie",cookie);
            try(OutputStream stream=conn.getOutputStream()){stream.write(body.getBytes(StandardCharsets.UTF_8));}
            int status=conn.getResponseCode();
            if(login) {
                String value=conn.getHeaderField("Set-Cookie");
                if(status!=303 || value==null || !value.startsWith("pylon_owner="))
                    throw new IOException("Sign-in failed. Check your owner ID and password.");
                cookie=value.split(";",2)[0];
                return null;
            }
            if(status!=200) throw new IOException("Registration refused ("+status+"). Check the device name and account.");
            StringBuilder data=new StringBuilder();
            try(Reader reader=new InputStreamReader(conn.getInputStream(),StandardCharsets.UTF_8)){
                int ch;
                while((ch=reader.read())!=-1) {
                    if(data.length()>65536) throw new IOException();
                    data.append((char)ch);
                }
            }
            JSONObject r=new JSONObject(data.toString());
            if(!r.optBoolean("ok")) throw new IOException("Registration refused.");
            return r;
        } finally {conn.disconnect();}
    }
    synchronized void connect(Context c,String user,String password,String device,JSONArray apps) throws Exception {
        post("/_pylon/login","admin_user="+URLEncoder.encode(user,"UTF-8")+"&password="+URLEncoder.encode(password,"UTF-8"),true);
        try {
            String endpoint="managed-android-owner-"+device;
            JSONObject spec=new JSONObject().put("name",device).put("transport","agent").put("address",endpoint).put("apps",apps);
            String route="/v1/apps/providers/pylon/host_add";
            JSONObject check=post(route,spec.toString(),false);
            File pending=new File(c.getFilesDir(),"registration-pending");
            JSONObject previous=check.optJSONObject("replaces");
            if(!check.optBoolean("dry_run") || (!check.isNull("replaces") &&
                (previous==null || !pending.exists() || !endpoint.equals(previous.optString("address")))))
                throw new IOException("That host name is already in use.");
            if(!pending.exists()) {
                byte[] random=new byte[32];
                new SecureRandom().nextBytes(random);
                String token="pylon-device-v1-"+Registrar.hex(random);
                JSONObject identity=new JSONObject().put("endpoint",endpoint).put("token",token);
                File tmp=File.createTempFile("pending",".tmp",c.getFilesDir());
                try {
                    Files.write(tmp.toPath(),identity.toString().getBytes(StandardCharsets.UTF_8));
                    Files.move(tmp.toPath(),pending.toPath());
                } finally {tmp.delete();}
            }
            JSONObject saved=new JSONObject(new String(Files.readAllBytes(pending.toPath()),StandardCharsets.UTF_8));
            if(!endpoint.equals(saved.getString("endpoint"))) throw new IOException("Retry with the original device name.");
            String digest=Registrar.hex(MessageDigest.getInstance("SHA-256").digest(saved.getString("token").getBytes(StandardCharsets.US_ASCII)));
            JSONObject body=new JSONObject().put("action","android_claim").put("name",device).put("digest",digest);
            JSONObject r;
            try { r=post("/_pylon/devices",body.toString(),false); }
            catch(IOException e) {
                if(e.getMessage()!=null && e.getMessage().contains("(400)")) pending.delete();
                throw e;
            }
            if(!endpoint.equals(r.getString("endpoint")) || !"owner".equals(r.getString("owner"))) throw new IOException();
            if(previous==null) {
                if(!post(route,spec.toString(),false).isNull("replaces")) throw new IOException("Host name conflict.");
                post(route,spec.put("confirm",true).toString(),false);
            }
            saved.put("apps",apps);
            File complete=File.createTempFile("enrolled",".tmp",c.getFilesDir());
            Files.write(complete.toPath(),saved.toString().getBytes(StandardCharsets.UTF_8));
            Files.move(complete.toPath(),new File(c.getFilesDir(),"registrar-token").toPath());
            pending.delete();
        } finally {cookie=null;}
    }
}
