/** Streaming with My Cloud, against the local Firebase emulators (how to start them: the top of cloud.spec.ts). Real accounts, uploads, rules and bytes. */
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
const TRAVEL = 'e2e/fixtures/cloud/travel_video.webm', SIZE = statSync(TRAVEL).size, SUM = createHash('sha256').update(readFileSync(TRAVEL)).digest('hex')
const EMU = 'http://127.0.0.1:9199/v0/b/demo-hobbay.appspot.com/o', ADMIN = { Authorization: 'Bearer owner' }
type Emu = { emu: { signIn(e: string): Promise<string>; signOut(): Promise<void> } }
const account = (n: string) => `${n}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.test`
test.use({ serviceWorkers: 'block' })

const enter = (page: Page, email: string) => page.evaluate((e) => (window as unknown as Emu).emu.signIn(e), email)
async function signIn(page: Page, email: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.addInitScript(() => localStorage.setItem('gm-fs-default', '1')); await page.goto('/#/'); await page.waitForFunction(() => 'emu' in window); const uid = await enter(page, email)
  const name = page.getByLabel('Your name'), home = page.getByRole('heading', { name: /^Good / }); await name.or(home).first().waitFor({ timeout: 30_000 }); if (await name.isVisible()) { await name.fill('Tester'); await page.getByRole('button', { name: 'Start learning' }).click() } await home.waitFor()
  await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check(); await page.goto('/#/streaming'); return uid
}
const row = (page: Page) => page.getByTestId('download-row'), player = (page: Page) => page.getByTestId('video-player'), where = (page: Page) => page.getByRole('dialog', { name: 'Where should it be saved?' })
const tab = async (page: Page, name: string) => { await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('navigation', { name: 'Streaming sections' }).getByRole('button', { name: name === 'Movies' || name === 'Serials' ? `My ${name}` : name, exact: true }).click() }
/** The fingerprint of what is stored on this device, put back together. */
const kept = (page: Page) => page.evaluate(() => new Promise<string>((yes) => { const o = indexedDB.open('grandmaster-ai'); o.onsuccess = () => { const g = o.result.transaction('offlineParts').objectStore('offlineParts').getAll(); g.onsuccess = async () => { o.result.close(); const b = await new Blob(g.result.map((p: { blob: Blob }) => p.blob)).arrayBuffer(); yes(b.byteLength ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('') : '') } } }))
async function say(page: Page, text: string) { const box = page.getByLabel('Message the assistant'); if (!(await box.isVisible())) await page.getByRole('button', { name: /assistant/i }).first().click(); await box.fill(text); await box.press('Enter') }
async function add(page: Page) { await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('button', { name: 'Add video' }).click(); await page.getByRole('radio', { name: 'From this device' }).click(); await page.getByLabel('Videos from this device').setInputFiles(TRAVEL); await expect(where(page)).toBeVisible() }

test('one device sends a video to the cloud; another gets it, keeps it, watches it offline and carries on; another account sees nothing', async ({ page, browser }) => {
  const email = account('a'), uid = await signIn(page, email); await add(page)
  expect(((await (await fetch(`${EMU}?prefix=users/${uid}/`, { headers: ADMIN })).json()) as { items?: unknown[] }).items ?? []).toHaveLength(0)                 // choosing a file sends nothing
  await expect(page.getByTestId('cloud-line')).toContainText('of 5 GB free'); await where(page).getByRole('radio', { name: /Save to My Cloud/ }).click(); await where(page).getByRole('button', { name: 'Save to My Cloud', exact: true }).click(); await tab(page, 'Downloads')
  await expect(row(page)).toHaveAttribute('data-status', 'completed', { timeout: 30_000 }); await expect(row(page)).toContainText('My Cloud')
  const items = ((await (await fetch(`${EMU}?prefix=users/${uid}/cloud/videos/`, { headers: ADMIN })).json()) as { items: { name: string }[] }).items; expect(items).toHaveLength(1)
  const meta = await (await fetch(`${EMU}/${encodeURIComponent(items[0].name)}`, { headers: ADMIN })).json() as { size: string; contentType: string }; expect(Number(meta.size)).toBe(SIZE); expect(meta.contentType).toBe('video/webm')
  expect((await fetch(`${EMU}/${encodeURIComponent(items[0].name)}?alt=media`)).status).toBe(403)                      // without an account it can't be read

  // the second device: listed, not downloaded by itself
  const two = await browser.newContext({ serviceWorkers: 'block' }), other = await two.newPage(); await signIn(other, email); await tab(other, 'Saved videos'); await other.getByRole('radio', { name: 'Cloud library' }).click(); await expect(other.getByRole('button', { name: 'Open travel video' })).toBeVisible({ timeout: 20_000 }); expect(await kept(other)).toBe('')
  // watched on the first, carried on with on the second
  await tab(page, 'Saved videos'); await page.getByRole('button', { name: 'Open travel video' }).click(); await expect(player(page)).toHaveAttribute('data-state', 'playing'); await page.waitForTimeout(4500); await page.mouse.move(300, 300); await page.mouse.move(340, 320); await page.getByRole('button', { name: 'Close', exact: true }).click({ timeout: 3000 }); await expect(player(page)).toHaveCount(0)
  await tab(other, 'Home'); await expect(other.getByRole('heading', { name: 'Continue Watching' })).toBeVisible({ timeout: 15_000 }); await other.getByRole('button', { name: 'Resume Watching' }).click(); await expect(player(other)).toContainText('From My Cloud'); await expect.poll(() => other.locator('[data-testid=video-player] video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(3); await other.keyboard.press('Escape'); await expect(player(other)).toHaveCount(0)
  // kept there on request, byte for byte
  await other.getByRole('button', { name: 'Options for travel video' }).first().click(); await other.getByRole('dialog', { name: 'Video options' }).getByRole('button', { name: 'Download', exact: true }).click(); await expect(other.getByTestId('cloud-line')).toContainText('Already in My Cloud'); await where(other).getByRole('button', { name: 'Download', exact: true }).click(); await tab(other, 'Downloads'); await expect(row(other)).toHaveAttribute('data-status', 'completed', { timeout: 20_000 }); expect(await kept(other)).toBe(SUM)
  await two.setOffline(true); await other.getByRole('button', { name: 'Play travel video offline' }).click(); await expect(player(other)).toHaveAttribute('data-state', 'playing'); await expect(player(other)).toContainText('Offline copy on this device'); await other.keyboard.press('Escape'); await expect(player(other)).toHaveCount(0); await two.setOffline(false)

  // the same browser, another account: neither the cloud video nor its copy is shown, played or readable
  await other.evaluate(() => (window as unknown as Emu).emu.signOut()); const b = await enter(other, account('b')); expect(b).not.toBe(uid)
  const name = other.getByLabel('Your name'), nav = other.getByRole('navigation').first(); await name.or(nav).first().waitFor({ timeout: 30_000 }); await other.goto('/#/streaming?tab=downloads'); await other.waitForTimeout(1500); await expect(row(other)).toHaveCount(0); await other.goto('/#/streaming?tab=library'); await expect(other.getByRole('button', { name: 'Open travel video' })).toHaveCount(0)
  // deleting the copy on the first account's return leaves the cloud alone
  await other.evaluate(() => (window as unknown as Emu).emu.signOut()); await enter(other, email); await other.goto('/#/streaming?tab=downloads'); await expect(row(other)).toHaveAttribute('data-status', 'completed', { timeout: 20_000 }); await other.getByRole('button', { name: 'Delete the downloaded copy of travel video' }).click(); await other.getByRole('button', { name: 'Delete copy' }).click(); await expect(row(other)).toHaveCount(0); expect(await kept(other)).toBe('')
  expect((await fetch(`${EMU}/${encodeURIComponent(items[0].name)}`, { headers: ADMIN })).status).toBe(200); await two.close()
})

test('Bobo sends this video to the cloud and says so only once it is there', async ({ page }) => {
  const uid = await signIn(page, account('c')); await add(page); await page.keyboard.press('Escape'); await say(page, 'Save this video to my cloud.'); const log = page.getByRole('log').first(); await expect(log).toContainText('Saved “travel video”', { timeout: 30_000 })
  expect(((await (await fetch(`${EMU}?prefix=users/${uid}/cloud/videos/`, { headers: ADMIN })).json()) as { items: unknown[] }).items).toHaveLength(1); await say(page, 'Save this video to my cloud.'); await expect(log).toContainText('already in your cloud'); await say(page, 'How much storage is remaining?'); await expect(log).toContainText('My Cloud has')
})
