package org.pylon.bridge;

import com.neovisionaries.ws.client.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.json.*;

final class Registrar {
    final String endpoint;
    LocalNode local;
    private static final String CAP = "cap:pylon.app";
    private final Mac mac;

    private final java.util.Set<String> enabled=new java.util.LinkedHashSet<>();
    Registrar(String token,String endpoint,JSONArray apps) throws Exception {
        enabled.add("providers/pylon");
        if(apps==null) enabled.addAll(java.util.Arrays.asList("personal/library/music","android/device","android/files","android/packages","file/vfs"));
        else for(int i=0;i<apps.length();i++) enabled.add(apps.getString(i));
        if(!endpoint.matches("managed-android-[a-z0-9][a-z0-9-]{0,47}")) throw new IllegalArgumentException();
        this.endpoint=endpoint;
        if (!token.matches("pylon-device-v1-[a-f0-9]{64}")) throw new IllegalArgumentException();
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
        mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(hex(digest).getBytes(StandardCharsets.US_ASCII), "HmacSHA256"));
    }

    static String hex(byte[] bytes) {
        StringBuilder text = new StringBuilder();
        for (byte b : bytes) text.append(String.format(java.util.Locale.ROOT, "%02x", b & 255));
        return text.toString();
    }

    WebSocket socket() throws IOException {
        if(local!=null) return new WebSocketFactory().setConnectionTimeout(10000).setSSLContext(local.tls)
            .createSocket("wss://"+local.host+":8443/agent");
        return new WebSocketFactory().setConnectionTimeout(10000)
                .createSocket("wss://ai-pylon.duckdns.org/agent");
    }

    JSONObject registration(String push) throws JSONException {
        JSONObject cap = new JSONObject().put("name", CAP).put("variant", "android").put("attrs", new JSONObject());
        java.util.LinkedHashSet<String> allApps = new java.util.LinkedHashSet<>(enabled);
        JSONObject loaded = NodeService.loadedHomeApps();
        for (java.util.Iterator<String> it = loaded.keys(); it.hasNext(); ) {
            allApps.add(it.next());
        }
        return new JSONObject().put("type", "register").put("endpoint", endpoint).put("platform", "android")
                .put("capabilities", new JSONArray().put(cap))
                .put("meta", new JSONObject().put("fcm", local==null?push:"").put("pylon_apps", new JSONArray(allApps)));
    }

    private boolean trusted(JSONObject msg) {
        JSONObject ctx = msg.optJSONObject("ctx");
        String user = ctx == null ? "" : ctx.optString("user", "");
        String role = ctx == null ? "" : ctx.optString("role", "");
        if (!role.isEmpty() && !"admin".equals(role)) return false;
        String data = msg.optString("id") + ":" + user + ":" + role;
        byte[] expected = hex(mac.doFinal(data.getBytes(StandardCharsets.UTF_8))).getBytes(StandardCharsets.US_ASCII);
        return MessageDigest.isEqual(expected, msg.optString("attest").getBytes(StandardCharsets.US_ASCII));
    }

    void invoke(PlaybackService service, JSONObject msg, JSONObject reply) throws JSONException {
        JSONObject body = msg.optJSONObject("args");
        JSONObject result = null;
        if (body != null && trusted(msg) && CAP.equals(msg.optString("cap")) && "call".equals(msg.optString("method"))) {
            String app = body.optString("app"), op = body.optString("op");
            if(local!=null && !(("providers/pylon".equals(app) && "whoami".equals(op)) ||
                ("android/device".equals(app) && ("status".equals(op) || "home_call".equals(op))) ||
                ("file/vfs".equals(app) && java.util.Arrays.asList("locations","stat","list","read","read_bytes").contains(op)))) {
                finish(reply,null);return;
            }
            JSONObject loadedHome = NodeService.loadedHomeApps();
            boolean isLoadedHome = loadedHome.has(app);
            if(!enabled.contains(app) && !isLoadedHome) {finish(reply,null);return;}
            if ("providers/pylon".equals(app) && "whoami".equals(op)) {
                JSONObject operations=NativeApps.describe();
                for(String key:java.util.Arrays.asList("personal/library/music","android/device","android/files","android/packages","file/vfs"))
                    if(!enabled.contains(key)) operations.remove(key);
                for (java.util.Iterator<String> it = loadedHome.keys(); it.hasNext(); ) {
                    String k = it.next();
                    if (!operations.has(k)) operations.put(k, loadedHome.optJSONArray(k));
                }
                result = new JSONObject().put("ok", true).put("platform", "android").put("build", "android-bridge-" + BuildConfig.VERSION_CODE)
                        .put("apps",operations.length()).put("apps_loaded",operations.length()).put("operations",operations).put("memory", new JSONObject());
            } else if ("file/vfs".equals(app) && DocumentVfs.allowed(op)) {
                JSONObject args = body.optJSONObject("args");
                service.runDocuments(op, args == null ? new JSONObject() : args, reply);
                return;
            } else if (app.startsWith("android/")) {
                JSONObject args = body.optJSONObject("args");
                if (args == null) args = new JSONObject();
                if ("android/device".equals(app) && PhoneServices.OPS.contains(op)) {
                    if((("backup".equals(op) || "link".equals(op) || ("tasks".equals(op) && "schedule".equals(args.optString("action")) && "backup".equals(args.optString("type","backup")))) && !enabled.contains("file/vfs"))
                        || ("server".equals(op) && !enabled.contains("android/packages"))
                        || ("request".equals(op) && java.util.Arrays.asList("audio","photo").contains(args.optString("kind")) && !enabled.contains("android/files"))) {
                        finish(reply,null);return;
                    }
                    service.runDocuments("device/"+op,args,reply);
                    return;
                }
                if ("android/packages".equals(app) && ("list".equals(op) || "call".equals(op) || "stage".equals(op))) {
                    JSONObject state = NativeApps.invoke(service, "android/device", "status", new JSONObject());
                    service.runPython(app, op, args, state, reply);
                    return;
                }
                result = NativeApps.invoke(service, app, op, args);
                if ("android/device".equals(app) && "status".equals(op) && result != null && result.optBoolean("ok")) {
                    service.runPython(app, op, args, result, reply);
                    return;
                }
            } else if ("personal/library/music".equals(app) &&
                    ("play".equals(op) || "pause".equals(op) || "status".equals(op) || "load".equals(op) || "range".equals(op))) {
                JSONObject args = body.optJSONObject("args");
                result = service.media(op, args == null ? new JSONObject() : args);
            } else if (isLoadedHome) {
                JSONObject args = body.optJSONObject("args");
                service.runHomeApp(app, op, args == null ? new JSONObject() : args, reply);
                return;
            }
        }
        finish(reply, result);
    }

    static void finish(JSONObject reply, JSONObject result) throws JSONException {
        if (result == null) {
            reply.put("ok", false).put("error", "Unsupported Android command").put("error_category", "forbidden");
        } else {
            reply.put("ok", true).put("result", new JSONObject().put("ok", true).put("status", 200).put("reply", result));
        }
    }
}
