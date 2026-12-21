package org.pylon.bridge;

import android.content.Context;
import android.net.*;
import android.os.SystemClock;
import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import org.json.*;

final class LocalLink {
    private static volatile ServerSocket listener;
    private static volatile Socket transfer;
    static volatile long enabledUntil;
    static synchronized void stop() {
        enabledUntil=0;
        try { if(listener!=null) listener.close(); } catch(IOException ignored){}
        try { if(transfer!=null) transfer.close(); } catch(IOException ignored){}
        listener=null;
    }
    static synchronized JSONObject handle(Context c,JSONObject args) throws Exception {
        if("stop".equals(args.optString("action"))) {stop();return new JSONObject().put("ok",true);}
        if(enabledUntil<=SystemClock.elapsedRealtime()) return DocumentVfs.error("Enable temporary Wi-Fi sharing on the phone");
        if(listener!=null) return DocumentVfs.error("Stop the current link first");
        ConnectivityManager cm=c.getSystemService(ConnectivityManager.class);
        Network net=cm.getActiveNetwork();
        NetworkCapabilities caps=cm.getNetworkCapabilities(net);
        if(caps==null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN))
            return DocumentVfs.error("Connect to trusted Wi-Fi");
        InetAddress address=null;
        for(LinkAddress item:cm.getLinkProperties(net).getLinkAddresses()) {
            if(item.getAddress() instanceof Inet4Address && item.getAddress().isSiteLocalAddress()) address=item.getAddress();
        }
        if(address==null) throw new IOException();
        String path=args.getString("url");
        DocumentVfs.Entry file=PhoneServices.resolve(c,path,false);
        if(file.dir || file.size<0) throw new IOException();
        byte[] key=new byte[32];new SecureRandom().nextBytes(key);
        String route="/"+Registrar.hex(key);
        ServerSocket server=new ServerSocket(0,3,address);
        listener=server;
        long end=enabledUntil;
        Context app=c.getApplicationContext();
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(()->{
            synchronized(LocalLink.class){if(listener==server) stop();}
        },Math.max(1,end-SystemClock.elapsedRealtime()));
        new Thread(()->{
            try {
                while(listener==server && SystemClock.elapsedRealtime()<end) {
                    try(Socket socket=server.accept()) {
                        transfer=socket;
                        socket.setSoTimeout(4000);
                        InputStream in=socket.getInputStream();
                        StringBuilder h=new StringBuilder();
                        for(int n=0;n<4096;n++) {
                            int ch=in.read(); if(ch<0) break;
                            h.append((char)ch);
                            if(ch=='\n' && h.toString().endsWith("\r\n\r\n")) break;
                        }
                        if(!h.toString().startsWith("GET "+route+" HTTP/1.") || !h.toString().endsWith("\r\n\r\n")) continue;
                        DocumentVfs.Entry now=PhoneServices.resolve(app,path,false);
                        if(!now.uri.equals(file.uri) || now.modified!=file.modified || now.size!=file.size) break;
                        try(InputStream data=app.getContentResolver().openInputStream(file.uri)) {
                            OutputStream out=socket.getOutputStream();
                            String header="HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Disposition: attachment; filename*=UTF-8''"+
                                Uri.encode(file.name)+"\r\nContent-Length: "+file.size+"\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
                            out.write(header.getBytes(StandardCharsets.US_ASCII));
                            byte[] buf=new byte[65536]; long left=file.size;
                            while(left>0 && listener==server && SystemClock.elapsedRealtime()<end) {
                                int n=data.read(buf,0,(int)Math.min(left,buf.length));
                                if(n<0) break;
                                out.write(buf,0,n);left-=n;
                            }
                            out.flush();
                        }
                    } catch(SocketTimeoutException ignored) {}
                }
            } catch(Exception ignored) {}
            finally { synchronized(LocalLink.class){if(listener==server) stop();} }
        },"pylon-local-share").start();
        return new JSONObject().put("ok",true).put("url","http://"+address.getHostAddress()+":"+server.getLocalPort()+route)
            .put("expires_in",(end-SystemClock.elapsedRealtime())/1000);
    }
}
