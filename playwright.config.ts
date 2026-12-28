import { defineConfig } from '@playwright/test'
const PORT = Number(process.env.E2E_PORT ?? 4173)
const ORIGIN = `http://localhost:${PORT}`
export default defineConfig({
  testDir: 'e2e', testIgnore: ['cloud.spec.ts', 'loader.spec.ts', 'streaming-cloud.spec.ts', 'films-cloud.spec.ts'],   // those need accounts: playwright.cloud.config.ts
  workers: 1,
  timeout: 90_000,
  // Sign-in is compulsory in the real app. The e2e build is made WITHOUT Firebase keys (VITE_FIREBASE_API_KEY= is empty) so no Google screen blocks the tests.
  use: { baseURL: ORIGIN, },
  webServer: { command: `npm run build && npm run preview -- --port ${PORT}`, env: { VITE_FIREBASE_API_KEY: '' }, port: PORT, reuseExistingServer: true, timeout: 180_000 },
})
