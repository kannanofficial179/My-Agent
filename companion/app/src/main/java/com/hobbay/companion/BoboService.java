package com.hobbay.companion;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Intent;
import android.view.accessibility.AccessibilityEvent;

/** Android starts this only after the person switches it on in Accessibility settings. It hears events from the browsers in ChromeHands.BROWSERS and no other app. */
public final class BoboService extends AccessibilityService {
    static volatile BoboService live;
    /** The last browser screen that opened: an installed web app (such as Hobbay) is Chrome too, but it is not a browser tab. */
    static volatile String screen = "";

    @Override protected void onServiceConnected() { live = this; Companion c = (Companion) getApplication(); c.start(); if (c.onChange != null) c.onChange.run(); }
    @Override public void onAccessibilityEvent(AccessibilityEvent e) {
        if (e.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && e.getClassName() != null && ChromeHands.isBrowser(e.getPackageName())) {
            String n = e.getClassName().toString(); if (n.contains("Activity") || n.endsWith(".Main")) screen = n;
        }
    }
    /** Chrome only describes a page fully to a service that asks for all of its events, so that is asked for during a session and given up after it. */
    void session(boolean on) {
        AccessibilityServiceInfo i = getServiceInfo(); if (i == null) return;
        i.eventTypes = on ? AccessibilityEvent.TYPES_ALL_MASK : AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED; setServiceInfo(i);
    }
    @Override public void onInterrupt() { }
    @Override public boolean onUnbind(Intent i) { gone(); return super.onUnbind(i); }
    @Override public void onDestroy() { gone(); super.onDestroy(); }
    private void gone() { if (live != this) return; Companion c = (Companion) getApplication(); c.hands.clear(); live = null; if (c.bridge != null) { new Thread(c.bridge::permissionLost).start(); } }
}
