/** A found film, sent to the person's own cloud: against the local emulators (how to start them: the top of cloud.spec.ts). */
import { createHash } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'
import { filmWorld } from './fixtures/films/setup'
const EMU = 'http://127.0.0.1:9199/v0/b/demo-hobbay.appspot.com/o', ADMIN = { Authorization: 'Bearer owner' }
type Emu = { emu: { signIn(e: string): Promise<string> } }
let w: Awaited<ReturnType<typeof filmWorld>>
test.use({ serviceWorkers: 'block' }); test.beforeAll(async () => { w = await filmWorld() }); test.afterAll(async () => { await w?.close() })
const say = async (p: Page, t: string) => { const b = p.getByLabel('Message the assistant'); if (!(await b.isVisible())) await p.getByRole('button', { name: /assistant/i }).first().click(); await b.fill(t); await b.press('Enter') }, yes = (p: Page) => p.getByRole('button', { name: 'Yes, go ahead' })

test('downloads to this device first, then sends it to the private cloud, only after a yes', async ({ page, baseURL }) => {
  await w.join(page, new URL(baseURL!).origin); await page.emulateMedia({ reducedMotion: 'reduce' }); await page.goto('/#/'); await page.waitForFunction(() => 'emu' in window); const uid = await page.evaluate(() => (window as unknown as Emu).emu.signIn(`film-${Date.now()}@example.test`))
  const name = page.getByLabel('Your name'), home = page.getByRole('heading', { name: /^Good / }); await name.or(home).first().waitFor({ timeout: 30_000 }); if (await name.isVisible()) { await name.fill('Tester'); await page.getByRole('button', { name: 'Start learning' }).click() } await home.waitFor(); await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check(); await page.goto('/#/streaming')
  const stored = async () => ((await (await fetch(`${EMU}?prefix=users/${uid}/cloud/videos/`, { headers: ADMIN })).json()) as { items?: { name: string }[] }).items ?? []
  await say(page, 'Download Kite Days movie to my cloud'); await yes(page).click({ timeout: 20_000 }); await expect(page.getByText(/Download this film and then send it to My Cloud\?/)).toBeVisible({ timeout: 40_000 }); expect(await stored()).toHaveLength(0); await yes(page).click()
  await expect.poll(async () => (await stored()).length, { timeout: 40_000 }).toBe(1); const [f] = await stored(), url = `${EMU}/${encodeURIComponent(f.name)}?alt=media`, sum = (b: ArrayBuffer | Buffer) => createHash('sha256').update(Buffer.from(b as ArrayBuffer)).digest('hex')
  expect(sum(await (await fetch(url, { headers: ADMIN })).arrayBuffer())).toBe(sum(w.site.clip)); expect((await fetch(url)).status).toBe(403)
})
