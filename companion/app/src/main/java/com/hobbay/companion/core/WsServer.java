package com.hobbay.companion.core;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;

/** A minimal WebSocket server on 127.0.0.1 only. Other devices cannot reach it; other apps and sites on the phone must still authenticate. */
public final class WsServer implements Closeable {
    public interface Listener { void open(Conn c); void text(Conn c, String s); void closed(Conn c); }
    static final int MAX = 64 * 1024, MAX_CONNS = 6;
    private final ServerSocket server; private final Listener listener; private final AtomicInteger open = new AtomicInteger();
    private final Set<Conn> conns = Collections.synchronizedSet(new HashSet<>());

    public WsServer(int port, Listener l) throws IOException {
        listener = l; server = new ServerSocket(); server.setReuseAddress(true);
        server.bind(new InetSocketAddress(InetAddress.getByAddress(new byte[]{127, 0, 0, 1}), port), 8);
        thread("bridge-accept", this::accept);
    }
    static void thread(String name, Runnable r) { Thread t = new Thread(r, name); t.setDaemon(true); t.start(); }
    public int port() { return server.getLocalPort(); }
    @Override public void close() { try { server.close(); } catch (IOException ignored) { } synchronized (conns) { for (Conn c : new ArrayList<>(conns)) c.drop(); } }

    private void accept() {
        while (!server.isClosed()) try {
            Socket s = server.accept();
            if (open.get() >= MAX_CONNS) { s.close(); continue; }
            open.incrementAndGet();
            thread("bridge-conn", () -> { try { serve(s); } finally { open.decrementAndGet(); try { s.close(); } catch (IOException ignored) { } } });
        } catch (IOException e) { /* closed, or one bad connection */ }
    }

    private void serve(Socket s) {
        Conn c = null;
        try {
            s.setTcpNoDelay(true); s.setSoTimeout(10_000);
            InputStream in = new BufferedInputStream(s.getInputStream()); OutputStream out = s.getOutputStream();
            Map<String, String> h = new HashMap<>(); String first = line(in);
            for (String l; !(l = line(in)).isEmpty(); ) { int i = l.indexOf(':'); if (i > 0) h.put(l.substring(0, i).trim().toLowerCase(Locale.ROOT), l.substring(i + 1).trim()); if (h.size() > 60) return; }
            String key = h.get("sec-websocket-key"), origin = h.get("origin");
            // the Host check stops a web page from reaching this port through a rebound DNS name
            if (!first.startsWith("GET / ") || key == null || !"websocket".equalsIgnoreCase(h.get("upgrade")) || !("127.0.0.1:" + port()).equals(h.get("host")) || !Policy.okOrigin(origin)) {
                out.write("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.US_ASCII)); return;
            }
            String accept = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)));
            out.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII)); out.flush();
            c = new Conn(s, out, origin); conns.add(c); listener.open(c); c.read(in);
        } catch (Exception e) { /* a broken peer: just close */ } finally { if (c != null) { conns.remove(c); listener.closed(c); } }
    }
    private static String line(InputStream in) throws IOException {
        StringBuilder b = new StringBuilder();
        for (int c; (c = in.read()) != '\n'; ) { if (c < 0 || b.length() > 4096) throw new IOException("header"); if (c != '\r') b.append((char) c); }
        return b.toString();
    }

    public final class Conn {
        public final String origin; private final Socket socket; private final OutputStream out;
        Conn(Socket s, OutputStream o, String origin) { socket = s; out = o; this.origin = origin; }
        /** Unauthenticated peers are dropped if they go quiet; a session relies on the heartbeat instead. */
        public void timeout(int ms) { try { socket.setSoTimeout(ms); } catch (SocketException ignored) { } }
        public void drop() { try { socket.close(); } catch (IOException ignored) { } }
        public void close(int code) { try { frame(8, new byte[]{(byte) (code >> 8), (byte) code}); } catch (IOException ignored) { } drop(); }
        public void send(String s) throws IOException { frame(1, s.getBytes(StandardCharsets.UTF_8)); }
        private synchronized void frame(int op, byte[] d) throws IOException {
            ByteArrayOutputStream b = new ByteArrayOutputStream(d.length + 10); b.write(0x80 | op);
            if (d.length < 126) b.write(d.length); else if (d.length < 65536) { b.write(126); b.write(d.length >> 8); b.write(d.length); } else { b.write(127); for (int i = 7; i >= 0; i--) b.write((int) ((long) d.length >> (8 * i))); }
            b.write(d, 0, d.length); out.write(b.toByteArray()); out.flush();
        }
        private void read(InputStream raw) throws IOException {
            DataInputStream in = new DataInputStream(raw); ByteArrayOutputStream msg = new ByteArrayOutputStream();
            while (true) {
                int a = in.readUnsignedByte(), b = in.readUnsignedByte(), op = a & 15; long len = b & 127;
                if (len == 126) len = in.readUnsignedShort(); else if (len == 127) len = in.readLong();
                if ((b & 128) == 0 || len < 0 || len > MAX || msg.size() + len > MAX) { close(1009); return; }
                byte[] mask = new byte[4]; in.readFully(mask); byte[] d = new byte[(int) len]; in.readFully(d);
                for (int i = 0; i < d.length; i++) d[i] ^= mask[i & 3];
                if (op == 8) { close(1000); return; }
                if (op == 9) { frame(10, d); continue; }
                if (op == 10) continue;
                if (op > 1) { close(1003); return; }
                msg.write(d);
                if ((a & 128) != 0) { String s = msg.toString("UTF-8"); msg.reset(); listener.text(this, s); }
            }
        }
    }
}
