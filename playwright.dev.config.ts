/** Runs the same tests against the development server that is already open on localhost:5173. Starts and stops nothing. */
import { defineConfig } from '@playwright/test'
process.env.E2E_DEV = '1'
export default defineConfig({ testDir: 'e2e', workers: 1, timeout: 120_000, use: { baseURL: 'http://localhost:5173' } })
