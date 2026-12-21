package org.pylon.bridge;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.widget.*;
import java.util.*;

final class FolderAccess {
    final Activity activity;
    final BridgeDashboard dashboard;
    final LinearLayout list;
    final SharedPreferences prefs;
    FolderAccess(Activity a,BridgeDashboard d) {
        activity=a;
        dashboard=d;
        prefs=DocumentVfs.roots(a);
        d.action(d.tools,"Connect folder",false).setOnClickListener(v ->
            a.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION),75));
        list=new LinearLayout(a);
        list.setOrientation(LinearLayout.VERTICAL);
        d.tools.addView(list);
        refresh();
    }
    void refresh() {
        list.removeAllViews();
        for(String name:new TreeSet<>(prefs.getAll().keySet())) {
            String grant=prefs.getString(name,"");
            dashboard.text(list,"vfs:///"+name+"/  "+(grant.startsWith("w")?"Create and read":"Read only"),13,0xffa1b5c8,false);
            dashboard.action(list,"Disconnect "+name,false).setOnClickListener(v -> {
                LocalLink.stop();
                activity.getSystemService(android.app.job.JobScheduler.class).cancel(7529);
                prefs.edit().remove(name).apply();
                try { activity.getContentResolver().releasePersistableUriPermission(
                    Uri.parse(grant.substring(1)),grant.startsWith("w")?3:1); }
                catch(SecurityException ignored) {}
                refresh();
            });
        }
    }
    void picked(Intent data) {
        Uri tree=data.getData();
        if(tree==null || !"com.android.externalstorage.documents".equals(tree.getAuthority())) {
            message("Choose a folder on internal storage or an SD card.");
            return;
        }
        if(tree.toString().equals(NodeService.prefs(activity).getString("website",""))){
            message("Use a different folder for hosting.");return;
        }
        for(Object value:prefs.getAll().values()) if(value.toString().substring(1).equals(tree.toString())) {
            message("Disconnect this folder before changing access.");
            return;
        }
        LinearLayout box=new LinearLayout(activity);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(48,16,48,16);
        EditText alias=new EditText(activity);
        alias.setSingleLine();
        String id=android.provider.DocumentsContract.getTreeDocumentId(tree);
        alias.setText(id.substring(Math.max(id.lastIndexOf('/'),id.lastIndexOf(':'))+1));
        box.addView(alias);
        CheckBox write=new CheckBox(activity);
        write.setText("Allow new files and folders");
        write.setEnabled((data.getFlags() & Intent.FLAG_GRANT_WRITE_URI_PERMISSION)!=0);
        box.addView(write);
        AlertDialog dialog=new AlertDialog.Builder(activity).setTitle("Connect to Pylon")
            .setMessage("Your Pylon account can read this folder and its subfolders. Choose its VFS name.")
            .setView(box).setNegativeButton("Cancel",null).setPositiveButton("Connect",null).show();
        Button connect=dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        connect.setFilterTouchesWhenObscured(true);
        connect.setOnClickListener(v -> {
            String name=alias.getText().toString().trim();
            if(!DocumentVfs.safe(name) || prefs.contains(name)) { alias.setError("Choose a unique folder name without path symbols"); return; }
            try {
                activity.getContentResolver().takePersistableUriPermission(tree,write.isChecked()?3:1);
                prefs.edit().putString(name,(write.isChecked()?"w":"r")+tree).apply();
                refresh();
                dialog.dismiss();
            } catch(SecurityException e) { message("Android denied persistent access."); }
        });
    }
    void message(String s) { Toast.makeText(activity,s,Toast.LENGTH_LONG).show(); }
}
