/** A person's own videos in Streaming: kept on this device, watched without the internet, and carried on with. Real files, real bytes, the real player. */
import { createServer, type Server } from 'node:http'
import { readFileSync, statSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { test, expect, type Page } from '@playwright/test'

const FIX = 'e2e/fixtures/cloud/', TRAVEL = `${FIX}travel_video.webm`, SIZE = statSync(TRAVEL).size
/** A playable video of any size: the real one with empty bytes behind it, which every player ignores. */
const big = (mb: number, name: string) => ({ name, mimeType: 'video/webm', buffer: Buffer.concat([readFileSync(TRAVEL), Buffer.alloc(mb * 1024 * 1024, 1)]) })
const errors = new WeakMap<Page, string[]>()

async function start(page: Page) {
  const l: string[] = []; errors.set(page, l); page.on('pageerror', (e) => l.push(String(e)))
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.addInitScript(() => { localStorage.setItem('gm-fs-default', '1') })
  await page.goto('/'); await page.getByLabel('Your name').fill('Tester'); await page.getByRole('button', { name: 'Start learning' }).click()
  await page.getByRole('heading', { name: /^Good / }).waitFor()
  await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check(); await page.goto('/#/streaming')
  await expect(page.getByRole('heading', { name: 'Streaming', exact: true })).toBeVisible()
}
type Picked = Parameters<ReturnType<Page['getByLabel']>['setInputFiles']>[0]
const where = (page: Page) => page.getByRole('dialog', { name: 'Where should it be saved?' })
async function addFile(page: Page, f: Picked) {
  await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('button', { name: 'Add video' }).click(); await page.getByRole('radio', { name: 'From this device' }).click()
  await page.getByLabel('Videos from this device').setInputFiles(f); await expect(where(page)).toBeVisible()
}
const download = (page: Page) => where(page).getByRole('button', { name: 'Download', exact: true }).click()
const tab = async (page: Page, name: string) => { await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('navigation', { name: 'Streaming sections' }).getByRole('button', { name: name === 'Movies' || name === 'Serials' ? `My ${name}` : name, exact: true }).click() }
const row = (page: Page) => page.getByTestId('download-row'), player = (page: Page) => page.getByTestId('video-player')
/** What is really in the browser's storage. */
const stored = (page: Page) => page.evaluate(() => new Promise<{ rows: { id: string; got: number; size: number; status: string }[]; bytes: number; parts: number }>((yes) => { const o = indexedDB.open('grandmaster-ai'); o.onsuccess = () => { const t = o.result.transaction(['offlineVideos', 'offlineParts']), a = t.objectStore('offlineVideos').getAll(), b = t.objectStore('offlineParts').getAll(); t.oncomplete = () => { o.result.close(); yes({ rows: a.result, bytes: b.result.reduce((n: number, p: { blob: Blob }) => n + p.blob.size, 0), parts: b.result.length }) } } }))
const video = (page: Page) => page.locator('[data-testid=video-player] video')
const at = (page: Page) => video(page).evaluate((v: HTMLVideoElement) => v.currentTime)
async function say(page: Page, text: string) { const box = page.getByLabel('Message the assistant'); if (!(await box.isVisible())) await page.getByRole('button', { name: /assistant/i }).first().click(); await box.fill(text); await box.press('Enter') }

/** A video server that can send the rest of a file, is as slow as asked, and can hang up half way. */
async function serve(o: { size: number; ranges?: boolean; status?: number; pace?: number; cutAt?: number }) {
  const body = Buffer.concat([readFileSync(TRAVEL), Buffer.alloc(o.size - SIZE, 1)]), asked: string[] = [], s = { ...o }
  const server: Server = createServer((q, r) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (q.method === 'OPTIONS') { r.writeHead(204, cors); r.end(); return }
    asked.push(q.headers.range ?? 'all'); if (s.status) { r.writeHead(s.status, cors); r.end(); return }
    const from = s.ranges !== false && q.headers.range ? Number(/bytes=(\d+)/.exec(q.headers.range)![1]) : 0
    r.writeHead(from ? 206 : 200, { ...cors, 'content-type': 'video/webm', 'content-length': body.length - from, 'last-modified': 'Mon, 01 Dec 2025 10:00:00 GMT', ...(from ? { 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` } : {}) })
    let i = from; const step = () => { if (r.destroyed) return; if (s.cutAt && i >= s.cutAt) { s.cutAt = 0; r.destroy(); return } if (i >= body.length) { r.end(); return } r.write(body.subarray(i, i += 262_144)); setTimeout(step, s.pace ?? 0) }; step()
  })
  await new Promise<void>((y) => server.listen(0, '127.0.0.1', y))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/holiday.webm`, asked, set: (p: Partial<typeof s>) => Object.assign(s, p), close: () => { server.closeAllConnections(); server.close() } }
}
/** Puts a link the person may download in the library, as "Direct link" does once it has checked it. */
async function seed(page: Page, url: string) {
  await page.evaluate((u) => new Promise<void>((yes) => { const o = indexedDB.open('grandmaster-ai'); o.onsuccess = () => { const t = o.result.transaction('videos', 'readwrite'); t.objectStore('videos').put({ id: 'link1', youtubeVideoId: '', source: 'link', title: 'Holiday', sourceUrl: u, file: { name: 'holiday.webm', mime: 'video/webm', size: 0 }, category: 'movie', createdAt: Date.now(), updatedAt: Date.now() }); t.oncomplete = () => { o.result.close(); yes() } } }), url)
  await page.reload(); await page.getByRole('button', { name: 'Options for Holiday' }).first().click(); await page.getByRole('dialog', { name: 'Video options' }).getByRole('button', { name: 'Download', exact: true }).click(); await download(page); await tab(page, 'Downloads')
}

test('a file of this device is stored, survives a refresh, and plays, seeks and resumes with no internet', async ({ page, context }) => {
  await start(page); await addFile(page, TRAVEL)
  await expect(page.getByTestId('device-line')).toContainText('The browser offers up to'); await expect(page.getByTestId('cloud-line')).toContainText(/isn’t available|Sign in/)
  await expect(where(page).getByRole('radio', { name: /Save to My Cloud/ })).toBeDisabled(); expect((await stored(page)).parts).toBe(0)       // nothing is copied by choosing
  await download(page); await tab(page, 'Downloads'); await expect(row(page)).toHaveAttribute('data-status', 'completed', { timeout: 20_000 }); await expect(row(page)).toContainText('Available offline')
  const s = await stored(page); expect(s.bytes).toBe(SIZE); expect(s.rows[0].got).toBe(SIZE)
  await page.reload(); await expect(row(page)).toHaveAttribute('data-status', 'completed')
  await page.waitForFunction(() => !!navigator.serviceWorker?.controller, undefined, { timeout: 30_000 }); await context.setOffline(true); await page.reload(); await expect(row(page)).toHaveAttribute('data-status', 'completed')      // Hobbay itself opens without the internet too
  await page.getByRole('button', { name: 'Play travel video offline' }).click(); await expect(player(page)).toHaveAttribute('data-state', 'playing'); await expect(player(page)).toContainText('Offline copy on this device')
  await expect.poll(() => at(page)).toBeGreaterThan(0.3); const length = await video(page).evaluate((v: HTMLVideoElement) => v.duration); expect(length).toBeGreaterThan(4)
  await video(page).evaluate((v: HTMLVideoElement) => v.pause()); await expect(player(page)).toHaveAttribute('data-state', 'paused')
  await page.getByRole('slider', { name: 'Position in the video' }).focus(); for (let i = 0; i < 1; i++) await page.keyboard.press('ArrowRight')
  await expect.poll(() => at(page)).toBeGreaterThan(3)
  await page.getByRole('button', { name: /^Playback speed/ }).click(); await page.getByRole('menuitemradio', { name: '1.5×' }).click(); expect(await video(page).evaluate((v: HTMLVideoElement) => v.playbackRate)).toBe(1.5)
  // its settings: Escape closes only the sheet, not the video
  await page.mouse.move(300, 300); await page.getByRole('button', { name: 'Settings', exact: true }).click(); const sheet = page.getByRole('dialog', { name: 'Video settings' }); await expect(sheet).toContainText('1.5×'); await expect(sheet.getByText('Quality')).toHaveCount(0)
  await sheet.getByRole('button', { name: /Loop video/ }).click(); await expect(sheet.getByRole('button', { name: /Loop video/ })).toHaveAttribute('aria-pressed', 'true'); await sheet.getByRole('button', { name: /Loop video/ }).click(); await page.keyboard.press('Escape'); await expect(sheet).toHaveCount(0); await expect(page.getByTestId('video-player')).toBeVisible()
  await page.keyboard.press('m'); expect(await video(page).evaluate((v: HTMLVideoElement) => v.muted)).toBe(true); await page.keyboard.press('m')
  await page.getByRole('button', { name: 'Full screen' }).click(); await expect(page.getByRole('button', { name: 'Leave full screen' })).toBeVisible(); await page.getByRole('button', { name: 'Leave full screen' }).click()
  const left = await at(page); await page.getByRole('button', { name: 'Close', exact: true }).click(); await expect(player(page)).toHaveCount(0)
  await tab(page, 'Home'); await expect(page.getByRole('heading', { name: 'Continue Watching' })).toBeVisible(); await expect(page.getByRole('heading', { name: 'Downloaded for Offline' })).toBeVisible()
  await page.getByRole('button', { name: 'Resume Watching' }).click(); await expect(player(page)).toHaveAttribute('data-state', /playing|paused/); await expect.poll(() => at(page)).toBeGreaterThanOrEqual(Math.floor(left) - 0.1)
  expect(errors.get(page)).toEqual([])
})

test('a video can be saved from the player while it plays', async ({ page }) => {
  await start(page); await addFile(page, TRAVEL); await page.keyboard.press('Escape'); await tab(page, 'Saved videos'); await page.getByRole('button', { name: 'Open travel video' }).click(); await expect(player(page)).toHaveAttribute('data-state', 'playing')
  const save = player(page).getByRole('button', { name: 'Download', exact: true }); await page.mouse.move(300, 300); await page.mouse.move(320, 310); await save.click(); await expect(where(page)).toBeVisible(); await page.keyboard.press('Escape'); await expect(where(page)).toHaveCount(0); await expect(player(page)).toHaveCount(1); expect((await stored(page)).parts).toBe(0)
  await page.mouse.move(300, 320); await save.click(); await download(page); await expect(player(page).getByRole('button', { name: 'Saved on this device' })).toBeDisabled({ timeout: 20_000 }); expect((await stored(page)).bytes).toBe(SIZE); expect(errors.get(page)).toEqual([])
})

test('with “This device” chosen in Settings, one press downloads in the background while the video plays on', async ({ page }) => {
  await start(page); await page.goto('/#/settings?s=modules'); await page.getByLabel('Where Download saves').selectOption('device'); await page.goto('/#/streaming')
  await addFile(page, TRAVEL); await page.keyboard.press('Escape'); await tab(page, 'Saved videos'); await page.getByRole('button', { name: 'Open travel video' }).click(); await expect(player(page)).toHaveAttribute('data-state', 'playing')
  await page.mouse.move(300, 300); await page.mouse.move(320, 310); await player(page).getByRole('button', { name: 'Download', exact: true }).click(); await expect(player(page).getByRole('button', { name: 'Saved on this device' })).toBeDisabled({ timeout: 20_000 })
  await expect(where(page)).toHaveCount(0); await expect(player(page)).toHaveAttribute('data-state', 'playing'); expect((await stored(page)).bytes).toBe(SIZE); expect(errors.get(page)).toEqual([])
})

test('pause, resume and cancel are real, a copy can be deleted, and the original stays', async ({ page }) => {
  await start(page); const server = await serve({ size: 24 * 1024 * 1024, pace: 40 })
  try {
    await seed(page, server.url); await expect(row(page)).toHaveAttribute('data-status', 'downloading'); await expect.poll(async () => (await stored(page)).bytes).toBeGreaterThan(4_000_000)
    await page.getByRole('button', { name: 'Pause Holiday' }).click(); await expect(row(page)).toHaveAttribute('data-status', 'paused')
    const half = await stored(page); expect(half.rows[0].got).toBe(half.bytes); expect(half.bytes).toBeLessThan(24 * 1024 * 1024); await page.waitForTimeout(700); expect((await stored(page)).bytes).toBe(half.bytes)
    await expect(row(page).getByRole('progressbar')).toHaveAttribute('aria-valuenow', String(Math.floor((half.bytes / (24 * 1024 * 1024)) * 100)))
    server.set({ pace: 0 }); await page.getByRole('button', { name: 'Resume Holiday' }).click(); await expect(row(page)).toHaveAttribute('data-status', 'completed', { timeout: 20_000 })
    expect(server.asked.at(-1)).toBe(`bytes=${half.bytes}-`); expect((await stored(page)).bytes).toBe(24 * 1024 * 1024)      // only the rest was asked for
    await page.getByRole('button', { name: 'Delete the downloaded copy of Holiday' }).click(); await page.getByRole('button', { name: 'Delete copy' }).click(); await expect(row(page)).toHaveCount(0)
    expect((await stored(page)).parts).toBe(0); await tab(page, 'Saved videos'); await expect(page.getByRole('button', { name: 'Open Holiday' })).toBeVisible()
    // again, and cancelled this time: nothing is left behind
    server.set({ pace: 40 }); await page.getByRole('button', { name: 'Options for Holiday' }).click(); await page.getByRole('dialog', { name: 'Video options' }).getByRole('button', { name: 'Download', exact: true }).click(); await download(page); await tab(page, 'Downloads')
    await expect.poll(async () => (await stored(page)).bytes).toBeGreaterThan(4_000_000); await page.getByRole('button', { name: 'Cancel Holiday' }).click(); await expect(row(page)).toHaveAttribute('data-status', 'cancelled'); expect((await stored(page)).bytes).toBe(0)
  } finally { server.close() }
  expect(errors.get(page)).toEqual([])
})

test('a lost connection, a refresh and a server that hangs up all carry on from the stored bytes', async ({ page, context }) => {
  await start(page); const size = 40 * 1024 * 1024, server = await serve({ size, pace: 60, cutAt: 9 * 1024 * 1024 })
  try {
    await seed(page, server.url); await expect.poll(() => server.asked.filter((x) => x.startsWith('bytes')).length, { timeout: 20_000 }).toBeGreaterThan(0)      // it hung up at 9 MB, and the rest was asked for
    await context.setOffline(true); await expect(row(page)).toHaveAttribute('data-status', 'paused'); await expect(row(page)).toContainText('Waiting for the internet')
    const kept = (await stored(page)).bytes; expect(kept).toBeGreaterThan(8_000_000); await context.setOffline(false); await expect(row(page)).toHaveAttribute('data-status', 'downloading')
    await expect.poll(async () => (await stored(page)).bytes).toBeGreaterThan(kept); await page.reload(); server.set({ pace: 0 })
    await expect(row(page)).toHaveAttribute('data-status', 'completed', { timeout: 30_000 }); expect((await stored(page)).bytes).toBe(size); expect(server.asked.filter((x) => x === 'all' ).length).toBe(1)
  } finally { server.close() }
  expect(errors.get(page)).toEqual([])
})

test('a server that can’t send the rest starts again, and one that refuses is told apart', async ({ page }) => {
  await start(page); const size = 20 * 1024 * 1024, server = await serve({ size, pace: 40, ranges: false })
  try {
    await seed(page, server.url); await expect.poll(async () => (await stored(page)).bytes).toBeGreaterThan(4_000_000); await page.getByRole('button', { name: 'Pause Holiday' }).click(); await expect(row(page)).toHaveAttribute('data-status', 'paused')
    server.set({ status: 403 }); await page.getByRole('button', { name: 'Resume Holiday' }).click(); await expect(row(page)).toHaveAttribute('data-status', 'failed'); await expect(row(page)).toContainText('expired or doesn’t allow')
    server.set({ status: 0, pace: 0 }); await page.getByRole('button', { name: 'Retry Holiday' }).click(); await expect(row(page)).toHaveAttribute('data-status', 'completed', { timeout: 20_000 }); const s = await stored(page); expect(s.bytes).toBe(size); expect(s.rows[0].got).toBe(size)
  } finally { server.close() }
})

test('too little space is said before anything is copied', async ({ page }) => {
  await start(page); await page.evaluate(() => { navigator.storage.estimate = async () => ({ usage: 0, quota: 55 * 1024 * 1024 }) }); await addFile(page, big(20, 'long film.webm'))
  await expect(page.getByTestId('device-line')).toContainText('Not enough space'); await expect(where(page).getByRole('button', { name: 'Download', exact: true })).toBeDisabled(); await page.keyboard.press('Escape'); expect((await stored(page)).rows).toHaveLength(0)
})

test('a browser that runs out of space half way is reported, and it carries on once there is room', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' }), page = await context.newPage(), cdp = await context.newCDPSession(page), quota = (quotaSize?: number) => cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(test.info().project.use.baseURL!).origin, quotaSize })
  await quota(14 * 1024 * 1024); await page.addInitScript(() => { navigator.storage.estimate = async () => ({ usage: 0, quota: 1e12 }) })          // the browser says there is room, and then there isn't
  await start(page); await addFile(page, big(40, 'long film.webm')); await download(page); await tab(page, 'Downloads')
  await expect(row(page)).toHaveAttribute('data-status', 'nospace', { timeout: 20_000 }); await expect(row(page)).toContainText('Storage unavailable'); const s = await stored(page); expect(s.rows[0].got).toBe(s.bytes); expect(s.bytes).toBeLessThan(15 * 1024 * 1024)
  await expect(page.getByRole('button', { name: /^Play .* offline$/ })).toHaveCount(0); await quota()
  await expect(async () => { const b = page.getByRole('button', { name: 'Retry long film' }); if (await b.isVisible()) await b.click(); await expect(row(page)).toHaveAttribute('data-status', 'completed', { timeout: 3000 }) }).toPass({ timeout: 40_000 })
  expect((await stored(page)).bytes).toBe(SIZE + 40 * 1024 * 1024); await context.close()
})

test('YouTube videos can’t be downloaded, only listed; a direct link needs the right to it', async ({ page }) => {
  await page.route('**/oembed**', (r) => r.fulfill({ json: { title: 'A Clip', author_name: 'Channel' }, headers: { 'access-control-allow-origin': '*' } })); await page.route('**/iframe_api', (r) => r.abort())
  await start(page); await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('button', { name: 'Add video' }).click(); await page.getByLabel('Video or playlist link').fill('https://youtu.be/dQw4w9WgXcQ'); await page.getByRole('button', { name: 'Add', exact: true }).click(); await expect(page.getByRole('dialog').getByRole('status')).toContainText('Saved')
  await page.getByRole('radio', { name: 'Direct link' }).click(); await page.getByLabel('Link to the video file').fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ'); await page.getByRole('checkbox', { name: /I own this video/ }).check(); await page.getByRole('button', { name: 'Add', exact: true }).click(); await expect(page.getByRole('dialog').getByRole('status')).toContainText('not downloaded')
  await page.route('**/sample/**', (r) => (r.request().url().endsWith('page.webm') ? r.fulfill({ contentType: 'text/html', body: '<p>not a video</p>' }) : r.fulfill({ path: TRAVEL, contentType: 'video/webm' }))); const link = page.getByLabel('Link to the video file'), said = page.getByRole('dialog').getByRole('status'), base = new URL(page.url()).origin
  await link.fill(`${base}/sample/page.webm`); await page.getByRole('button', { name: 'Add', exact: true }).click(); await expect(said).toContainText('couldn’t be opened as a video'); await link.fill(`${base}/sample/holiday.webm`); await page.getByRole('button', { name: 'Add', exact: true }).click(); await expect(said).toContainText('Saved “holiday”')
  await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'Options for A Clip' }).first().click(); const menu = page.getByRole('dialog', { name: 'Video options' })
  await expect(menu).toContainText('Offline download isn’t supported for this video source.'); await expect(menu.getByRole('button', { name: /Can’t be downloaded/ })).toBeDisabled(); await expect(menu.getByRole('button', { name: 'Download', exact: true })).toHaveCount(0)
  await menu.getByRole('button', { name: 'Add to My List' }).click(); await expect(menu.getByRole('button', { name: 'Remove from My List' })).toBeVisible(); await page.keyboard.press('Escape'); await say(page, 'download this movie'); await expect(page.getByRole('log').first()).toContainText('isn’t supported for this video source'); expect((await stored(page)).rows).toHaveLength(0)
  await page.reload(); await expect(page.getByRole('heading', { name: 'My List' })).toBeVisible(); await expect(page.getByRole('button', { name: 'Open A Clip' }).first()).toBeVisible()
})

test('Bobo uses the same downloads: saves, lists, plays, counts and deletes after asking', async ({ page }) => {
  await start(page); await addFile(page, TRAVEL); const log = page.getByRole('log').first()
  await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'View details' }).click(); await page.keyboard.press('Escape'); await say(page, 'Download this movie.'); await expect(log).toContainText('Downloaded “travel video”', { timeout: 20_000 }); expect((await stored(page)).bytes).toBe(SIZE)
  await say(page, 'Save this video to my cloud.'); await expect(log).toContainText(/My Cloud isn’t available|Sign in/)
  await say(page, 'Show my downloaded movies.'); await expect(log).toContainText('no downloaded movies'); await say(page, 'Show my downloaded videos.'); await expect(log).toContainText('You have 1 downloaded video')
  await say(page, 'How much storage is remaining?'); await expect(log).toContainText('Your downloaded videos use')
  await say(page, 'Play my downloaded videos.'); await expect(log).toContainText('Playing “travel video”', { timeout: 15_000 }); await expect(player(page)).toHaveAttribute('data-state', /playing|paused/)
  await say(page, 'Delete this downloaded copy.'); await expect(log).toContainText('Delete the downloaded copy'); expect((await stored(page)).bytes).toBe(SIZE); await say(page, 'yes'); await expect(log).toContainText('Deleted the copy of'); expect((await stored(page)).bytes).toBe(0)
  expect(errors.get(page)).toEqual([])
})

test('serials remember the episode, the next one is offered but never starts by itself, and collections stay', async ({ page }) => {
  await start(page); await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('button', { name: 'Add video' }).click(); await page.getByRole('radio', { name: 'From this device' }).click(); await page.getByLabel('Videos from this device').setInputFiles([TRAVEL, `${FIX}family_video.webm`]); await expect(page.getByRole('dialog').getByRole('status')).toContainText('Added 2 videos'); await page.keyboard.press('Escape')
  await tab(page, 'Serials'); await page.getByLabel('New collection name').fill('Our Year'); await page.getByRole('button', { name: 'Create' }).click(); await page.getByRole('button', { name: 'Add videos' }).click()
  const d = page.getByRole('dialog', { name: 'Add videos' }); for (const n of ['family video', 'travel video']) { await d.getByLabel(n).click(); await expect(d.getByLabel(n)).toBeChecked() } await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Play all' }).click(); await expect(player(page)).toHaveAttribute('data-state', 'playing'); await expect(player(page)).toHaveAttribute('aria-label', 'Video: family video'); await expect(page.getByTestId('up-next')).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(1200); await expect(player(page)).toHaveAttribute('aria-label', 'Video: family video')
  await page.getByTestId('up-next').getByRole('button', { name: 'Next episode' }).click(); await expect(player(page)).toHaveAttribute('aria-label', 'Video: travel video'); await expect.poll(() => at(page)).toBeGreaterThan(1.2); await page.keyboard.press('Escape')
  await page.reload(); await expect(page.getByLabel('Collection name')).toHaveValue('Our Year'); await expect(page.getByText('1 of 2 watched')).toBeVisible(); await expect(page.getByRole('list', { name: 'Videos in collection' }).getByRole('listitem').nth(1)).toContainText('At 0:0')
  await tab(page, 'Saved videos'); await page.getByLabel('Search your library').fill('our year episode 2'); await expect(page.getByRole('button', { name: /^Open .* video$/ })).toHaveCount(1); await expect(page.getByRole('button', { name: 'Open travel video' })).toBeVisible()
  // the browser can't reopen a file by itself: that is said, with the way out
  await page.getByRole('button', { name: 'Open travel video' }).click(); const det = page.getByRole('dialog', { name: 'Details of travel video' }); await expect(det).toContainText('Choose it again'); await det.getByLabel('Choose travel_video.webm again').setInputFiles(TRAVEL); await det.getByRole('button', { name: 'Resume Watching' }).click(); await expect(player(page)).toHaveAttribute('data-state', /playing|paused/)
})

test('a file zooms with two fingers, and letting go is not a tap', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })).newPage()
  await start(page); await addFile(page, TRAVEL); await download(page); await tab(page, 'Downloads'); await row(page).getByRole('button', { name: /^Play/ }).first().click(); await expect(player(page)).toBeVisible(); await expect(player(page)).toHaveAttribute('data-state', /playing|paused/)
  const scale = () => video(page).evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a), c = await page.context().newCDPSession(page), send = (type: 'touchStart' | 'touchMove' | 'touchEnd', g?: number) => c.send('Input.dispatchTouchEvent', { type, touchPoints: g ? [{ x: 422 - g / 2, y: 130, id: 1 }, { x: 422 + g / 2, y: 130, id: 2 }] : [] })
  const before = await player(page).getAttribute('data-state')
  await send('touchStart', 80); for (const g of [110, 140, 170, 200]) await send('touchMove', g); await send('touchEnd'); await expect.poll(scale).toBeCloseTo(2.5, 1); expect(await player(page).getAttribute('data-state')).toBe(before)
  await send('touchStart', 220); for (const g of [180, 120, 60]) await send('touchMove', g); await send('touchEnd'); await expect.poll(scale).toBe(1); expect(errors.get(page)).toEqual([])
})
