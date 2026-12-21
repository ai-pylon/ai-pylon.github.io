package org.pylon.bridge;

import android.app.Activity;
import android.content.*;
import android.graphics.Color;
import android.os.Bundle;
import android.widget.*;
import com.google.zxing.integration.android.*;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.*;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

public final class PairActivity extends Activity {
    private EditText name,code,username,password;
    private Button signIn;
    private final java.util.List<CheckBox> permissions=new java.util.ArrayList<>();
    private TextView state;
    private Button submit;
    static boolean needed(Context c) {
        for(String f:new String[]{"registrar-token","lab-token","wifi.json"})
            if(new File(c.getFilesDir(),f).isFile()) return false;
        return true;
    }
    private TextView label(LinearLayout parent,String value,int size) {
        TextView t=new TextView(this);
        t.setText(value);
        t.setTextSize(size);
        t.setTextColor(Color.WHITE);
        t.setPadding(0,24,0,24);
        parent.addView(t);
        return t;
    }
    private EditText field(LinearLayout parent,String hint) {
        EditText e=new EditText(this);
        e.setSingleLine();
        e.setTextColor(Color.WHITE);
        e.setHintTextColor(0xffa1b5c8);
        e.setHint(hint);
        e.setSaveEnabled(false);
        e.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        parent.addView(e);
        return e;
    }
    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        ScrollView view=new ScrollView(this);
        view.setBackgroundColor(0xff0b131e);
        view.setFitsSystemWindows(true);
        LinearLayout box=new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        int margin=(int)(24*getResources().getDisplayMetrics().density);
        box.setPadding(margin,margin,margin,margin);
        view.addView(box);
        label(box,"Pair with Pylon",27);
        Button server=new Button(this);
        server.setText("Run Pylon Server on this phone");
        server.setOnClickListener(v->startActivity(new Intent(this,NodeActivity.class)));
        box.addView(server);
        label(box,"ai-pylon.duckdns.org",16).setTextColor(0xff69ead0);
        label(box,"Sign in with your Pylon owner account. Pairing allows remote playback, device status, notifications, app launch and installed Pylon packages. You choose which folders to share separately.",15);
        name=field(box,"Device name (e.g. tablet)");
        username=field(box,"Owner ID");
        password=field(box,"Password");
        password.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        password.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO);
        for(String app:new String[]{"android/device","file/vfs","android/files","personal/library/music","android/packages"}) {
            CheckBox item=new CheckBox(this);
            item.setText(app);
            item.setTextColor(Color.WHITE);
            item.setChecked(!app.equals("android/packages"));
            permissions.add(item);
            box.addView(item);
        }
        signIn=new Button(this);
        signIn.setText("Sign in and register");
        signIn.setFilterTouchesWhenObscured(true);
        signIn.setOnClickListener(v -> register());
        box.addView(signIn);
        state=label(box,"",15);
        label(box,"Or use a laptop pairing code",15);
        code=field(box,"One-time code");
        Button scan=new Button(this);
        scan.setText("Scan pairing QR");
        box.addView(scan);
        scan.setOnClickListener(v -> new IntentIntegrator(this).setDesiredBarcodeFormats(IntentIntegrator.QR_CODE)
            .setPrompt("Scan your Pylon code").setBeepEnabled(false).initiateScan());
        submit=new Button(this);
        submit.setText("Pair this phone");
        submit.setFilterTouchesWhenObscured(true);
        submit.setOnClickListener(v -> pair());
        box.addView(submit);
        setContentView(view);
    }
    @Override protected void onActivityResult(int req,int res,Intent intent) {
        super.onActivityResult(req,res,intent);
        IntentResult r=IntentIntegrator.parseActivityResult(req,res,intent);
        if(r!=null && r.getContents()!=null) {
            if(r.getContents().matches("[A-Z2-9]{5}-[A-Z2-9]{5}")) code.setText(r.getContents());
            else try {
                JSONObject invite=new JSONObject(r.getContents());
                LocalNode local=new LocalNode(invite);
                String id=name.getText().toString().trim().toLowerCase(Locale.ROOT);
                String pin=invite.getString("code");
                if(!id.matches("[a-z0-9]+(-[a-z0-9]+)*") || id.length()>24) {
                    name.setError("Enter a device name before scanning.");return;
                }
                if(!pin.matches("[a-zA-Z0-9_-]{32}")) throw new IOException();
                new android.app.AlertDialog.Builder(this).setTitle("Pair with "+local.host+"?")
                    .setMessage("Only accept a QR displayed by your own server. It can check this phone's status and read all folders you connect here.")
                    .setNegativeButton("Cancel",null)
                    .setPositiveButton("Pair",(d,w)->submitClaim(id,pin,local)).show();
            }catch(Exception e){state.setText("Scan a valid Pylon pairing code.");}
        }
    }
    private void register() {
        String device=name.getText().toString().trim().toLowerCase(Locale.ROOT);
        if(!device.matches("[a-z0-9]+(-[a-z0-9]+)*") || device.length()>24) {
            name.setError("Use up to 24 letters, digits or internal hyphens."); return;
        }
        String user=username.getText().toString().trim(), secret=password.getText().toString();
        if(user.isEmpty() || secret.isEmpty()){password.setError("Enter your owner login.");return;}
        password.setText("");
        org.json.JSONArray apps=new org.json.JSONArray().put("providers/pylon");
        for(CheckBox item:permissions) if(item.isChecked()) apps.put(item.getText().toString());
        signIn.setEnabled(false);
        submit.setEnabled(false);
        state.setText("Signing in...");
        new Thread(() -> {
            try {
                new OwnerLogin().connect(this,user,secret,device,apps);
                runOnUiThread(() -> {
                    if(isFinishing() || isDestroyed()) return;
                    startActivity(new Intent(this,BridgeActivity.class)); finish();
                });
            } catch(Exception e) {
                runOnUiThread(() -> {
                    state.setText(e.getClass()==IOException.class && e.getMessage()!=null ?
                        e.getMessage() : "Connection failed. Retry with the same name.");
                    signIn.setEnabled(true); submit.setEnabled(true);
                });
            }
        },"owner-login").start();
    }
    private void pair() {
        String device=name.getText().toString().trim().toLowerCase(Locale.ROOT);
        String pin=code.getText().toString().trim().toUpperCase(Locale.ROOT).replace("-","");
        if(!device.matches("[a-z0-9]+(-[a-z0-9]+)*") || device.length()>24) {
            name.setError("Use 1 to 24 letters, digits or internal hyphens."); return;
        }
        if(!pin.matches("[A-Z2-9]{10}")) { code.setError("Enter the 10-character code."); return; }
        submitClaim(device,pin.substring(0,5)+"-"+pin.substring(5),null);
    }
    private void submitClaim(String device,String pin,LocalNode local){
        submit.setEnabled(false);
        signIn.setEnabled(false);
        state.setText("Pairing...");
        new Thread(() -> {
            String error="Could not pair. Check your connection and request a fresh code.";
            try {
                int status=claim(device,pin,local);
                if(status==200) {
                    runOnUiThread(() -> {
                        if(isFinishing() || isDestroyed()) return;
                        startActivity(new Intent(this,BridgeActivity.class));
                        finish();
                    });
                    return;
                }
                if(status==403) error="Expired or invalid code. Request a new code.";
                if(status==400) error="Pairing refused. Check the device name and use a fresh owner code.";
                if(status==429) error="Too many attempts. Wait a minute and try again.";
            } catch(Exception ignored) {}
            String message=error;
            runOnUiThread(() -> { state.setText(message); submit.setEnabled(true); signIn.setEnabled(true); });
        },"pylon-pair").start();
    }
    private synchronized int claim(String device,String pin,LocalNode local) throws Exception {
        if(!needed(this)) return 200;
        byte[] secret=new byte[32];
        new SecureRandom().nextBytes(secret);
        String token="pylon-device-v1-"+Registrar.hex(secret);
        String digest=Registrar.hex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII)));
        JSONObject body=new JSONObject().put("code",pin).put("name",device).put("platform","android").put("digest",digest);
        String site=local==null?OwnerLogin.SITE:"https://"+local.host+":8443";
        HttpsURLConnection conn=(HttpsURLConnection)new URL(site+"/_pylon/devices/claim").openConnection();
        if(local!=null) conn.setSSLSocketFactory(local.tls.getSocketFactory());
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(15000);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type","application/json");
            try(OutputStream stream=conn.getOutputStream()) { stream.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            int status=conn.getResponseCode();
            if(status!=200) return status;
            StringBuilder response=new StringBuilder();
            try(Reader in=new InputStreamReader(conn.getInputStream(),StandardCharsets.UTF_8)) {
                int ch;
                while((ch=in.read())!=-1) {
                    if(response.length()>8192) throw new IOException();
                    response.append((char)ch);
                }
            }
            JSONObject result=new JSONObject(response.toString());
            String endpoint=result.getString("endpoint");
            if(!result.getBoolean("ok") || !"owner".equals(result.getString("owner")) ||
                !endpoint.equals("managed-android-owner-"+device)) throw new IOException();
            JSONObject identity=new JSONObject().put("token",token).put("endpoint",endpoint);
            if(local!=null) identity.put("localNode",local.save()).put("apps",new org.json.JSONArray()
                .put("android/device").put("file/vfs"));
            File tmp=File.createTempFile("identity",".tmp",getFilesDir());
            try {
                Files.write(tmp.toPath(),identity.toString().getBytes(StandardCharsets.UTF_8));
                Files.move(tmp.toPath(),new File(getFilesDir(),"registrar-token").toPath());
            } finally { tmp.delete(); }
            return 200;
        } finally { conn.disconnect(); }
    }
}
