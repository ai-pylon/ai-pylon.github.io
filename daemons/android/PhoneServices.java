package org.pylon.bridge;

import android.app.job.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.provider.DocumentsContract;
import java.io.*;
import java.util.*;
import org.json.*;

public final class PhoneServices extends JobService {
    static final List<String> OPS=Arrays.asList("request","result","storage","tasks","backup","link","server","website_read","home_call","diagnostics");
    private static final Set<String> HOME_OPS=new HashSet<>(Arrays.asList(NodeService.HOME_OPS));
    private static final int HOME_LIMIT=262144;
    private static final int JOB=7529;
    static JSONObject homeCall(Context c,JSONObject args) throws Exception {
        if(!NodeService.hasHome(c))
            return new JSONObject().put("ok",false).put("reason","missing_payload")
                .put("error","Private Home is not installed on this phone (standard Bridge APK). Install PylonHomePrivate.apk to enable Home.");
        NodeService node=NodeService.live;
        com.chaquo.python.PyObject rt=NodeService.runtime;
        if(node==null || rt==null || NodeService.address.isEmpty())
            return new JSONObject().put("ok",false).put("reason","server_stopped")
                .put("error","Start Pylon Server on the phone first.");
        if(args==null || args.length()!=1 || !(args.opt("op") instanceof String))
            return new JSONObject().put("ok",false).put("reason","invalid_op")
                .put("error","Unsupported Home operation");
        String op=args.optString("op","");
        if(!HOME_OPS.contains(op))
            return new JSONObject().put("ok",false).put("reason","invalid_op")
                .put("error","Unsupported Home operation");
        String raw=rt.callAttr("home_op",op).toString();
        if(node!=NodeService.live || NodeService.runtime!=rt || NodeService.address.isEmpty())
            return new JSONObject().put("ok",false).put("reason","server_stopped")
                .put("error","Pylon Server stopped during request.");
        if(raw.length()>HOME_LIMIT)
            return new JSONObject().put("ok",false).put("reason","too_large")
                .put("error","Home response exceeds 256 KiB limit.");
        NodeService.noteSuccess();
        return new JSONObject(raw);
    }
    static JSONObject websiteRead(JSONObject args) throws Exception {
        NodeService node=NodeService.live;
        if(node==null || NodeService.runtime==null || NodeService.address.isEmpty())
            return DocumentVfs.error("Start Pylon Server on the phone first.");
        String path=args.optString("path","index.html");
        String[] parts=path.split("/",-1);
        if(path.length()>2048 || parts.length>20) return DocumentVfs.error("Invalid website path");
        for(String part:parts) {
            if(part.isEmpty() || part.startsWith(".") || part.length()>255 || !DocumentVfs.safe(part)
                || part.matches(".*[:%?#].*")) return DocumentVfs.error("Invalid website path");
        }
        String data=node.page(path);
        if(data==null || node!=NodeService.live || NodeService.runtime==null)
            return DocumentVfs.error("Website file unavailable");
        if(data.length()>699052) return DocumentVfs.error("Website relay limit is 512 KiB per file");
        NodeService.noteSuccess();
        return new JSONObject().put("ok",true).put("data",data);
    }
    static JSONObject invoke(Context c,String op,JSONObject a) {
        try {
            if(op.equals("diagnostics")) return NodeService.diagnostics(c);
            if(op.equals("home_call")) return homeCall(c,a);
            if(op.equals("website_read")) return websiteRead(a);
            if(op.equals("result")) return ToolActivity.poll(a);
            if(op.equals("request")) return ToolActivity.request(c,a);
            if(!Boolean.TRUE.equals(a.opt("confirm"))) return DocumentVfs.error("Confirmation required");
            if(op.equals("link")) return LocalLink.handle(c,a);
            if(op.equals("tasks")) return tasks(c,a);
            if(op.equals("backup")) return backup(c,a);
            if(op.equals("storage") || op.equals("server"))
                return PythonApps.invoke(c,"android/device",op,a,new JSONObject());
        } catch(Exception | LinkageError e) { return DocumentVfs.error("Phone operation failed. Check permissions and parameters."); }
        return DocumentVfs.error("Unknown device operation");
    }
    static DocumentVfs.Entry resolve(Context c,String url,boolean writable) throws Exception {
        if(!url.startsWith("vfs:///") || url.length()>4096) throw new IOException();
        String[] parts=url.substring(7).split("/",-1);
        if(parts.length>32 || !DocumentVfs.safe(parts[0])) throw new IOException();
        String grant=DocumentVfs.roots(c).getString(parts[0],"");
        if(grant.isEmpty() || (writable && !grant.startsWith("w"))) throw new IOException();
        ContentResolver cr=c.getContentResolver();
        DocumentVfs.Entry e=DocumentVfs.get(cr,DocumentVfs.root(Uri.parse(grant.substring(1))));
        for(int i=1;i<parts.length;i++) {
            if(i==parts.length-1 && parts[i].isEmpty()) break;
            if(!DocumentVfs.safe(parts[i])) throw new IOException();
            e=DocumentVfs.children(cr,e).get(parts[i]);
            if(e==null) throw new IOException();
        }
        return e;
    }
    static synchronized JSONObject backup(Context c,JSONObject a) throws Exception {
        ContentResolver cr=c.getContentResolver();
        DocumentVfs.Entry src=resolve(c,a.getString("source"),false), dst=resolve(c,a.getString("destination"),true);
        String srcId=DocumentsContract.getDocumentId(src.uri), dstId=DocumentsContract.getDocumentId(dst.uri);
        if(!src.dir || !dst.dir || srcId.equals(dstId)) throw new IOException();
        Map<String,DocumentVfs.Entry> existing=DocumentVfs.children(cr,dst);
        int copied=0,skipped=0;
        long bytes=0;
        boolean more=false;
        byte[] buf=new byte[65536];
        for(DocumentVfs.Entry file:DocumentVfs.children(cr,src).values()) {
            if(file.dir || file.size<0 || existing.containsKey(file.name)) {skipped++;continue;}
            if(copied>=32 || bytes>=67108864) {more=true;break;}
            if(Thread.currentThread().isInterrupted()) throw new InterruptedIOException();
            Uri created=DocumentsContract.createDocument(cr,dst.uri,"application/octet-stream",file.name);
            if(created==null) throw new IOException();
            long size=0;
            try {
                if(!file.name.equals(DocumentVfs.get(cr,created).name)) throw new IOException();
                try(InputStream input=cr.openInputStream(file.uri);OutputStream output=cr.openOutputStream(created,"w")) {
                    int n;
                    while((n=input.read(buf))!=-1) {
                        if(Thread.currentThread().isInterrupted() || (size+=n)>file.size) throw new IOException();
                        output.write(buf,0,n);
                    }
                }
                if(size!=file.size || DocumentVfs.get(cr,file.uri).modified!=file.modified) throw new IOException();
            } catch(Exception ex) {DocumentsContract.deleteDocument(cr,created);throw ex;}
            bytes+=size;copied++;
        }
        return new JSONObject().put("ok",true).put("copied",copied).put("skipped",skipped).put("bytes",bytes).put("more",more);
    }
    static JSONObject tasks(Context c,JSONObject a) throws Exception {
        String action=a.optString("action","status");
        JobScheduler jobs=c.getSystemService(JobScheduler.class);
        if(action.equals("cancel")) jobs.cancel(JOB);
        else if(action.equals("schedule")) {
            String type=a.optString("type","backup");
            if(type.equals("backup")) {
                if(!resolve(c,a.getString("source"),false).dir || !resolve(c,a.getString("destination"),true).dir)
                    throw new IOException();
            } else if(!type.equals("status")) throw new IOException();
            int minutes=a.optInt("minutes",60);
            if(minutes<15 || minutes>10080) return DocumentVfs.error("Choose 15 to 10080 minutes");
            PersistableBundle data=new PersistableBundle();
            data.putString("type",type);
            if(type.equals("backup")) {
                data.putString("source",a.getString("source"));
                data.putString("destination",a.getString("destination"));
            }
            JobInfo job=new JobInfo.Builder(JOB,new ComponentName(c,PhoneServices.class)).setExtras(data)
                .setPeriodic(minutes*60000L).setPersisted(true).setRequiresBatteryNotLow(true).build();
            if(jobs.schedule(job)!=JobScheduler.RESULT_SUCCESS) throw new IOException();
        } else if(!action.equals("status")) throw new IOException();
        JobInfo job=jobs.getPendingJob(JOB);
        JSONObject out=new JSONObject().put("ok",true).put("scheduled",job!=null);
        if(job!=null) out.put("type",job.getExtras().getString("type")).put("minutes",job.getIntervalMillis()/60000);
        return out.put("last",new JSONObject(c.getSharedPreferences("tasks",0).getString("last","{}")));
    }
    private Thread worker;
    @Override public boolean onStartJob(JobParameters p) {
        worker=new Thread(()->{
            PersistableBundle b=p.getExtras();
            try {
                JSONObject out="status".equals(b.getString("type"))?
                    NativeApps.invoke(this,"android/device","status",new JSONObject()):
                    invoke(this,"backup",new JSONObject().put("source",b.getString("source"))
                        .put("destination",b.getString("destination")).put("confirm",true));
                out.put("time_ms",System.currentTimeMillis());
                getSharedPreferences("tasks",0).edit().putString("last",out.toString()).apply();
            } catch(Exception ignored) {}
            if(!Thread.currentThread().isInterrupted()) jobFinished(p,false);
        },"pylon-scheduled");
        worker.start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) {if(worker!=null) worker.interrupt();return false;}
}
