package org.pylon.bridge;

import android.media.MediaDataSource;
import android.os.SystemClock;
import java.io.IOException;
import org.json.*;

/** One requested block at a time. Closing wakes the extractor before player release. */
final class RelayAudio extends MediaDataSource {
    private final long size;
    final String id;
    private byte[] data;
    private long start = -1, need = -1;
    private boolean closed;
    private static final int BLOCK = 256 * 1024;

    RelayAudio(String id, long bytes) {
        this.id = id;
        size = bytes;
    }

    @Override public long getSize() { return size; }

    @Override public synchronized void close() {
        closed = true;
        need = -1;
        data = null;
        notifyAll();
    }

    synchronized void request(JSONObject result) throws JSONException {
        if (need >= 0) result.put("offset", need).put("length", Math.min(BLOCK, size - need));
    }

    synchronized void supply(JSONObject args) throws JSONException {
        if (closed || need < 0 || args.optLong("offset", -1) != need) return;
        String block = args.optString("data");
        if (block.length() > 350000) return;
        byte[] bytes;
        try { bytes = android.util.Base64.decode(block, android.util.Base64.DEFAULT); }
        catch (IllegalArgumentException invalid) { return; }
        if (bytes.length != Math.min(BLOCK, size - need)) return;
        start = need;
        data = bytes;
        need = -1;
        notifyAll();
    }

    @Override public synchronized int readAt(long pos, byte[] out, int off, int count) throws IOException {
        if (pos < 0 || pos >= size || closed) return -1;
        if (count == 0) return 0;
        long deadline = SystemClock.elapsedRealtime() + 45000;
        while (data == null || pos < start || pos >= start + data.length) {
            if (closed) return -1;
            need = pos;
            long remaining = deadline - SystemClock.elapsedRealtime();
            if (remaining <= 0) throw new IOException("Controller timeout");
            try { wait(remaining); }
            catch (InterruptedException e) { throw new IOException(e); }
        }
        int index = (int)(pos - start);
        int n = Math.min(count, data.length - index);
        System.arraycopy(data, index, out, off, n);
        return n;
    }
}
