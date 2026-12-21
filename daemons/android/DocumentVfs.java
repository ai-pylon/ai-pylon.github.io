package org.pylon.bridge;

import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Base64;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.json.*;

final class DocumentVfs {
    static final List<String> OPS = Arrays.asList("locations","list","stat","read","read_bytes","write","mkdir");
    static boolean allowed(String op) { return OPS.contains(op); }
    static SharedPreferences roots(Context c) { return c.getSharedPreferences("document_roots",0); }
    static boolean safe(String s) {
        return s != null && !s.isEmpty() && s.length() <= 255 && s.equals(s.trim())
            && !s.equals(".") && !s.equals("..") && !s.matches("(?s).*[\\\\/%?#:\\p{Cntrl}].*");
    }
    static Uri root(Uri tree) {
        return DocumentsContract.buildDocumentUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree));
    }
    static final String[] COLUMNS = {Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE,Document.COLUMN_SIZE,Document.COLUMN_LAST_MODIFIED};
    static class Entry {
        Uri uri;
        String name,mime;
        boolean dir;
        long size,modified;
        Entry(Uri tree,Cursor row) {
            uri=DocumentsContract.buildDocumentUriUsingTree(tree,row.getString(0));
            name=row.getString(1);
            mime=row.getString(2);
            dir=Document.MIME_TYPE_DIR.equals(mime);
            size=row.isNull(3)?-1:row.getLong(3);
            modified=row.getLong(4);
        }
        JSONObject info() throws JSONException {
            return new JSONObject().put("name",name).put("kind",dir?"dir":"file").put("is_dir",dir)
                .put("size",dir?0:size).put("mime",mime).put("mtime",modified/1000.0)
                .put("modified",modified/1000.0).put("etag",modified+"-"+size);
        }
    }
    static Entry get(ContentResolver cr,Uri uri) throws IOException {
        try(Cursor row=cr.query(uri,COLUMNS,null,null,null)) {
            if(row==null || !row.moveToFirst()) throw new IOException();
            return new Entry(uri,row);
        }
    }
    static Map<String,Entry> children(ContentResolver cr,Entry parent) throws IOException {
        if(!parent.dir) throw new IOException();
        Uri uri=DocumentsContract.buildChildDocumentsUriUsingTree(parent.uri,DocumentsContract.getDocumentId(parent.uri));
        Map<String,Entry> result=new TreeMap<>();
        try(Cursor rows=cr.query(uri,COLUMNS,null,null,null)) {
            if(rows==null || rows.getCount()>20000) throw new IOException();
            while(rows.moveToNext()) {
                Entry e=new Entry(parent.uri,rows);
                if(safe(e.name) && result.put(e.name,e)!=null) throw new IOException();
            }
        }
        return result;
    }
    static JSONObject error(String message) {
        try { return new JSONObject().put("ok",false).put("error",message); }
        catch(JSONException impossible) { throw new AssertionError(impossible); }
    }
    static JSONObject invoke(Context c,String op,JSONObject a) {
        try { return run(c,op,a); }
        catch(SecurityException e) { return error("Access revoked. Reconnect the folder on Android."); }
        catch(Exception e) { return error("Android could not complete the file operation."); }
    }
    static JSONObject run(Context c,String op,JSONObject a) throws Exception {
        if(!allowed(op)) return error("Unsupported operation");
        SharedPreferences prefs=roots(c);
        JSONObject out=new JSONObject().put("ok",true);
        List<JSONObject> items=new ArrayList<>();
        String url=a.optString("url","list".equals(op)?"vfs:///":"");
        if("locations".equals(op) || "vfs:///".equals(url)) {
            for(String name:new TreeSet<>(prefs.getAll().keySet()))
                items.add(new JSONObject().put("name",name).put("kind","dir").put("url","vfs:///"+name+"/")
                    .put("writable",prefs.getString(name,"").startsWith("w")));
            if("locations".equals(op)) return out.put("groups",new JSONArray().put(
                new JSONObject().put("name","Android").put("entries",new JSONArray(items))));
            if("list".equals(op)) return page(out,items,a);
            if("stat".equals(op)) return out.put("is_dir",true).put("size",0);
            return error("Choose a connected folder");
        }
        if(!url.startsWith("vfs:///") || url.length()>4096) return error("Invalid Android VFS URL");
        String[] parts=url.substring(7,url.endsWith("/")?url.length()-1:url.length()).split("/",-1);
        if(parts.length>32) return error("Path too deep");
        for(String part:parts) if(!safe(part)) return error("Invalid path component");
        String grant=prefs.getString(parts[0],null);
        if(grant==null) return error("Folder is not connected on Android");
        boolean create=op.equals("mkdir") || op.equals("write");
        if(create && (!Boolean.TRUE.equals(a.opt("confirm")) || !grant.startsWith("w") || parts.length<2))
            return error("Creating files requires confirmation and a writable folder");
        ContentResolver cr=c.getContentResolver();
        Uri tree=Uri.parse(grant.substring(1));
        Entry e=get(cr,root(tree));
        for(int i=1;i<parts.length;i++) {
            Entry child=children(cr,e).get(parts[i]);
            if(create && i==parts.length-1) {
                if(child!=null) return error("Already exists. Android only allows new files.");
                if(!grant.equals(prefs.getString(parts[0],null))) return error("Folder disconnected");
                return create(cr,e,parts[i],op,a,out);
            }
            if(child==null) return error("Path not found");
            e=child;
        }
        if(op.equals("stat")) return e.info().put("ok",true);
        if(op.equals("list") && e.dir) {
            for(Entry child:children(cr,e).values()) items.add(child.info());
            return page(out,items,a);
        }
        if(e.dir || op.equals("list")) return error("Unexpected file type");
        return read(cr,e,op,a,out);
    }
    static JSONObject page(JSONObject out,List<JSONObject> items,JSONObject a) throws JSONException {
        int start=Math.min(items.size(),Math.max(0,a.optInt("offset",0)));
        int limit=a.optInt("limit",500);
        int end=Math.min(items.size(),start+(limit<=0?500:Math.min(500,limit)));
        return out.put("entries",new JSONArray(items.subList(start,end))).put("total",items.size())
            .put("offset",start).put("paged",true).put("has_more",end<items.size())
            .put("next_offset",end).put("truncated",end<items.size());
    }
    static JSONObject read(ContentResolver cr,Entry e,String op,JSONObject a,JSONObject out) throws Exception {
        long offset=a.optLong("offset",0);
        int limit=Math.min(262144,a.optInt("max_bytes",262144));
        if(offset<0 || offset>e.size || limit<=0) return error("Invalid read range");
        out.put("name",e.name).put("size",e.size).put("offset",offset);
        if(op.equals("read_bytes") && !a.has("offset") && !a.optBoolean("truncate") && e.size>limit)
            return out.put("too_large",true);
        byte[] buf=new byte[(int)Math.min(limit,e.size-offset)];
        try(FileInputStream in=new android.os.ParcelFileDescriptor.AutoCloseInputStream(cr.openFileDescriptor(e.uri,"r"))) {
            if(offset>0) in.getChannel().position(offset);
            new DataInputStream(in).readFully(buf);
        }
        long next=offset+buf.length;
        out.put("bytes",buf.length).put("next_offset",next).put("truncated",next<e.size).put("eof",next==e.size);
        if(op.equals("read_bytes")) return out.put("b64",Base64.encodeToString(buf,Base64.NO_WRAP));
        String text=new String(buf,StandardCharsets.UTF_8);
        return out.put("content",text).put("text",text);
    }
    static JSONObject create(ContentResolver cr,Entry parent,String name,String op,JSONObject a,JSONObject out) throws Exception {
        boolean dir=op.equals("mkdir");
        byte[] data=null;
        if(!dir) {
            if(a.has("content_b64")==a.has("content")) return error("Supply content or content_b64");
            data=a.has("content_b64")?Base64.decode(a.getString("content_b64"),Base64.DEFAULT):
                a.getString("content").getBytes(StandardCharsets.UTF_8);
            if(data.length>1048576) return error("New files are limited to 1 MiB");
        }
        Uri uri=DocumentsContract.createDocument(cr,parent.uri,dir?Document.MIME_TYPE_DIR:"application/octet-stream",name);
        if(uri==null) throw new IOException();
        if(!name.equals(get(cr,uri).name)) {
            DocumentsContract.deleteDocument(cr,uri);
            return error("Android changed the name. Choose another name.");
        }
        if(!dir) {
            try(OutputStream stream=cr.openOutputStream(uri,"w")) { stream.write(data); }
            catch(Exception ex) { DocumentsContract.deleteDocument(cr,uri); throw ex; }
        }
        return out.put("name",name).put("created",true).put("bytes",dir?0:data.length);
    }
}
