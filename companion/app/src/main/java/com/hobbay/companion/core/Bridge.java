package com.hobbay.companion.core;

import java.io.Closeable;
import java.io.IOException;
import java.security.KeyPair;
import java.util.Base64;
import org.json.JSONObject;

/**
 * Pairing, sessions, and the only path from the web app to Chrome.
 *
 *  - Pairing: P-256 key agreement authenticated by a one-time code the person reads off this phone.
 *  - Session: both sides prove the paired key; every later frame is AES-GCM with a strict counter (no replay, no reordering).
 *  - Stop, pause and disconnect are handled on the socket thread, so they never wait behind the command being carried out.
 *  - High-impact presses need a tap on this phone. The web app can ask for more approvals, never for fewer.
 */
public final class Bridge implements WsServer.Listener, Closeable {
    public static final int PORT = 47821, V = 1;
    public static long CODE_TTL = 120_000, IDLE = 10 * 60_000, MAX_SESSION = 60 * 60_000, PING = 15_000, SAMPLE = 1200, SILENCE = 50_000;
    public interface Observer { void changed(); }

    private final Hands hands; private final PairStore store; private final WsServer server; private final Observer observer;
    private String code; private long codeUntil; private int codeTries;
    private Session session;

    public Bridge(int port, Hands hands, PairStore store, Observer o) throws IOException { this.hands = hands; this.store = store; observer = o; server = new WsServer(port, this); }
    public int port() { return server.port(); }
    private static long now() { return System.currentTimeMillis(); }
    private static String b64(byte[] b) { return Base64.getEncoder().encodeToString(b); }
    private static byte[] b64(JSONObject o, String k) { return Base64.getDecoder().decode(o.optString(k)); }

    // ---------- what the companion's own screen shows and does
    public synchronized String newCode() { code = Crypto.code(); codeUntil = now() + CODE_TTL; codeTries = 0; return code; }
    public synchronized boolean codeActive() { if (code != null && now() > codeUntil) code = null; return code != null; }
    public synchronized boolean connected() { return session != null; }
    public boolean paired() { return store.id() != null; }
    public String origin() { return store.origin(); }
    public boolean armed() { return store.armed(); }
    public void setArmed(boolean on) { store.setArmed(on); if (!on) end("stopped", true); observer.changed(); }
    public void unpair() { end("revoked", false); store.clear(); observer.changed(); }
    /** The red button, wherever it is pressed: stop first, then cut the session and refuse new ones until re-armed. */
    public void emergencyStop() { end("stopped", true); store.setArmed(false); observer.changed(); }
    public void pause(boolean p) { Session s; synchronized (this) { s = session; } if (s != null) s.pause(p, true); }
    /** The Accessibility permission was switched off: nothing can run, so say so and end. */
    public void permissionLost() { end("no_permission", true); observer.changed(); }
    @Override public void close() { end("closing", true); server.close(); }

    private void end(String why, boolean tell) {
        Session s; synchronized (this) { s = session; session = null; }
        if (s == null) return;
        s.cancel(); hands.clear();
        if (tell || why.equals("revoked")) s.event(J.of("ev", "ended", "why", why));
        s.wipe(); s.conn.close(4000); observer.changed();
    }

    // ---------- the wire
    private static final class Hand { KeyPair kp; byte[] key; String nc, ns; boolean pairing; }
    private final java.util.Map<WsServer.Conn, Object> peers = new java.util.concurrent.ConcurrentHashMap<>();
    @Override public void open(WsServer.Conn c) { peers.put(c, new Hand()); }
    @Override public void closed(WsServer.Conn c) {
        Object p = peers.remove(c); boolean mine;
        synchronized (this) { mine = p instanceof Session && session == p; if (mine) session = null; }
        if (p instanceof Session) { ((Session) p).cancel(); ((Session) p).wipe(); }
        if (mine) { hands.clear(); observer.changed(); }      // the web app is gone: nothing may carry on without it
    }
    @Override public void text(WsServer.Conn c, String s) {
        Object p = peers.get(c);
        try {
            if (p instanceof Session) { ((Session) p).receive(s); return; }
            if (s.length() > 4096) throw new BridgeError("bad_message", "Too long.");
            shake(c, (Hand) p, new JSONObject(s));
        } catch (BridgeError e) {
            try { c.send(J.of("t", "error", "code", e.code, "msg", e.getMessage()).toString()); } catch (IOException ignored) { }
            c.close(4001);
        } catch (Exception e) {
            if (p instanceof Session) { synchronized (this) { if (session == p) session = null; } ((Session) p).cancel(); hands.clear(); observer.changed(); }
            c.close(4003);     // a frame that does not authenticate ends the session, never just the frame
        }
    }

    private void shake(WsServer.Conn c, Hand h, JSONObject m) throws Exception {
        JSONObject r = new JSONObject();
        switch (m.optString("t")) {
            case "hello": c.send(J.add(r, "t", "hello", "v", V, "paired", store.id() != null && store.id().equals(m.optString("id"))).toString()); return;
            case "pair": {
                String active; synchronized (this) { active = codeActive() ? code : null; }
                if (active == null) throw new BridgeError("no_code", "Open Hobbay Companion and tap “Get pairing code” first.");
                h.kp = Crypto.ephemeral(); h.nc = J.str(m, "nc"); h.ns = b64(Crypto.random(16)); h.pairing = true;
                byte[] theirs = b64(m, "pub"), mine = Crypto.raw(h.kp.getPublic());
                byte[] shared = Crypto.agree(h.kp, Crypto.parse(theirs, h.kp));
                byte[] stretched = Crypto.stretch(active, Crypto.utf(h.nc + "|" + h.ns));
                h.key = Crypto.hmac(stretched, Crypto.concat(Crypto.utf("hobbay-pair|" + c.origin + "|"), shared, theirs, mine));
                c.send(J.add(r, "t", "pair", "pub", b64(mine), "ns", h.ns).toString()); return;
            }
            case "pair2": {
                if (!h.pairing || h.key == null) throw new BridgeError("bad_message", "Out of order.");
                boolean ok = Crypto.same(Crypto.hmac(h.key, Crypto.utf("cli")), b64(m, "mac"));
                synchronized (this) {
                    if (!codeActive()) throw new BridgeError("no_code", "That code has expired. Get a new one.");
                    if (!ok) { if (++codeTries >= 5) code = null; throw new BridgeError("wrong_code", "That code is not right."); }
                    code = null;               // used once
                }
                end("replaced", true);
                String id = Crypto.hex(Crypto.hmac(h.key, Crypto.utf("id")), 8);
                store.save(id, h.key, c.origin); store.setArmed(true);
                c.send(J.add(r, "t", "paired", "id", id, "mac", b64(Crypto.hmac(h.key, Crypto.utf("srv")))).toString());
                h.key = null; h.pairing = false; observer.changed(); return;
            }
            case "auth": {
                if (store.id() == null || !store.id().equals(m.optString("id")) || !c.origin.equals(store.origin())) throw new BridgeError("not_paired", "This Hobbay is not paired with the companion.");
                if (!store.armed()) throw new BridgeError("disarmed", "Connections are switched off in Hobbay Companion after a stop. Turn them back on there first.");
                h.nc = J.str(m, "nc"); h.ns = b64(Crypto.random(16));
                if (h.nc.length() < 20 || h.nc.length() > 64) throw new BridgeError("bad_message", "Bad nonce.");
                c.send(J.add(r, "t", "auth", "ns", h.ns, "mac", b64(store.hmac(Crypto.utf("s|" + h.nc + "|" + h.ns + "|" + c.origin)))).toString()); return;
            }
            case "auth2": {
                if (h.ns == null || h.pairing || !Crypto.same(store.hmac(Crypto.utf("c|" + h.nc + "|" + h.ns + "|" + c.origin)), b64(m, "mac"))) throw new BridgeError("not_paired", "This Hobbay could not prove it is paired.");
                if (!store.armed()) throw new BridgeError("disarmed", "Connections are switched off in Hobbay Companion.");
                end("replaced", true);
                Session s = new Session(c, store.hmac(Crypto.utf("kc|" + h.nc + "|" + h.ns)), store.hmac(Crypto.utf("ks|" + h.nc + "|" + h.ns)));
                peers.put(c, s); synchronized (this) { session = s; }
                c.timeout(0); s.event(J.of("ev", "ready", "status", hands.status(), "expires", s.started + MAX_SESSION));
                WsServer.thread("bridge-heartbeat", s::heartbeat); observer.changed(); return;
            }
            default: throw new BridgeError("bad_message", "Unknown message.");
        }
    }

    /** One authenticated connection. */
    private final class Session {
        final WsServer.Conn conn; private Crypto.Box in, out; final long started = now();
        private volatile long heard = now(), used = now(); private long lastId;
        private volatile java.util.Set<String> sites = java.util.Collections.emptySet(); private boolean watching;
        private Cancel cancel = new Cancel(); private boolean busy, dead;
        Session(WsServer.Conn c, byte[] kc, byte[] ks) { conn = c; in = new Crypto.Box(kc); out = new Crypto.Box(ks); }

        synchronized void cancel() { cancel.cancel(); }
        synchronized void wipe() { dead = true; sites = java.util.Collections.emptySet(); cancel.cancel(); in = null; out = null; }
        void event(JSONObject o) {
            try { synchronized (this) { if (out == null) return; long n = out.next(); conn.send(J.of("t", "x", "n", n, "d", b64(out.seal(Crypto.utf(o.toString())))).toString()); } }
            catch (Exception e) { conn.drop(); }
        }
        void heartbeat() {
            while (true) {
                try { Thread.sleep(PING); } catch (InterruptedException e) { return; }
                synchronized (this) { if (dead) return; }
                long t = now();
                if (t - heard > SILENCE) { cancel(); conn.drop(); return; }
                if (t - used > IDLE || t - started > MAX_SESSION) { synchronized (Bridge.this) { if (session != this) return; } end("expired", true); return; }
                event(J.of("ev", "ping"));
            }
        }
        /** Reports the person's own browsing, on approved sites only. Nothing is sent, not even the address, for any other page. */
        private void watch() {
            String last = "", at = "", body = "", stale = null;
            while (true) {
                try { Thread.sleep(SAMPLE); } catch (InterruptedException e) { return; }
                boolean skip; synchronized (this) { if (dead || sites.isEmpty()) { watching = false; break; } skip = busy || cancel.isPaused(); }
                if (skip) continue;
                try {
                    JSONObject p = hands.peek(); String now = "";
                    // While a page changes, the address can already be the new one with the old page still under it. Wait until both have
                    // moved on, so text from a page that was not approved is never sent under the address of one that was.
                    String addr = p == null ? "" : p.optString("host") + "|" + p.optString("url"), content = p == null ? "" : p.optString("title") + "|" + p.optString("text");
                    boolean settled = addr.equals(at) && !content.equals(stale);
                    if (!addr.equals(at)) stale = body; else if (settled) stale = null;
                    at = addr; body = content;
                    if (settled && p != null && !p.optBoolean("secrets") && !p.optBoolean("incognito")) {
                        String host = p.optString("host"), url = p.optString("url").replaceFirst("[?#].*$", "");
                        if (allowed(host) && !own(host) && !Policy.isPrivate(host, url)) {
                            used = now(); String text = p.optString("text"); if (text.length() > 700) text = text.substring(0, 700);
                            now = host + url + p.optString("title") + text;
                            if (!now.equals(last)) event(J.of("ev", "seen", "host", host, "url", url, "title", p.optString("title"), "text", text));
                        }
                    }
                    // leaving is reported without saying where to, so time is not counted against the wrong page
                    if (now.isEmpty() && !last.isEmpty()) event(J.of("ev", "seen", "host", "", "url", "", "title", "", "text", ""));
                    last = now;
                } catch (BridgeError | RuntimeException e) { /* Chrome is closed or changing; look again next time */ }
            }
            hands.learning(false);
        }
        private boolean allowed(String host) { for (String s : sites) if (host.equals(s) || host.endsWith("." + s)) return true; return false; }
        void pause(boolean p, boolean tell) { synchronized (this) { cancel.setPaused(p); } hands.activity(null, p); if (tell) event(J.of("ev", p ? "paused" : "resumed")); }

        void receive(String s) throws Exception {
            JSONObject f = new JSONObject(s); Crypto.Box box; synchronized (this) { box = in; }
            if (box == null) return;
            JSONObject m = new JSONObject(new String(box.open(f.getLong("n"), b64(f, "d")), "UTF-8"));
            heard = now(); String c = J.str(m, "c");
            // these jump the queue
            switch (c) {
                case "pong": return;
                case "estop": emergencyStop(); return;
                case "stop": synchronized (this) { cancel.cancel(); cancel = new Cancel(); } hands.clear(); reply(m, null, new JSONObject()); return;
                case "pause": pause(true, false); return;
                case "resume": pause(false, false); return;
                case "unpair": unpair(); return;
                case "bye": end("bye", false); return;
                default: break;
            }
            long id = m.getLong("id");
            if (id <= lastId) throw new BridgeError("replay", "Repeated command.");
            lastId = id; used = now();
            if (c.equals("status")) { reply(m, null, hands.status()); return; }
            final Cancel k;
            synchronized (this) {
                if (busy) { reply(m, new BridgeError("busy", "Still doing the previous step."), null); return; }
                if (Math.abs(now() - m.optLong("ts")) > 30_000) { reply(m, new BridgeError("stale", "That command arrived too late."), null); return; }
                busy = true; k = cancel;
            }
            WsServer.thread("bridge-work", () -> {
                JSONObject r = null; BridgeError e = null;
                try { k.check(); r = run(c, m.optJSONObject("p") == null ? new JSONObject() : m.getJSONObject("p"), k); }
                catch (BridgeError x) { e = x; } catch (Exception x) { e = new BridgeError("failed", "The phone could not do that (" + x.getClass().getSimpleName() + ")."); }
                synchronized (this) { busy = false; }
                reply(m, e, r);
            });
        }
        private void reply(JSONObject m, BridgeError e, JSONObject r) {
            JSONObject o = J.of("id", m.optLong("id"), "ok", e == null);
            event(e == null ? J.add(o, "r", r == null ? new JSONObject() : r) : J.add(o, "code", e.code, "msg", e.getMessage()));
        }

        private JSONObject run(String c, JSONObject p, Cancel k) throws Exception {
            if (!hands.status().optBoolean("accessibility")) throw new BridgeError("no_permission", "The companion’s Accessibility permission is off.");
            JSONObject r = new JSONObject();
            switch (c) {
                case "watch": {
                    java.util.Set<String> s = new java.util.HashSet<>(); org.json.JSONArray a = p.optJSONArray("sites");
                    for (int i = 0; a != null && i < Math.min(50, a.length()); i++) { String h = a.optString(i).toLowerCase(java.util.Locale.ROOT).replaceFirst("^www\\.", ""); if (h.matches("[a-z0-9-]+(\\.[a-z0-9-]+)+")) s.add(h); }
                    boolean start; synchronized (this) { sites = s; start = !s.isEmpty() && !watching; if (start) watching = true; }
                    if (!s.isEmpty()) hands.learning(true); if (start) WsServer.thread("bridge-watch", this::watch);
                    return J.add(r, "watching", s.size());
                }
                case "begin": hands.begin(p.optString("goal"), p.optString("browser"), k); return r;
                case "end": hands.end(p.optString("summary")); return r;
                case "say": hands.activity(p.optString("text"), k.isPaused()); return r;
                case "ask": return J.add(r, "allowed", hands.ask(J.str(p, "text"), k));
                case "observe": { JSONObject o = hands.observe(k); return own(o.optString("host")) ? J.of("own", true, "host", o.optString("host"), "snap", o.optString("snap"), "title", "Hobbay", "nodes", new org.json.JSONArray()) : o; }
                case "open": { String u = Policy.url(J.str(p, "url")).toString(); if (own(Policy.hostOf(u))) throw ownError(); k.check(); hands.open(u, p.optBoolean("newTab"), k); return r; }
                case "click": { target(p, k, 'c'); k.check(); hands.click(J.str(p, "ref"), k); return r; }
                case "type": {
                    target(p, k, 't'); String text = J.str(p, "text"); if (text.length() > 4000) throw new BridgeError("too_long", "That is too much text for one field.");
                    k.check(); J.add(r, "value", hands.type(J.str(p, "ref"), text, k)); return r;
                }
                case "enter": { target(p, k, 'e'); k.check(); hands.enter(J.str(p, "ref"), k); return r; }
                case "scroll": k.check(); return J.add(r, "moved", hands.scroll(p.optString("dir", "down"), k));
                case "nav": { String w = J.str(p, "what"); if (!w.matches("back|forward|reload")) throw new BridgeError("bad_message", "Unknown navigation."); k.check(); hands.nav(w, k); return r; }
                case "tabs": k.check(); return hands.tabs(k);
                case "switchTab": k.check(); hands.switchTab(J.str(p, "title"), k); return r;
                case "closeTab": {
                    String t = hands.managedTab(); if (t == null) throw new BridgeError("not_managed", "The tab on screen is not one Bobo opened, so it was left alone.");
                    if (!hands.ask("Close this tab that Bobo opened?\n“" + t + "”", k)) throw new BridgeError("declined", "You did not allow that.");
                    if (!t.equals(hands.managedTab())) throw new BridgeError("changed", "The tab changed while you were deciding, so nothing was closed.");
                    k.check(); hands.closeManagedTab(k); return r;
                }
                default: throw new BridgeError("unsupported", "The companion has no “" + c.replaceAll("[^a-zA-Z]", "") + "” action.");
            }
        }
        private boolean own(String host) { return !host.isEmpty() && host.equalsIgnoreCase(Policy.hostOf(store.origin())); }
        private BridgeError ownError() { return new BridgeError("own_app", "Bobo does not operate Hobbay itself through Chrome."); }

        /** Looks at the real element, refuses secrets, gets the person's tap when needed, then makes sure it is still the same element. */
        private void target(JSONObject p, Cancel k, char how) throws BridgeError {
            String ref = J.str(p, "ref"); Hands.Target t = hands.describe(ref);
            if (t == null) throw new BridgeError("gone", "That is no longer on the page.");
            if (t.host.isEmpty()) throw new BridgeError("no_address", "Chrome’s address bar is hidden, so the site could not be confirmed.");
            if (own(t.host)) throw ownError();
            if (how != 'c' && !t.editable) throw new BridgeError("not_a_field", "That is not a text field.");
            if (how != 'c' && (t.password || Policy.secret(t.label))) throw new BridgeError("sensitive", "That field is for a password, code, card or ID. Bobo never fills those in; please type it yourself.");
            String extra = p.optString("approve"), text = null, name = t.label.length() > 60 ? t.label.substring(0, 60) + "…" : t.label;
            String why = how == 'c' ? Policy.approvalForClick(t) : how == 'e' && Policy.approvalForEnter(t) ? "enter" : null;
            if (why != null || !extra.isEmpty())
                text = how == 'e' ? "Send this form on " + t.host + "?" : how == 't' ? "Type into “" + name + "” on " + t.host + "?" : why == null || why.equals("press") ? "Press “" + name + "” on " + t.host + "?" : "Let Bobo " + why + " on " + t.host + "?" + (name.isEmpty() ? "" : "\n“" + name + "”");
            if (text == null) return;
            event(J.of("ev", "approval", "text", text));
            boolean ok = hands.ask(text, k);
            event(J.of("ev", ok ? "approved" : "declined"));
            if (!ok) throw new BridgeError("declined", "You did not allow that, so it was not done.");
            Hands.Target again = hands.describe(ref);
            if (again == null || !again.label.equals(t.label) || !again.host.equals(t.host) || !again.role.equals(t.role)) throw new BridgeError("changed", "The page changed while you were deciding, so nothing was pressed.");
        }
    }
}
