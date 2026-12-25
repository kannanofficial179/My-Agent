/** Shared by Bobo's chat suites. Each test starts in a clean browser profile, and fails on any page or console error it didn't expect. */
import { test as base, expect, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
export { expect }

export const BASE = `http://localhost:${process.env.E2E_PORT ?? 4173}`
export const FILES = 'e2e/fixtures/chat/'
export const OUT = 'e2e-results/bobo-chat'; mkdirSync(OUT, { recursive: true })
export const shot = (p: Page, name: string) => p.screenshot({ path: `${OUT}/${name}.png` })
export const note = (name: string, data: unknown) => writeFileSync(`${OUT}/${name}.json`, JSON.stringify(data, null, 1))

export const test = base.extend<{ okErrors: RegExp[]; ready: Page }>({
  okErrors: [[], { option: true }],
  ready: async ({ page, okErrors }, use) => {
    const errors: string[] = []; page.on('pageerror', (e) => errors.push(`page: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
    await page.goto(BASE); await page.getByLabel('Your name').fill('Tester'); await page.getByRole('button', { name: 'Start learning' }).click(); await page.getByTestId('greeting').waitFor()
    await use(page)
    expect(errors.filter((e) => !okErrors.some((r) => r.test(e)))).toEqual([])
  },
})
export const box = (p: Page) => p.getByLabel('Message the assistant')
/** Bobo's replies, without the greeting an empty chat opens with. */
export const replies = (p: Page) => p.locator('[data-testid=bobo-message]:not([data-message=welcome])')
export const bobo = (p: Page) => replies(p).last()
/** Opens the full-screen chat from wherever things are: closed, in the panel, or already back in it after a refresh. */
export async function full(p: Page) { const w = p.getByTestId('workspace'), o = p.getByLabel('Open assistant'), f = p.getByLabel('Open full screen'); await expect(async () => { if (await w.isVisible()) return; if (await o.isVisible()) await o.click({ timeout: 1000 }); if (await f.isVisible()) await f.click({ timeout: 1000 }); await expect(w).toBeVisible({ timeout: 700 }) }).toPass({ timeout: 15_000 }) }
export async function add(p: Page, ...names: string[]) { await p.getByTestId('file-input').setInputFiles(names.map((n) => FILES + n)) }
export async function waitReply(p: Page, before: number) { await expect(async () => { expect(await replies(p).count()).toBeGreaterThan(before); expect(await p.getByRole('button', { name: 'Stop', exact: true }).count()).toBe(0) }).toPass({ timeout: 60_000, intervals: [60, 120, 250] }) }
export async function say(p: Page, text: string, ...files: string[]): Promise<string> {
  if (files.length) await add(p, ...files)
  const last = async () => ((await replies(p).count()) ? bobo(p).getAttribute('data-message') : null); const was = await last(); if (text) await box(p).fill(text); await p.getByLabel('Send message').click()
  // a long chat only draws its newest messages, so the newest one is watched rather than how many there are
  await expect(async () => { expect(await last()).not.toBe(was); expect(await p.getByRole('button', { name: 'Stop', exact: true }).count()).toBe(0) }).toPass({ timeout: 60_000, intervals: [60, 120, 250] })
  // a new row is laid out one frame after it is added (content-visibility), and until then its innerText is empty. A reply with no words still fails here
  await expect.poll(() => bobo(p).innerText()).not.toBe(''); return bobo(p).innerText()
}
/** Everything a store holds, straight from the browser's database. */
export const rows = <T = Record<string, unknown>>(p: Page, store: string) => p.evaluate((s) => new Promise<unknown[]>((res, rej) => { const o = indexedDB.open('grandmaster-ai'); o.onerror = () => rej(o.error); o.onsuccess = () => { const r = o.result.transaction(s).objectStore(s).getAll(); r.onsuccess = () => { o.result.close(); res(r.result) }; r.onerror = () => rej(r.error) } }), store) as Promise<T[]>
/** Settings are one row each. The app must be reloaded to see the change. */
export const setting = (p: Page, patch: Record<string, unknown>) => p.evaluate((x) => new Promise<void>((res, rej) => { const o = indexedDB.open('grandmaster-ai'); o.onsuccess = () => { const t = o.result.transaction('settings', 'readwrite'); for (const [k, v] of Object.entries(x)) t.objectStore('settings').put(v, k); t.oncomplete = () => { o.result.close(); res() }; t.onerror = () => rej(t.error) } }), patch)
export const items = (p: Page) => p.getByRole('navigation', { name: 'Chats' })
export async function fresh(p: Page) { await p.getByRole('button', { name: 'New chat' }).click(); await expect(replies(p)).toHaveCount(0) }
export const made = (p: Page) => p.getByTestId('made-card').last()
/** Presses Download on the newest document and keeps the file, so it can be opened by other programs too. */
export async function download(p: Page, as?: string): Promise<string> { const d = p.waitForEvent('download'); await made(p).getByRole('button', { name: 'Download', exact: true }).click(); const f = await d; const path = `${OUT}/files/${as ?? f.suggestedFilename()}`; await f.saveAs(path); return path }
