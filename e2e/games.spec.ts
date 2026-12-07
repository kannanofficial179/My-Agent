import { test, expect, chromium, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generate as sudokuGenerate } from '../src/games/sudoku/logic'
import { solve as lightsSolve } from '../src/games/lights-out/logic'
import { seededRng } from '../src/games/shared/rng'

const BASE = `http://localhost:${process.env.E2E_PORT ?? 4173}`
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

async function newProfile(page: Page) {
  await page.goto(BASE)
  await page.getByLabel('Your name').fill('Tester')
  await page.getByRole('button', { name: 'Start learning' }).click()
  await expect(page.getByText(/Good (morning|afternoon|evening), Tester/)).toBeVisible()
}
const go = (page: Page, route: string) => page.goto(`${BASE}/#${route}`)
const switchTo = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'Switch game' }).click()
  await page.getByRole('menuitem', { name }).click()
}

test.describe('multi-game platform', () => {
  test.beforeEach(async ({ page }) => { page.on('pageerror', (e) => { throw e }); await newProfile(page) })

  test('hub lists all 12 games; favorites persist; switching games and refreshing never loses progress', async ({ page }) => {
    await go(page, '/hub')
    await expect(page.locator('[data-testid^="game-card-"]')).toHaveCount(12)
    await page.getByRole('button', { name: 'Add Sudoku to favorites' }).click()
    await page.waitForTimeout(500); await page.reload()
    await expect(page.getByRole('button', { name: 'Remove Sudoku from favorites' })).toHaveAttribute('aria-pressed', 'true')

    // Sudoku: enter a value, leave for another game, come back, refresh.
    await go(page, '/g/sudoku')
    await page.getByRole('radio', { name: '4×4' }).click()
    const empty = page.locator('[role=gridcell][aria-label$="empty"]').first()
    const label = (await empty.getAttribute('aria-label'))!.replace(', empty', '')
    await empty.click(); await page.keyboard.press('1')
    await expect(page.locator(`[role=gridcell][aria-label^="${label}, 1"]`)).toHaveCount(1)
    await switchTo(page, 'Minesweeper')
    await expect(page).toHaveURL(/g\/minesweeper/)
    await page.locator('[role=gridcell]').nth(40).click()
    await expect(page.getByText('Playing').or(page.getByText('Cleared'))).toBeVisible()
    await switchTo(page, 'Sudoku')
    await expect(page.locator(`[role=gridcell][aria-label^="${label}, 1"]`)).toHaveCount(1)       // restored after switching
    await page.waitForTimeout(600); await page.reload()
    await expect(page.locator(`[role=gridcell][aria-label^="${label}, 1"]`)).toHaveCount(1)       // restored after refresh
    // Minesweeper kept its own state, independent of Sudoku
    await go(page, '/g/minesweeper')
    await expect(page.getByText('Playing').or(page.getByText('Cleared'))).toBeVisible()
  })

  test('keyboard accessibility: sudoku arrows move the selection; 2048 state survives a reload', async ({ page }) => {
    await go(page, '/g/sudoku')
    const cells = page.locator('[role=gridcell]')
    await cells.first().click(); await page.keyboard.press('ArrowRight')
    await expect(cells.nth(1)).toHaveAttribute('aria-selected', 'true')
    await go(page, '/g/2048')
    const board = page.getByRole('application', { name: /2048 board/ })
    for (const k of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft']) await page.keyboard.press(k)
    const before = await board.innerText()
    await page.waitForTimeout(700); await page.reload()
    await expect(board).toBeVisible(); expect(await board.innerText()).toBe(before)
  })

  test('2048 swipe works and minesweeper long-press flags (touch)', async ({ page }) => {
    await go(page, '/g/2048')
    const board = page.getByRole('application', { name: /2048 board/ }); const box = (await board.boundingBox())!
    const before = await board.innerText()
    for (const [dx, dy] of [[-120, 0], [0, -120], [120, 0], [0, 120]]) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 4 }); await page.mouse.up()
    }
    expect(await board.innerText()).not.toBe(before)
    await go(page, '/g/minesweeper')
    const cell = page.locator('[role=gridcell]').nth(0)
    await cell.dispatchEvent('pointerdown', { pointerType: 'touch', button: 0 })
    await page.waitForTimeout(600)
    await cell.dispatchEvent('pointerup', { pointerType: 'touch', button: 0 })
    await expect(page.locator('[role=gridcell]').nth(0)).toHaveAttribute('aria-label', /flagged/)
  })

  test('minesweeper: first click is never a mine and right-click flags', async ({ page }) => {
    await go(page, '/g/minesweeper')
    await page.locator('[role=gridcell]').nth(40).click()
    await expect(page.getByText('Boom')).toHaveCount(0)
    await page.locator('[role=gridcell][aria-label$="hidden"]').first().click({ button: 'right' })
    await expect(page.locator('[role=gridcell][aria-label$="flagged"]')).toHaveCount(1)
  })

  test("today's daily sudoku is deterministic, solvable by its own solution, and recorded as a completed challenge", async ({ page }) => {
    const p = sudokuGenerate(6, 'medium', seededRng(`${today()}:sudoku`))
    await go(page, '/g/sudoku?daily=1')
    await expect(page.getByText(/Daily challenge · 6×6/)).toBeVisible()
    const cells = page.locator('[role=gridcell]')
    for (let i = 0; i < p.puzzle.length; i++) {
      if (p.puzzle[i]) { await expect(cells.nth(i)).toHaveAttribute('aria-label', new RegExp(`, ${p.puzzle[i]}, given`)); continue }   // givens match the seeded generator
      await cells.nth(i).click(); await page.keyboard.press(String(p.solution[i]))
    }
    await expect(page.getByRole('dialog', { name: 'Solved!' })).toBeVisible()
    await go(page, '/progress')
    await expect(page.getByText('1/5 today').first()).toBeVisible()
    await page.getByRole('link', { name: /Sudoku/ }).first().waitFor()
  })

  test('lights out and memory match can be fully completed; statistics appear in the Training dashboard', async ({ page }) => {
    await go(page, '/g/lights-out')
    await page.getByRole('radio', { name: '3×3' }).click()
    const cells = page.locator('[role=gridcell]')
    const on = await Promise.all([...Array(9).keys()].map(async (i) => (await cells.nth(i).getAttribute('aria-pressed')) === 'true'))
    for (const i of lightsSolve(3, on)!) await cells.nth(i).click()
    await expect(page.getByRole('dialog', { name: 'All lights out!' })).toBeVisible()
    await page.keyboard.press('Escape')

    await go(page, '/g/memory-match')
    const cards = page.locator('[role=gridcell]'); await cards.first().waitFor(); const n = await cards.count()      // small board: 8 cards
    const symbol: string[] = []
    for (let i = 0; i < n; i += 2) {                                                   // reveal every card once, pair by pair
      await cards.nth(i).click(); await cards.nth(i + 1).click()
      await expect(cards.nth(i)).toHaveAttribute('aria-label', /symbol/); await expect(cards.nth(i + 1)).toHaveAttribute('aria-label', /symbol/)
      symbol[i] = ((await cards.nth(i).getAttribute('aria-label'))!.match(/symbol (\d+)/) ?? [])[1]; symbol[i + 1] = ((await cards.nth(i + 1).getAttribute('aria-label'))!.match(/symbol (\d+)/) ?? [])[1]
      await page.waitForTimeout(1000)
    }
    const done = new Set<number>()
    for (let i = 0; i < n; i++) { if (done.has(i) || await cards.nth(i).isDisabled()) continue; const j = symbol.findIndex((s, k) => k !== i && s === symbol[i]); done.add(i); done.add(j); await cards.nth(i).click(); await cards.nth(j).click() }
    await expect(page.getByRole('dialog', { name: 'All pairs found!' })).toBeVisible()
    await page.keyboard.press('Escape')

    await go(page, '/training')
    await expect(page.getByText('Games completed').first()).toBeVisible()
    await expect(page.locator('table').getByText('Lights Out')).toBeVisible()
    await expect(page.locator('table tr', { hasText: 'Memory Match' }).locator('td').nth(2)).toHaveText('1')
  })

  test('settings: hide a game, default game on launch, and reset one game without affecting others', async ({ page }) => {
    // earn a completed hanoi game quickly (3 disks, 7 optimal moves) so there is something to reset
    await go(page, '/g/hanoi')
    await page.getByRole('radio', { name: '3 disks' }).click()
    const rod = (n: number) => page.getByRole('button', { name: new RegExp(`^Rod ${n},`) })
    for (const [a, b] of [[1, 3], [1, 2], [3, 2], [1, 3], [2, 1], [2, 3], [1, 3]]) { await rod(a).click(); await rod(b).click() }
    await expect(page.getByRole('dialog', { name: 'Tower complete!' })).toBeVisible()
    await page.keyboard.press('Escape')

    await go(page, '/settings?s=games')
    await page.getByRole('switch', { name: 'Show Minesweeper' }).uncheck({ force: true })
    await page.getByLabel('Default game on launch').selectOption('sudoku')
    await go(page, '/hub')
    await expect(page.getByTestId('game-card-minesweeper')).toHaveCount(0)
    await expect(page.getByTestId('game-card-hanoi').getByText('Completed').locator('xpath=following-sibling::div')).toHaveText('1')

    await go(page, '/settings?s=games')
    await page.locator('li', { hasText: 'Tower of Hanoi' }).getByRole('button', { name: 'Reset' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /Reset Tower of Hanoi/ }).click()
    await go(page, '/hub')
    await expect(page.getByTestId('game-card-hanoi').getByText('Completed').locator('xpath=following-sibling::div')).toHaveText('0')

    const second = await page.context().newPage()                                       // a fresh tab = a fresh session → launch game opens
    await second.goto(BASE)
    await expect(second).toHaveURL(/g\/sudoku/)
  })
})

test('games work fully offline after a browser restart, and unfinished sessions are restored', async () => {
  test.setTimeout(240_000)
  const dir = mkdtempSync(join(tmpdir(), 'gm-games-'))
  let ctx = await chromium.launchPersistentContext(dir, { headless: true }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1'))
  let page = await ctx.newPage()
  await newProfile(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(() => page.evaluate(async () => { for (const k of await caches.keys()) { const c = await caches.open(k); if ((await c.keys()).some((r) => r.url.includes('/assets/') && r.url.includes('Game-'))) return true } return false }), { timeout: 60_000, message: 'game chunks should be precached' }).toBe(true)
  await page.reload(); await ctx.close()

  ctx = await chromium.launchPersistentContext(dir, { headless: true }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1')); await ctx.setOffline(true)
  page = await ctx.newPage()
  await page.goto(`${BASE}/#/g/hanoi`)
  await page.getByRole('radio', { name: '4 disks' }).click()
  const rod = (n: number) => page.getByRole('button', { name: new RegExp(`^Rod ${n},`) })
  await rod(1).click(); await rod(2).click()
  await expect(page.getByText('Moves').locator('xpath=following-sibling::div')).toHaveText('1')
  await page.waitForTimeout(600)
  await go(page, '/g/2048'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(600)
  await ctx.close()

  ctx = await chromium.launchPersistentContext(dir, { headless: true }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1')); await ctx.setOffline(true)       // restart again, still offline
  page = await ctx.newPage()
  await page.goto(`${BASE}/#/hub`)
  await expect(page.getByTestId('game-card-hanoi').getByText('Unfinished')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('game-card-hanoi').getByRole('link').click()
  await expect(page.getByText('Moves').locator('xpath=following-sibling::div')).toHaveText('1')
  expect(await page.evaluate(() => navigator.onLine)).toBe(false)
  await ctx.close()
})
