# Hobbay live browser

A small program that lets Hobbay show and use a real Chrome, Edge or Chromium on this computer. It is separate from the Hobbay web app, and optional: without it, Hobbay's ordinary browser is used.

## Start it

While developing (`npm run dev`), nothing needs to be set up. Open **Browser** in Hobbay on the same computer and press the screen button in the toolbar.

For a built or hosted Hobbay:

1. In this project, run `npm install` once, then `npm run browser`. Add `-- --window` to also see the real browser window.
2. In Hobbay, open **Browser**, press the screen button and type the six-digit code the program shows.

It needs Chrome, Edge or Chromium, and Node. It does not work on phones.

## What it keeps and who can reach it

- It listens on this computer only (`127.0.0.1:47600`). Only the Hobbay address that was paired can use it, with a key.
- It has its own browser profile in `~/.hobbay-browser`, apart from your everyday Chrome. Sites you sign in to stay signed in there. To empty it, turn the live browser on and use **Settings → Browser → Live browser sign-ins → Clear**.
- Bobo never types passwords, card numbers or codes. You type those on the page.
- Addresses on your own network are not opened.
- If your AI provider takes no calls from web pages, Hobbay sends the request, with your key, through this program to that provider. Neither is stored or logged here.
