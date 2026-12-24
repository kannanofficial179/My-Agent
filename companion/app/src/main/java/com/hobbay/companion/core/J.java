package com.hobbay.companion.core;

import org.json.JSONException;
import org.json.JSONObject;

/** JSON without checked exceptions (Android's org.json declares them, and none of these can happen with these inputs). */
public final class J {
    private J() {}
    public static JSONObject of(Object... kv) { return add(new JSONObject(), kv); }
    public static JSONObject add(JSONObject o, Object... kv) {
        try { for (int i = 0; i < kv.length; i += 2) o.put((String) kv[i], kv[i + 1]); return o; } catch (JSONException e) { throw new IllegalArgumentException(e); }
    }
    public static String str(JSONObject o, String k) throws BridgeError {
        Object v = o.opt(k); if (!(v instanceof String)) throw new BridgeError("bad_message", "Missing “" + k + "”."); return (String) v;
    }
}
