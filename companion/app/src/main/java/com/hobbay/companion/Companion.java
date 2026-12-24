package com.hobbay.companion;

import android.app.Application;
import android.os.Handler;
import android.os.Looper;
import com.hobbay.companion.core.Bridge;
import java.io.IOException;

/** One bridge per process, shared by the settings screen and the accessibility service. */
public final class Companion extends Application {
    Bridge bridge; String problem; ChromeHands hands; Runnable onChange;
    final Handler main = new Handler(Looper.getMainLooper());

    @Override public void onCreate() { super.onCreate(); hands = new ChromeHands(this); start(); }
    void start() {
        if (bridge != null) return;
        try { bridge = new Bridge(Bridge.PORT, hands, new KeyStorePairs(this), () -> main.post(() -> { if (onChange != null) onChange.run(); })); problem = null; }
        catch (IOException e) { problem = "Another app is using the connection Hobbay needs (port " + Bridge.PORT + "). Restart the phone and try again."; }
    }
}
