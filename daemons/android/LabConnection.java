package org.pylon.bridge;

import com.neovisionaries.ws.client.*;
import java.io.*;
import java.net.*;
import java.nio.file.Files;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;
import javax.net.ssl.*;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;

final class LabConnection {
    private final SSLContext tls;
    private final String host;

    LabConnection(JSONObject pairing) throws Exception {
        host = pairing.getString("host") + ":18766";
        try (InputStream in = new ByteArrayInputStream(pairing.getString("cert").getBytes(StandardCharsets.US_ASCII))) {
            tls = trustCertificate(in);
        }
    }

    LabConnection(File dir) throws Exception {
        File config = new File(dir, "network-port");
        if (!config.exists()) {
            tls = null;
            host = "127.0.0.1:18765";
            return;
        }
        String target = new String(Files.readAllBytes(config.toPath()), "UTF-8").trim();
        host = target.equals("usb") ? "127.0.0.1:18765" : "10.0.2.2:" + Integer.parseInt(target);
        try (InputStream in = new FileInputStream(new File(dir, "lab.pem"))) {
            tls = trustCertificate(in);
        }
    }

    private static SSLContext trustCertificate(InputStream in) throws Exception {
        KeyStore trust = KeyStore.getInstance(KeyStore.getDefaultType());
        trust.load(null);
        trust.setCertificateEntry("lab", CertificateFactory.getInstance("X.509").generateCertificate(in));
        TrustManagerFactory factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        factory.init(trust);
        SSLContext tls = SSLContext.getInstance("TLS");
        tls.init(null, factory.getTrustManagers(), null);
        return tls;
    }

    JSONObject session(String token, JSONObject registration) throws Exception {
        HttpsURLConnection conn = (HttpsURLConnection)new URL("https://" + host + "/session").openConnection(Proxy.NO_PROXY);
        conn.setSSLSocketFactory(tls.getSocketFactory());
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(6000);
        conn.setReadTimeout(10000);
        conn.setUseCaches(false);
        conn.setDoOutput(true);
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setRequestProperty("Content-Type", "application/json");
        try {
            try (OutputStream out = conn.getOutputStream()) {
                out.write(registration.toString().getBytes(StandardCharsets.UTF_8));
            }
            if (conn.getResponseCode() != 200) throw new IOException("Session unavailable");
            int n = conn.getContentLength();
            if (n <= 0 || n > 8192) throw new IOException("Invalid session length");
            byte[] body = new byte[n];
            try (DataInputStream stream = new DataInputStream(conn.getInputStream())) {
                stream.readFully(body);
            }
            return new JSONObject(new String(body, StandardCharsets.UTF_8));
        } finally {
            conn.disconnect();
        }
    }

    WebSocket socket() throws IOException {
        WebSocketFactory factory = new WebSocketFactory().setConnectionTimeout(5000);
        if (tls != null) factory.setSSLContext(tls);
        return factory.createSocket((tls == null ? "ws://" : "wss://") + host + "/agent");
    }

    HttpURLConnection audio() throws IOException {
        URL url = new URL((tls == null ? "http://" : "https://") + host + "/audio");
        HttpURLConnection conn = (HttpURLConnection)url.openConnection(Proxy.NO_PROXY);
        if (tls != null) ((HttpsURLConnection)conn).setSSLSocketFactory(tls.getSocketFactory());
        return conn;
    }
}
