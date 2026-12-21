package org.pylon.bridge;

import android.util.Base64;
import java.io.*;
import java.net.*;
import java.security.*;
import java.security.cert.*;
import javax.net.ssl.*;
import org.json.*;

final class LocalNode {
    final String host,certificate;
    final SSLContext tls;
    LocalNode(JSONObject info) throws Exception {
        host=info.getString("node");
        if(!host.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}")) throw new IOException();
        InetAddress ip=InetAddress.getByName(host);
        if(!ip.isSiteLocalAddress() || !host.equals(ip.getHostAddress())) throw new IOException();
        certificate=info.getString("certificate");
        byte[] data=Base64.decode(certificate,Base64.DEFAULT);
        X509Certificate cert=(X509Certificate)CertificateFactory.getInstance("X.509")
            .generateCertificate(new ByteArrayInputStream(data));
        cert.checkValidity();
        cert.verify(cert.getPublicKey());
        boolean matched=false;
        for(java.util.List<?> alt:cert.getSubjectAlternativeNames())
            if(Integer.valueOf(7).equals(alt.get(0)) && host.equals(alt.get(1))) matched=true;
        if(!matched || cert.getBasicConstraints()>=0) throw new IOException();
        KeyStore trusted=KeyStore.getInstance(KeyStore.getDefaultType());
        trusted.load(null,null);
        trusted.setCertificateEntry("phone",cert);
        TrustManagerFactory factory=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        factory.init(trusted);
        tls=SSLContext.getInstance("TLS");
        tls.init(null,factory.getTrustManagers(),null);
    }
    JSONObject save() throws JSONException {
        return new JSONObject().put("node",host).put("certificate",certificate);
    }
}
