# Hobbay Companion (Android)

Hobbay is a web app, and a web app cannot see or press anything in Chrome. This small optional app can, through Android's Accessibility service, but only when you connect Hobbay to it. Hobbay works without it.

## Install

1. Copy `app/build/outputs/apk/debug/app-debug.apk` to the phone, open it, and allow the installation. It needs Android 9 or newer and Google Chrome.
2. Open **Hobbay Companion** and follow its steps to turn on its Accessibility service. If Android 13 or newer says the setting is restricted, open the app's **App info**, tap the three dots, choose **Allow restricted settings**, and try again.
3. In the companion, press **Get pairing code**. The code works once, for two minutes, and ties the companion to the Hobbay address that uses it.
4. In Hobbay, in Chrome on the same phone, open **Settings → Chromium Control**, enter the code, read the warning and turn on access. If Chrome asks whether Hobbay may access other apps on this device, choose **Allow**.

This is a debug build for your own phone. Publishing it needs your own signing key and Google Play's Accessibility review.

## What protects you

- It listens on `127.0.0.1:47821` only, so other devices cannot reach it, and answers only the Hobbay address you paired.
- Pairing uses a one-time code. Every message is encrypted and numbered, so it cannot be read, forged or replayed.
- A session ends after 10 idle minutes or 1 hour, and never restarts by itself.
- The phone enforces the rules, whatever Hobbay asks: it works in Google Chrome only, never fills password, one-time code, card or ID fields, and waits for your tap before buying, sending, submitting, deleting and similar actions.
- **Stop all** works from the overlay on Chrome. After it, you must allow control again on the phone.
- Learning mode reports only sites you approved, and never a page with a password field, an incognito tab, or mail, messaging, banking and sign-in pages.

## What it cannot do

It does not solve CAPTCHAs, take screenshots, read images, upload files or drag and drop. It cannot see or play other apps or games. Pages that hide their content from screen readers cannot be used. Android may freeze Hobbay during a long task while Chrome is in front; say "continue" when you return.

## Build and test

Needs JDK 17 or newer and the Android SDK (platform 36).

```
cd companion
./gradlew assembleDebug lintDebug
```

`JAVA_HOME=<jdk> node companion/harness/run.mjs`, from the repository root, runs the web client against this app's real security code on a computer, with a scripted browser in place of Chrome.

## Check on a real phone

Not yet done. Before relying on it, confirm:

- [ ] Pairing works; a wrong or expired code does not
- [ ] "Open github.com in Chrome", "search React tutorials in Chrome", "open the first result", "scroll down", "go back"
- [ ] A Submit button waits for your tap, and refusing it does nothing
- [ ] Stop all halts a running task at once, and Hobbay shows it stopped
- [ ] Refreshing Hobbay does not reconnect
- [ ] Turning off the Accessibility service ends the session
- [ ] Learning on one approved site shows only that site
