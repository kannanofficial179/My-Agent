package com.hobbay.companion.core;

/** Where the pairing lives. On Android the key sits in the Android Keystore and cannot be read back, only used. */
public interface PairStore {
    void save(String id, byte[] key, String origin) throws Exception;
    void clear();
    /** Null when nothing is paired. */
    String id();
    String origin();
    byte[] hmac(byte[] message) throws Exception;
    /** Off after an emergency stop, until the person turns connections back on in the companion. */
    boolean armed();
    void setArmed(boolean on);
}
