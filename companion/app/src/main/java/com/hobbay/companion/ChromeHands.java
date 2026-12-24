package com.hobbay.companion;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Path;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Browser;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction;
import android.view.accessibility.AccessibilityWindowInfo;
import com.hobbay.companion.core.*;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/** Reads and operates real Chrome through Android's accessibility tree. Never touches any other package, and never reads a password field. */
final class ChromeHands implements Hands {
    /** The approved browsers. A package not in this list is never read or touched. */
    static final List<String> BROWSERS = Arrays.asList("com.android.chrome", "com.chrome.beta", "com.chrome.dev", "com.chrome.canary");
    static boolean isBrowser(CharSequence p) { return p != null && BROWSERS.contains(p.toString()); }
    private static final int MAX_NODES = 350, MAX_TEXT = 14_000;

    private final Companion app; private final Overlay overlay;
    private String browser = "com.android.chrome"; private int snap;
    private Map<String, AccessibilityNodeInfo> refs = new HashMap<>(); private Map<String, Target> seen = new HashMap<>();
    private String lastHost = "", lastTitle = "", managed = null; private boolean pageSecrets;
    ChromeHands(Companion a) { app = a; overlay = new Overlay(a); }

    private BoboService service() throws BridgeError { BoboService s = BoboService.live; if (s == null) throw new BridgeError("no_permission", "The companion’s Accessibility permission is off."); return s; }
    private boolean installed(String p) { try { return app.getPackageManager().getApplicationInfo(p, 0).enabled; } catch (PackageManager.NameNotFoundException e) { return false; } }

    @Override public JSONObject status() {
        JSONArray b = new JSONArray(); for (String p : BROWSERS) if (installed(p)) b.put(p);
        return J.of("accessibility", BoboService.live != null, "chrome", b.length() > 0, "browsers", b, "sdk", Build.VERSION.SDK_INT);
    }

    // ---------- finding Chrome's window
    private AccessibilityNodeInfo root() throws BridgeError {
        AccessibilityNodeInfo found = null;
        for (AccessibilityWindowInfo w : service().getWindows()) {
            if (w.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) continue;
            AccessibilityNodeInfo r = w.getRoot(); if (r == null || !browser.contentEquals(String.valueOf(r.getPackageName()))) continue;
            if (w.isActive() || found == null) found = r;
        }
        return found;
    }
    private AccessibilityNodeInfo id(AccessibilityNodeInfo r, String name) { List<AccessibilityNodeInfo> l = r == null ? null : r.findAccessibilityNodeInfosByViewId(browser + ":id/" + name); return l == null || l.isEmpty() ? null : l.get(0); }
    private boolean isTabScreen(AccessibilityNodeInfo r) {
        if (r == null) return false;
        if (id(r, "url_bar") != null || id(r, "toolbar") != null || id(r, "tab_switcher_button") != null) return true;
        String s = BoboService.screen; return s.endsWith(".Main") || s.contains("Tabbed");
    }
    private AccessibilityNodeInfo need() throws BridgeError {
        AccessibilityNodeInfo r = root(); if (!isTabScreen(r)) throw new BridgeError("chrome_not_front", "Chrome is closed or not on screen."); return r;
    }
    private AccessibilityNodeInfo waitFor(java.util.concurrent.Callable<AccessibilityNodeInfo> f, long ms, Cancel c) throws BridgeError {
        long end = System.currentTimeMillis() + ms;
        while (true) { try { AccessibilityNodeInfo n = f.call(); if (n != null) return n; } catch (BridgeError e) { throw e; } catch (Exception ignored) { } if (System.currentTimeMillis() > end) return null; c.sleep(150); }
    }

    @Override public void begin(String goal, String b, Cancel c) throws BridgeError {
        browser = isBrowser(b) && installed(b) ? b : null;
        if (browser == null) for (String p : BROWSERS) if (installed(p)) { browser = p; break; }
        if (browser == null) { browser = BROWSERS.get(0); throw new BridgeError("no_chrome", "Google Chrome is not installed or is disabled on this phone."); }
        overlay.busy = true; service().session(true);
        if (!isTabScreen(root())) {
            Intent i = app.getPackageManager().getLaunchIntentForPackage(browser); if (i == null) throw new BridgeError("no_chrome", "Google Chrome could not be opened.");
            c.check(); service().startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            if (waitFor(() -> { AccessibilityNodeInfo r = root(); return isTabScreen(r) ? r : null; }, 8000, c) == null) throw new BridgeError("chrome_not_front", "Chrome did not come to the front.");
        }
        overlay.show(goal, false);
    }
    private void quiet() { overlay.busy = false; BoboService s = BoboService.live; if (s != null) s.session(overlay.learning); }
    @Override public void end(String summary) { quiet(); overlay.hideLater(summary); }
    @Override public void clear() { overlay.learning = false; quiet(); overlay.hide(); refs = new HashMap<>(); seen = new HashMap<>(); }
    @Override public void activity(String t, boolean p) { if (overlay.busy || overlay.learning) overlay.show(t, p); }
    @Override public boolean ask(String t, Cancel c) throws BridgeError { return overlay.ask(t, c); }

    // ---------- reading
    private static String s(CharSequence c) { return c == null ? "" : c.toString().replaceAll("[\\s\\u00a0]+", " ").trim(); }
    private static AccessibilityNodeInfo web(AccessibilityNodeInfo n, int depth) {
        if (n == null || depth > 25) return null;
        if ("android.webkit.WebView".contentEquals(String.valueOf(n.getClassName())) && n.isVisibleToUser()) return n;
        for (int i = 0; i < n.getChildCount(); i++) { AccessibilityNodeInfo f = web(n.getChild(i), depth + 1); if (f != null) return f; }
        return null;
    }
    private String title(AccessibilityNodeInfo w) { String t = s(w.getText()); return t.isEmpty() ? s(w.getContentDescription()) : t; }
    private String address(AccessibilityNodeInfo r) { AccessibilityNodeInfo u = id(r, "url_bar"); return u == null || u.isFocused() ? "" : s(u.getText()); }
    private static String host(String a) {
        String t = a.replaceFirst("^[a-z]+://", "").replaceFirst("[/?#].*$", "").replaceFirst(":\\d+$", "").toLowerCase(Locale.ROOT);
        return t.matches("[^\\s@]+\\.[^\\s@]+") || t.equals("localhost") ? t : "";
    }
    /** The address bar may slide away while scrolling; the last site is trusted only while the page title is unchanged. */
    private String hostNow(AccessibilityNodeInfo r, String title) { String h = host(address(r)); if (h.isEmpty()) return title.equals(lastTitle) && !title.isEmpty() ? lastHost : ""; lastHost = h; lastTitle = title; return h; }

    private final class Reader {
        final JSONArray nodes = new JSONArray(); final StringBuilder text = new StringBuilder(); final Map<String, AccessibilityNodeInfo> r = new HashMap<>(); final Map<String, Target> t = new HashMap<>();
        int visited; boolean cut, secrets; String host, title;

        String inner(AccessibilityNodeInfo n, int depth) {
            StringBuilder b = new StringBuilder(); if (depth > 12) return "";
            for (int i = 0; i < n.getChildCount() && b.length() < 160; i++) { AccessibilityNodeInfo k = n.getChild(i); if (k == null || k.isPassword()) continue; String own = s(k.getText()); if (own.isEmpty()) own = s(k.getContentDescription()); if (own.isEmpty()) own = inner(k, depth + 1); if (!own.isEmpty() && b.indexOf(own) < 0) b.append(b.length() > 0 ? " " : "").append(own); }
            return b.toString();
        }
        String extra(AccessibilityNodeInfo n, String k) { Bundle b = n.getExtras(); return b == null ? "" : s(b.getCharSequence("AccessibilityNodeInfo." + k)); }
        String role(AccessibilityNodeInfo n) {
            String c = String.valueOf(n.getClassName()), chrome = extra(n, "chromeRole").toLowerCase(Locale.ROOT), d = extra(n, "roleDescription").toLowerCase(Locale.ROOT);
            if (n.isEditable() || c.endsWith("EditText")) return "field";
            if (chrome.equals("link") || d.contains("link") || !extra(n, "targetUrl").isEmpty()) return "link";
            if (c.endsWith("CheckBox") || c.endsWith("Switch")) return "checkbox"; if (c.endsWith("RadioButton")) return "radio"; if (c.endsWith("Spinner")) return "select";
            if (chrome.contains("tab") && !chrome.contains("table")) return "tab"; if (chrome.contains("menuitem") || c.endsWith("MenuItem")) return "menuitem"; if (chrome.contains("option")) return "option";
            if (n.isHeading() || chrome.equals("heading") || d.startsWith("heading")) return "heading";
            if (c.endsWith("Button") || chrome.contains("button")) return "button";
            return "";
        }
        void add(AccessibilityNodeInfo n, String role, String label, String value) {
            if (nodes.length() >= MAX_NODES) { cut = true; return; }
            String ref = snap + ":" + r.size(); r.put(ref, n);
            Target x = new Target(); x.label = label; x.role = role; x.host = host; x.title = title; x.password = n.isPassword(); x.editable = role.equals("field"); t.put(ref, x);
            boolean hidden = x.password || (x.editable && Policy.secret(label)); secrets |= hidden;
            JSONObject o = J.of("r", ref, "t", role, "n", cap(label, 140)); if (hidden) J.add(o, "secret", true); else if (!value.isEmpty()) J.add(o, "v", cap(value, 300));
            String url = extra(n, "targetUrl"); if (!url.isEmpty() && url.length() < 600) J.add(o, "u", url);
            if (n.isCheckable()) J.add(o, "on", n.isChecked()); if (n.isSelected()) J.add(o, "sel", true); if (!n.isEnabled()) J.add(o, "off", true); if (!n.isVisibleToUser()) J.add(o, "far", true);
            nodes.put(o);
        }
        void line(String s) { if (s.isEmpty()) return; if (text.length() + s.length() > MAX_TEXT) { cut = true; return; } text.append(s).append('\n'); nodes.put(J.of("t", "text", "n", cap(s, 600))); }
        void walk(AccessibilityNodeInfo n, int depth) {
            if (n == null || depth > 70 || ++visited > 6000) { cut |= n != null; return; }
            String role = role(n), own = s(n.getText()), label = s(n.getContentDescription()); boolean act = n.isClickable() || n.getActionList().contains(AccessibilityAction.ACTION_CLICK);
            if (role.equals("field")) {
                String name = label.isEmpty() ? Build.VERSION.SDK_INT >= 26 ? s(n.getHintText()) : "" : label; if (name.isEmpty()) name = s(n.getViewIdResourceName()).replaceAll(".*[:/]", "").replaceAll("[_-]+", " ");
                boolean hint = Build.VERSION.SDK_INT >= 26 && n.isShowingHintText(); add(n, role, name, n.isPassword() || hint ? "" : own); return;
            }
            if (!role.isEmpty() && !role.equals("heading")) { String name = label.isEmpty() ? own.isEmpty() ? inner(n, 0) : own : label; if (name.isEmpty() && n.getChildCount() == 0 && !act) return; add(n, role, name, ""); if (role.equals("select") || n.getChildCount() == 0 || role.equals("link") || role.equals("button")) return; }
            else if (role.equals("heading")) { String name = own.isEmpty() ? inner(n, 0) : own; nodes.put(J.of("t", "heading", "n", cap(name, 200))); text.append(cap(name, 200)).append('\n'); links(n, 0); return; }
            else if (n.getChildCount() == 0) { line(own.isEmpty() ? label : own); return; }
            for (int i = 0; i < n.getChildCount(); i++) walk(n.getChild(i), depth + 1);
        }
        /** A heading's words are already recorded; keep the link inside it. */
        void links(AccessibilityNodeInfo n, int depth) { if (depth > 6) return; for (int i = 0; i < n.getChildCount(); i++) { AccessibilityNodeInfo k = n.getChild(i); if (k == null) continue; if (role(k).equals("link")) { String l = s(k.getContentDescription()); add(k, "link", l.isEmpty() ? inner(k, 0).isEmpty() ? s(k.getText()) : inner(k, 0) : l, ""); } else links(k, depth + 1); } }
    }
    private static String cap(String s, int n) { return s.length() > n ? s.substring(0, n) + "…" : s; }

    private Reader read() throws BridgeError {
        AccessibilityNodeInfo top = need(), w = web(top, 0); Reader r = new Reader(); r.title = w == null ? "" : title(w); r.host = hostNow(top, r.title);
        if (w != null) for (int i = 0; i < w.getChildCount(); i++) r.walk(w.getChild(i), 0);
        // questions Chrome itself is asking (downloads, permissions, alerts): always need the person's own approval to answer
        for (String b : new String[]{"positive_button", "negative_button", "button_primary", "button_secondary"}) { AccessibilityNodeInfo n = id(top, b); if (n != null && n.isVisibleToUser()) r.add(n, "dialog-button", s(n.getText()), ""); }
        return r;
    }
    @Override public void learning(boolean on) { overlay.learning = on; if (overlay.busy) return; BoboService s = BoboService.live; if (s != null) s.session(on); if (on) overlay.show("Approved sites only", false); else overlay.hide(); }
    @Override public JSONObject peek() throws BridgeError {
        AccessibilityNodeInfo top = root(); if (!isTabScreen(top)) return null;
        AccessibilityNodeInfo w = web(top, 0); if (w == null) return null;
        String t = title(w), h = hostNow(top, t); if (h.isEmpty()) return null;
        boolean incognito = id(top, "incognito_badge") != null || id(top, "incognito_indicator") != null || id(top, "location_bar_incognito_badge") != null;
        Glance g = new Glance(); if (!incognito) g.walk(w, 0);
        return J.of("host", h, "url", address(top), "title", cap(t, 200), "text", g.text.toString(), "secrets", g.secret, "incognito", incognito);
    }
    /** Only what is visible right now, and never what is typed in a field. */
    private static final class Glance {
        final StringBuilder text = new StringBuilder(); boolean secret; int visited;
        void walk(AccessibilityNodeInfo n, int depth) {
            if (n == null || secret || depth > 60 || ++visited > 2500) return;
            if (n.isPassword()) { secret = true; return; }
            if (n.isEditable()) { secret = Policy.secret(s(n.getContentDescription()) + " " + s(n.getHintText())); return; }
            if (n.getChildCount() == 0 && n.isVisibleToUser() && text.length() < 700) { String x = s(n.getText()); if (x.isEmpty()) x = s(n.getContentDescription()); if (x.length() > 2) text.append(x).append('\n'); }
            for (int i = 0; i < n.getChildCount(); i++) walk(n.getChild(i), depth + 1);
        }
    }
    private static final Pattern ERR = Pattern.compile("\\b(?:ERR|DNS_PROBE|NET)_[A-Z_]{3,60}\\b|This site can’t be reached|No internet|Aw, Snap");

    @Override public JSONObject observe(Cancel c) throws BridgeError {
        // settled = two identical reads in a row; a page that never settles is reported as still loading
        String before = null; Reader r = null; boolean loading = true; long end = System.currentTimeMillis() + 9000;
        while (System.currentTimeMillis() < end) {
            c.check(); snap++; r = read(); String now = r.title + r.nodes.length() + ":" + r.text.length() + ":" + r.text.toString().hashCode();
            if (r.nodes.length() > 0 && now.equals(before)) { loading = false; break; }
            before = now; c.sleep(500);
        }
        if (r == null) { snap++; r = read(); }
        refs = r.r; seen = r.t; pageSecrets = r.secrets; for (Target t : seen.values()) t.pageHasSecrets = pageSecrets;
        if (managed != null && managed.isEmpty()) managed = r.title + "\n" + r.host;
        AccessibilityNodeInfo top = need(); StringBuilder notice = new StringBuilder();
        for (String b : new String[]{"modal_dialog_title", "modal_dialog_message", "message_title", "message_description", "infobar_message", "snackbar_message"}) { AccessibilityNodeInfo n = id(top, b); if (n != null) notice.append(s(n.getText())).append(' '); }
        Matcher e = ERR.matcher(r.text);
        return J.of("snap", String.valueOf(snap), "host", r.host, "url", address(top), "title", cap(r.title, 200), "nodes", r.nodes, "loading", loading, "cut", r.cut, "notice", cap(notice.toString().trim(), 300), "error", e.find() ? e.group() : "");
    }

    // ---------- acting
    @Override public Target describe(String ref) throws BridgeError {
        AccessibilityNodeInfo n = refs.get(ref); Target t = seen.get(ref); if (n == null || t == null || !n.refresh() || !isBrowser(n.getPackageName())) return null;
        AccessibilityNodeInfo top = need(), w = web(top, 0); Reader r = new Reader(); Target x = new Target();
        String label = s(n.getContentDescription()), own = s(n.getText());
        x.role = t.role.equals("dialog-button") ? t.role : r.role(n); x.password = n.isPassword(); x.editable = x.role.equals("field"); x.pageHasSecrets = pageSecrets; x.title = w == null ? "" : title(w); x.host = hostNow(top, x.title);
        x.label = x.editable ? t.label : !label.isEmpty() ? label : !own.isEmpty() ? own : r.inner(n, 0);
        // the page swapped the words under us: treat it as a different element
        return x.label.equals(t.label) ? x : null;
    }
    private AccessibilityNodeInfo node(String ref) throws BridgeError { AccessibilityNodeInfo n = refs.get(ref); need(); if (n == null || !n.refresh()) throw new BridgeError("gone", "That is no longer on the page."); return n; }

    @Override public void open(String url, boolean newTab, Cancel c) throws BridgeError {
        // our own application id makes Chrome reuse the tab Bobo opened, and never one of the person's
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(browser).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra(Browser.EXTRA_APPLICATION_ID, app.getPackageName());
        if (newTab) i.putExtra(Browser.EXTRA_CREATE_NEW_TAB, true);
        c.check();
        try { service().startActivity(i); } catch (android.content.ActivityNotFoundException e) { throw new BridgeError("no_chrome", "Google Chrome is not installed or is disabled on this phone."); }
        managed = ""; lastTitle = ""; lastHost = "";
        c.sleep(900);
        if (waitFor(() -> { AccessibilityNodeInfo r = root(); return isTabScreen(r) ? r : null; }, 8000, c) == null) throw new BridgeError("chrome_not_front", "Chrome did not come to the front.");
    }
    @Override public void click(String ref, Cancel c) throws BridgeError {
        AccessibilityNodeInfo n = node(ref); if (!n.isEnabled()) throw new BridgeError("disabled", "That control is switched off on the page right now.");
        boolean moved = !n.isVisibleToUser() && n.performAction(AccessibilityAction.ACTION_SHOW_ON_SCREEN.getId()); if (moved) c.sleep(350);
        c.check(); if (n.performAction(AccessibilityNodeInfo.ACTION_CLICK)) { c.sleep(500); return; }
        // the page did not expose a click: tap the middle of the element itself, never a remembered position
        n = node(ref); Rect b = new Rect(); n.getBoundsInScreen(b);
        if (!n.isVisibleToUser() || b.isEmpty() || overlay.bounds().contains(b.centerX(), b.centerY())) throw new BridgeError("not_clickable", "That could not be pressed.");
        Path p = new Path(); p.moveTo(b.centerX(), b.centerY()); c.check();
        if (!service().dispatchGesture(new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(p, 0, 60)).build(), null, null)) throw new BridgeError("not_clickable", "That could not be pressed.");
        c.sleep(600);
    }
    @Override public String type(String ref, String text, Cancel c) throws BridgeError {
        AccessibilityNodeInfo n = node(ref); if (n.isPassword()) throw new BridgeError("sensitive", "Bobo never fills in passwords.");
        n.performAction(AccessibilityNodeInfo.ACTION_FOCUS); Bundle b = new Bundle(); b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        c.check(); if (!n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b)) throw new BridgeError("not_a_field", "The page did not accept text there.");
        c.sleep(350); n = node(ref); return n.isPassword() ? "" : s(n.getText());
    }
    @Override public void enter(String ref, Cancel c) throws BridgeError {
        if (Build.VERSION.SDK_INT < 30) throw new BridgeError("unsupported", "Pressing Enter needs Android 11 or newer. Use the page’s own button instead.");
        AccessibilityNodeInfo n = node(ref); c.check(); if (!n.performAction(AccessibilityAction.ACTION_IME_ENTER.getId())) throw new BridgeError("not_clickable", "The page did not accept Enter there."); c.sleep(700);
    }
    private AccessibilityNodeInfo scroller(AccessibilityNodeInfo n, AccessibilityNodeInfo best, int depth) {
        if (n == null || depth > 40) return best;
        if (n.isScrollable() && n.isVisibleToUser()) { Rect a = new Rect(), b = new Rect(); n.getBoundsInScreen(a); if (best != null) best.getBoundsInScreen(b); if (best == null || a.width() * a.height() > b.width() * b.height()) best = n; }
        for (int i = 0; i < n.getChildCount(); i++) best = scroller(n.getChild(i), best, depth + 1);
        return best;
    }
    @Override public boolean scroll(String dir, Cancel c) throws BridgeError {
        AccessibilityNodeInfo w = web(need(), 0); if (w == null) throw new BridgeError("no_page", "There is no web page on screen."); AccessibilityNodeInfo t = scroller(w, null, 0); if (t == null) return false;
        boolean down = dir.equals("down") || dir.equals("bottom"), far = dir.equals("top") || dir.equals("bottom"), any = false;
        for (int i = 0; i < (far ? 40 : 1); i++) { c.check(); if (!t.performAction(down ? AccessibilityNodeInfo.ACTION_SCROLL_FORWARD : AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD)) break; any = true; c.sleep(far ? 180 : 450); }
        return any;
    }
    private void press(AccessibilityNodeInfo n, Cancel c) throws BridgeError { c.check(); if (n == null || !n.performAction(AccessibilityNodeInfo.ACTION_CLICK)) throw new BridgeError("unsupported", "This version of Chrome does not offer that control to the companion."); }
    private AccessibilityNodeInfo named(AccessibilityNodeInfo n, Pattern p, int depth) {
        if (n == null || depth > 25 || "android.webkit.WebView".contentEquals(String.valueOf(n.getClassName()))) return null;
        if (n.isClickable() && (p.matcher(s(n.getContentDescription())).matches() || p.matcher(s(n.getText())).matches())) return n;
        for (int i = 0; i < n.getChildCount(); i++) { AccessibilityNodeInfo f = named(n.getChild(i), p, depth + 1); if (f != null) return f; }
        return null;
    }
    private AccessibilityNodeInfo anyWindow(Pattern p) throws BridgeError { for (AccessibilityWindowInfo w : service().getWindows()) { AccessibilityNodeInfo r = w.getRoot(); if (r != null && browser.contentEquals(String.valueOf(r.getPackageName()))) { AccessibilityNodeInfo f = named(r, p, 0); if (f != null) return f; } } return null; }

    @Override public void nav(String what, Cancel c) throws BridgeError {
        AccessibilityNodeInfo top = need();
        if (what.equals("back")) { c.check(); service().performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK); c.sleep(700); return; }
        Pattern p = Pattern.compile(what.equals("forward") ? "(?i)(go )?forward" : "(?i)(refresh|reload)( page)?");
        press(id(top, "menu_button"), c); AccessibilityNodeInfo b = waitFor(() -> anyWindow(p), 2500, c);
        if (b == null || !b.isEnabled()) { service().performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK); throw new BridgeError(b == null ? "unsupported" : "nowhere", b == null ? "Chrome’s menu did not offer that (Chrome must be in English for this one)." : "There is no page to go forward to."); }
        press(b, c); c.sleep(700);
    }

    // ---------- tabs: only through Chrome's own tab switcher, so only what the person could see there
    private List<AccessibilityNodeInfo> cards(Cancel c) throws BridgeError {
        press(id(need(), "tab_switcher_button"), c); c.sleep(700);
        AccessibilityNodeInfo r = root(); List<AccessibilityNodeInfo> l = r == null ? null : r.findAccessibilityNodeInfosByViewId(browser + ":id/tab_title"); return l == null ? new ArrayList<>() : l;
    }
    private void leaveSwitcher(Cancel c) throws BridgeError { service().performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK); c.sleep(500); }
    @Override public JSONObject tabs(Cancel c) throws BridgeError { JSONArray a = new JSONArray(); try { for (AccessibilityNodeInfo n : cards(c)) a.put(cap(s(n.getText()), 120)); } finally { leaveSwitcher(c); } return J.of("tabs", a); }
    @Override public void switchTab(String title, Cancel c) throws BridgeError {
        List<AccessibilityNodeInfo> hit = new ArrayList<>(); String want = title.toLowerCase(Locale.ROOT); for (AccessibilityNodeInfo n : cards(c)) if (s(n.getText()).toLowerCase(Locale.ROOT).contains(want)) hit.add(n);
        if (hit.size() != 1) { leaveSwitcher(c); throw new BridgeError(hit.isEmpty() ? "gone" : "ambiguous", hit.isEmpty() ? "No visible tab has that name." : "More than one tab has that name."); }
        AccessibilityNodeInfo n = hit.get(0); while (n != null && !n.isClickable()) n = n.getParent(); press(n, c); lastTitle = ""; lastHost = ""; c.sleep(700);
    }
    @Override public String managedTab() throws BridgeError {
        if (managed == null || managed.isEmpty()) return null;
        AccessibilityNodeInfo top = need(), w = web(top, 0); if (w == null) return null; String t = title(w); return managed.equals(t + "\n" + hostNow(top, t)) ? t : null;
    }
    @Override public void closeManagedTab(Cancel c) throws BridgeError {
        String t = managedTab(); if (t == null) throw new BridgeError("not_managed", "That tab is not one Bobo opened.");
        cards(c); Pattern p = Pattern.compile("(?i)close " + Pattern.quote(t) + "( tab)?"); AccessibilityNodeInfo top = root(); List<AccessibilityNodeInfo> hit = new ArrayList<>(); all(top, p, hit, 0);
        if (hit.size() != 1) { leaveSwitcher(c); throw new BridgeError("ambiguous", "Bobo could not tell exactly which tab to close, so it closed none."); }
        press(hit.get(0), c); managed = null; c.sleep(600);
    }
    private void all(AccessibilityNodeInfo n, Pattern p, List<AccessibilityNodeInfo> out, int depth) { if (n == null || depth > 25) return; if (n.isClickable() && p.matcher(s(n.getContentDescription())).matches()) out.add(n); for (int i = 0; i < n.getChildCount(); i++) all(n.getChild(i), p, out, depth + 1); }
}
