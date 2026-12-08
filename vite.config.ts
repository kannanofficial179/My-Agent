/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'node:path'
import { execSync } from 'node:child_process'

// Baked into the build so the app can tell whether GitHub has newer code than the copy you are running.
const git = (cmd: string, fallback = '') => { try { return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return fallback } }
const commit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || git('rev-parse HEAD')
const repo = process.env.GITHUB_REPOSITORY || git('remote get-url origin').match(/github\.com[:/]([^/]+\/[^/.]+)/)?.[1] || process.env.VITE_APP_REPO || 'kannanofficial179/My-Agent'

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
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'favicon-32.png', 'apple-touch-icon.png', 'splash-logo.png', 'bobo.gif', 'engine/*'],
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
        runtimeCaching: [{ urlPattern: /\/(voice\/model-[\w-]+\.tar\.gz|assets\/vosk-[\w-]+\.js)$/, handler: 'CacheFirst', options: { cacheName: 'bobo-voice' } }],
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
