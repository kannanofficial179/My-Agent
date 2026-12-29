/** Driving Mode and its settings in a real browser. The location is SIMULATED: a made-up route fed to the page in place of the phone's GPS. No real drive is claimed. */
import { test, expect, type Page } from '@playwright/test'
test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } })

type Route = { v: number; rate?: number; acc?: number; lost?: boolean; jump?: boolean; device?: boolean }
const GPS = ({ mode, perm }: { mode: 'ok' | 'denied' | 'none'; perm: PermissionState }) => {
  const g = globalThis as unknown as { route: Route; watches: Record<number, (p: unknown) => void>; asked: number }
  type Route = { v: number; rate?: number; acc?: number; lost?: boolean; jump?: boolean; device?: boolean }
  g.route = { v: 0 }; g.watches = {}; g.asked = 0
  const q = navigator.permissions?.query.bind(navigator.permissions); if (q) navigator.permissions.query = (d) => ((d.name as string) === 'geolocation' ? Promise.resolve({ state: perm, addEventListener() {}, removeEventListener() {} } as unknown as PermissionStatus) : q(d))
  if (mode === 'none') { delete (Navigator.prototype as { geolocation?: unknown }).geolocation; return }
  let v = 0, h = 40, la = 11, lo = 78, n = 0
  const fix = () => { const r = g.route; v += Math.max(-25, Math.min(25, r.v - v)); h = (h + (v > 2 ? r.rate ?? 0 : 0) + 360) % 360; const d = v / 3.6, a = (h * Math.PI) / 180; la += (d * Math.cos(a)) / 111195; lo += (d * Math.sin(a)) / 109150; const off = r.jump ? 0.5 : 0; return { timestamp: Date.now(), coords: { latitude: la + off, longitude: lo, accuracy: r.acc ?? 6, speed: r.device === false ? null : v / 3.6, heading: r.device === false || v < 2 ? null : h } } }
  setInterval(() => { if (g.route.lost) return; const f = fix(); Object.values(g.watches).forEach((w) => w(f)) }, 500)
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
    watchPosition(ok: (p: unknown) => void, no?: (e: unknown) => void) { g.asked++; const id = ++n; if (mode === 'denied') setTimeout(() => no?.({ code: 1, PERMISSION_DENIED: 1 }), 50); else g.watches[id] = ok; return id }, clearWatch(id: number) { delete g.watches[id] },
    getCurrentPosition(ok: (p: unknown) => void, no?: (e: unknown) => void) { setTimeout(() => (mode === 'denied' ? no?.({ code: 1, PERMISSION_DENIED: 1 }) : ok(fix())), 50) } } })
}
const route = (p: Page, r: Route) => p.evaluate((x) => { (globalThis as unknown as { route: unknown }).route = x }, r)
const watches = (p: Page) => p.evaluate(() => Object.keys((globalThis as unknown as { watches: object }).watches).length)
async function open(p: Page, to = '/drive', mode: 'ok' | 'denied' | 'none' = 'ok', perm: PermissionState = 'prompt') {
  const errors: string[] = []; p.on('pageerror', (e) => errors.push(e.message)); await p.addInitScript(GPS, { mode, perm }); await p.goto('/#/')
  const you = p.getByLabel('Your name'); if (await you.waitFor({ timeout: 10_000 }).then(() => true, () => false)) { await you.fill('Tester'); await p.getByRole('button', { name: 'Start learning' }).click(); await p.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor() }
  if (to !== '/') await p.goto(`/#${to}`); return errors
}
const begin = (p: Page) => p.getByRole('button', { name: 'Start', exact: true }).click()
const speed = (p: Page) => p.getByTestId('dash-speed').getAttribute('data-speed').then((x) => (x ? +x : null))
const wheel = (p: Page) => p.getByTestId('dash-wheel').getAttribute('data-angle').then(Number)
const road = (p: Page) => p.getByTestId('drive-road').evaluate((c) => ({ roll: +c.dataset.roll!, bend: +c.dataset.bend! }))
const shift = (p: Page) => p.getByTestId('drive-car').getAttribute('data-shift').then(Number)
const setting = (p: Page, part: string) => p.goto(`/#/settings?s=driving&p=${part}`)
const pick = (p: Page, group: string, name: string) => p.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name, exact: true }).click()

test('asks first, then shows real figures, and wheel, road and car move as one (simulated GPS)', async ({ page }) => {
  const errors = await open(page); expect(await page.evaluate(() => (globalThis as unknown as { asked: number }).asked)).toBe(0)
  await begin(page); await expect(page.getByTestId('dash-gps')).toContainText('±6 m'); await expect.poll(() => speed(page)).toBe(0)
  expect(await wheel(page)).toBe(0); const still = await road(page); await page.waitForTimeout(700); expect(await road(page)).toEqual(still)
  await route(page, { v: 80 }); await expect.poll(() => speed(page), { timeout: 15_000 }).toBeGreaterThan(75); expect((await road(page)).roll).toBeGreaterThan(still.roll + 5); expect(Math.abs(await wheel(page))).toBeLessThan(3)
  // strong left, then right: all three agree
  await route(page, { v: 40, rate: -9 }); await expect.poll(() => wheel(page), { timeout: 15_000 }).toBeLessThan(-60); expect((await road(page)).bend).toBeLessThan(-0.5); await expect.poll(() => shift(page)).toBeLessThan(-0.1); await expect(page.getByTestId('dash-way')).toHaveText('Turning left')
  await route(page, { v: 40, rate: 2 }); await expect.poll(() => wheel(page), { timeout: 15_000 }).toBeGreaterThan(12); const gentle = await wheel(page); expect(gentle).toBeLessThan(50); expect((await road(page)).bend).toBeGreaterThan(0)
  await route(page, { v: 40, rate: 9 }); await expect.poll(() => wheel(page), { timeout: 15_000 }).toBeGreaterThan(60); await expect.poll(() => shift(page)).toBeGreaterThan(0.1)
  // straight again, slower, standing
  await route(page, { v: 40 }); await expect.poll(async () => Math.abs(await wheel(page)), { timeout: 20_000 }).toBeLessThan(2)
  await route(page, { v: 0 }); await expect.poll(() => speed(page), { timeout: 20_000 }).toBe(0); await page.waitForTimeout(3000); const end = await road(page); await page.waitForTimeout(700); expect(await road(page)).toEqual(end)
  expect(errors).toEqual([])
})

test('no signal, a poor one and a jump: nothing is made up, the wheel centres and the road stops', async ({ page }) => {
  await open(page); await begin(page); await route(page, { v: 60, rate: -5 }); await expect.poll(() => wheel(page), { timeout: 20_000 }).toBeLessThan(-20)
  await route(page, { v: 60, jump: true }); await page.waitForTimeout(800); expect(await speed(page)).toBeLessThan(80); await route(page, { v: 60 }); await page.waitForTimeout(1500)
  await route(page, { v: 60, lost: true }); await expect.poll(() => speed(page), { timeout: 15_000 }).toBeNull(); await expect(page.getByTestId('dash-gps')).toContainText('No GPS'); await expect(page.getByTestId('dash-way')).toHaveText('No live direction')
  await expect.poll(async () => Math.abs(await wheel(page)), { timeout: 8000 }).toBeLessThan(0.5); await expect(page.getByTestId('dash-wheel')).toHaveAttribute('aria-label', /centred.*unavailable/); await page.waitForTimeout(4000); const a = await road(page); await page.waitForTimeout(700); expect((await road(page)).roll).toBe(a.roll)
  await route(page, { v: 60, acc: 200 }); await expect(page.getByTestId('dash-gps')).toContainText('Weak GPS', { timeout: 8000 }); expect(await speed(page)).toBeNull()
})

test('blocked location says so; no numbers', async ({ page }) => {
  await open(page, '/drive', 'denied'); await begin(page); await expect(page.getByRole('alert').filter({ hasText: 'Location is switched off for Hobbay' })).toBeVisible(); expect(await speed(page)).toBeNull(); await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
})

test('the trip survives a refresh and a return, and only a new journey clears it; exit lets go of everything', async ({ page }) => {
  await open(page); await begin(page); await route(page, { v: 100 }); await expect.poll(async () => parseFloat((await page.getByTestId('dash-trip').innerText()).replace('TRIP', '')), { timeout: 25_000 }).toBeGreaterThan(0.1)
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide'))); await page.reload(); await expect(page.getByTestId('dash')).toBeVisible(); await expect(page.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0); const trip = async () => parseFloat((await page.getByTestId('dash-trip').innerText()).replace('TRIP', '')); expect(await trip()).toBeGreaterThan(0.09)
  await page.getByRole('button', { name: 'Exit Driving Mode' }).click(); await expect(page.getByTestId('dash')).toHaveCount(0); expect(await watches(page)).toBe(0)
  await page.goto('/#/drive'); await begin(page); expect(await trip()).toBeGreaterThan(0.09); expect(await watches(page)).toBe(1)
  await page.getByRole('button', { name: 'Driving options' }).click(); await page.getByRole('button', { name: 'Start a new journey from 0' }).click(); await expect.poll(trip).toBeLessThan(0.03)
})

test('music never starts by itself, there is no microphone button, and the player is the app’s own', async ({ page }) => {
  await open(page); await begin(page); await expect(page.getByTestId('dash-media')).toContainText('No music chosen'); expect(await page.evaluate(() => [...document.querySelectorAll('audio,video')].every((x) => (x as HTMLMediaElement).paused))).toBe(true)
  await expect(page.getByTestId('dash').getByRole('button', { name: /Bobo|listen|microphone/i })).toHaveCount(0)
  for (const name of ['Previous song', 'Play', 'Next song']) await expect(page.getByTestId('dash').getByRole('button', { name, exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Open the music panel' }).click(); const panel = page.getByRole('dialog', { name: 'Music panel' }); await expect(panel.getByRole('button', { name: 'Melody' })).toBeVisible(); await panel.getByLabel('Volume').fill('40'); expect(await page.evaluate(() => localStorage.getItem('gm-music-volume'))).toBe('0.4')
})

test('nothing overlaps or scrolls on phones, lying down, tablets and desktops', async ({ page }) => {
  await open(page); await begin(page)
  for (const [w, h] of [[360, 640], [390, 844], [430, 932], [768, 1024], [568, 320], [667, 375], [740, 360], [844, 390], [932, 430], [1024, 768], [1280, 720], [1536, 864]]) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(700); const wide = w / h >= 1.25;
    const r = await page.evaluate((parts) => { const box = (s: string) => { const b = document.querySelector(s)!.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom } }; return { boxes: Object.fromEntries(parts.map((s) => [s, box(s)])), over: [document.documentElement.scrollWidth - innerWidth, document.querySelector('.dash')!.scrollHeight - innerHeight], w: innerWidth, h: innerHeight } }, ['.dash-dial', '.dash-wheel', '.dash-car', '[data-testid=dash-media]', ...(wide ? ['.dash-way', '.dash-journey', '[data-testid=dash-gps]', '[data-testid=dash-time]', '[aria-label="Driving options"]', '[aria-label="Exit Driving Mode"]', '[aria-label="Talk to Bobo"]', '.dash-gear', '.dash-gear:nth-of-type(4) + span'] : ['.dash-top', '[data-testid=dash-compass]', '.dash-gear'])])
    expect(r.over.every((x) => x <= 0), `${w}x${h} scrolls`).toBe(true); const e = Object.entries(r.boxes)
    for (const [n, b] of e) expect(b.l >= -1 && b.t >= -1 && b.r <= r.w + 1 && b.b <= r.h + 1, `${n} fits ${w}x${h}`).toBe(true)
    for (let i = 0; i < e.length; i++) for (let j = i + 1; j < e.length; j++) { const [a, b] = [e[i][1], e[j][1]], x = Math.min(a.r, b.r) - Math.max(a.l, b.l), y = Math.min(a.b, b.b) - Math.max(a.t, b.t); expect(x > 3 && y > 3, `${e[i][0]} meets ${e[j][0]} at ${w}x${h}: ${x.toFixed()}×${y.toFixed()}`).toBe(false) }
    expect(r.boxes['.dash-car'].r - r.boxes['.dash-car'].l, `car at ${w}x${h}`).toBeGreaterThan(100); expect(r.boxes['.dash-wheel'].r - r.boxes['.dash-wheel'].l).toBeGreaterThan(120)
  }
})

test('settings really change the dashboard, are kept after a refresh, and can be reset', async ({ page }) => {
  await open(page, '/settings?s=driving&p=speed'); const demo = page.getByTestId('drive-preview'); await expect(demo).toContainText('Preview with demo values'); await expect(demo.getByTestId('dash-unit')).toHaveText('km/h')
  await pick(page, 'Unit', 'mph'); await expect(demo.getByTestId('dash-unit')).toHaveText('mph'); await page.getByRole('switch', { name: 'Compass' }).click(); await expect(demo.getByTestId('dash-compass')).toHaveCount(0)
  await setting(page, 'appearance'); await page.getByLabel('Day or night').selectOption('night'); await pick(page, 'Accent colour', 'Amber'); await expect(page.locator('.dash-demo')).toHaveAttribute('data-accent', 'amber')
  await setting(page, 'road'); await page.getByRole('switch', { name: 'Steering wheel' }).click(); await expect(page.getByTestId('dash-wheel')).toHaveCount(0)
  await setting(page, 'general'); await page.getByRole('switch', { name: 'Ask before it fills the screen' }).click(); await page.waitForTimeout(600); await page.reload(); await expect(page.getByRole('switch', { name: 'Ask before it fills the screen' })).not.toBeChecked()
  await page.goto('/#/drive'); const dash = page.getByTestId('dash'); await expect(dash).toHaveAttribute('data-night', 'true'); await expect(dash).toHaveAttribute('data-accent', 'amber'); await expect(dash.getByTestId('dash-unit')).toHaveText('mph'); await expect(dash.getByTestId('dash-compass')).toHaveCount(0); await expect(dash.getByTestId('dash-wheel')).toHaveCount(0)
  await route(page, { v: 80 }); await expect.poll(() => speed(page), { timeout: 15_000 }).toBe(50)
  await page.getByRole('button', { name: 'Exit Driving Mode' }).click(); await setting(page, 'reset'); await page.getByRole('button', { name: 'Reset Driving Mode settings' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Reset', exact: true }).click(); await expect(page.getByRole('dialog')).toHaveCount(0)
  await setting(page, 'speed'); await expect(page.getByTestId('drive-preview').getByTestId('dash-unit')).toHaveText('km/h'); await expect(page.getByRole('switch', { name: 'Compass' })).toBeChecked()
})

test('switched off: no Home link, no dashboard, no look at the location', async ({ page }) => {
  await open(page, '/settings?s=driving&p=general', 'ok', 'granted'); await expect.poll(() => watches(page)).toBe(1); await page.getByRole('switch', { name: 'Enable Driving Mode' }).click(); await expect.poll(() => watches(page)).toBe(0)
  await page.goto('/#/'); await expect(page.getByRole('main').getByRole('link', { name: 'Driving Mode' })).toHaveCount(0); await page.goto('/#/drive'); await expect(page.getByText('Driving Mode is switched off')).toBeVisible(); await expect(page.getByTestId('dash')).toHaveCount(0)
})

test('noticing a journey: a question, never the dashboard; “by hand” stays silent; opening by itself needs a yes and a countdown', async ({ page }) => {
  test.setTimeout(150_000); await open(page, '/settings?s=driving&p=detection', 'ok', 'granted'); await page.getByLabel('Steady movement needed').fill('10'); await page.getByLabel('Steady movement needed').blur(); await page.getByRole('button', { name: 'Test the sensors' }).click(); await expect(page.getByTestId('sensor-test')).toContainText('Accurate to ±6 m')
  await setting(page, 'activation'); await pick(page, 'When a car journey is noticed', 'Nothing'); await page.goto('/#/'); await route(page, { v: 60 }); await page.waitForTimeout(4000); expect(await watches(page)).toBe(0); await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await setting(page, 'activation'); await pick(page, 'When a car journey is noticed', 'Suggest it'); await page.goto('/#/'); const ask = page.getByRole('alertdialog', { name: 'Driving Mode' }); await expect(ask).toContainText('You’re on the move. Activate Driving Mode?', { timeout: 40_000 }); await expect(page.getByTestId('dash')).toHaveCount(0); await ask.getByRole('button', { name: 'Not now' }).click(); await expect(ask).toHaveCount(0)
  await setting(page, 'activation'); await pick(page, 'When a car journey is noticed', 'Open it'); await page.getByRole('dialog').getByRole('button', { name: 'Allow it' }).click(); await page.waitForTimeout(600); await page.goto('/#/tasks'); await page.reload(); await route(page, { v: 60 })
  await expect(ask).toContainText('Activate Driving Mode?', { timeout: 40_000 }); await page.waitForTimeout(1500); await expect(page.getByTestId('dash')).toHaveCount(0)       // another page: only asked
  await page.evaluate(() => { location.hash = '#/' }); await expect(ask).toContainText(/Opening Driving Mode in \d/); await expect(page.getByTestId('dash')).toBeVisible({ timeout: 20_000 })
})

test('videos stay hidden during a journey, at 0 km/h too, until “I’m safely parked”; moving hides them again', async ({ page }) => {
  await open(page, '/settings?s=modules'); await page.getByRole('switch', { name: 'Enable Streaming' }).click(); await page.waitForTimeout(600)
  await page.route('**/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: '' })); await page.route('**/oembed**', (r) => r.fulfill({ json: { title: 'A test video', author_name: 'Channel' }, headers: { 'access-control-allow-origin': '*' } }))
  await page.goto('/#/streaming'); await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('button', { name: 'Add video' }).click(); await page.getByLabel('Video or playlist link').fill('https://youtu.be/dQw4w9WgXcQ'); await page.getByRole('button', { name: 'Add', exact: true }).click(); await expect(page.getByRole('dialog').getByRole('status')).toContainText('Saved'); await page.keyboard.press('Escape')
  await page.goto('/#/drive'); await begin(page); await expect.poll(() => speed(page)).toBe(0); await page.goto('/#/streaming'); await page.getByRole('button', { name: 'Open A test video' }).click(); const gate = page.getByTestId('parked-gate'); await expect(gate).toBeVisible()
  await page.getByRole('button', { name: 'I’m safely parked' }).click(); await expect(gate).toHaveCount(0); await route(page, { v: 40 }); await expect(gate).toBeVisible({ timeout: 15_000 }); await expect(gate.getByRole('button', { name: 'Not while moving' })).toBeDisabled()
  await setting(page, 'safety'); await expect(page.getByText('Always on')).toHaveCount(2)
})

test('journeys are kept only when that is switched on, without places, and can be cleared', async ({ page }) => {
  await open(page); const ride = async () => { await begin(page); await route(page, { v: 100 }); const from = Date.now(); await page.waitForTimeout(9000); expect(Date.now() - from).toBeGreaterThan(8000); await page.getByRole('button', { name: 'Exit Driving Mode' }).click() }
  await ride(); expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('drive-history')).length)).toBe(0)
  await setting(page, 'privacy'); await page.getByRole('switch', { name: 'Keep a journey history' }).click(); await page.goto('/#/drive'); await ride()
  const kept = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.includes('hobbay-drive')).map(([, v]) => v).join()); expect(kept).toContain('distance'); expect(kept).not.toMatch(/lat|lon|coords|heading/)
  await setting(page, 'privacy'); await page.getByRole('button', { name: 'Clear journey history' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Clear', exact: true }).click(); await expect(page.getByRole('button', { name: 'Clear journey history' })).toBeDisabled()
})

test('with reduced motion the wheel still follows the road', async ({ page }) => { await page.emulateMedia({ reducedMotion: 'reduce' }); await open(page); await begin(page); await route(page, { v: 45, rate: 8 }); await expect.poll(() => wheel(page), { timeout: 15_000 }).toBeGreaterThan(50); const a = (await road(page)).roll; await page.waitForTimeout(600); expect((await road(page)).roll).toBeGreaterThan(a) })

const studio = (t: string) => `/settings?s=driving&p=studio&t=${t}`
const choice = (page: Page, group: string, name: string) => page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name, exact: true })
/** The average colour of a spot on the painted car. */
const spot = (page: Page) => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('[data-testid="vehicle"] canvas')!, d = c.getContext('2d')!.getImageData(c.width * 0.3, c.height * 0.63, 20, 8).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2] } return [r, g, b].map((x) => Math.round(x / (d.length / 4))) })

test('the studio: choosing, painting and seeing the same car while driving, also after a reload', async ({ page }) => {
  await open(page, studio('vehicle')); const car = page.getByTestId('vehicle').first()
  await page.getByLabel('Search brand or model').fill('fortuner'); await choice(page, 'Vehicle', 'Toyota Fortuner').click(); await expect(car).toHaveAttribute('data-shown', 'photo')
  await page.goto('/#' + studio('colour')); await expect(car).toHaveAttribute('data-shown', 'photo')
  await choice(page, 'Paint', 'Racing Red').click(); await expect.poll(async () => { const [r, g] = await spot(page); return r > g * 3 }).toBe(true)
  await choice(page, 'Paint', 'Gloss Black').click(); await expect.poll(async () => Math.max(...await spot(page)) < 60).toBe(true)
  await choice(page, 'Paint', 'Pearl White').click(); await expect.poll(async () => Math.min(...await spot(page)) > 150).toBe(true)
  await page.getByLabel('Paint: your own').fill('#2050d0'); await expect.poll(async () => { const [r, , b] = await spot(page); return b > r * 2 }).toBe(true); await page.waitForTimeout(500)
  await page.reload(); await expect(car).toHaveAttribute('data-shown', 'photo'); await page.goto('/#/drive'); await begin(page); await expect(car).toHaveAttribute('data-vehicle', 'toyota-fortuner'); await expect(car).toHaveAttribute('data-shown', 'photo'); const [r, , b] = await spot(page); expect(b).toBeGreaterThan(r * 2)
})
test('the studio is honest about cars without a picture and pictures that do not load', async ({ page }) => {
  await open(page, studio('vehicle')); const car = page.getByTestId('vehicle').first(), note = page.getByTestId('studio-note')
  await choice(page, 'Vehicle', 'Mahindra Thar').click(); await expect(car).toHaveAttribute('data-shown', 'drawing'); await expect(note).toContainText('no checked picture')
  await page.route(/kia-seltos\.webp/, (r) => r.abort()); await choice(page, 'Vehicle', 'Kia Seltos').click(); await expect(car).toHaveAttribute('data-shown', 'failed'); await expect(note).toContainText('couldn’t be loaded')
  await page.route(/mercedes-amg-gt\.webp/, async (r) => { await new Promise((f) => setTimeout(f, 1500)); await r.continue() }); await choice(page, 'Vehicle', 'Mercedes-AMG GT').click(); await expect(note).toContainText('Loading'); await expect(car).toHaveAttribute('data-shown', 'photo')
})
test('every wheel, instrument style and road can be chosen and is drawn', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message)); await open(page, studio('wheel'))
  const go = async (group: string) => { const l = page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio'); await l.first().waitFor(); const n = await l.count(); for (let i = 0; i < n; i++) { await l.nth(i).click(); await expect(l.nth(i)).toHaveAttribute('aria-checked', 'true') } return n }
  expect(await go('Wheel design')).toBe(9); expect(await go('Material')).toBe(4); expect(await go('Stitching')).toBe(5); await page.goto('/#' + studio('cluster')); expect(await go('Cluster')).toBe(4); await page.goto('/#' + studio('road')); expect(await go('Road')).toBe(7); expect(errors).toEqual([])
})
test('designs are saved, renamed, copied, applied, deleted and survive a reload', async ({ page }) => {
  await open(page, studio('vehicle')); await choice(page, 'Vehicle', 'Kia Seltos').click(); await page.goto('/#' + studio('saved')); const list = page.getByTestId('designs')
  await page.getByLabel('Name of this design').fill('Evening'); await page.getByRole('button', { name: 'Save this design' }).click(); await expect(list).toContainText('Evening')
  await page.getByRole('button', { name: 'Rename Evening' }).click(); await page.getByLabel('New name').fill('Night car'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.getByRole('button', { name: 'Duplicate Night car' }).click(); await expect(list.getByRole('listitem')).toHaveCount(2)
  await page.getByRole('button', { name: 'Delete Night car copy' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click(); await expect(list.getByRole('listitem')).toHaveCount(1)
  await page.getByRole('button', { name: 'Back to the default design' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Reset', exact: true }).click(); await page.waitForTimeout(500); await page.reload()
  await expect(page.getByTestId('vehicle').first()).toHaveAttribute('data-vehicle', 'hobbay-saloon'); await list.getByRole('button', { name: 'Apply' }).click(); await expect(page.getByTestId('vehicle').first()).toHaveAttribute('data-vehicle', 'kia-seltos')
})

// ---------------------------------------------------------------- the wide cockpit, for a phone on its side
const tall = { width: 390, height: 844 }, side = { width: 844, height: 390 }, mode = (page: Page) => page.getByTestId('dash').getAttribute('data-wide')
/** A stand-in for the online player, so that a song really plays in the app's own engine without the internet. It counts how many players were ever made. */
const fakePlayer = (page: Page) => page.addInitScript(() => {
  const g = globalThis as unknown as { YT: unknown; players: number }; g.players = 0
  g.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: class { at = 0; from = 0; on = false; e: { onReady(): void; onStateChange(x: { data: number }): void }
    constructor(_: unknown, o: { events: never }) { g.players++; this.e = o.events; setTimeout(() => { this.e.onReady(); this.playVideo() }, 50) }
    playVideo() { if (!this.on) { this.on = true; this.from = Date.now() } this.e.onStateChange({ data: 1 }) } pauseVideo() { if (this.on) { this.at += (Date.now() - this.from) / 1000; this.on = false } this.e.onStateChange({ data: 2 }) }
    getCurrentTime() { return this.at + (this.on ? (Date.now() - this.from) / 1000 : 0) } getDuration() { return 357 } getVideoLoadedFraction() { return 1 } setVolume() {} unMute() {} seekTo(s: number) { this.at = s; this.from = Date.now() } loadVideoById() { this.at = 0; this.on = false; this.playVideo() } destroy() {} } }
})
const SONGS: Record<string, string> = { dQw4w9WgXcQ: 'Calm Piano', '9bZkp7q19f0': 'Evening Tone', kJQP7kiw5Fk: 'Rain Loop' }
async function addSongs(page: Page) {
  await page.route('**/oembed**', (r) => { const u = decodeURIComponent(r.request().url()), id = Object.keys(SONGS).find((x) => u.includes(x))!; return r.fulfill({ json: { title: SONGS[id], author_name: 'Nora' }, headers: { 'access-control-allow-origin': '*' } }) })
  await page.route(/ytimg\.com/, (r) => { const n = Object.keys(SONGS).findIndex((x) => r.request().url().includes(x)); return r.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="${['#ff4d8d', '#12c2e9', '#7a5cff'][n]}"/><stop offset="1" stop-color="${['#4b2bd6', '#0b3a8f', '#f64f59'][n]}"/></linearGradient></defs><rect width="320" height="180" fill="url(#a)"/><circle cx="160" cy="80" r="44" fill="#fff" opacity=".25"/></svg>` }) })
  await page.goto('/#/music'); await page.getByRole('button', { name: 'Create & add' }).click(); await page.getByRole('link', { name: 'Add song link', exact: true }).click(); await page.getByLabel(/Paste one link or many/).fill(Object.keys(SONGS).map((x) => `https://youtu.be/${x}`).join('\n')); await page.getByRole('button', { name: 'Save 3 songs' }).click(); await page.getByRole('button', { name: 'Play Evening Tone' }).first().click()
}

test('turning the phone again and again keeps the journey, the scene and the song; nothing is made twice', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message)); await fakePlayer(page); await open(page); await addSongs(page); await page.goto('/#/drive'); await begin(page)
  const media = page.getByTestId('dash-media'), km = async () => parseFloat((await page.getByTestId('dash-trip').innerText()).replace('TRIP', '')); await expect(media).toContainText('Evening Tone'); await expect(media.getByRole('button', { name: 'Pause' })).toBeVisible()
  await page.getByRole('button', { name: 'D, simulated' }).click(); await route(page, { v: 80, rate: -4 }); await expect.poll(() => speed(page), { timeout: 15_000 }).toBeGreaterThan(70); expect(await mode(page)).toBeNull(); await expect(page.getByTestId('dash-compass')).toBeVisible()
  // the very same elements have to survive, so they are marked
  await page.evaluate(() => { for (const s of ['drive-road', 'vehicle', 'dash-wheel', 'dash-speed']) (document.querySelector(`[data-testid=${s}]`) as HTMLElement).dataset.same = 'yes' })
  let far = await km(), rolled = (await road(page)).roll; const made = await page.evaluate(() => (globalThis as unknown as { players: number }).players); expect(made).toBe(1)
  for (let i = 0; i < 6; i++) {
    const wide = i % 2 === 0; await page.setViewportSize(wide ? side : tall); if (wide) await expect(page.getByTestId('dash')).toHaveAttribute('data-wide', 'full'); else await expect(page.getByTestId('dash')).not.toHaveAttribute('data-wide', /./)
    expect(await speed(page)).toBeGreaterThan(65); expect(await wheel(page)).toBeLessThan(-10); expect(await km()).toBeGreaterThanOrEqual(far); far = await km(); const r = (await road(page)).roll; expect(r).toBeGreaterThan(rolled); rolled = r
    await expect(page.locator('[data-same=yes]')).toHaveCount(4); expect(await watches(page)).toBe(1); await expect(media).toContainText('Evening Tone'); await expect(media.getByRole('button', { name: 'Pause' })).toBeVisible(); await expect(page.getByRole('button', { name: 'D, simulated' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('dash-compass')).toHaveCount(wide ? 0 : 1); await expect(page.getByTestId('wide-covers')).toHaveCount(wide ? 1 : 0)
  }
  expect(await page.evaluate(() => (globalThis as unknown as { players: number }).players)).toBe(1)
  // the keys work on the app's own player, and the song's place went on
  await page.setViewportSize(side); await expect(media.locator('.wide-line')).toContainText('5:57'); expect(await media.locator('.wide-line span').first().innerText()).not.toBe('0:00'); await page.waitForTimeout(900); await page.screenshot({ path: 'e2e/shots/driving-wide.png' })
  await media.getByRole('button', { name: 'Next song' }).click(); await expect(media).not.toContainText('Evening Tone'); await media.getByRole('button', { name: 'Pause' }).click(); await expect(media.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await page.setViewportSize(tall); await page.waitForTimeout(600); await page.screenshot({ path: 'e2e/shots/driving-upright.png' }); expect(errors).toEqual([])
})

test('the wide cockpit shows measured values only: standing, turning, no signal, no location', async ({ page }) => {
  await page.setViewportSize(side); await open(page); await begin(page); const lit = page.locator('.wide-arrow[data-on]'), bar = () => page.getByTestId('wide-bar').evaluate((e) => parseFloat((e as HTMLElement).style.width)); await expect.poll(() => speed(page)).toBe(0); await expect(page.getByTestId('dash-way')).toHaveText('Standing'); await expect(lit).toHaveCount(0)
  await route(page, { v: 45, rate: 8 }); await expect(page.getByTestId('dash-way')).toHaveText('Turning right', { timeout: 15_000 }); await expect(lit).toHaveAttribute('data-side', 'r'); await expect.poll(() => wheel(page)).toBeGreaterThan(40); await expect.poll(bar).toBeGreaterThan(20)
  await route(page, { v: 45, rate: -8 }); await expect(page.getByTestId('dash-way')).toHaveText('Turning left', { timeout: 15_000 }); await expect(lit).toHaveAttribute('data-side', 'l')
  await route(page, { v: 45, lost: true }); await expect.poll(() => speed(page), { timeout: 15_000 }).toBeNull(); await expect(page.locator('.dash-speed')).toHaveText('--'); await expect(lit).toHaveCount(0); expect(await bar()).toBe(0); await expect.poll(async () => Math.abs(await wheel(page)), { timeout: 8000 }).toBeLessThan(0.5)
  // no made-up limit, range or route anywhere
  await expect(page.getByTestId('dash')).not.toContainText(/limit|range|battery|arriv/i)
})

test('display choices: portrait only, always landscape, styles and parts; kept after a reload', async ({ page }) => {
  test.setTimeout(120_000); await page.setViewportSize(side); await open(page, '/settings?s=driving&p=display'); const preview = page.getByTestId('wide-preview'), turn = page.getByLabel('When you turn the phone'); await expect(preview).toContainText('Preview with demo values')
  await pick(page, 'Speed', 'Large'); await pick(page, 'Steering wheel', 'Small'); await expect(preview.locator('.dash')).toHaveAttribute('data-dial', 'high'); await page.getByRole('switch', { name: 'Journey line' }).click(); await expect(preview.getByTestId('wide-journey')).toHaveCount(0); await page.getByRole('switch', { name: 'Music' }).click(); await expect(preview.getByTestId('dash-media')).toHaveCount(0); await page.waitForTimeout(500)
  await page.goto('/#/drive'); await page.reload(); await begin(page); const dash = page.getByTestId('dash'); await expect(dash).toHaveAttribute('data-dial', 'high'); await expect(dash).toHaveAttribute('data-helm', 'low'); await expect(page.getByTestId('wide-journey')).toHaveCount(0); await expect(page.getByTestId('dash-media')).toHaveCount(0)
  await page.setViewportSize(tall); await expect(page.getByTestId('dash-media')).toBeVisible(); await expect(page.getByTestId('dash-trip')).toBeVisible()          // the upright dashboard has its own switches
  await setting(page, 'display'); await turn.selectOption('upright'); await page.goto('/#/drive'); await page.setViewportSize(side); await page.waitForTimeout(400); expect(await mode(page)).toBeNull()
  await setting(page, 'display'); await turn.selectOption('wide'); await pick(page, 'Cockpit style', 'Minimal Drive'); await page.goto('/#/drive'); await page.setViewportSize(tall); await expect(dash).toHaveAttribute('data-turned', 'true'); await expect(dash).toHaveAttribute('data-wide', 'minimal'); await expect(page.getByTestId('dash-wheel')).toHaveCount(0)
  const b = (await dash.boundingBox())!; expect([b.x, b.y, b.width, b.height].map(Math.round)).toEqual([0, 0, 390, 844]); await page.getByRole('button', { name: 'Driving options' }).click(); await page.getByRole('radio', { name: 'Music Atmosphere' }).click(); await expect(dash).toHaveAttribute('data-wide', 'music'); await expect(page.getByTestId('dash-wheel')).toBeVisible()
})

test('the chosen car and steering wheel are the ones in the wide cockpit, by day and night, also with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await open(page, studio('vehicle')); await choice(page, 'Vehicle', 'Toyota Fortuner').click(); await page.goto('/#' + studio('colour')); await choice(page, 'Paint', 'Racing Red').click(); await page.goto('/#' + studio('wheel')); await choice(page, 'Wheel design', 'Three-Spoke Sport').click(); await page.waitForTimeout(500)
  await page.setViewportSize(side); await page.goto('/#/drive'); await page.reload(); await begin(page); const car = page.getByTestId('vehicle'); await expect(car).toHaveAttribute('data-vehicle', 'toyota-fortuner'); await expect(car).toHaveAttribute('data-shown', 'photo'); const [r, g] = await spot(page); expect(r).toBeGreaterThan(g * 3); await expect(page.getByTestId('dash-wheel')).toHaveAttribute('data-design', 'sport')
  await route(page, { v: 45, rate: 8 }); await expect.poll(() => wheel(page), { timeout: 15_000 }).toBeGreaterThan(50); const a = (await road(page)).roll; await page.waitForTimeout(600); expect((await road(page)).roll).toBeGreaterThan(a)
  for (const [name, night] of [['Night', true], ['Day', false]] as const) { await page.getByRole('button', { name: 'Driving options' }).click(); await page.getByRole('radio', { name, exact: true }).click(); await page.getByRole('button', { name: 'Close' }).click(); if (night) await expect(page.getByTestId('dash')).toHaveAttribute('data-night', 'true'); else await expect(page.getByTestId('dash')).not.toHaveAttribute('data-night', /./); await page.waitForTimeout(400); await page.screenshot({ path: `e2e/shots/driving-wide-${name.toLowerCase()}.png` }) }
})

test('nothing is drawn while the page is hidden', async ({ page }) => {
  await page.setViewportSize(side); await open(page); await begin(page); await route(page, { v: 80 }); await expect.poll(() => speed(page), { timeout: 15_000 }).toBeGreaterThan(60)
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')) }); await page.waitForTimeout(200); const a = (await road(page)).roll; await page.waitForTimeout(800); expect((await road(page)).roll).toBe(a)
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')) }); await expect.poll(async () => (await road(page)).roll).toBeGreaterThan(a)
})

test('Bobo listens only after a press, answers once, and can be stopped', async ({ page }) => {
  await page.addInitScript(() => { const g = globalThis as unknown as { heard: { say(t: string): void }[]; SpeechRecognition: unknown; webkitSpeechRecognition: unknown }; g.heard = []; class R { onresult: ((e: unknown) => void) | null = null; onend: (() => void) | null = null; onerror = null; start() { g.heard.push(this) } stop() { this.onend?.() } abort() {} say(t: string) { this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal: true })] }); this.onend?.() } } g.SpeechRecognition = g.webkitSpeechRecognition = R })
  await page.setViewportSize(side); await open(page); await begin(page); await route(page, { v: 60 }); await expect.poll(() => speed(page), { timeout: 15_000 }).toBeGreaterThan(55); const opened = () => page.evaluate(() => (globalThis as unknown as { heard: unknown[] }).heard.length), said = page.getByTestId('dash-said'); expect(await opened()).toBe(0)
  await page.getByRole('button', { name: 'Talk to Bobo' }).click(); await expect(said).toHaveText('Listening…'); await page.getByRole('button', { name: 'Stop listening' }).click(); await expect(said).toHaveCount(0)
  await page.getByRole('button', { name: 'Talk to Bobo' }).click(); expect(await opened()).toBe(2); await page.evaluate(() => (globalThis as unknown as { heard: { say(t: string): void }[] }).heard[1].say('how fast am i going')); await expect(said).toContainText(/About \d+ kilometres an hour/, { timeout: 15_000 }); await expect(page.getByTestId('dash')).toBeVisible(); expect(await opened()).toBe(2)
})
