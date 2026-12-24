package com.hobbay.companion;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyProperties;
import android.security.keystore.KeyProtection;
import com.hobbay.companion.core.PairStore;
import java.security.KeyStore;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

/** The paired key is imported into the Android Keystore: this app can use it, but nothing can read it back out. */
final class KeyStorePairs implements PairStore {
    private static final String ALIAS = "hobbay-pair";
    private final SharedPreferences prefs;
    KeyStorePairs(Context c) { prefs = c.getSharedPreferences("bridge", Context.MODE_PRIVATE); }
    private static KeyStore ks() throws Exception { KeyStore k = KeyStore.getInstance("AndroidKeyStore"); k.load(null); return k; }

    @Override public void save(String id, byte[] key, String origin) throws Exception {
        ks().setEntry(ALIAS, new KeyStore.SecretKeyEntry(new SecretKeySpec(key, "HmacSHA256")), new KeyProtection.Builder(KeyProperties.PURPOSE_SIGN).setDigests(KeyProperties.DIGEST_SHA256).build());
        prefs.edit().putString("id", id).putString("origin", origin).commit();
    }
    @Override public void clear() { try { ks().deleteEntry(ALIAS); } catch (Exception ignored) { } prefs.edit().clear().commit(); }
    @Override public String id() { return prefs.getString("id", null); }
    @Override public String origin() { return prefs.getString("origin", null); }
    @Override public byte[] hmac(byte[] m) throws Exception { Mac mac = Mac.getInstance("HmacSHA256"); mac.init((SecretKey) ks().getKey(ALIAS, null)); return mac.doFinal(m); }
    @Override public boolean armed() { return prefs.getBoolean("armed", false); }
    @Override public void setArmed(boolean on) { prefs.edit().putBoolean("armed", on).commit(); }
}
