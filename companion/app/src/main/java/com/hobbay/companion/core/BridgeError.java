package com.hobbay.companion.core;

/** A refusal or failure the web app can explain to the person. `code` is stable; the message never holds page text. */
public class BridgeError extends Exception {
    public final String code;
    public BridgeError(String code, String message) { super(message); this.code = code; }
}
