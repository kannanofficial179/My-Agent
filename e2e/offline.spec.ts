/**
 * The offline acceptance procedure from the product spec, run against the production build:
 *  1 open online → 2 let assets cache → 3 go offline → 4 restart the browser → 5 play Stockfish →
 *  6 solve a puzzle → 7 open the coach → 8 analyse a game → 9 save a game → 10 close & reopen →
 *  11 verify data persisted → 12 export & restore a backup.
 */
import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = `http://localhost:${process.env.E2E_PORT ?? 4173}`
const puzzles: { id: string; fen: string; solution: string[] }[] = JSON.parse(readFileSync('src/data/puzzles.json', 'utf8'))

function dailyPuzzleNow() {
  const n = new Date()
  const d = Math.floor(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 86400000)
  return puzzles[((d * 2654435761) >>> 0) % puzzles.length]
}

async function clickSquare(page: Page, sq: string) { await page.locator(`[data-square="${sq}"]`).first().click() }

test('offline-first acceptance run', async () => {
  test.setTimeout(300_000)
  const dir = mkdtempSync(join(tmpdir(), 'gm-profile-'))
  let ctx: BrowserContext = await chromium.launchPersistentContext(dir, { headless: true, acceptDownloads: true }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1'))
  let page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))

  // 1–2. online first visit: create profile, let the service worker precache everything.
  await page.goto(BASE)
  await page.getByLabel('Your name').fill('Tester')
  await page.getByRole('button', { name: 'Start learning' }).click()
  await expect(page.getByText(/Good (morning|afternoon|evening), Tester/)).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(async () => page.evaluate(async () => {
    const keys = await caches.keys()
    for (const k of keys) { const c = await caches.open(k); const reqs = await c.keys(); if (reqs.some((r) => r.url.includes('stockfish-19-lite-single.wasm'))) return true }
    return false
  }), { timeout: 60_000, message: 'engine WASM should be precached' }).toBe(true)
  await page.reload() // now controlled by the SW

  // 3–4. go fully offline and RESTART the browser.
  await ctx.close()
  ctx = await chromium.launchPersistentContext(dir, { headless: true, acceptDownloads: true }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1'))
  await ctx.setOffline(true)
  page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(BASE)
  await expect(page.getByText(/Good (morning|afternoon|evening), Tester/)).toBeVisible({ timeout: 30_000 })
  expect(await page.evaluate(() => navigator.onLine)).toBe(false)

  // 5. play against Stockfish offline.
  await page.goto(`${BASE}/#/play`)
  await page.getByRole('button', { name: /1\. Beginner/ }).click()
  await page.getByLabel(/Rated game/).uncheck()
  await page.getByRole('button', { name: 'Start game' }).click()
  await clickSquare(page, 'e2'); await clickSquare(page, 'e4')
  const moves = page.locator('ol[aria-label="Move list"] button')
  await expect(moves).toHaveCount(2, { timeout: 30_000 }) // our move + Intelligence’s reply

  // 8 (setup). finish the game by resigning so it can be analysed + saved.
  await page.getByRole('button', { name: 'Resign' }).click()
  await page.getByRole('dialog', { name: 'Resign this game?' }).getByRole('button', { name: 'Resign' }).click()
  await expect(page.getByRole('dialog', { name: 'Game over' })).toBeVisible()

  // 8. analyse the completed game with the local engine.
  await page.getByRole('dialog', { name: 'Game over' }).getByRole('button', { name: 'Analyse game' }).click()
  await expect(page.getByText('accuracy').first()).toBeVisible({ timeout: 90_000 })
  await expect(page.getByText('How are moves classified?')).toBeVisible()

  // 6. solve today’s puzzle offline (using the verified solution line).
  await page.goto(`${BASE}/#/puzzles`)
  await page.getByRole('radio', { name: /Daily/ }).click()
  const p = dailyPuzzleNow()
  await expect(page.getByText('Find the best move.')).toBeVisible()
  for (let i = 0; i < p.solution.length; i += 2) {
    const u = p.solution[i]
    await clickSquare(page, u.slice(0, 2)); await clickSquare(page, u.slice(2, 4))
    if (u[4]) await page.getByRole('button', { name: { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[u[4]]! }).click()
    await page.waitForTimeout(900)
  }
  await expect(page.getByRole('status').filter({ hasText: /^Solved/ })).toBeVisible({ timeout: 15_000 })

  // 7. coach answers using the local engine.
  await page.goto(`${BASE}/#/coach`)
  await page.getByRole('button', { name: 'Show a better move' }).click()
  await expect(page.getByText(/top candidates/)).toBeVisible({ timeout: 60_000 })

  // 9–11. close the browser completely, reopen, verify persistence (still offline).
  await ctx.close()
  ctx = await chromium.launchPersistentContext(dir, { headless: true, acceptDownloads: true }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1'))
  await ctx.setOffline(true)
  page = await ctx.newPage()
  await page.goto(`${BASE}/#/games`)
  await expect(page.getByText('Tester vs Intelligence · Beginner')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Analysed')).toBeVisible()
  await page.goto(`${BASE}/#/`)
  await expect(page.getByTestId('today-tasks')).toBeVisible()

  // 12. export a backup, wipe, restore, verify.
  await page.goto(`${BASE}/#/settings?s=data`)
  const dl = page.waitForEvent('download')
  await page.getByRole('button', { name: /Export full backup/ }).click()
  const file = join(dir, 'backup.json')
  await (await dl).saveAs(file)
  await page.getByRole('button', { name: /Delete all data/ }).click()
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await expect(page.getByLabel('Your name')).toBeVisible({ timeout: 30_000 }) // back at Welcome
  await page.getByLabel('Your name').fill('Fresh')
  await page.getByRole('button', { name: 'Start learning' }).click()
  await expect(page.getByText(/Good (morning|afternoon|evening), Fresh/)).toBeVisible()
  await page.goto(`${BASE}/#/games`)
  await expect(page.getByText('No games yet')).toBeVisible({ timeout: 20_000 })
  await page.goto(`${BASE}/#/settings?s=data`)
  await page.locator('input[type=file]').setInputFiles(file)
  await page.getByRole('radio', { name: 'Replace current data' }).click()
  await expect(page.getByText(/this deletes everything/)).toBeVisible() // overwrite warning shown
  await page.getByRole('button', { name: 'Replace my data' }).click()
  await page.goto(`${BASE}/#/games`)
  await expect(page.getByText('Tester vs Intelligence · Beginner')).toBeVisible({ timeout: 30_000 })

  expect(errors, errors.join('\n')).toEqual([])
  await ctx.close()
})
