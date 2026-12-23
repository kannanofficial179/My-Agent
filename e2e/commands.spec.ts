/** Action Commands in real Chromium: edit a trigger in Settings, speak it to Bobo, survive a reload. */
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

const row = (p: Page, id: string) => p.getByTestId('cmd-' + id)
async function openEditor(p: Page, id: string) { await row(p, id).getByRole('button', { expanded: false }).first().click(); return p.getByTestId('cmd-editor-' + id) }

test('Action Commands: change a trigger in Settings, use it with Bobo, keep it after refresh', async () => {
  test.setTimeout(180_000)
  const ctx = await launch(); const page = await open(ctx, '/settings?s=commands'); page.setDefaultTimeout(10_000); const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await expect(page.getByTestId('action-commands')).toBeVisible()
  for (const c of ['Browser control', 'Navigation', 'Notes', 'Tasks', 'Budget', 'Music', 'Games', 'Streaming', 'Automation', 'Other modules']) await expect(page.getByRole('tab', { name: new RegExp('^' + c) })).toBeVisible()

  // search, then edit the Notes trigger
  await page.getByLabel('Search commands').fill('note')
  await expect(row(page, 'notes.create')).toBeVisible()
  const ed = await openEditor(page, 'notes.create')
  await ed.getByLabel(/Custom phrase for/).fill('Jot')
  await ed.getByRole('button', { name: 'Save' }).click()
  await expect(ed.getByTestId('cmd-msg')).toContainText('Saved')
  await expect(row(page, 'notes.create')).toContainText('custom')

  // a duplicate is refused and says who owns it
  await page.getByLabel('Search commands').fill('task')
  const t = await openEditor(page, 'tasks.create')
  await t.getByLabel(/Custom phrase for/).fill('jot')
  await t.getByRole('button', { name: 'Save' }).click()
  await expect(t.getByTestId('cmd-conflict')).toContainText('already belongs to')
  await t.getByRole('button', { name: 'Cancel' }).click()

  // the test box previews without running anything
  await page.getByLabel('Search commands').fill('note')
  const ed2 = await openEditor(page, 'notes.create')
  await ed2.getByLabel(/Test a command for/).fill('Jot buy milk')
  await ed2.getByRole('button', { name: 'Test', exact: true }).click()
  await expect(ed2.getByTestId('cmd-test-result')).toContainText('buy milk')
  expect(await notesInDb(page)).toHaveLength(0)
  await page.screenshot({ path: 'e2e/shots/action-commands.png', fullPage: true })

  // Bobo uses it straight away (no restart), and the note is really saved
  await say(page, 'Jot need some snacks in evening')
  await expect.poll(async () => (await notesInDb(page)).some((n) => /snacks in evening/i.test(n.title + n.body)), { timeout: 20_000 }).toBe(true)

  // after a refresh the custom phrase is still there and still works
  await page.reload(); await expect(page.getByTestId('action-commands')).toBeVisible()
  await page.getByLabel('Search commands').fill('note')
  await expect(row(page, 'notes.create')).toContainText('“Jot”')
  await say(page, 'Jot second note after reload')
  await expect.poll(async () => (await notesInDb(page)).length, { timeout: 20_000 }).toBe(2)

  // switching it off stops it everywhere
  await page.getByRole('button', { name: 'Close assistant' }).click()
  await page.getByRole('switch', { name: 'Create note enabled' }).click({ force: true })
  await expect(page.getByRole('switch', { name: 'Create note enabled' })).not.toBeChecked()
  await page.getByRole('button', { name: 'Open assistant' }).click()
  await page.getByLabel('Message the assistant').fill('Jot this must not be saved'); await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Send message' }).click()
  await lastReply(page, /switched off/)
  expect(await notesInDb(page)).toHaveLength(2)
  expect(errors).toEqual([])
  await ctx.close()
})
