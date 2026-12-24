package com.hobbay.companion.core;

import org.json.JSONObject;

/** What the bridge may ask of the phone. ChromeHands does it for real; the JVM test harness supplies a scripted page. */
public interface Hands {
    /** The element a reference points at right now, or null if it is no longer on the page. */
    final class Target {
        public String label = "", role = "", host = "", title = "";
        public boolean password, editable, pageHasSecrets;
    }
    /** { accessibility, chrome, browsers[], sdk } — read live, never cached. */
    JSONObject status();
    void begin(String goal, String browser, Cancel c) throws BridgeError;
    void end(String summary);
    /** What is on screen: { snap, host, url, title, nodes[], text, notice, error }. */
    JSONObject observe(Cancel c) throws BridgeError;
    Target describe(String ref) throws BridgeError;
    void open(String url, boolean newTab, Cancel c) throws BridgeError;
    void click(String ref, Cancel c) throws BridgeError;
    /** Returns what the field really contains afterwards. */
    String type(String ref, String text, Cancel c) throws BridgeError;
    void enter(String ref, Cancel c) throws BridgeError;
    /** False when the page could not move any further. */
    boolean scroll(String dir, Cancel c) throws BridgeError;
    void nav(String what, Cancel c) throws BridgeError;
    JSONObject tabs(Cancel c) throws BridgeError;
    void switchTab(String title, Cancel c) throws BridgeError;
    /** The page in the tab Bobo opened, if that tab is the one showing; otherwise null. */
    String managedTab() throws BridgeError;
    void closeManagedTab(Cancel c) throws BridgeError;
    /** Shown on the phone itself, over Chrome. Only a real tap on Allow returns true. */
    boolean ask(String text, Cancel c) throws BridgeError;
    void activity(String text, boolean paused);
    /** The page the person is looking at, read once without waiting: { host, url, title, text, secrets, incognito }, or null when it is not a browser tab. */
    JSONObject peek() throws BridgeError;
    /** Shows or hides the Learning sign. */
    void learning(boolean on);
    /** Take everything off the screen: the run is over or was stopped. */
    void clear();
}
