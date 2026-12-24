package com.hobbay.companion;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.SweepGradient;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.View;

/** The light round the screen and Bobo's flowing orb, as on Hobbay's own Control screens. Both follow what Bobo is really doing. */
final class Glow {
    enum State { WORKING, MOVING, TYPING, PAUSED, DONE, FAILED }
    static final int BLUE = 0xFF3B9CFF, VIOLET = 0xFF7C5CFF, CYAN = 0xFF22D3EE, GREEN = 0xFF34D399, RED = 0xFFFF4D4F;
    private static final long FRAME = 33;       // 30 pictures a second is smooth here and easy on the battery

    static State stateOf(String text, boolean paused) {
        if (paused) return State.PAUSED; if (text == null) return State.WORKING;
        return text.startsWith("Type") ? State.TYPING : text.matches("(?s)(?:Open|Search|Go |Reload|Switch).*") ? State.MOVING : State.WORKING;
    }
    private static int alpha(int c, float a) { return Color.argb(Math.round(255 * Math.max(0, Math.min(1, a))), Color.red(c), Color.green(c), Color.blue(c)); }

    /** Never touchable: it only shines. */
    static final class Border extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG); private final RectF r = new RectF(); private final Matrix m = new Matrix(); private final float d; private final boolean still;
        private SweepGradient sweep; private State state = State.WORKING; private float turn; private long last;
        Border(Context c) {
            super(c); d = getResources().getDisplayMetrics().density; p.setStyle(Paint.Style.STROKE); setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            still = Settings.Global.getFloat(c.getContentResolver(), Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f;     // the person turned animations off: a steady light
        }
        void state(State s) { if (s != state) { state = s; invalidate(); } }
        @Override protected void onSizeChanged(int w, int h, int ow, int oh) { sweep = new SweepGradient(w / 2f, h / 2f, new int[]{0, 0, VIOLET, BLUE, CYAN, 0xFFEAF8FF, 0}, new float[]{0, .33f, .55f, .78f, .92f, .98f, 1}); }
        private void ring(Canvas c, float width, float inset) { p.setStrokeWidth(width * d); float i = inset * d; r.set(i, i, getWidth() - i, getHeight() - i); c.drawRoundRect(r, 22 * d, 22 * d, p); }
        @Override protected void onDraw(Canvas c) {
            long now = SystemClock.uptimeMillis(); float dt = last == 0 ? 0 : Math.min(.1f, (now - last) / 1000f), s = now / 1000f; last = now;
            boolean over = state == State.DONE || state == State.FAILED, rest = over || state == State.PAUSED || still;
            int tint = state == State.DONE ? GREEN : state == State.FAILED ? RED : BLUE;
            float breath = still || over ? 1 : state == State.TYPING ? .78f + .22f * (float) Math.cos(s * 5.7) : state == State.PAUSED ? .72f + .28f * (float) Math.cos(s * 1.75) : 1;
            float base = (over ? .95f : still ? .85f : state == State.PAUSED ? .5f : state == State.MOVING ? .4f : .3f) * breath;
            // a soft light bleeding inwards, then the frame itself
            p.setShader(null); for (int i = 5; i >= 1; i--) { p.setColor(alpha(tint, .055f * breath)); ring(c, i * 9, 2); }
            p.setColor(alpha(tint, base)); ring(c, 4, 4);
            if (!rest && sweep != null) {
                turn = (turn + dt * 360 / (state == State.MOVING ? 1.1f : state == State.TYPING ? 4 : 5)) % 360; m.setRotate(turn - 90, getWidth() / 2f, getHeight() / 2f); sweep.setLocalMatrix(m); p.setShader(sweep);
                p.setColor(Color.WHITE); p.setAlpha(60); ring(c, 16, 4); p.setAlpha(255); ring(c, 4, 4);
            }
            if (!still && !over) postInvalidateDelayed(FRAME);
        }
    }

    /** Parts, joins and parts again, through the same shapes as the orb in Hobbay (src/transform/manager.ts). It keeps flowing with animations off: a still orb reads as frozen. */
    static final class Orb extends View {
        private static final float[][][] SHAPES = {
            {{-.11f, .26f, .36f}, {.15f, -.25f, .33f}, {.03f, 0, .22f}}, {{-.09f, .09f, .44f}, {.12f, -.10f, .39f}, {.03f, -.06f, .33f}},
            {{-.28f, .17f, .32f}, {.30f, .13f, .26f}, {.02f, -.29f, .32f}}, {{-.13f, .10f, .41f}, {.16f, .07f, .36f}, {.02f, -.15f, .39f}},
            {{-.28f, -.03f, .35f}, {.27f, .08f, .32f}, {0, -.06f, .22f}}, {{-.11f, .03f, .44f}, {.13f, .05f, .40f}, {0, -.10f, .36f}},
            {{-.20f, .24f, .29f}, {.28f, -.06f, .33f}, {-.12f, -.28f, .29f}}, {{-.12f, .12f, .40f}, {.15f, 0, .41f}, {-.04f, -.14f, .38f}}};
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG); private State state = State.WORKING; private double turn; private long last;
        Orb(Context c) { super(c); setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO); }
        void state(State s) { if (s != state) { state = s; invalidate(); } }
        private static float at(int shape, int lobe, int k) { return SHAPES[Math.floorMod(shape, SHAPES.length)][lobe][k]; }
        private static float curve(float f, float a, float b, float c, float d) { return b + .5f * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); }
        private void glow(Canvas c, float x, float y, float r, int in, int mid, int out) { p.setShader(new RadialGradient(x, y, r, new int[]{in, mid, out}, new float[]{0, .62f, 1}, Shader.TileMode.CLAMP)); c.drawCircle(x, y, r, p); }
        @Override protected void onDraw(Canvas c) {
            long now = SystemClock.uptimeMillis(); double dt = last == 0 ? 0 : Math.min(.1, (now - last) / 1000.0); last = now;
            turn += dt * 1.4 * (state == State.MOVING ? 1.6 : state == State.PAUSED ? .12 : state == State.TYPING ? 1 : 1.35);
            int tint = state == State.DONE ? GREEN : state == State.FAILED ? RED : BLUE, deep = Color.rgb(Color.red(tint) * 2 / 5, Color.green(tint) * 2 / 5, Color.blue(tint) * 4 / 5);
            double beat = turn * .7, pos = (beat + .055 * Math.sin((beat - .25) * Math.PI * 2)) * 2; int n = (int) Math.floor(pos); float f = (float) (pos - n), u = Math.min(getWidth(), getHeight()) * .72f, cx = getWidth() / 2f, cy = getHeight() / 2f;
            float[][] l = new float[3][3];
            for (int i = 0; i < 3; i++) for (int k = 0; k < 3; k++) l[i][k] = curve(f, at(n - 1, i, k), at(n, i, k), at(n + 1, i, k), at(n + 2, i, k)) + (k == 2 ? 0 : .04f * (float) Math.sin(turn * (2.8 + .5 * k) + i * 2.1));
            for (float[] b : l) glow(c, cx + b[0] * u, cy - b[1] * u, b[2] * u * 1.35f, alpha(tint, .55f), alpha(tint, .35f), alpha(tint, 0));       // light around it
            for (float[] b : l) glow(c, cx + b[0] * u, cy - b[1] * u, b[2] * u, deep, tint, alpha(tint, 0));
            glow(c, cx - .2f * u, cy - .24f * u, .16f * u, alpha(Color.WHITE, .85f), alpha(Color.WHITE, .3f), alpha(Color.WHITE, 0));
            postInvalidateDelayed(FRAME);
        }
    }
    private Glow() { }
}
