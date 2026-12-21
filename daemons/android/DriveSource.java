package org.pylon.bridge;

import android.content.Context;
import android.net.Uri;
import androidx.media3.common.C;
import androidx.media3.datasource.BaseDataSource;
import androidx.media3.datasource.DataSpec;
import com.google.android.gms.auth.api.identity.*;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Tasks;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.TimeUnit;
import org.json.*;

/** Media3 reads from Drive on its loader thread. Never accept a caller-supplied URL. */
class DriveSource extends BaseDataSource {
    static final String SCOPE = "https://www.googleapis.com/auth/drive.readonly";
    static AuthorizationRequest request() {
        return AuthorizationRequest.builder()
                .setRequestedScopes(Collections.singletonList(new Scope(SCOPE))).build();
    }

    private final Context context;
    private final String file, version, md5;
    private final long size;
    private long position, remaining;
    private byte[] block;
    private int index;
    private Uri uri;

    DriveSource(Context context, JSONObject item) {
        super(true);
        this.context = context.getApplicationContext();
        file = item.optString("file_id");
        version = item.optString("version");
        md5 = item.optString("md5");
        size = item.optLong("size");
        if (!file.matches("[A-Za-z0-9_-]{1,256}") || !version.matches("[0-9]{1,25}") ||
                !md5.matches("[a-fA-F0-9]{32}") || size <= 0 || size > 2147483648L)
            throw new IllegalArgumentException("Invalid Drive descriptor");
    }

    @Override public long open(DataSpec spec) throws IOException {
        transferInitializing(spec);
        if (spec.position < 0 || spec.position > size) throw new EOFException();
        uri = spec.uri;
        position = spec.position;
        remaining = size - position;
        if (spec.length != C.LENGTH_UNSET) remaining = Math.min(spec.length, remaining);
        block = null;
        transferStarted(spec);
        return remaining;
    }

    @Override public Uri getUri() { return uri; }

    @Override public int read(byte[] target, int off, int len) throws IOException {
        if (len == 0) return 0;
        if (remaining == 0) return C.RESULT_END_OF_INPUT;
        if (block == null || index == block.length) {
            int count = (int)Math.min(remaining, position == 0 ? 256 * 1024 : 2 * 1024 * 1024);
            block = fetch(position, count);
            index = 0;
        }
        int n = Math.min(len, block.length - index);
        System.arraycopy(block, index, target, off, n);
        position += n;
        remaining -= n;
        index += n;
        bytesTransferred(n);
        return n;
    }

    HttpURLConnection connect(String suffix, String token) throws IOException {
        URL url = new URL("https://www.googleapis.com/drive/v3/files/" + file +
                "?supportsAllDrives=true&" + suffix);
        HttpURLConnection conn = (HttpURLConnection)url.openConnection();
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setRequestProperty("Accept-Encoding", "identity");
        conn.setUseCaches(false);
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(30000);
        return conn;
    }

    private void check(String token) throws IOException, JSONException {
        HttpURLConnection conn = connect("fields=id,size,version,md5Checksum,trashed,capabilities(canDownload)", token);
        try {
            if (conn.getResponseCode() != 200) throw new IOException("Drive metadata unavailable");
            try (InputStream in = conn.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[1024];
                for (int n; (n = in.read(buf)) != -1;) {
                    if (out.size() + n > 16384) throw new IOException("Unexpected metadata");
                    out.write(buf, 0, n);
                }
                JSONObject meta = new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
                if (!file.equals(meta.getString("id")) || size != meta.getLong("size") ||
                        !version.equals(meta.getString("version")) || meta.getBoolean("trashed") ||
                        !md5.equalsIgnoreCase(meta.getString("md5Checksum")) ||
                        !meta.getJSONObject("capabilities").getBoolean("canDownload"))
                    throw new IOException("Drive file changed or unavailable");
            }
        } finally { conn.disconnect(); }
    }

    String authorize() throws Exception {
        AuthorizationResult grant = Tasks.await(Identity.getAuthorizationClient(context)
                .authorize(request()), 25, TimeUnit.SECONDS);
        String token = grant.getAccessToken();
        if (grant.hasResolution() || token == null || !grant.getGrantedScopes().contains(SCOPE))
            throw new IOException("Authorize Drive on Android");
        return token;
    }

    private byte[] fetch(long start, int count) throws IOException {
        try {
            String token = authorize();
            check(token);
            long end = start + count - 1;
            HttpURLConnection conn = connect("alt=media", token);
            byte[] bytes = new byte[count];
            try {
                conn.setRequestProperty("Range", "bytes=" + start + "-" + end);
                String span = "bytes " + start + "-" + end + "/" + size;
                if (conn.getResponseCode() != 206 || !span.equals(conn.getHeaderField("Content-Range")))
                    throw new IOException("Invalid Drive range");
                try (DataInputStream in = new DataInputStream(conn.getInputStream())) {
                    in.readFully(bytes);
                    if (in.read() != -1) throw new IOException("Unexpected range length");
                }
            } finally { conn.disconnect(); }
            check(token);
            return bytes;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new InterruptedIOException();
        } catch (IOException e) {
            throw e;
        } catch (Exception e) {
            throw new IOException("Drive authorization or metadata unavailable");
        }
    }

    @Override public void close() {
        block = null;
        if (uri != null) {
            uri = null;
            transferEnded();
        }
    }
}
