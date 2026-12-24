package com.hobbay.companion.core;

import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.interfaces.ECPublicKey;
import java.security.spec.*;
import javax.crypto.*;
import javax.crypto.spec.*;

/** Standard primitives only (P-256, PBKDF2, HMAC-SHA256, AES-256-GCM), matching WebCrypto on the other side. */
public final class Crypto {
    private Crypto() {}
    public static final SecureRandom RANDOM = new SecureRandom();
    /** No 0/O/1/I. 8 characters = 40 bits, stretched, and valid once for two minutes. */
    static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    static final int ROUNDS = 100_000;

    public static byte[] utf(String s) { return s.getBytes(StandardCharsets.UTF_8); }
    public static byte[] random(int n) { byte[] b = new byte[n]; RANDOM.nextBytes(b); return b; }
    public static String code() { StringBuilder s = new StringBuilder(); for (int i = 0; i < 8; i++) s.append(ALPHABET.charAt(RANDOM.nextInt(32))); return s.toString(); }
    public static String hex(byte[] b, int n) { StringBuilder s = new StringBuilder(); for (int i = 0; i < n; i++) s.append(String.format("%02x", b[i])); return s.toString(); }
    public static boolean same(byte[] a, byte[] b) { return MessageDigest.isEqual(a, b); }
    public static byte[] hmac(byte[] key, byte[] msg) throws GeneralSecurityException { Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(key, "HmacSHA256")); return m.doFinal(msg); }
    static byte[] concat(byte[]... parts) { ByteArrayOutputStream o = new ByteArrayOutputStream(); for (byte[] p : parts) o.write(p, 0, p.length); return o.toByteArray(); }

    static byte[] stretch(String code, byte[] salt) throws GeneralSecurityException {
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(new PBEKeySpec(code.toCharArray(), salt, ROUNDS, 256)).getEncoded();
    }

    static KeyPair ephemeral() throws GeneralSecurityException { KeyPairGenerator g = KeyPairGenerator.getInstance("EC"); g.initialize(new ECGenParameterSpec("secp256r1")); return g.generateKeyPair(); }
    private static byte[] fixed(BigInteger v) { byte[] b = v.toByteArray(), out = new byte[32]; int n = Math.min(32, b.length); System.arraycopy(b, b.length - n, out, 32 - n, n); return out; }
    static byte[] raw(PublicKey k) { ECPoint w = ((ECPublicKey) k).getW(); return concat(new byte[]{4}, fixed(w.getAffineX()), fixed(w.getAffineY())); }
    static PublicKey parse(byte[] raw, KeyPair like) throws GeneralSecurityException {
        if (raw.length != 65 || raw[0] != 4) throw new InvalidKeyException("point");
        byte[] x = new byte[32], y = new byte[32]; System.arraycopy(raw, 1, x, 0, 32); System.arraycopy(raw, 33, y, 0, 32);
        ECParameterSpec spec = ((ECPublicKey) like.getPublic()).getParams();
        BigInteger bx = new BigInteger(1, x), by = new BigInteger(1, y), p = ((ECFieldFp) spec.getCurve().getField()).getP();
        // reject points that are not on the curve (invalid-curve attack)
        BigInteger rhs = bx.pow(3).add(spec.getCurve().getA().multiply(bx)).add(spec.getCurve().getB()).mod(p);
        if (bx.compareTo(p) >= 0 || by.compareTo(p) >= 0 || !by.multiply(by).mod(p).equals(rhs)) throw new InvalidKeyException("point");
        return KeyFactory.getInstance("EC").generatePublic(new ECPublicKeySpec(new ECPoint(bx, by), spec));
    }
    static byte[] agree(KeyPair mine, PublicKey theirs) throws GeneralSecurityException { KeyAgreement a = KeyAgreement.getInstance("ECDH"); a.init(mine.getPrivate()); a.doPhase(theirs, true); return a.generateSecret(); }

    /** One direction of a session. The counter is the nonce, so a repeated, dropped or reordered frame fails. */
    public static final class Box {
        private final byte[] key; private long n;
        public Box(byte[] key) { this.key = key; }
        private Cipher cipher(int mode, long n) throws GeneralSecurityException {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(mode, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, ByteBuffer.allocate(12).putInt(0).putLong(n).array()));
            return c;
        }
        public synchronized long next() { return n + 1; }
        public synchronized byte[] seal(byte[] plain) throws GeneralSecurityException { return cipher(Cipher.ENCRYPT_MODE, ++n).doFinal(plain); }
        public synchronized byte[] open(long number, byte[] sealed) throws GeneralSecurityException {
            if (number != n + 1) throw new GeneralSecurityException("replay");
            byte[] out = cipher(Cipher.DECRYPT_MODE, number).doFinal(sealed); n = number; return out;
        }
    }
}
