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
  await page.getByRole('button', { name: 'Add video' }).click()
  await page.getByLabel('Video or playlist link').fill(url)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('status')).toBeVisible()
  const msg = await page.getByRole('dialog').getByRole('status').innerText()
  await page.keyboard.press('Escape')
  return msg
}
async function say(page: Page, text: string) {
  const box = page.getByLabel('Message the assistant')
  if (!(await box.isVisible())) await page.getByRole('button', { name: /assistant/i }).first().click()
  await box.fill(text); await box.press('Enter')
}

test('streaming: switch on, add, play, resume after reload, collections, assistant', async ({ page }) => {
  test.setTimeout(180_000)
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await start(page)

  // off by default: no button in Music, and the page is not reachable
  await page.goto('/#/music'); await expect(page.getByRole('heading', { name: 'Music', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Create & add' }).click()
  await expect(page.getByRole('link', { name: 'Add song link' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Streaming', exact: true })).toHaveCount(0)
  await page.goto('/#/streaming'); await expect(page).toHaveURL(/#\/music/)

  await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check()
  await page.goto('/#/music/add'); await page.getByRole('link', { name: 'Streaming', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Streaming', exact: true })).toBeVisible()

  expect(await add(page, 'https://example.com/watch?v=abc')).toMatch(/isn’t supported/)
  expect(await add(page, `https://youtu.be/${A}`)).toContain('Saved “Episode One”')
  expect(await add(page, `https://www.youtube.com/shorts/${B}`)).toContain('Saved “Episode Two”')
  expect(await add(page, `https://www.youtube.com/watch?v=${A}`)).toContain('already saved')
  expect(await log(page)).toEqual([])                         // adding never plays anything

  await page.getByRole('button', { name: 'Open Episode One' }).click()
  await expect(page.getByRole('button', { name: 'Pause video' })).toBeVisible()
  await page.getByRole('button', { name: 'Forward 10 seconds' }).click()
  await page.getByLabel('Playback speed').selectOption('1.5')
  await page.getByRole('button', { name: 'More options' }).click()
  await page.getByRole('button', { name: 'Mute' }).click(); await page.getByRole('button', { name: 'Unmute' }).click()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: 'Pause video' }).click()
  await expect(page.locator('iframe[title="fake video"]')).toHaveCount(1)

  await expect(page.getByRole('status').filter({ hasText: 'Paused' })).toBeVisible()
  await page.waitForTimeout(500)                              // the pause is written to the database

  // reload: the position is remembered and nothing starts by itself
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Continue Watching' })).toBeVisible()
  await expect(page.getByText(/^At 0:\d\d$/).first()).toBeVisible()
  await say(page, 'play my last watched video')
  await expect(page.getByRole('log').first()).toContainText('You left off at')
  await page.getByRole('button', { name: 'Close assistant' }).click()
  await expect(page.getByText(/Ready at 0:\d\d/)).toBeVisible()
  expect((await log(page)).filter((x) => x.startsWith('play'))).toEqual([])
  await page.getByRole('button', { name: 'Play video' }).click()
  await expect.poll(async () => (await log(page)).find((x) => x.startsWith('play'))).toMatch(new RegExp(`play ${A} [1-9]`))
  await page.getByRole('button', { name: 'Close video' }).click()

  // serial collection: add, reorder, play, next episode
  await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('button', { name: 'Watch Later' }).click()
  await expect(page.getByText('Nothing in Watch Later yet')).toBeVisible()
  await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('button', { name: 'My Serials' }).click()
  await page.getByLabel('New collection name').fill('My Serial'); await page.getByRole('button', { name: 'Create' }).click()
  await page.getByRole('button', { name: 'Add videos' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add videos' })
  for (const name of ['Episode One', 'Episode Two']) { await dialog.getByLabel(name).click(); await expect(dialog.getByLabel(name)).toBeChecked() }
  await page.keyboard.press('Escape')
  const rows = page.getByRole('list', { name: 'Videos in collection' }).getByRole('listitem')
  await expect(rows).toHaveCount(2)
  await page.getByRole('button', { name: 'Move Episode Two up' }).click(); await expect(rows.first()).toContainText('Episode Two')
  await page.getByRole('button', { name: 'Play all' }).click()
  await expect(page.getByText('My Serial · 1 of 2')).toBeVisible()
  await say(page, 'next episode')
  await expect(page.getByText('My Serial · 2 of 2')).toBeVisible()
  await page.getByRole('button', { name: 'Close assistant' }).click()
  await page.getByRole('button', { name: 'Previous video' }).click(); await expect(page.getByText('My Serial · 1 of 2')).toBeVisible()
  await page.getByRole('button', { name: 'Next video' }).click(); await expect(page.getByText('My Serial · 2 of 2')).toBeVisible()
  await say(page, 'pause the video')
  await expect(page.getByRole('log').first()).toContainText('Video paused')
  await say(page, 'how much of this movie have i watched')
  await expect(page.getByRole('log').first()).toContainText('Episode One')

  // leaving Streaming keeps the video at hand in a mini player (the next line opens Progress)
  await page.getByRole('button', { name: 'Close assistant' }).click()
  await page.goto('/#/settings')
  await expect(page.getByRole('region', { name: 'Video mini player' })).toBeVisible()

  // watched time appears on Progress, and only because something really played
  await page.goto('/#/progress')
  await expect(page.getByRole('heading', { name: 'Music & video time' })).toBeVisible()
  await expect(page.getByText('Most played')).toBeVisible()

  // search through the official API (answered by a stand-in here), then play a result
  await page.route('**/youtube/v3/search**', (r) => r.fulfill({ json: { items: [{ id: { videoId: 'kJQP7kiw5Fk' }, snippet: { title: 'Found Movie', channelTitle: 'Studio', channelId: 'c1', publishedAt: '2024-01-01T00:00:00Z' } }] }, headers: { 'access-control-allow-origin': '*' } }))
  await page.route('**/youtube/v3/videos**', (r) => r.fulfill({ json: { items: [{ id: 'kJQP7kiw5Fk', contentDetails: { duration: 'PT1H2M3S' }, status: { embeddable: true } }] }, headers: { 'access-control-allow-origin': '*' } }))
  await page.goto('/#/streaming')
  await page.getByRole('button', { name: 'Go to search' }).click()
  await expect(page.getByText('Search needs your own YouTube Data API key')).toBeVisible()
  await page.evaluate(() => localStorage.setItem('gm-yt-key', JSON.stringify('test-key'))); await page.reload()
  await page.getByRole('button', { name: 'Go to search' }).click()
  await page.getByLabel('Search YouTube videos').fill('தமிழ் movie'); await page.getByLabel('Search YouTube videos').press('Enter')
  const results = page.getByRole('list', { name: 'Search results' })
  await expect(results).toContainText('Found Movie'); await expect(results).toContainText('1:02:03')
  await page.getByLabel('Add Found Movie to').selectOption('movie')
  await results.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByRole('heading', { name: 'Found Movie' })).toBeVisible()
  expect(page.url()).toContain('localhost')

  // a video playlist page, like a video site's
  await page.goto('/#/music/add'); await page.getByRole('link', { name: 'New video playlist' }).click()
  await page.getByLabel('Playlist name').fill('Weekend'); await page.getByRole('button', { name: 'Create playlist' }).click()
  await expect(page.getByText('This playlist is empty')).toBeVisible()
  await page.getByRole('button', { name: 'Add saved' }).click()
  const picker = page.getByRole('dialog', { name: 'Add saved videos' })
  for (const name of ['Episode One', 'Episode Two']) { await picker.getByLabel(name).click(); await expect(picker.getByLabel(name)).toBeChecked() }
  await page.keyboard.press('Escape')
  const list = page.getByRole('list', { name: 'Playlist videos' }).getByRole('listitem')
  await expect(list).toHaveCount(2); await expect(page.getByText('2 videos')).toBeVisible()
  await page.getByRole('button', { name: 'Play all' }).click()
  await expect(page.getByText('Weekend · 1 of 2')).toBeVisible()
  await page.goto('/#/streaming?tab=playlists'); await page.getByRole('button', { name: /Weekend/ }).click()
  await expect(page).toHaveURL(/streaming\/playlist\//)

  // Music is unchanged and switching Streaming off keeps the data
  await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).uncheck()
  await page.goto('/#/music/add'); await expect(page.getByRole('link', { name: 'Streaming', exact: true })).toHaveCount(0)
  await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check()
  await page.goto('/#/streaming'); await expect(page.getByRole('button', { name: 'Open Episode Two' }).first()).toBeVisible()
  expect(errors).toEqual([])
})

test('streaming layout: one player, collapse keeps playing, nothing overflows at any width', async ({ page }) => {
  test.setTimeout(180_000)
  await start(page)
  await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check()
  await page.route('**/youtube/v3/search**', (r) => r.fulfill({ json: { items: [{ id: { videoId: 'kJQP7kiw5Fk' }, snippet: { title: 'A very long result title that has to wrap onto two lines and then stop cleanly without breaking the card', channelTitle: 'A channel with a rather long name too', channelId: 'c1', publishedAt: '2024-01-01T00:00:00Z' } }] }, headers: { 'access-control-allow-origin': '*' } }))
  await page.route('**/youtube/v3/videos**', (r) => r.fulfill({ json: { items: [{ id: 'kJQP7kiw5Fk', contentDetails: { duration: 'PT1H2M3S' }, status: { embeddable: true } }] }, headers: { 'access-control-allow-origin': '*' } }))
  await page.evaluate(() => localStorage.setItem('gm-yt-key', JSON.stringify('test-key')))
  await page.reload()
  await page.goto('/#/music/add'); await page.getByRole('link', { name: 'Streaming', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Streaming', exact: true })).toBeVisible()
  await add(page, `https://youtu.be/${A}`)
  await page.getByRole('button', { name: 'Open Episode One' }).click()
  await expect(page.getByRole('button', { name: 'Pause video' })).toBeVisible()
  await page.getByRole('button', { name: 'Go to search' }).click()
  await page.getByLabel('Search YouTube videos').fill('movie'); await page.getByLabel('Search YouTube videos').press('Enter')
  await expect(page.getByRole('list', { name: 'Search results' })).toContainText('1:02:03')
  await page.getByRole('button', { name: /^Filters/ }).click()
  const shots = process.env.SHOTS
  // full screen keeps every one of the app's own controls, and each one really does its job
  await page.setViewportSize({ width: 844, height: 390 })                     // a phone held sideways
  await page.getByRole('button', { name: 'Fullscreen' }).click()
  const bar = page.getByRole('group', { name: 'Video controls' })
  for (const name of ['Leave full screen', 'Captions', 'Repeat', 'Mute', 'Back 10 seconds']) await expect(bar.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
  const at = async () => Number(await bar.getByLabel('Timeline').inputValue())
  await bar.getByRole('button', { name: 'Pause video' }).click()
  const t0 = await at(); await bar.getByRole('button', { name: 'Forward 10 seconds' }).click(); await expect.poll(at).toBeGreaterThanOrEqual(t0 + 9)
  await bar.getByRole('button', { name: 'Back 10 seconds' }).click(); await expect.poll(at).toBeLessThanOrEqual(t0 + 1)
  await bar.getByLabel('Timeline').fill('300'); await expect.poll(at).toBe(300)
  await bar.getByRole('button', { name: 'Mute' }).click(); await bar.getByRole('button', { name: 'Unmute' }).click()
  await bar.getByLabel('Video volume').fill('40'); await expect(bar.getByLabel('Video volume')).toHaveValue('40')
  await bar.getByLabel('Playback speed').selectOption('1.5'); await expect(bar.getByLabel('Playback speed')).toHaveValue('1.5')
  for (const name of ['Repeat', 'Captions']) { const x = bar.getByRole('button', { name }); await x.click(); await expect(x).toHaveAttribute('aria-pressed', 'true'); await x.click(); await expect(x).toHaveAttribute('aria-pressed', 'false') }
  await bar.getByRole('button', { name: 'Play video' }).click(); await expect(bar.getByRole('button', { name: 'Pause video' })).toBeVisible()
  if (shots) await page.screenshot({ path: `${shots}/fullscreen.png` })
  await bar.getByRole('button', { name: 'Leave full screen' }).click()
  await expect(bar.getByRole('button', { name: 'Leave full screen' })).toHaveCount(0)
  for (const [w, h] of [[360, 740], [375, 740], [390, 844], [430, 900], [820, 1100], [1366, 800]]) {
    await page.setViewportSize({ width: w, height: h }); await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(400)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `overflow at ${w}`).toBeLessThanOrEqual(0)
    const box = (await page.locator('iframe[title="fake video"]').locator('xpath=../..').boundingBox())!
    expect(box.width / box.height).toBeCloseTo(16 / 9, 1)
    if (shots) await page.screenshot({ path: `${shots}/full-${w}.png`, fullPage: true })
  }
  await page.setViewportSize({ width: 390, height: 844 })
  const plays = (await log(page)).length
  await page.getByRole('button', { name: 'Collapse player' }).click()
  const mini = page.getByRole('region', { name: 'Video mini player' })
  await expect(mini.getByRole('button', { name: 'Pause video' })).toBeVisible()
  await expect(page.locator('iframe[title="fake video"]')).toHaveCount(1)
  expect((await log(page)).length).toBe(plays)                    // same player: no reload, no restart
  const m = (await mini.boundingBox())!; const nav = (await page.getByRole('navigation', { name: 'Quick navigation' }).boundingBox())!
  expect(m.y + m.height).toBeLessThanOrEqual(nav.y + 1)
  const bot = (await page.getByRole('button', { name: 'Open assistant' }).boundingBox())!
  expect(bot.y + bot.height).toBeLessThanOrEqual(m.y + 1)          // never over the player’s buttons
  await page.waitForTimeout(500)
  if (shots) await page.screenshot({ path: `${shots}/mini-390.png` })
  await page.goto('/#/settings')
  await expect(page.getByRole('region', { name: /mini player/i })).toHaveCount(1)     // never two at once
  if (shots) await page.screenshot({ path: `${shots}/away-390.png` })
  await page.getByRole('button', { name: 'Open full video player' }).click()
  await expect(page.getByRole('region', { name: 'Video player' })).toBeVisible()
})
