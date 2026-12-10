/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { execSync } from 'node:child_process'

// Baked into the build so the app can tell whether GitHub has newer code than the copy you are running.
const git = (cmd: string, fallback = '') => { try { return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return fallback } }
const commit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || git('rev-parse HEAD')
const repo = process.env.GITHUB_REPOSITORY || git('remote get-url origin').match(/github\.com[:/]([^/]+\/[^/.]+)/)?.[1] || process.env.VITE_APP_REPO || 'kannanofficial179/My-Agent'

/** `vite dev` has no server functions: run the ones in /api here, with their keys from .env (never part of the app's code). */
const devApi = (): Plugin => ({
  name: 'dev-api',
  apply: 'serve',
  configureServer(server) {
    for (const [k, v] of Object.entries(loadEnv(server.config.mode, server.config.root, ['API_', 'ZOHO_']))) process.env[k] ??= v
    for (const name of ['tmdb', 'zoho-token', 'zoho']) server.middlewares.use(`/api/${name}`, async (req, res) => {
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
        const { default: handler } = await import(/* @vite-ignore */ pathToFileURL(path.resolve(server.config.root, `api/${name}.js`)).href)
        await handler(Object.assign(req, { body, query: Object.fromEntries(new URL(req.url ?? '', 'http://dev').searchParams) }), reply)
      } catch (e) {
        server.config.logger.error(`api/${name} failed: ${e instanceof Error ? e.message : e}`)
        reply.status(500).json({ error: 'the server function failed' })
      }
    })
  },
})

export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  define: {
    __APP_COMMIT__: JSON.stringify(commit),
    __APP_BUILT__: JSON.stringify(new Date().toISOString()),
    __APP_REPO__: JSON.stringify(repo),
    // Hosts (Vercel, GitHub Actions) check out a detached or default-named branch, so trust their ref variable, not `git branch`.
    __APP_BRANCH__: JSON.stringify(process.env.VERCEL_GIT_COMMIT_REF || process.env.GITHUB_REF_NAME || 'main'),
  },
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  plugins: [
    react(),
    tailwindcss(),
    devApi(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'favicon-32.png', 'apple-touch-icon.png', 'splash-logo.png', 'bobo.gif', 'engine/*', 'faces/*'],
      manifest: {
        name: 'Hobbay',
        short_name: 'Hobbay',
        description: 'Hobbay — your personal AI assistant: tasks, notes, music, games and more.',
        theme_color: '#1b1639',
        background_color: '#1b1639',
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
        globPatterns: ['**/*.{js,css,html,svg,wasm,json,woff2,txt}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/zoho-callback\.html/, /\/api\//],
        cleanupOutdatedCaches: true,
        importScripts: ['sw-extra.js'],
        // The speech engine and its model are large and only needed if Bobo is switched on: cache them on first use, not on install.
        globIgnores: ['**/vosk-*.js'],
        runtimeCaching: [{ urlPattern: /\/(voice\/model-[\w-]+\.tar\.gz|assets\/vosk-[\w-]+\.js)$/, handler: 'CacheFirst', options: { cacheName: 'bobo-voice' } },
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
