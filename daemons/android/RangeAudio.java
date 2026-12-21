package org.pylon.bridge;

import android.media.MediaDataSource;
import java.io.DataInputStream;
import java.io.IOException;
import java.net.HttpURLConnection;

/** Read only the current, laptop-selected track. Keep one bounded block in RAM. */
final class RangeAudio extends MediaDataSource {
    private final String token;
    private final long size;
    private final byte[] block = new byte[512 * 1024];
    private long start = -1;
    private int length;
    private volatile boolean closed;

    private final LabConnection connection;

    RangeAudio(String token, long size, LabConnection connection) {
        this.connection = connection;
        this.token = token;
        this.size = size;
    }

    @Override public long getSize() { return size; }
    @Override public void close() { closed = true; }

    @Override public synchronized int readAt(long position, byte[] buffer, int offset, int count)
            throws IOException {
        if (closed || position < 0 || position >= size) return -1;
        if (count == 0) return 0;
        if (start < 0 || position < start || position >= start + length) {
            int n = (int)Math.min(size - position, block.length);
            long end = position + n - 1;
            HttpURLConnection conn = connection.audio();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(45000);
            conn.setUseCaches(false);
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("Range", "bytes=" + position + "-" + end);
            start = -1;
            try {
                String range = "bytes " + position + "-" + end + "/" + size;
                if (conn.getResponseCode() != 206 || !range.equals(conn.getHeaderField("Content-Range")))
                    throw new IOException("Audio range unavailable");
                try (DataInputStream stream = new DataInputStream(conn.getInputStream())) {
                    stream.readFully(block, 0, n);
                }
                start = position;
                length = n;
            } finally {
                conn.disconnect();
            }
        }
        int index = (int)(position - start);
        int copied = Math.min(count, length - index);
        System.arraycopy(block, index, buffer, offset, copied);
        return copied;
    }
}
