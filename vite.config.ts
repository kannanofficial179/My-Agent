/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { robotsMeta, type Policy } from './security/lib'
import securityPolicy from './security/policy.json'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

// Baked into the build, and published as version.json, so a running copy can tell whether the website now serves a newer one.
const git = (cmd: string, fallback = '') => { try { return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return fallback } }
const commit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || git('rev-parse HEAD')
const build = {
  version: (JSON.parse(readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')) as { version: string }).version,
  commit,
  builtAt: new Date().toISOString(),
  deployment: process.env.VERCEL_DEPLOYMENT_ID || process.env.GITHUB_RUN_ID || '',
}

const versionFile = (): Plugin => ({
  name: 'version-file',
  apply: 'build',
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(build) }) },
})

/** While developing, “Turn on live browser” starts it here, for this computer and this page only. Never part of the built app. */
const liveBrowser = (): Plugin => {
  let on: Promise<{ port: number; issue(origin: string): string; close(): Promise<void> }> | null = null
  return {
    name: 'live-browser', apply: 'serve',
    configureServer(server) {
      server.httpServer?.once('close', () => { void on?.then((c) => c.close()).catch(() => undefined) })
      server.middlewares.use('/__hobbay/live', (req, res) => {
        const origin = String(req.headers.origin ?? ''), local = /^(?:::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress ?? '')
        const send = (status: number, body: object) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)) }
        if (req.method !== 'POST' || !local || req.headers['sec-fetch-site'] !== 'same-origin' || !/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(origin)) return send(403, { error: 'Not allowed.' })
        on ??= import(pathToFileURL(path.resolve(import.meta.dirname, 'companion/server.mjs')).href).then((m: { startCompanion(): Promise<{ port: number; issue(origin: string): string; close(): Promise<void> }> }) => m.startCompanion())
        on.then((c) => send(200, { port: c.port, token: c.issue(origin) })).catch((e: { code?: string }) => { on = null; send(e.code === 'EADDRINUSE' ? 409 : 500, { error: 'It could not be started here.' }) })
      })
    },
  }
}

/** `vite dev` has no server functions: run the ones in /api here, with their keys from .env (never part of the app's code). */
const devApi = (): Plugin => ({
  name: 'dev-api',
  apply: 'serve',
  configureServer(server) {
    for (const [k, v] of Object.entries(loadEnv(server.config.mode, server.config.root, ['API_', 'ZOHO_', 'CLOUDFLARE_', 'FIREBASE_', 'VITE_FIREBASE_PROJECT', 'IMAGE_']))) process.env[k] ??= v
    for (const name of ['tmdb', 'zoho-token', 'zoho', 'search', 'page', 'image']) server.middlewares.use(`/api/${name}`, async (req, res) => {
      const reply = Object.assign(res, {
        status: (code: number) => { res.statusCode = code; return reply },
        json: (body: unknown) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)) },
        send: (body: unknown) => { res.end(body as Buffer) },
      })
      try {
        const chunks: Buffer[] = []
        if (req.method === 'POST') for await (const chunk of req) chunks.push(chunk as Buffer)
        const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined
        // from the project folder: this file itself runs from a temporary copy elsewhere
        const file = path.resolve(server.config.root, `api/${name}.js`)
        // the saved time makes an edited function load again without restarting the server
        const { default: handler } = await import(/* @vite-ignore */ `${pathToFileURL(file).href}?t=${statSync(file).mtimeMs}`)
        await handler(Object.assign(req, { body, query: Object.fromEntries(new URL(req.url ?? '', 'http://dev').searchParams) }), reply)
      } catch (e) {
        server.config.logger.error(`api/${name} failed: ${e instanceof Error ? e.message : e}`)
        reply.status(500).json({ error: 'the server function failed' })
      }
    })
  },
})

/** Adds the robots meta tag the crawler policy asks for (nothing when public indexing is allowed). */
const crawlerPolicy = (): Plugin => ({ name: 'crawler-policy', transformIndexHtml: (html) => html.replace('</head>', `${robotsMeta(securityPolicy as unknown as Policy)}</head>`) })

export default defineConfig({
  // Never publish source maps or debug output: the production bundle is minified, and that only slows reading it down.
  build: { sourcemap: false },
  esbuild: { ...(process.env.NODE_ENV === 'production' ? { drop: ['debugger' as const], pure: ['console.log', 'console.debug', 'console.trace'] } : {}) },
  base: process.env.VITE_BASE ?? '/',
  define: {
    __APP_COMMIT__: JSON.stringify(commit),
    __APP_BUILT__: JSON.stringify(build.builtAt),
    __APP_VERSION__: JSON.stringify(build.version),
    __APP_DEPLOYMENT__: JSON.stringify(build.deployment),
  },
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  plugins: [
    react(),
    tailwindcss(),
    devApi(),
    liveBrowser(),
    crawlerPolicy(),
    versionFile(),
    VitePWA({
      // A new version waits until the person presses "Update now"; src/update/updater.ts registers the worker.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.ico', 'favicon-32.png', 'apple-touch-icon.png', 'splash-logo.png', 'bobo.gif', 'bobo/*', 'engine/*', 'faces/*'],
      manifest: {
        name: 'Hobbay',
        short_name: 'Hobbay',
        description: 'Hobbay — your personal AI assistant: tasks, notes, music, games and more.',
        theme_color: '#f6f3ea',
        background_color: '#f6f3ea',
        // Standalone removes the browser address bar once installed. True full screen is an in-app toggle (Settings → Appearance).
        display: 'fullscreen',
        display_override: ['fullscreen', 'standalone', 'minimal-ui'],
        orientation: 'any',
        start_url: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,wasm,json,woff2,txt}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/zoho-callback\.html/, /\/api\//],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        importScripts: ['sw-extra.js'],
        // The speech engine and its model are large and only needed if Bobo is switched on: cache them on first use, not on install.
        // version.json must always come from the website, so it is never saved on the device.
        globIgnores: ['**/vosk-*.js', '**/mediabunny-ac3*.js', 'version.json', 'ocr/**'],
        runtimeCaching: [{ urlPattern: /\/(voice\/model-[\w-]+\.tar\.gz|assets\/vosk-[\w-]+\.js)$/, handler: 'CacheFirst', options: { cacheName: 'bobo-voice' } },
          // decodes Dolby sound in videos; most people never need it
          { urlPattern: /\/assets\/mediabunny-ac3[\w.-]*\.js$/, handler: 'CacheFirst', options: { cacheName: 'hobbay-sound' } },
          { urlPattern: /\/ocr\/[\w.-]+$/, handler: 'CacheFirst', options: { cacheName: 'hobbay-ocr' } },
          // a vehicle's picture is kept on the device once it has been shown; the short life lets improved pictures arrive
          { urlPattern: /\/vehicles\/[\w-]+\.webp$/, handler: 'StaleWhileRevalidate', options: { cacheName: 'hobbay-vehicles', cacheableResponse: { statuses: [200] } } },
          // posters are saved on the device the first time; TMDB allows keeping them for up to six months
          { urlPattern: /^https:\/\/(image\.tmdb\.org|upload\.wikimedia\.org|thumb\.wikimedia\.org)\//, handler: 'CacheFirst', options: { cacheName: 'hobbay-posters', cacheableResponse: { statuses: [200] }, expiration: { maxEntries: 1500, maxAgeSeconds: 180 * 86400, purgeOnQuotaError: true } } },
        ],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
