import { defineConfig } from '@playwright/test'
const PORT = Number(process.env.E2E_PORT ?? 4173)
const ORIGIN = `http://localhost:${PORT}`
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 90_000,
  // Tests run as a signed-out user ("continue without an account") so the Google sign-in screen doesn't block them.
  use: { baseURL: ORIGIN, storageState: { cookies: [], origins: [{ origin: ORIGIN, localStorage: [{ name: 'gm-auth-skipped', value: '1' }] }] } },
  webServer: { command: `npm run build && npm run preview -- --port ${PORT}`, port: PORT, reuseExistingServer: true, timeout: 180_000 },
})
