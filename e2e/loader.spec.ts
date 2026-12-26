/** The one loading sign, on real screens held in their loading state, with the device's animations off. Runs with playwright.cloud.config.ts (it needs an account for the photo and video screens). */
import { test, expect, type Locator, type Page } from '@playwright/test'
test.use({ serviceWorkers: 'block' })
const FIX = 'e2e/fixtures/cloud/'
/** It must be drawn (blue, not empty), have nothing behind it, and really change shape. */
async function flows(l: Locator, name: string) {
  const loader = l.locator('.loader').first(); await expect(loader).toHaveAttribute('data-live', 'true', { timeout: 15_000 })
  const r = await loader.locator('canvas').evaluate(async (c: HTMLCanvasElement) => {
    const look = () => { const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height); let blue = 0, other = 0; const on: boolean[] = []; for (let i = 0; i < data.length; i += 4) { const v = data[i + 3] > 200; on.push(v); if (v) { if (data[i + 2] >= data[i + 1] && data[i + 1] >= data[i]) blue++; else other++ } } return { blue, other, on, corner: data[3] } }
    await new Promise((y) => setTimeout(y, 200)); const a = look(); await new Promise((y) => setTimeout(y, 300)); const b = look()
    return { still: c.isConnected, blue: a.blue, other: a.other, corner: a.corner, moved: a.on.filter((v, i) => v !== b.on[i]).length / Math.max(1, a.blue) }
  })
  console.log(name, JSON.stringify(r)); expect(r.still, 'the sign left the page while it was measured').toBe(true); expect(r.blue).toBeGreaterThan(40); expect(r.other / r.blue).toBeLessThan(0.05); expect(r.corner).toBeLessThan(8); expect(r.moved).toBeGreaterThan(0.03)
}
const shot = (p: Page, n: string) => p.screenshot({ path: `e2e/shots/loader-${n}.png` })

test('photo, video, game and chat show the same flowing sign', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.addInitScript(() => localStorage.setItem('gm-fs-default', '1')); await page.goto('/#/cloud'); await page.waitForFunction(() => 'emu' in window)
  await page.evaluate((e) => (window as unknown as { emu: { signIn(e: string): Promise<string> } }).emu.signIn(e), `load-${Date.now()}@example.test`)
  const name = page.getByLabel('Your name'); await name.or(page.getByTestId('cloud')).first().waitFor({ timeout: 30_000 }); if (await name.isVisible()) { await name.fill('Tester'); await page.getByRole('button', { name: 'Start learning' }).click(); await page.getByRole('heading', { name: /^Good / }).waitFor(); await page.goto('/#/cloud') }
  await page.getByLabel('Files to upload').setInputFiles([`${FIX}beach.jpg`, `${FIX}family_video.webm`]); await page.getByRole('button', { name: /^Upload 2 files/ }).click(); await expect(page.getByTestId('cloud-file')).toHaveCount(2, { timeout: 40_000 })
  await page.route(/9199.*(photos|videos).*alt=media/, () => undefined)   // never answered: stays loading
  await page.getByRole('button', { name: 'Open beach.jpg' }).click(); await flows(page.getByRole('status', { name: 'Loading photo' }), 'photo'); await shot(page, 'photo'); await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Play family_video.webm' }).click(); await flows(page.getByRole('status', { name: 'Loading video' }), 'video'); await shot(page, 'video'); await page.getByRole('button', { name: 'Close', exact: true }).click()

  await page.route(/\/assets\/Game-.*\.js/, () => undefined); await page.goto('/#/g/sudoku'); await flows(page.getByRole('status').filter({ hasText: 'Loading game' }), 'game')
  for (const [w, h, n] of [[1280, 720, 'game'], [390, 844, 'game-phone']] as const) {   // in the middle of the space beside or above the menus, and nothing to scroll
    await page.setViewportSize({ width: w, height: h }); const sign = (await page.getByRole('status').filter({ hasText: 'Loading game' }).locator('.loader').boundingBox())!, main = (await page.locator('main').boundingBox())!
    expect(Math.abs(sign.x + sign.width / 2 - main.x - main.width / 2)).toBeLessThan(3); expect(Math.abs(sign.y + sign.height / 2 - h / 2)).toBeLessThan(h * 0.12); expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1); await shot(page, n)
  }
  await page.setViewportSize({ width: 1280, height: 720 })

  await page.route(/\/api\//, () => undefined); await page.goto('/#/'); await page.getByRole('button', { name: 'Open assistant' }).click(); const box = page.getByLabel('Message the assistant'); await box.fill('Explain why the sky is blue in detail'); await box.press('Enter')
  await flows(page.getByTestId('activity'), 'chat'); await shot(page, 'chat'); expect(errors).toEqual([])
})
