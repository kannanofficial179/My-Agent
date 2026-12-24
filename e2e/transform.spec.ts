/** Bobo's transformation against the production build: it follows real work, matches the chosen colour, leaves an empty background, and returns to rest. */
import { test, expect, type Page } from '@playwright/test'

async function open(p: Page, hash = '/settings?s=control') {
  await p.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1'))
  await p.goto(`/#${hash}`)
  const name = p.getByLabel('Your name')
  if (await name.waitFor({ timeout: 10_000 }).then(() => true, () => false)) { await name.fill('Tester'); await p.getByRole('button', { name: 'Start learning' }).click(); await p.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor({ timeout: 30_000 }); await p.goto(`/#${hash}`) }
}
/** Records every phase the orb and every state the border go through, and the orb's pixels while it works. */
const watch = (p: Page) => p.evaluate(() => {
  const w = window as unknown as { seen: { orb: string[]; border: string[]; purple: number; other: number; corner: number; both: number } }
  w.seen = { orb: [], border: [], purple: 0, other: 0, corner: 0, both: 0 }
  const add = (l: string[], v: string | null | undefined) => { if (v && l.at(-1) !== v) l.push(v) }
  const look = () => {
    const orb = document.querySelector<HTMLElement>('[data-testid=control-panel] .orb'), b = document.querySelector('[data-testid=control-border]')
    add(w.seen.orb, orb?.dataset.phase); add(w.seen.border, b?.getAttribute('data-state')); if (orb && b) w.seen.both++
    const c = orb?.querySelector('canvas'), phase = orb?.dataset.phase
    if (c && c.width > 8 && phase && !/idle|error|activating/.test(phase)) {
      const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) { if (data[i + 2] >= data[i] && data[i] >= data[i + 1]) w.seen.purple++; else w.seen.other++ }
      w.seen.corner = Math.max(w.seen.corner, data[3])
    }
    requestAnimationFrame(look)
  }
  look()
})
const seen = (p: Page) => p.evaluate(() => (window as unknown as { seen: { orb: string[]; border: string[]; purple: number; other: number; corner: number; both: number } }).seen)
async function say(p: Page, text: string) {
  const input = p.getByLabel('Message the assistant')
  if (!(await input.isVisible().catch(() => false))) await p.getByRole('button', { name: 'Open assistant' }).click()
  await input.fill(text); await input.press('Enter')
}

for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const)
  test(`${name}: the orb works in the chosen colour, in step with the border, then rests`, async ({ page }) => {
    await page.setViewportSize(viewport); const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
    await open(page)
    await page.getByRole('switch', { name: 'Enable Chromium Control' }).click({ force: true })
    await page.getByRole('radio', { name: 'Slow' }).click(); await page.getByRole('radio', { name: 'Violet' }).click()   // slow enough that every state is on screen for several frames
    await watch(page)
    await say(page, 'use chromium control to create a note: Buy oat milk')
    await expect(page.getByTestId('control-panel')).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(900); await page.screenshot({ path: `e2e/shots/transform-${name}.png` })
    await expect(page.getByText('Bobo finished')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('control-border')).toHaveCount(0, { timeout: 5000 })
    await expect(page.locator('[data-testid=control-panel] .orb')).toHaveCount(0)
    const s = await seen(page); console.log(name, JSON.stringify(s))
    for (const x of ['typing', 'saving', 'completed']) expect(s.border).toContain(x)
    // a check of stored data can be over within one frame; whatever the border does show, the orb shows too
    for (const x of ['typing', 'saving', 'verifying', 'completed']) if (s.border.indexOf(x, s.border.indexOf('active')) > 0) expect(s.orb).toContain(x)
    expect(s.both).toBeGreaterThan(20)
    expect(s.purple).toBeGreaterThan(1000); expect(s.other / s.purple).toBeLessThan(0.02)   // one hue, the chosen one
    expect(s.corner).toBeLessThan(8)                                                       // nothing behind the shape
    expect(errors).toEqual([])
  })

test('Stop returns the orb to rest at once', async ({ page }) => {
  await open(page)
  await page.getByRole('switch', { name: 'Enable Chromium Control' }).click({ force: true }); await page.getByRole('radio', { name: 'Slow' }).click()
  await say(page, 'use chromium control to create a note: Something quite long to type')
  await expect(page.locator('[data-testid=control-panel] .orb')).toHaveAttribute('data-phase', 'typing', { timeout: 20_000 })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('control-border')).toBeHidden({ timeout: 300 })
  await expect(page.getByTestId('control-panel')).toHaveCount(0, { timeout: 3000 })
  await expect(page.getByTestId('bobo-face')).toHaveAttribute('data-phase', 'idle', { timeout: 5000 })
})

test('with Chromium Control off, Bobo still transforms in chat; the switch turns it off', async ({ page }) => {
  await open(page, '/settings?s=assistant')
  await say(page, 'what time is it')
  await expect(page.getByTestId('bobo-face')).toHaveAttribute('data-phase', /activating|analysing|executing/)
  await expect(page.getByTestId('control-border')).toHaveCount(0)
  await expect(page.getByTestId('bobo-face')).toHaveAttribute('data-phase', 'completed', { timeout: 10_000 })
  await expect(page.getByTestId('bobo-face')).toHaveAttribute('data-phase', 'idle', { timeout: 5000 })
  await page.getByRole('button', { name: 'Close assistant' }).click()
  await page.getByRole('switch', { name: 'Enable transformation effects' }).click({ force: true })
  await page.getByRole('button', { name: 'Open assistant' }).click()
  await expect(page.getByTestId('energy-orb')).toHaveCount(0)
})

/** How much of the orb's outline changes between looks 150 ms apart, for each of 8 looks. */
const changes = (page: Page) => page.evaluate(async () => {
  const shape = () => { const c = document.querySelector<HTMLCanvasElement>('[data-testid=control-panel] canvas')!; const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height); return Array.from({ length: data.length / 4 }, (_, i) => data[i * 4 + 3] > 200) }
  const out: number[] = []; let a = shape()
  for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 150)); const b = shape(); out.push(a.filter((v, k) => v !== b[k]).length / Math.max(1, a.filter(Boolean).length)); a = b }
  return out
})
for (const [name, still] of [['animations off on the device: the orb still flows', false], ['its own Reduce motion switch: the orb holds still', true]] as const)
  test(name, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); await open(page)
    if (still) await page.getByRole('switch', { name: 'Reduce motion in these effects' }).click({ force: true })
    await page.getByRole('switch', { name: 'Enable Chromium Control' }).click({ force: true }); await page.getByRole('radio', { name: 'Slow' }).click()
    await say(page, 'use chromium control to create a note: Something quite long to type here please, so that there is time to look')
    await expect(page.locator('[data-testid=control-panel] .orb')).toHaveAttribute('data-phase', 'typing', { timeout: 20_000 })
    const c = await changes(page); console.log(name, c.map((v) => v.toFixed(2)).join(' '))
    if (still) expect(Math.max(...c)).toBeLessThan(0.02); else expect(Math.min(...c)).toBeGreaterThan(0.05)
  })
