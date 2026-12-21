package org.pylon.bridge;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import android.net.Uri;
import com.google.zxing.*;
import com.google.zxing.common.BitMatrix;
import org.json.*;

public final class NodeActivity extends Activity {
    private LinearLayout body,devices;
    private TextView detail,site;
    private Button toggle,folder,remove,invite,rotate;
    private CheckBox lan,tunnel,vfs;
    private SharedPreferences prefs;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private String lastDevices="";
    private boolean loading;
    private int dp(int n){return (int)(n*getResources().getDisplayMetrics().density);}
    private TextView text(String s,int size,int color){
        TextView v=new TextView(this);v.setTextColor(color);v.setTextSize(size);
        v.setText(s);v.setPadding(0,dp(8),0,dp(8));body.addView(v,-1,-2);return v;
    }
    private Button button(String s,View.OnClickListener click){
        Button b=new Button(this);b.setAllCaps(false);b.setText(s);b.setFilterTouchesWhenObscured(true);
        b.setOnClickListener(click);body.addView(b,-1,-2);return b;
    }
    private CheckBox option(String key,String title){
        CheckBox b=new CheckBox(this);b.setTextColor(Color.WHITE);b.setText(title);
        b.setChecked(prefs.getBoolean(key,false));
        b.setOnCheckedChangeListener((v,on)->prefs.edit().putBoolean(key,on).apply());
        body.addView(b,-1,-2);return b;
    }
    private void notice(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        prefs=NodeService.prefs(this);
        ScrollView scroll=new ScrollView(this);
        scroll.setFitsSystemWindows(true);scroll.setBackgroundColor(0xff0b131e);
        body=new LinearLayout(this);body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(20),dp(20),dp(20),dp(36));scroll.addView(body);
        text("Pylon Server",26,Color.WHITE);
        text(PairActivity.needed(this)?"Standalone mode":"Hybrid mode  /  Server and Bridge",14,0xffa1b5c8);
        detail=text("",16,0xff69ead0);detail.setTextIsSelectable(true);
        toggle=button("Start server",v->{
            if(NodeService.live!=null){NodeService.stop(this);return;}
            if(lan.isChecked() || tunnel.isChecked()) {
                new AlertDialog.Builder(this).setTitle("Start hosting?").setMessage(
                    "Any visitor on enabled website listeners can read files in the website folder. Use a dedicated public folder. The separate owner API requires your server token.")
                    .setNegativeButton("Cancel",null).setPositiveButton("Start",(d,w)->NodeService.start(this)).show();
            } else NodeService.start(this);
        });
        option("boot","Start server after reboot");
        lan=option("lan","Serve HTTPS on private Wi-Fi");
        vfs=option("vfs","Allow owner API to read connected VFS folders");
        text("Website",20,Color.WHITE);
        site=text("",14,0xffa1b5c8);
        folder=button("Choose website folder",v->startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION|
                Intent.FLAG_GRANT_PREFIX_URI_PERMISSION),89));
        remove=button("Remove website folder",v->{
            String old=prefs.getString("website","");
            prefs.edit().remove("website").putBoolean("tunnel",false).apply();
            tunnel.setChecked(false);
            try {getContentResolver().releasePersistableUriPermission(Uri.parse(old),Intent.FLAG_GRANT_READ_URI_PERMISSION);}
            catch(Exception ignored){}
        });
        tunnel=option("tunnel","Enable website-only HTTP origin on 127.0.0.1:8080");
        text("Use index.html as the home page. Files up to 4 MiB each. Local apps can reach the HTTP origin. No tunnel is started.",14,0xffa1b5c8);
        if(NodeService.hasHome(this)){
            text("Pylon Home",20,Color.WHITE);
            text("Open /apps/platform/home/ on port 8443. This sign-in only reads Home and Device status.",14,0xffa1b5c8);
            button("Show Home sign-in",v->{
                TextView t=new TextView(this);
                t.setTextIsSelectable(true);
                t.setPadding(dp(20),dp(12),dp(20),dp(12));
                t.setText("Username   owner\n\nRead-only password\n"+NodeService.credential(this,"home_password"));
                new AlertDialog.Builder(this).setTitle("Pylon Home").setView(t)
                    .setPositiveButton("Close",null).show().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            });
            button("Replace Home password",v->new AlertDialog.Builder(this)
                .setTitle("Sign out current Home users?")
                .setNegativeButton("Cancel",null).setPositiveButton("Replace",(d,w)->{
                    prefs.edit().remove("home_password").apply();
                    NodeService.credential(this,"home_password");notice("Home password replaced");
                }).show());
        }
        text("Owner access",20,Color.WHITE);
        button("Show owner token and certificate",v->{
            TextView t=new TextView(this);t.setTextIsSelectable(true);t.setPadding(dp(20),dp(12),dp(20),dp(12));
            t.setText("Keep this token private.\n\n"+NodeService.secret(this)+"\n\nCertificate SHA-256\n"+NodeService.fingerprint);
            new AlertDialog.Builder(this).setTitle("Bearer token").setView(t).setPositiveButton("Close",null).show().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        });
        button("Export public HTTPS certificate",v->{
            if(NodeService.certificate.isEmpty()){notice("Start the server first");return;}
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/x-pem-file")
                .putExtra(Intent.EXTRA_TITLE,"pylon-server.pem"),90);
        });
        rotate=button("Replace owner token",v->new AlertDialog.Builder(this).setTitle("Invalidate the previous token?")
            .setNegativeButton("Cancel",null).setPositiveButton("Replace",(d,w)->{
                prefs.edit().remove("secret").apply(); NodeService.secret(this);notice("Owner token replaced");
            }).show());
        text("Registered phones",20,Color.WHITE);
        invite=button("Pair another phone",v->admin("invite",""));
        devices=new LinearLayout(this);devices.setOrientation(LinearLayout.VERTICAL);body.addView(devices,-1,-2);
        text("Stop the server to change network settings. Reserve this phone's Wi-Fi address to keep paired devices connected.",14,0xffa1b5c8);
        setContentView(scroll);
    }
    @Override protected void onActivityResult(int req,int result,Intent data){
        super.onActivityResult(req,result,data);
        if(req==90 && result==RESULT_OK && data!=null && data.getData()!=null && !NodeService.certificate.isEmpty()){
            try(java.io.OutputStream out=getContentResolver().openOutputStream(data.getData(),"wt")){
                byte[] der=android.util.Base64.decode(NodeService.certificate,android.util.Base64.DEFAULT);
                String pem="-----BEGIN CERTIFICATE-----\n"+java.util.Base64.getMimeEncoder(64,new byte[]{10}).encodeToString(der)
                    +"\n-----END CERTIFICATE-----\n";
                out.write(pem.getBytes(java.nio.charset.StandardCharsets.US_ASCII));
                notice("Public certificate saved");
            }catch(Exception e){notice("Could not save certificate");}
            return;
        }
        if(req!=89 || result!=RESULT_OK || data==null || NodeService.live!=null)return;
        Uri uri=data.getData();
        if(uri==null || !"com.android.externalstorage.documents".equals(uri.getAuthority())){
            notice("Select a dedicated website folder on this phone");return;
        }
        for(Object value:DocumentVfs.roots(this).getAll().values())
            if(value.toString().substring(1).equals(uri.toString())){notice("Use a separate website folder");return;}
        new AlertDialog.Builder(this).setTitle("Publish this folder?")
            .setMessage("Every file in this folder and its subfolders can be requested without a password when hosting is enabled.")
            .setNegativeButton("Cancel",null).setPositiveButton("Use folder",(d,w)->{
                try{
                    getContentResolver().takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    prefs.edit().putString("website",uri.toString()).apply();
                }catch(SecurityException e){notice("Folder permission refused");}
            }).show();
    }
    private void admin(String op,String name){
        if(loading && op.equals("list"))return;
        loading=true;
        NodeService.queue.execute(()->{
            try{
                String json=NodeService.runtime.callAttr("admin",op,name).toString();
                runOnUiThread(()->{
                    loading=false;if(isFinishing()||isDestroyed())return;
                    try{
                        JSONObject response=new JSONObject(json);
                        if(op.equals("invite")){qr(response);return;}
                        if(json.equals(lastDevices))return;
                        lastDevices=json;devices.removeAllViews();
                        JSONArray list=response.getJSONArray("devices");
                        for(int i=0;i<list.length();i++){
                            JSONObject item=list.getJSONObject(i);
                            String id=item.getString("name");
                            Button b=new Button(this);b.setAllCaps(false);
                            b.setText(id+(item.getBoolean("online")?"  -  Online":"  -  Offline")+"   /   Revoke");
                            b.setOnClickListener(v->new AlertDialog.Builder(this).setTitle("Revoke "+id+"?")
                                .setNegativeButton("Cancel",null).setPositiveButton("Revoke",(d,w)->admin("revoke",id)).show());
                            devices.addView(b,-1,-2);
                        }
                    }catch(Exception e){notice("Cannot show device list");}
                });
            }catch(Exception e){runOnUiThread(()->loading=false);}
        });
    }
    private void qr(JSONObject payload)throws Exception{
        payload.put("node",NodeService.address).put("certificate",NodeService.certificate);
        int size=Math.min(getResources().getDisplayMetrics().widthPixels-dp(88),960);
        BitMatrix bits=new MultiFormatWriter().encode(payload.toString(),BarcodeFormat.QR_CODE,size,size);
        Bitmap bmp=Bitmap.createBitmap(size,size,Bitmap.Config.ARGB_8888);
        for(int y=0;y<size;y++)for(int x=0;x<size;x++)bmp.setPixel(x,y,bits.get(x,y)?Color.BLACK:Color.WHITE);
        ImageView image=new ImageView(this);image.setImageBitmap(bmp);
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Scan on the other phone")
            .setMessage("One use within 5 minutes. Keep this window open until paired.")
            .setView(image).setNegativeButton("Close",null).show();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnDismissListener(d->admin("cancel",""));
    }
    private final Runnable update=new Runnable(){public void run(){
        boolean running=NodeService.live!=null, web=!prefs.getString("website","").isEmpty();
        detail.setText(NodeService.status);
        toggle.setText(running?"Stop server":"Start server");
        lan.setEnabled(!running);tunnel.setEnabled(!running);vfs.setEnabled(!running);
        folder.setEnabled(!running && !web);remove.setEnabled(!running && web);rotate.setEnabled(!running);
        invite.setEnabled(NodeService.runtime!=null && lan.isChecked());
        site.setText(web?"Publishing "+Uri.parse(prefs.getString("website","")).getLastPathSegment():"Built-in welcome page");
        devices.setVisibility(NodeService.runtime!=null?View.VISIBLE:View.GONE);
        if(NodeService.runtime!=null) admin("list","");
        handler.postDelayed(this,2000);
    }};
    @Override protected void onStart(){super.onStart();update.run();}
    @Override protected void onStop(){handler.removeCallbacks(update);super.onStop();}
}
