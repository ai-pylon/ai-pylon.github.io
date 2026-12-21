package org.pylon.bridge;

import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.os.*;
import android.provider.*;
import android.widget.*;
import android.hardware.*;
import android.location.*;
import android.bluetooth.*;
import android.net.Uri;
import android.graphics.Bitmap;
import java.io.*;
import java.util.*;
import org.json.*;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

public final class ToolActivity extends Activity implements SensorEventListener,LocationListener {
    static final List<String> KINDS=Arrays.asList("photo","audio","speech","location","sensors","rotation","light","pressure",
        "contact","calendar","bluetooth","ocr");
    private static String current,kind;
    private static long expires;
    private static JSONObject result;
    private static final String CHANNEL="pylon_requests";
    private String id;
    private SensorManager sensors;
    private LocationManager locations;
    private final Handler handler=new Handler(Looper.getMainLooper());

    static synchronized JSONObject request(Context c,JSONObject args) throws JSONException {
        String type=args.optString("kind");
        if(!KINDS.contains(type) || !Boolean.TRUE.equals(args.opt("confirm")))
            return DocumentVfs.error("Choose a supported request and confirm it");
        if(current!=null && result==null && SystemClock.elapsedRealtime()<expires)
            return DocumentVfs.error("Another request is waiting for approval");
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Phone requests",NotificationManager.IMPORTANCE_DEFAULT));
        if(!nm.areNotificationsEnabled() || nm.getNotificationChannel(CHANNEL).getImportance()==0)
            return DocumentVfs.error("Enable Pylon phone request notifications");
        current=UUID.randomUUID().toString();
        kind=type;
        result=null;
        expires=SystemClock.elapsedRealtime()+180000;
        Intent intent=new Intent(c,ToolActivity.class).putExtra("id",current);
        PendingIntent tap=PendingIntent.getActivity(c,41,intent,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        nm.notify(41,new Notification.Builder(c,CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Pylon owner requests "+kind).setContentText("Tap to review on this phone")
            .setVisibility(Notification.VISIBILITY_PRIVATE).setTimeoutAfter(180000).setAutoCancel(true).setContentIntent(tap).build());
        return new JSONObject().put("ok",true).put("id",current).put("pending",true);
    }
    static synchronized JSONObject poll(JSONObject args) throws JSONException {
        if(!active(args.optString("id"))) return DocumentVfs.error("Request missing or expired");
        return result==null?new JSONObject().put("ok",true).put("pending",true):result;
    }
    private static synchronized boolean active(String id) {
        return id!=null && id.equals(current) && SystemClock.elapsedRealtime()<expires;
    }
    private void done(Object value) {
        synchronized(ToolActivity.class) {
            if(active(id) && result==null) {
                try { result=new JSONObject().put("ok",value!=null).put("kind",kind)
                    .put(value==null?"error":"value",value==null?"Declined or unavailable":value); }
                catch(Exception e) { result=DocumentVfs.error("Could not read selection"); }
            }
        }
        finish();
    }
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        id=getIntent().getStringExtra("id");
        if(!active(id) || result!=null) {finish();return;}
        handler.postDelayed(() -> done(null),Math.max(1,expires-SystemClock.elapsedRealtime()));
        if(saved!=null && saved.getBoolean("launched")) {launched=true;return;}
        String detail="Share one "+kind+" result with your Pylon owner?";
        if(kind.equals("photo") || kind.equals("audio")) detail="Share a new "+kind+" with your Pylon owner? Up to 1 MiB. It stays available until cleared in Bridge.";
        if(kind.equals("calendar")) detail="Open your calendar to create an event? You decide what to save.";
        if(kind.equals("bluetooth")) detail="Share the names of paired Bluetooth devices with your Pylon owner?";
        if(kind.equals("contact")) detail="Choose one contact to share its name and phone number with your Pylon owner?";
        if(kind.equals("ocr")) detail="Choose one picture and send the text recognized on this phone to your Pylon owner?";
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Pylon request").setMessage(detail)
            .setNegativeButton("Decline",(d,w)->done(null)).setPositiveButton("Continue",(d,w)->launch())
            .setOnCancelListener(d->done(null)).show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setFilterTouchesWhenObscured(true);
    }
    private boolean launched;
    @Override protected void onSaveInstanceState(Bundle b) {super.onSaveInstanceState(b);b.putBoolean("launched",launched);}
    private void launch() {
        if(!active(id)) {finish();return;}
        try {
            Intent i;
            switch(kind) {
            case "photo": i=new Intent(MediaStore.ACTION_IMAGE_CAPTURE);break;
            case "audio": i=new Intent(MediaStore.Audio.Media.RECORD_SOUND_ACTION);break;
            case "speech": i=new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL,"free_form")
                .putExtra(android.speech.RecognizerIntent.EXTRA_PREFER_OFFLINE,true);break;
            case "contact": i=new Intent(Intent.ACTION_PICK,ContactsContract.CommonDataKinds.Phone.CONTENT_URI);break;
            case "calendar": startActivity(new Intent(Intent.ACTION_INSERT,CalendarContract.Events.CONTENT_URI));done("Editor opened");return;
            case "ocr": i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);break;
            case "location":
                if(checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION)!=PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{android.Manifest.permission.ACCESS_COARSE_LOCATION,android.Manifest.permission.ACCESS_FINE_LOCATION},1);return;
                }
                locations=getSystemService(LocationManager.class);
                String provider=checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED
                    && locations.isProviderEnabled(LocationManager.GPS_PROVIDER)?LocationManager.GPS_PROVIDER:LocationManager.NETWORK_PROVIDER;
                locations.requestSingleUpdate(provider,this,Looper.getMainLooper()); waiting();return;
            case "sensors": case "rotation": case "light": case "pressure":
                int sensorType=kind.equals("light")?Sensor.TYPE_LIGHT:kind.equals("pressure")?Sensor.TYPE_PRESSURE:
                    kind.equals("rotation")?Sensor.TYPE_ROTATION_VECTOR:Sensor.TYPE_ACCELEROMETER;
                sensors=getSystemService(SensorManager.class);
                if(!sensors.registerListener(this,sensors.getDefaultSensor(sensorType),SensorManager.SENSOR_DELAY_NORMAL)) done(null);
                else waiting();
                return;
            case "bluetooth":
                if(Build.VERSION.SDK_INT>=31 && checkSelfPermission(android.Manifest.permission.BLUETOOTH_CONNECT)!=PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{android.Manifest.permission.BLUETOOTH_CONNECT},1);return;
                }
                JSONArray names=new JSONArray();
                for(BluetoothDevice dev:getSystemService(BluetoothManager.class).getAdapter().getBondedDevices())
                    names.put(dev.getName());
                done(names);return;
            default: done(null);return;
            }
            launched=true;
            startActivityForResult(i,2);
        } catch(Exception e){done(null);}
    }
    private void waiting(){
        Button cancel=new Button(this);cancel.setText("Waiting for reading. Tap to cancel");
        cancel.setOnClickListener(v->done(null)); setContentView(cancel);
    }
    @Override public void onRequestPermissionsResult(int req,String[] permissions,int[] grants) {
        if(grants.length>0 && grants[0]==PackageManager.PERMISSION_GRANTED) launch();else done(null);
    }
    @Override public void onLocationChanged(Location loc) {
        try {done(new JSONObject().put("latitude",loc.getLatitude()).put("longitude",loc.getLongitude())
            .put("accuracy_m",loc.getAccuracy()));} catch(Exception e){done(null);}
    }
    @Override public void onProviderEnabled(String s){}
    @Override public void onProviderDisabled(String s){done(null);}
    @Override public void onStatusChanged(String s,int status,Bundle b){}
    @Override public void onSensorChanged(SensorEvent e) {
        try {done(new JSONObject().put(kind.equals("sensors")?"acceleration_m_s2":kind,new JSONArray(e.values)));} catch(Exception ex){done(null);}
    }
    @Override public void onAccuracyChanged(Sensor s,int accuracy){}
    @Override protected void onDestroy(){
        handler.removeCallbacksAndMessages(null);
        if(sensors!=null) sensors.unregisterListener(this);
        if(locations!=null) locations.removeUpdates(this);
        super.onDestroy();
    }
    @Override protected void onActivityResult(int req,int status,Intent data) {
        super.onActivityResult(req,status,data);
        launched=false;
        if(!active(id) || status!=RESULT_OK || data==null) {done(null);return;}
        try {
            Uri uri=data.getData();
            switch(kind) {
            case "speech":
                done(data.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS).get(0));return;
            case "contact":
                if(!ContactsContract.AUTHORITY.equals(uri.getAuthority())) {done(null);return;}
                try(android.database.Cursor row=getContentResolver().query(uri,new String[]{"display_name","data1"},null,null,null)) {
                    if(row!=null && row.moveToFirst()) done(new JSONObject().put("name",row.getString(0)).put("number",row.getString(1)));
                    else done(null);
                } return;
            case "photo":
                Bitmap photo=(Bitmap)data.getExtras().get("data");
                ByteArrayOutputStream bytes=new ByteArrayOutputStream();
                if(!photo.compress(Bitmap.CompressFormat.JPEG,90,bytes) || bytes.size()>1048576) {done(null);return;}
                snapshot(bytes.toByteArray());return;
            case "audio":
                if(!"content".equals(uri.getScheme())) {done(null);return;}
                try(InputStream in=getContentResolver().openInputStream(uri)){snapshot(NativeApps.readSelection(in));}
                return;
            case "ocr":
                if(!"content".equals(uri.getScheme())) {done(null);return;}
                com.google.mlkit.vision.text.TextRecognizer recognizer=TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
                recognizer.process(InputImage.fromFilePath(this,uri)).addOnSuccessListener(r->{
                    String s=r.getText();done(s.substring(0,Math.min(s.length(),20000)));
                }).addOnFailureListener(e->done(null)).addOnCompleteListener(t->recognizer.close());return;
            default: done(null);
            }
        } catch(Exception e){done(null);}
    }
    private void snapshot(byte[] bytes) throws Exception {
        if(!active(id)) return;
        NativeApps.share(bytes);
        done(NativeApps.invoke(this,"android/files","list",new JSONObject()).getJSONArray("files"));
    }
}
