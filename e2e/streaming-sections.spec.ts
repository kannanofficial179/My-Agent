import { test, expect, type Page } from '@playwright/test'

const A = 'dQw4w9WgXcQ'
const B = '9bZkp7q19f0'

/** A stand-in for YouTube's player script, so playback, progress and resume are tested without the internet. */
const FAKE_API = `
window.__yt = []
window.YT = { PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 }, Player: function (el, o) {
  let id = o.videoId, t = o.playerVars.start || 0, playing = false, clock, muted = false
  const frame = document.createElement('iframe'); frame.title = 'fake video'; el.replaceWith(frame)
  const state = (d) => o.events.onStateChange({ data: d })
  const log = (m) => window.__yt.push(m)
  const api = {
    playVideo() { log('play ' + id + ' ' + Math.floor(t)); playing = true; clearInterval(clock); clock = setInterval(() => { t += 1 }, 100); state(1) },
    pauseVideo() { if (playing) { playing = false; clearInterval(clock); state(2) } },
    cueVideoById(v) { id = v.videoId; t = v.startSeconds || 0; playing = false; clearInterval(clock); log('cue ' + id + ' ' + t) },
    loadVideoById(v) { id = v.videoId; t = v.startSeconds || 0; api.playVideo() },
    seekTo(s) { t = s }, getCurrentTime: () => t, getDuration: () => 600, setVolume() {}, getVolume: () => 100,
    mute() { muted = true }, unMute() { muted = false }, isMuted: () => muted, setPlaybackRate(r) { o.events.onPlaybackRateChange({ data: r }) },
    getAvailablePlaybackRates: () => [0.5, 1, 1.5, 2], destroy() { clearInterval(clock); frame.remove(); log('destroy') },
  }
  setTimeout(() => o.events.onReady(), 50)
  return api
} }
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady()
`
async function mocks(page: Page) {
  await page.route('**/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_API }))
  await page.route('**/oembed**', (r) => {
    const u = decodeURIComponent(r.request().url())
    return r.fulfill({ json: { title: u.includes(A) ? 'Episode One' : 'Episode Two', author_name: 'Channel' }, headers: { 'access-control-allow-origin': '*' } })
  })
}
const log = (page: Page) => page.evaluate(() => (window as unknown as { __yt?: string[] }).__yt ?? [])

async function start(page: Page) {
  await mocks(page)
  await page.goto('/')
  await page.getByLabel('Your name').fill('Tester')
  await page.getByRole('button', { name: 'Start learning' }).click()
  await expect(page.getByText(/Good (morning|afternoon|evening), Tester/)).toBeVisible()
}
async function add(page: Page, url: string) {
  await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('button', { name: 'Add video' }).click()
  await page.getByLabel('Video or playlist link').fill(url)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('status')).toBeVisible()
  const msg = await page.getByRole('dialog').getByRole('status').innerText()
  await page.keyboard.press('Escape')
  return msg
}

test('streaming: every entry of the ⋮ menu opens its own page, empty and with a video in it', async ({ page }) => {
  test.setTimeout(90_000); page.setDefaultTimeout(10_000); const shots = process.env.SHOTS
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await page.setViewportSize({ width: 390, height: 844 }); await start(page)
  await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check(); await page.goto('/#/streaming')
  const open = async (name: string) => {
    await page.getByRole('button', { name: 'More options' }).click()
    await page.getByRole('navigation', { name: 'Streaming sections' }).getByRole('button', { name, exact: true }).click()
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible(); await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  const shot = async (name: string) => { await page.waitForTimeout(350); if (shots) await page.screenshot({ path: `${shots}/sec-${name}.png` }) }
  const empty: [string, RegExp][] = [['History', /Nothing watched yet/], ['Watch Later', /Nothing in Watch Later yet/], ['My List', /Nothing in My List yet/], ['Favourite Videos', /Nothing in Favourite Videos yet/], ['My Playlists', /No playlists yet/], ['My Movies', /No movies yet/], ['My Serials', /No serials yet/], ['Downloads', /Nothing downloaded yet/], ['Saved videos', /Nothing here yet/]]
  for (const [name, text] of empty) { await open(name); await expect(page.getByText(text)).toBeVisible() }
  for (const name of ['Saved videos', 'Downloads', 'My Playlists', 'My Movies', 'My Serials']) { await open(name); await shot(`empty-${name.replace(' ', '')}`) }

  // one video, put in each list through its own menu
  await page.goto('/#/streaming'); await add(page, `https://youtu.be/${A}`)
  await open('Saved videos'); await page.getByRole('button', { name: /(Options|More).*Episode One/ }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Video options' })
  await sheet.getByRole('button', { name: 'Add to My List' }).click(); await expect(sheet.getByRole('button', { name: 'Remove from My List' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Add to collection' }).click()
  for (const n of ['Watch Later', 'Favourite Videos']) { await sheet.getByRole('button', { name: `Add to ${n}` }).click(); await expect(sheet.getByRole('button', { name: `Remove from “${n}”` })).toBeVisible() }
  await sheet.getByRole('button', { name: 'More', exact: true }).click(); await sheet.getByLabel('Category').selectOption('movie'); await page.keyboard.press('Escape')
  for (const name of ['Watch Later', 'My List', 'Favourite Videos', 'My Movies']) { await open(name); await expect(page.getByRole('button', { name: 'Open Episode One' })).toBeVisible(); await shot(name.replace(' ', '')) }
  // it plays from there, and is then in the history
  await open('Watch Later'); await page.getByRole('button', { name: 'Play', exact: true }).click(); await expect.poll(async () => (await log(page)).some((l) => l.startsWith('play'))).toBe(true)
  await page.getByRole('button', { name: 'Video options' }).click(); await page.getByRole('navigation', { name: 'Your videos' }).getByRole('button', { name: 'History' }).click()
  await expect(page.getByRole('button', { name: 'Remove Episode One from history' })).toBeVisible(); await shot('History')
  expect(errors).toEqual([])
})
