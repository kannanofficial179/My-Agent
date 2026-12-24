package com.hobbay.companion;

import android.content.Context;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import com.hobbay.companion.core.BridgeError;
import com.hobbay.companion.core.Cancel;

/** The bar over Chrome: what Bobo is doing, Pause, Stop, and the approval question. Bobo can never press it: it is not part of Chrome. */
final class Overlay {
    private static final int INK = 0xFF2B2620, MUTED = 0xFF7A6F60, IVORY = 0xFFFBF7EC, PEACH = 0xFFF6D9C2, GOLD = 0xFFC9973F, RED = 0xFFD92D20;
    private final Companion app; private LinearLayout box, ask; private TextView line, question; private Button pause; private WindowManager wm;
    private volatile Boolean answer; private boolean paused; private Glow.Border border; private Glow.Orb orb; volatile boolean learning; private TextView name;
    Overlay(Companion a) { app = a; }

    private int dp(int v) { return Math.round(v * app.getResources().getDisplayMetrics().density); }
    private GradientDrawable round(int fill, int radius) { GradientDrawable g = new GradientDrawable(); g.setColor(fill); g.setCornerRadius(dp(radius)); return g; }
    private Button button(Context c, String t, int fill, int ink, View.OnClickListener l) {
        Button b = new Button(c); b.setText(t); b.setAllCaps(false); b.setTextColor(ink); b.setBackground(round(fill, 22)); b.setMinHeight(dp(44)); b.setMinimumHeight(dp(44)); b.setPadding(dp(14), 0, dp(14), 0); b.setStateListAnimator(null);
        b.setFilterTouchesWhenObscured(true);          // nothing may be drawn on top to trick a tap
        b.setOnClickListener(l); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2, dp(44)); p.leftMargin = dp(8); b.setLayoutParams(p); return b;
    }
    private void build() {
        BoboService s = BoboService.live; if (s == null || box != null) return;
        box = new LinearLayout(s); box.setOrientation(LinearLayout.VERTICAL); box.setPadding(dp(14), dp(10), dp(10), dp(10));
        GradientDrawable bg = round(IVORY, 22); bg.setStroke(dp(2), GOLD); box.setBackground(bg); box.setElevation(dp(8));
        LinearLayout row = new LinearLayout(s); row.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout words = new LinearLayout(s); words.setOrientation(LinearLayout.VERTICAL);
        name = new TextView(s); name.setTextColor(INK); name.setTypeface(Typeface.DEFAULT_BOLD); name.setTextSize(14);
        line = new TextView(s); line.setTextColor(MUTED); line.setTextSize(13); line.setMaxLines(2); line.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        words.addView(name); words.addView(line); words.setPadding(dp(10), 0, 0, 0);
        orb = new Glow.Orb(s); row.addView(orb, new LinearLayout.LayoutParams(dp(38), dp(38))); row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        pause = button(s, "Pause", PEACH, INK, v -> { boolean p = !paused; new Thread(() -> app.bridge.pause(p)).start(); });
        row.addView(pause);
        // stopping never waits for the screen or the network: the signal is raised on its own thread at once
        row.addView(button(s, "Stop all", RED, 0xFFFFFFFF, v -> new Thread(app.bridge::emergencyStop).start()));
        box.addView(row);
        ask = new LinearLayout(s); ask.setOrientation(LinearLayout.VERTICAL); ask.setPadding(0, dp(10), 0, 0);
        question = new TextView(s); question.setTextColor(INK); question.setTextSize(15); question.setTypeface(Typeface.DEFAULT_BOLD); ask.addView(question);
        LinearLayout keys = new LinearLayout(s); keys.setGravity(Gravity.END); keys.setPadding(0, dp(10), 0, 0);
        keys.addView(button(s, "Don’t allow", PEACH, INK, v -> answer(false))); keys.addView(button(s, "Allow once", GOLD, INK, v -> answer(true)));
        ask.addView(keys); ask.setVisibility(View.GONE); box.addView(ask);
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(-1, -2, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL, PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.BOTTOM; p.y = dp(12); p.setTitle("Hobbay Companion");
        wm = s.getSystemService(WindowManager.class); wm.addView(box, p);
    }
    /** The light round the screen is there only while Bobo is using Chrome, never while it only watches. Touches pass straight through it. */
    private void light(boolean on, Glow.State state) {
        if (orb != null) orb.state(state);
        if (on && border == null && wm != null) {
            Glow.Border b = new Glow.Border(box.getContext());
            WindowManager.LayoutParams p = new WindowManager.LayoutParams(-1, -1, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED, PixelFormat.TRANSLUCENT);
            p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES; p.setTitle("Bobo light");
            wm.addView(b, p); border = b;
        }
        if (border != null) { if (on) border.state(state); else { try { wm.removeView(border); } catch (RuntimeException ignored) { } border = null; } }
    }
    private void answer(boolean yes) { synchronized (this) { answer = yes; notifyAll(); } }

    void show(String text, boolean isPaused) { app.main.post(() -> { build(); if (box == null) return; paused = isPaused; name.setText(busy ? "Bobo is using Chrome" : learning ? "Bobo is learning from this browsing" : "Bobo"); if (text != null) line.setText(text); pause.setText(isPaused ? "Resume" : "Pause"); if (busy) light(true, Glow.stateOf(text, isPaused)); else if (orb != null) orb.state(Glow.State.WORKING); }); }
    void hide() { answer(false); app.main.post(() -> { if (box == null) return; light(false, Glow.State.WORKING); orb = null; try { wm.removeView(box); } catch (RuntimeException ignored) { } box = null; }); }
    void hideLater(String text) { show(text, false); app.main.post(() -> { if (border != null) light(true, text != null && text.startsWith("Done") ? Glow.State.DONE : Glow.State.FAILED); }); app.main.postDelayed(() -> { if (!busy) light(false, Glow.State.WORKING); }, 1300); LinearLayout[] mine = new LinearLayout[1]; app.main.post(() -> mine[0] = box); app.main.postDelayed(() -> { if (box != null && box == mine[0] && !busy) { if (learning) show("Approved sites only", false); else hide(); } }, 6000); }
    volatile boolean busy;
    /** Where the bar is, so a fallback tap can never land on it. */
    Rect bounds() { LinearLayout b = box; Rect r = new Rect(); if (b != null) { int[] at = new int[2]; b.getLocationOnScreen(at); r.set(at[0], at[1], at[0] + b.getWidth(), at[1] + b.getHeight()); } return r; }

    /** Waits up to a minute for a tap. No answer means no. */
    boolean ask(String text, Cancel c) throws BridgeError {
        synchronized (this) { answer = null; }
        app.main.post(() -> { build(); if (box == null) return; question.setText(text); ask.setVisibility(View.VISIBLE); });
        try {
            long end = System.currentTimeMillis() + 60_000;
            synchronized (this) { while (answer == null && !c.isCancelled() && System.currentTimeMillis() < end) try { wait(200); } catch (InterruptedException e) { return false; } }
            if (c.isCancelled()) throw new BridgeError("stopped", "Stopped before this was done.");
            return Boolean.TRUE.equals(answer);
        } finally { app.main.post(() -> { if (box != null) ask.setVisibility(View.GONE); }); }
    }
}
