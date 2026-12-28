/** Hobbay Cloud against the local Firebase emulators. See the top of e2e/cloud.spec.ts for how to start them. */
import { defineConfig } from '@playwright/test'
export default defineConfig({ testDir: 'e2e', testMatch: ['cloud.spec.ts', 'loader.spec.ts', 'streaming-cloud.spec.ts', 'films-cloud.spec.ts'], workers: 2, fullyParallel: true, timeout: 90_000, expect: { timeout: 15_000 }, use: { baseURL: `http://localhost:${process.env.CLOUD_PORT ?? 4190}`, channel: process.env.CLOUD_BROWSER ?? 'chrome', acceptDownloads: true } })
