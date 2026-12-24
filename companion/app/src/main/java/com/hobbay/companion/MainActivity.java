package com.hobbay.companion;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** The companion's only screen: permission, pairing, connections on/off, and a way to end it all. */
public final class MainActivity extends Activity {
    private static final int INK = 0xFF2B2620, MUTED = 0xFF6E6354, IVORY = 0xFFF6F3EA, CARD = 0xFFFFFDF7, PEACH = 0xFFF6D9C2, GOLD = 0xFFC9973F, RED = 0xFFD92D20;
    private Companion app; private LinearLayout list; private String code; private long codeEnd;
    private final Runnable tick = this::render;

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private GradientDrawable round(int c, int r) { GradientDrawable g = new GradientDrawable(); g.setColor(c); g.setCornerRadius(dp(r)); return g; }
    private TextView text(String s, int size, int color, boolean bold) { TextView t = new TextView(this); t.setText(s); t.setTextSize(size); t.setTextColor(color); if (bold) t.setTypeface(Typeface.DEFAULT_BOLD); t.setPadding(0, dp(3), 0, dp(3)); return t; }
    private LinearLayout card(String title, String body) {
        LinearLayout c = new LinearLayout(this); c.setOrientation(LinearLayout.VERTICAL); c.setBackground(round(CARD, 22)); c.setPadding(dp(18), dp(14), dp(18), dp(16));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.bottomMargin = dp(12); list.addView(c, p); c.addView(text(title, 17, INK, true)); if (body != null) c.addView(text(body, 14, MUTED, false)); return c;
    }
    private void button(LinearLayout c, String s, int fill, int ink, boolean on, View.OnClickListener l) {
        Button b = new Button(this); b.setText(s); b.setAllCaps(false); b.setTextColor(ink); b.setTextSize(15); b.setBackground(round(fill, 24)); b.setEnabled(on); b.setAlpha(on ? 1f : .45f); b.setStateListAnimator(null); b.setOnClickListener(l);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, dp(50)); p.topMargin = dp(10); c.addView(b, p);
    }
    private void bg(Runnable r) { new Thread(() -> { r.run(); app.main.post(this::render); }).start(); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); app = (Companion) getApplication(); app.start();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);       // the pairing code stays out of screenshots and recordings
        ScrollView sc = new ScrollView(this); sc.setBackgroundColor(IVORY); sc.setFitsSystemWindows(true);
        list = new LinearLayout(this); list.setOrientation(LinearLayout.VERTICAL); list.setPadding(dp(18), dp(24), dp(18), dp(40)); sc.addView(list); setContentView(sc);
    }
    @Override protected void onResume() { super.onResume(); app.onChange = this::render; render(); }
    @Override protected void onPause() { super.onPause(); app.onChange = null; app.main.removeCallbacks(tick); }

    private void render() {
        app.main.removeCallbacks(tick); list.removeAllViews(); boolean on = BoboService.live != null, ready = app.bridge != null;
        list.addView(text("Hobbay Companion", 26, INK, true));
        TextView intro = text("A small bridge that lets Bobo, inside your Hobbay web app, use Google Chrome on this phone while you watch.", 15, MUTED, false); intro.setPadding(0, 0, 0, dp(16)); list.addView(intro);
        if (!ready) { card("The bridge could not start", app.problem); return; }

        LinearLayout a = card(on ? "1. Accessibility permission is on" : "1. Turn on the Accessibility permission",
            "Android only lets an app read and press things in Chrome with this permission. The companion uses it for Google Chrome and nothing else. It never reads password fields and keeps no page contents.\n\n" +
            (on ? "To withdraw it, switch “Hobbay Companion” off in the same place." : "Choose Installed apps, then Hobbay Companion, then switch it on. If Android says the setting is restricted: open this app’s App info, tap the three dots, choose Allow restricted settings, then try again."));
        button(a, on ? "Open Accessibility settings" : "Turn on in Android settings", on ? PEACH : GOLD, INK, true, v -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)));

        boolean paired = app.bridge.paired(), showing = code != null && app.bridge.codeActive() && System.currentTimeMillis() < codeEnd; if (!showing) code = null;
        LinearLayout p = card(paired && !showing ? "2. Paired with " + app.bridge.origin() : "2. Pair with Hobbay", showing ? "Type this in Hobbay: Settings, Chromium Control, Pair device." : paired ? "Only this address can connect. Pairing again replaces it." : "Get a code, then type it in Hobbay under Settings, Chromium Control. Give it to nobody else.");
        if (showing) { TextView t = text(code.substring(0, 4) + " " + code.substring(4), 34, INK, true); t.setTypeface(Typeface.MONOSPACE, Typeface.BOLD); t.setPadding(0, dp(10), 0, dp(4)); p.addView(t); p.addView(text("Works once, for " + Math.max(0, (codeEnd - System.currentTimeMillis()) / 1000) + " more seconds.", 14, MUTED, false)); app.main.postDelayed(tick, 1000); }
        button(p, showing ? "Get a new code" : "Get pairing code", showing ? PEACH : GOLD, INK, on, v -> { code = app.bridge.newCode(); codeEnd = System.currentTimeMillis() + com.hobbay.companion.core.Bridge.CODE_TTL; render(); });
        if (paired) button(p, "Remove pairing", PEACH, INK, true, v -> bg(app.bridge::unpair));

        if (!paired) return;
        boolean armed = app.bridge.armed(), live = app.bridge.connected();
        LinearLayout s = card(live ? "3. Hobbay is connected" : armed ? "3. Ready for Hobbay to connect" : "3. Connections are off", armed ? "Hobbay can start a session after you turn on Chromium Access there. A session ends by itself after 10 quiet minutes, or after one hour." : "Browser control was stopped for safety. Nothing can connect until you turn this back on.");
        if (!armed) button(s, "Allow Hobbay to connect again", GOLD, INK, on, v -> bg(() -> app.bridge.setArmed(true)));
        else button(s, "Emergency stop", RED, 0xFFFFFFFF, true, v -> bg(app.bridge::emergencyStop));
    }
}
