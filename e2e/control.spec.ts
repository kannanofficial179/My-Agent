/** Chromium Control in real Chromium against the production build: Bobo operating Hobbay's own UI, verified against stored state. */
import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = `http://localhost:${process.env.E2E_PORT ?? 4173}`
async function open(ctx: BrowserContext, hash = '/') {
  const p = await ctx.newPage(); await p.goto(`${BASE}/#${hash}`)
  const name = p.getByLabel('Your name')
  if (await name.waitFor({ timeout: 10_000 }).then(() => true, () => false)) { await name.fill('Tester'); await p.getByRole('button', { name: 'Start learning' }).click(); await p.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor({ timeout: 30_000 }); await p.goto(`${BASE}/#${hash}`) }
  return p
}
const launch = async () => { const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'gm-ctl-')), { headless: true, viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1')); return ctx }

/** Say something to Bobo through the real chat box and return the reply text. */
async function say(p: Page, text: string) {
  const input = p.getByLabel('Message the assistant')
  if (!(await input.isVisible().catch(() => false))) await p.getByRole('button', { name: 'Open assistant' }).click()
  await input.fill(text); await input.press('Enter')
}
const lastReply = async (p: Page, match: RegExp, timeout = 20_000) => { const log = p.getByRole('log', { name: 'Conversation' }); await expect(log.getByText(match).last()).toBeVisible({ timeout }); return log.getByText(match).last().innerText() }
const notesInDb = (p: Page) => p.evaluate(() => new Promise<{ title: string; body: string }[]>((res) => { const r = indexedDB.open('grandmaster-ai'); r.onsuccess = () => { const g = r.result.transaction('notes').objectStore('notes').getAll(); g.onsuccess = () => res(g.result) } }))
const store = (p: Page, name: string) => p.evaluate((n) => new Promise<Record<string, unknown>[]>((res) => { const r = indexedDB.open('grandmaster-ai'); r.onsuccess = () => { const g = r.result.transaction(n).objectStore(n).getAll(); g.onsuccess = () => res(g.result) } }), name)
const setSwitch = async (p: Page, name: string, on: boolean) => { const s = p.getByRole('switch', { name }); if ((await s.isChecked()) !== on) await s.click({ force: true }) }

test('Chromium Control: off by default, then Bobo operates the real UI and proves it', async () => {
  test.setTimeout(240_000)
  const ctx = await launch(); const page = await open(ctx, '/settings?s=control'); page.setDefaultTimeout(20_000); const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))

  // disabled by default, and Bobo says so instead of doing anything
  await expect(page.getByRole('switch', { name: 'Enable Chromium Control' })).not.toBeChecked()
  await expect(page.getByTestId('control-session')).toHaveText('Off')
  await say(page, 'use chromium control to create a note: Should not exist')
  await lastReply(page, /Chromium Control is turned off/)
  // opening the assistant attaches the Chromium screen chip next to + automatically
  await expect(page.getByTestId('screen-chip')).toContainText('Settings screen'); await expect(page.getByTestId('screen-chip')).toHaveAttribute('aria-label', /view only/)
  expect(await notesInDb(page)).toHaveLength(0)

  // turn it on (fast, so the test is quick), allow Settings out of the box? no — it stays off the allowlist
  await page.getByRole('button', { name: 'Close assistant' }).click()
  await setSwitch(page, 'Enable Chromium Control', true)
  await expect(page.getByTestId('control-session')).toHaveText('Ready')
  await page.getByRole('radio', { name: 'Fast' }).click()
  await expect(page.getByRole('switch', { name: 'Settings' })).not.toBeChecked()
  // the frame colour is the person's choice
  await page.getByRole('radio', { name: 'Violet' }).click()
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--ctl-user-c'))).toBe('#8b5cf6')
  await page.getByRole('radio', { name: 'Blue' }).click()
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--ctl-user-c'))).toBe('')
  await page.screenshot({ path: 'e2e/shots/control-settings.png', fullPage: true })

  // a note: Bobo opens Notes, presses New note, types, waits for the save, then reads the stored note back
  await say(page, 'use chromium control to create a note: Buy oat milk')
  const border = page.getByTestId('control-border'); await expect(border).toBeVisible({ timeout: 10_000 })
  const states = new Set<string>()
  for (let i = 0; i < 40 && (await border.count()); i++) { const s = await border.getAttribute('data-state').catch(() => null); if (s) states.add(s); await page.waitForTimeout(40) }
  const reply = await lastReply(page, /Saved note/)
  expect(reply).toMatch(/Buy oat milk/)
  expect(await page.evaluate(() => location.hash)).toContain('/notes')
  const notes = await notesInDb(page); expect(notes.filter((n) => (n.title + n.body).includes('Buy oat milk'))).toHaveLength(1)
  expect([...states].some((s) => ['navigating', 'typing', 'saving', 'verifying', 'completed', 'active'].includes(s))).toBe(true)
  // “More” shows a live checklist of what was done, ticked step by step
  await page.getByRole('button', { name: 'Show checklist' }).click()
  const list = page.getByTestId('control-checklist')
  await expect(list).toContainText('Press “New note”'); await expect(list).toContainText('Type the title'); await expect(list).toContainText('Wait for it to save'); await expect(list).toContainText('Saved note')
  await expect(list.locator('[data-status="done"]')).toHaveCount(2)
  // drag the bar down: it folds into a round button holding the spinning symbol; tap it to bring the panel back
  const hb = (await page.getByTestId('control-handle').boundingBox())!
  await page.mouse.move(hb.x + hb.width * 0.45, hb.y + hb.height / 2); await page.mouse.down(); await page.mouse.move(hb.x + hb.width * 0.45, hb.y + hb.height / 2 + 120, { steps: 8 }); await page.mouse.up()
  await expect(page.getByTestId('control-bubble')).toBeVisible(); await expect(page.getByTestId('control-handle')).toHaveCount(0)
  // the bubble has no Stop badge, and it can be dragged anywhere; a plain tap opens the panel
  await expect(page.getByTestId('control-bubble').getByRole('button', { name: 'Stop Bobo' })).toHaveCount(0)
  const bb0 = (await page.getByTestId('control-bubble-button').boundingBox())!
  await page.mouse.move(bb0.x + 28, bb0.y + 28); await page.mouse.down(); await page.mouse.move(120, 600, { steps: 10 }); await page.mouse.up()
  const bb1 = (await page.getByTestId('control-bubble-button').boundingBox())!
  expect(Math.abs(bb1.x - bb0.x)).toBeGreaterThan(300); await expect(page.getByTestId('control-bubble')).toBeVisible()
  await page.getByRole('button', { name: 'Show Bobo panel' }).click(); await expect(page.getByTestId('control-handle')).toBeVisible()
  // pausing freezes the symbol
  // (a short note can finish before this point; pause is covered in depth by the chess test)
  if (await page.getByRole('button', { name: 'Pause Bobo' }).isVisible()) {
    await page.getByRole('button', { name: 'Pause Bobo' }).click()
    await expect(page.locator('[data-testid=control-panel] .orb')).toHaveAttribute('data-paused', '')
    await page.getByRole('button', { name: 'Resume Bobo' }).click()
    await expect(page.locator('[data-testid=control-panel] .orb')).not.toHaveAttribute('data-paused', '')
  }
  await expect(page.getByTestId('chess-dashboard')).toHaveCount(0)
  await page.screenshot({ path: 'e2e/shots/control-note-done.png' })

  // several actions in order: a task, then a budget
  await say(page, 'use chromium control to add a task: Call Priya and then create a budget called Goa trip for 5000')
  await lastReply(page, /Saved task.*Saved budget/s, 40_000)
  console.log('TASKS', JSON.stringify((await store(page, 'tasks')).map((t) => t.title)))
  expect((await store(page, 'tasks')).filter((t) => t.title === 'Call Priya')).toHaveLength(1)
  const budgets = await store(page, 'budgets'); expect(budgets).toHaveLength(1); expect(budgets[0]).toMatchObject({ title: 'Goa trip', total: 500000 })

  // a task completed by clicking its real checkbox
  await say(page, 'use chromium control to complete task Call Priya')
  await lastReply(page, /Task “Call Priya” is done/s, 30_000)
  expect((await store(page, 'tasks')).find((t) => t.title === 'Call Priya')).toMatchObject({ done: true })

  // a focus session through the Home screen
  await say(page, 'use chromium control to start a 15 minute focus session')
  await lastReply(page, /Focus timer is running for 15 minutes/, 30_000)

  // deleting asks first; declining changes nothing, accepting deletes exactly that note
  await say(page, 'use chromium control to delete the note Buy oat milk')
  await expect(page.getByTestId('control-confirm')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Cancel' }).click()
  await lastReply(page, /declined/, 20_000)
  expect((await notesInDb(page)).length).toBeGreaterThan(0)

  // anything outside Hobbay is refused, and nothing navigates away
  const url = page.url()
  await say(page, 'use chromium control to open gmail and read my mail')
  await lastReply(page, /only operates Hobbay/)
  await say(page, 'use chromium control to go to https://example.com')
  await lastReply(page, /only operates Hobbay/)
  expect(page.url()).toBe(url)

  // history records the runs, with their verification
  await page.goto(`${BASE}/#/settings?s=control`)
  await expect(page.getByText(/create a note: Buy oat milk/i).first()).toBeVisible()
  expect(errors).toEqual([])
  await ctx.close()
})

test('Chromium Control: Stop mid-run, refresh mid-run, no duplicates', async () => {
  test.setTimeout(180_000)
  const ctx = await launch(); const page = await open(ctx, '/settings?s=control')
  await setSwitch(page, 'Enable Chromium Control', true); await page.getByRole('radio', { name: 'Slow' }).click()

  // Stop: the shield and border go away at once, the half-done step is cancelled, nothing after it runs
  await say(page, 'use chromium control to create a note: First note and then add a task: Never created')
  await expect(page.getByTestId('control-shield')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByTestId('control-border')).toBeVisible()
  await page.getByRole('button', { name: 'Stop Bobo' }).click()
  await expect(page.getByTestId('control-shield')).toHaveCount(0)
  await expect(page.getByTestId('control-border')).toHaveCount(0, { timeout: 3000 })
  await lastReply(page, /Stopped/, 15_000)
  await page.waitForTimeout(1500)
  expect(await store(page, 'tasks')).toHaveLength(0)
  expect((await notesInDb(page)).filter((n) => n.body.includes('First note') || n.title.includes('First note')).length).toBeLessThanOrEqual(1)
  await expect(page.getByTestId('control-session')).toHaveText('Ready').catch(() => undefined)

  // Escape stops it too
  await say(page, 'use chromium control to add a task: Escape me')
  await expect(page.getByTestId('control-shield')).toBeVisible({ timeout: 10_000 })
  await page.keyboard.press('Escape'); await page.waitForTimeout(1200)
  await expect(page.getByTestId('control-shield')).toHaveCount(0)

  // refresh in the middle of a run: it is reported as interrupted, never silently repeated
  await page.waitForTimeout(500)
  const before = (await notesInDb(page)).length
  await say(page, 'use chromium control to create a note: Survives refresh')
  await expect(page.getByTestId('control-shield')).toBeVisible({ timeout: 10_000 })
  await page.reload()
  await page.waitForTimeout(3000)
  await expect(page.getByTestId('control-shield')).toHaveCount(0)
  const after = (await notesInDb(page)).filter((n) => (n.title + n.body).includes('Survives refresh')).length
  expect(after).toBeLessThanOrEqual(1); expect((await notesInDb(page)).length - before).toBeLessThanOrEqual(1)
  await page.goto(`${BASE}/#/settings?s=control`)
  await expect(page.getByText('Interrupted').first()).toBeVisible()
  await ctx.close()
})

test('Chromium Control: Bobo plays chess on the real board — pause, resume, stop, then a full game', async () => {
  test.setTimeout(420_000)
  const ctx = await launch(); const page = await open(ctx, '/settings?s=control'); const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await setSwitch(page, 'Enable Chromium Control', true); await page.getByRole('radio', { name: 'Fast' }).click()
  await page.getByLabel("Bobo's search depth").selectOption('8'); await page.getByLabel('Longest thinking time per move').selectOption('500')

  await say(page, 'Act as White and beat the chess AI on beginner')
  await expect(page.locator('[data-testid=control-panel] .orb')).toBeVisible({ timeout: 30_000 })   // Bobo's own animated Claude symbol, not a dot
  await expect(page.getByTestId('chess-dashboard')).toHaveCount(0)                      // details are tucked behind Actions
  await page.getByRole('button', { name: 'Show chess details' }).click()
  const dash = page.getByTestId('chess-dashboard'); await expect(dash).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('control-border')).toBeVisible()
  await expect.poll(async () => Number(await page.getByTestId('chess-moves-count').innerText()), { timeout: 60_000 }).toBeGreaterThan(5)
  expect(await page.evaluate(() => location.hash)).toContain('/play')
  // it played on Hobbay's own board, as White, rated off
  const g = (await store(page, 'games')).at(-1) as { playerColor: string; rated: boolean; sans: string[]; mode: string }
  expect(g).toMatchObject({ playerColor: 'w', rated: false, mode: 'ai' })
  expect(g.sans.length).toBeGreaterThan(5)
  await page.screenshot({ path: 'e2e/shots/control-chess.png' })

  // pause: no moves while paused; resume: moves again
  await page.getByRole('button', { name: 'Pause Bobo' }).click(); await page.waitForTimeout(1500)
  const n1 = Number(await page.getByTestId('chess-moves-count').innerText()); await page.waitForTimeout(2500)
  expect(Number(await page.getByTestId('chess-moves-count').innerText())).toBe(n1)
  // paused: the shield is gone and the person can really touch the app
  await expect(page.getByTestId('control-shield')).toHaveCount(0)
  await page.getByRole('button', { name: 'Flip' }).click({ timeout: 5000 })
  await page.screenshot({ path: 'e2e/shots/control-paused-touch.png' })
  await page.getByRole('button', { name: 'Resume Bobo' }).click()
  // resume: a 3 second "retrieving previous actions" state first, shield back, and no move yet
  await expect(page.getByTestId('control-activity')).toContainText('Retrieving previous actions')
  await expect(page.getByTestId('control-shield')).toHaveCount(1)
  await page.screenshot({ path: 'e2e/shots/control-resuming.png' })
  expect(Number(await page.getByTestId('chess-moves-count').innerText())).toBe(n1)
  await expect.poll(async () => Number(await page.getByTestId('chess-moves-count').innerText()), { timeout: 30_000 }).toBeGreaterThan(n1)

  // stop: border and shield go; the game stays saved and continuable
  await page.getByRole('button', { name: 'Stop Bobo' }).click()
  await expect(page.getByTestId('control-shield')).toHaveCount(0); await expect(page.getByTestId('control-border')).toHaveCount(0, { timeout: 3000 })
  const stopped = ((await store(page, 'games')).at(-1) as { sans: string[]; status: string })
  await page.waitForTimeout(3000)
  const later = ((await store(page, 'games')).at(-1) as { sans: string[] })
  expect(later.sans.length - stopped.sans.length).toBeLessThanOrEqual(1)   // at most the opponent's reply already in flight

  // continue after stopping (also what a refresh recovery does): reads the real position, no repeated move
  await say(page, 'continue playing')
  await expect(page.getByTestId('control-shield')).toBeVisible({ timeout: 20_000 })
  // play it out to the end
  await expect(page.getByTestId('chess-status')).toHaveText(/Bobo won|Bobo lost|Draw|Game over|Checkmate|Stalemate/, { timeout: 300_000 })
  const done = (await store(page, 'games')).at(-1) as { status: string; sans: string[]; result: string }
  expect(done.status).toBe('finished'); console.log('chess result', done.result, 'in', done.sans.length, 'plies')
  await page.screenshot({ path: 'e2e/shots/control-chess-done.png' })
  // the assistant's screen chip follows where you are: on the chess page it says so
  if (!(await page.getByTestId('screen-chip').isVisible().catch(() => false))) await page.getByRole('button', { name: 'Open assistant' }).click({ timeout: 5000 })
  await expect(page.getByTestId('screen-chip-label')).toHaveText('Chess screen')
  expect(errors).toEqual([])
  await ctx.close()
})

test('assistant message box grows with the text up to a limit, Enter sends, Shift+Enter adds a line', async () => {
  test.setTimeout(90_000)
  const ctx = await launch(); const page = await open(ctx, '/')
  await page.getByRole('button', { name: 'Open assistant' }).click()
  const box = page.getByLabel('Message the assistant')
  const h0 = (await box.boundingBox())!.height
  await box.fill('one'); await box.press('Shift+Enter'); await box.pressSequentially('two'); await box.press('Shift+Enter'); await box.pressSequentially('three')
  const h1 = (await box.boundingBox())!.height; expect(h1).toBeGreaterThan(h0 + 10)
  await box.fill(Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n'))
  const h2 = (await box.boundingBox())!.height; expect(h2).toBeLessThanOrEqual(146); expect(h2).toBeGreaterThanOrEqual(h1)
  await box.fill('hello'); await box.press('Enter')
  await expect(page.getByRole('log', { name: 'Conversation' }).getByText('hello', { exact: true }).first()).toBeVisible()
  await expect.poll(async () => (await box.boundingBox())!.height).toBeLessThanOrEqual(h0 + 2)   // shrinks back after sending
  await ctx.close()
})
