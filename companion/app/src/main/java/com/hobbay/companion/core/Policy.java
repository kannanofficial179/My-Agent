package com.hobbay.companion.core;

import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * The rules the phone enforces by itself, whatever the web app, the AI model or a web page says.
 * Labels come from web pages, so they are only ever matched against, never obeyed.
 */
public final class Policy {
    private Policy() {}
    private static final int F = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
    private static final Pattern IMPACT = Pattern.compile(
        "\\b(send|submit|post|publish|tweet|reply|comment|share|pay|payment|buy|purchase|order now|place (?:your )?order|book now|subscribe|donate|transfer|withdraw|delete|remove|erase|discard|deactivate|close account|" +
        "sign ?up|register|create account|apply|sign ?in|log ?in|log ?out|sign ?out|confirm|yes|agree|authori[sz]e|grant|allow|approve|save changes|save|update|change password|reset|merge|commit|deploy|install|unfollow|block|report)\\b" +
        "|அனுப்பு|சமர்ப்பி|நீக்கு|வாங்கு|செலுத்து|வெளியிடு|உறுதி|பதிவு செய்", F);
    private static final Pattern HARMLESS = Pattern.compile("^(?:search|find|go|menu|next page|previous page|sort by|filter|update results|allow all cookies|reset filters?)$", F);
    private static final Pattern SECRET = Pattern.compile(
        "pass ?word|pass ?code|passphrase|\\botp\\b|one.?time|verification code|security code|auth(?:entication|enticator)? code|\\b2fa\\b|\\bcvv\\d?\\b|\\bcvc\\b|card (?:number|no)|credit card|debit card|\\bpin\\b(?! ?code)|\\bupi\\b|aadh?aar|\\bssn\\b|social security|account number|\\bpan (?:number|card|no)\\b|private key|seed phrase|recovery (?:code|phrase|key)|api key|access token|கடவுச்சொல்", F);
    private static final Pattern SEARCHY = Pattern.compile("search|find|query|look ?up|தேடு", F);

    public static boolean secret(String label) { return label != null && SECRET.matcher(label).find(); }

    /** Why this press needs the person's own tap, or null when it is ordinary browsing. */
    public static String approvalForClick(Hands.Target t) {
        String l = t.label.trim();
        if (t.role.equals("dialog-button")) return "answer a question from Chrome";
        if (l.isEmpty()) return "press something that has no name";
        if (HARMLESS.matcher(l).matches()) return null;
        // a long link is a headline or a search result ("How to buy a house"), not a control
        boolean link = t.role.equals("link");
        if (IMPACT.matcher(l).find() && !(link && l.length() > 30)) return "press";
        // "Next" or "Continue" beside a card or password field can finish a payment or a login
        if (t.pageHasSecrets && !link) return "press";
        return null;
    }
    /** Enter in a form sends it. Enter in a search box searches. */
    public static boolean approvalForEnter(Hands.Target t) { return t.pageHasSecrets || !SEARCHY.matcher(t.label).find(); }

    private static final Pattern PRIVATE = Pattern.compile("(^|\\.)(mail|webmail|outlook|inbox|messages?|messenger|whatsapp|telegram|signal|teams|slack|discord|accounts?|login|auth|id|vault|passwords?|health|patient)\\.|bank|netbank|paypal|razorpay|paytm|phonepe|stripe|1password|bitwarden|lastpass|/(direct|messages?|inbox|chat|dm|checkout|payments?|account|login|signin|settings)(/|$)", F);
    /** Messages, mail, money and sign-in pages are never used for learning, even on an approved site. */
    public static boolean isPrivate(String host, String url) { return PRIVATE.matcher(host).find() || PRIVATE.matcher(url).find(); }
    /** Web addresses only: no other schemes, no embedded sign-in, nothing on the phone or the home network. */
    public static URI url(String raw) throws BridgeError {
        BridgeError no = new BridgeError("bad_url", "That is not a web address Bobo may open.");
        try {
            if (raw == null || raw.length() > 2000) throw no;
            URI u = new URI(raw); String s = String.valueOf(u.getScheme()).toLowerCase(Locale.ROOT), h = u.getHost();
            if (!(s.equals("https") || s.equals("http")) || h == null || u.getRawUserInfo() != null) throw no;
            h = h.toLowerCase(Locale.ROOT);
            if (h.startsWith("[") || !h.contains(".") || h.endsWith(".local") || h.endsWith(".localhost") || h.matches("[0-9.]+|0x[0-9a-f.x]+")) throw no;
            return u;
        } catch (java.net.URISyntaxException e) { throw no; }
    }
    public static String hostOf(String origin) { try { String h = new URI(origin).getHost(); return h == null ? "" : h.toLowerCase(Locale.ROOT); } catch (Exception e) { return ""; } }
    public static boolean okOrigin(String o) { return o != null && o.length() < 200 && (o.matches("https://[A-Za-z0-9.-]+(:\\d+)?") || o.matches("http://localhost(:\\d+)?")); }
}
