package com.hobbay.companion.core;

/** The stop signal. Every primitive checks it immediately before touching Chrome, and every wait ends at once when it fires. */
public final class Cancel {
    private boolean cancelled, paused;
    public synchronized void cancel() { cancelled = true; paused = false; notifyAll(); }
    public synchronized void setPaused(boolean p) { if (!cancelled) { paused = p; notifyAll(); } }
    public synchronized boolean isCancelled() { return cancelled; }
    public synchronized boolean isPaused() { return paused; }
    /** Call right before each real action: holds while paused, throws once stopped. */
    public synchronized void check() throws BridgeError {
        while (paused && !cancelled) try { wait(); } catch (InterruptedException e) { cancelled = true; }
        if (cancelled) throw new BridgeError("stopped", "Stopped before this was done.");
    }
    public synchronized void sleep(long ms) throws BridgeError {
        long end = System.nanoTime() / 1_000_000 + ms;
        for (long left = ms; left > 0 && !cancelled; left = end - System.nanoTime() / 1_000_000)
            try { wait(left); } catch (InterruptedException e) { cancelled = true; }
        if (cancelled) throw new BridgeError("stopped", "Stopped before this was done.");
    }
}
