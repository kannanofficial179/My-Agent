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
/** A double tap on the right (1) or left (-1) of the picture. */
async function skip(page: Page, side: 1 | -1) {
  const b = (await page.getByRole('group', { name: 'Video controls' }).boundingBox())!
  await page.mouse.dblclick(b.x + b.width * (side > 0 ? 0.85 : 0.15), b.y + b.height * 0.35)
}
/** The mouse goes over the picture, which brings the controls back, as it does on the way to any button. */
async function over(page: Page) {
  const b = (await page.getByTestId('video-surface').boundingBox())!
  await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.2); await page.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.25)
  await expect(page.getByRole('group', { name: 'Video controls' })).toHaveClass(/opacity-100/)
}
async function speed(page: Page, to: string) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('dialog', { name: 'Video settings' }).getByRole('button', { name: /Playback speed/ }).click()
  await page.getByRole('radio', { name: to }).click(); await expect(page.getByRole('dialog', { name: 'Playback speed' })).toHaveCount(0)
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
  await skip(page, 1); await expect(page.getByTestId('seek-flash')).toContainText('10 seconds')
  await over(page); await speed(page, '1.5×')
  await page.getByRole('button', { name: 'Mute' }).click(); await page.getByRole('button', { name: 'Unmute' }).click()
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
  await page.getByRole('button', { name: 'Collapse player' }).click(); await page.getByRole('button', { name: 'Close video' }).click()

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
  await page.getByRole('button', { name: 'Video options' }).click(); await page.getByRole('dialog', { name: 'Video options' }).getByRole('button', { name: 'Search videos' }).click()
  await expect(page.getByLabel('Search YouTube videos')).toBeFocused()
  await page.getByLabel('Search YouTube videos').fill('movie'); await page.getByLabel('Search YouTube videos').press('Enter')
  await expect(page.getByRole('list', { name: 'Search results' })).toContainText('1:02:03')
  await page.getByRole('button', { name: /^Filters/ }).click()
  const shots = process.env.SHOTS
  await page.getByRole('button', { name: 'Open full video player' }).click()
  // full screen keeps every one of the app's own controls, and each one really does its job
  await page.setViewportSize({ width: 844, height: 390 })                     // a phone held sideways
  await page.getByRole('button', { name: 'Fullscreen' }).click()
  const bar = page.getByRole('group', { name: 'Video controls' })
  for (const name of ['Leave full screen', 'Captions', 'Settings']) await expect(bar.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
  const at = async () => Number(await bar.getByLabel('Timeline').inputValue())
  await page.getByRole('button', { name: 'Pause video' }).click()
  const t0 = await at(); await skip(page, 1); await expect.poll(at).toBeGreaterThanOrEqual(t0 + 9)
  await page.waitForTimeout(400); await skip(page, -1); await expect.poll(at).toBeLessThanOrEqual(t0 + 1)
  await bar.getByLabel('Timeline').fill('300'); await expect.poll(at).toBe(300)
  await expect(bar.getByRole('button', { name: /mute/i })).toHaveCount(0); await expect(bar.getByLabel('Video volume')).toHaveCount(0)          // full screen has no volume buttons: the arrow keys do it
  await page.keyboard.press('ArrowDown'); await expect(page.getByText('Volume 95%')).toBeVisible()
  await speed(page, '1.5×'); await bar.getByRole('button', { name: 'Settings' }).click(); await expect(page.getByRole('dialog', { name: 'Video settings' })).toContainText('1.5×')
  if (shots) await page.screenshot({ path: `${shots}/settings-full.png` })
  await page.getByRole('button', { name: /Loop video/ }).click(); await expect(page.getByRole('button', { name: /Loop video/ })).toHaveAttribute('aria-pressed', 'true'); await page.getByRole('button', { name: /Loop video/ }).click()
  await page.mouse.click(20, 20); await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const name of ['Captions']) { const x = bar.getByRole('button', { name }); await x.click(); await expect(x).toHaveAttribute('aria-pressed', 'true'); await x.click(); await expect(x).toHaveAttribute('aria-pressed', 'false') }
  await page.getByRole('button', { name: 'Play video' }).click(); await expect(page.getByRole('button', { name: 'Pause video' })).toBeVisible()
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
  await page.mouse.move(195, 60); await page.mouse.move(195, 64)          // the controls fade while playing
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

test('watching works like YouTube: the picture stays put, only the list scrolls, and the header becomes the search field', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const shots = process.env.SHOTS
  await start(page)
  await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check()
  const cors = { 'access-control-allow-origin': '*' }
  await page.route('**/youtube/v3/search**', (r) => r.fulfill({ json: { items: Array.from({ length: 12 }, (_, i) => ({ id: { videoId: `found00000${i}` }, snippet: { title: `Found film ${i}`, channelTitle: 'Studio', channelId: 'c1', publishedAt: '2024-01-01T00:00:00Z' } })) }, headers: cors }))
  await page.route('**/youtube/v3/videos**', (r) => r.fulfill({ json: { items: [] }, headers: cors }))
  await page.evaluate(() => { localStorage.setItem('gm-yt-key', JSON.stringify('test-key')); localStorage.setItem('gm-yt-recent', JSON.stringify(['old tamil songs', 'cricket'])) })
  await page.goto('/#/streaming'); await page.reload()
  await add(page, `https://youtu.be/${A}`)

  // the header holds only back, search and ⋮: sections and Add video are in the ⋮ menu
  await page.waitForTimeout(400); if (shots) await page.screenshot({ path: `${shots}/yt-home.png` })
  await expect(page.getByRole('navigation', { name: /^Streaming/ })).toHaveCount(0); await expect(page.getByRole('button', { name: 'Add video' })).toHaveCount(0)
  await page.getByRole('button', { name: 'More options' }).click(); await expect(page.getByRole('button', { name: 'Add video' })).toBeVisible()
  for (const name of ['Home', 'My Movies', 'My Serials', 'My List', 'Downloads', 'Saved videos', 'History']) await expect(page.getByRole('navigation', { name: 'Streaming sections' }).getByRole('button', { name, exact: true })).toBeVisible()
  await page.waitForTimeout(300); if (shots) await page.screenshot({ path: `${shots}/yt-more.png` })
  await page.keyboard.press('Escape')

  // the header turns into the field, with earlier searches under it
  await page.getByRole('button', { name: 'Go to search' }).click()
  const box = page.getByLabel('Search YouTube videos')
  await expect(box).toBeFocused(); expect((await box.boundingBox())!.y).toBeLessThan(40)
  await expect(page.getByRole('heading', { name: 'Streaming', exact: true })).toBeHidden()
  const offers = page.getByRole('list', { name: 'Search suggestions' })
  await expect(offers).toContainText('cricket')
  if (shots) await page.screenshot({ path: `${shots}/yt-suggest.png` })
  await box.fill('epis'); await expect(offers.getByRole('button', { name: 'Episode One' })).toBeVisible(); await expect(offers).not.toContainText('cricket')
  await page.getByRole('button', { name: 'Clear search' }).click(); await expect(box).toHaveValue(''); await expect(box).toBeFocused()
  await offers.getByRole('button', { name: 'cricket', exact: true }).click()
  const results = page.getByRole('list', { name: 'Search results' })
  await expect(results.getByRole('listitem')).toHaveCount(12); await expect(box).toHaveValue('cricket'); await expect(box).not.toBeFocused()
  if (shots) await page.screenshot({ path: `${shots}/yt-results.png` })
  await results.getByRole('button', { name: 'Play Found film 5' }).scrollIntoViewIfNeeded()
  await page.waitForTimeout(300); const left = await page.evaluate(() => window.scrollY); expect(left).toBeGreaterThan(200)
  expect((await box.boundingBox())!.y).toBeLessThan(40)          // the field stays at the top too

  // watching: nothing but the picture, its title and what to watch next
  await page.evaluate(() => window.addEventListener('click', () => { (window as unknown as { __y: number }).__y = window.scrollY }, { capture: true, once: true }))
  await results.getByRole('button', { name: 'Play Found film 5' }).click(); const at = await page.evaluate(() => (window as unknown as { __y: number }).__y)
  await expect(page.getByRole('heading', { name: 'Found film 5' })).toBeVisible()
  await expect(page.getByText(/watch online only|can’t be downloaded/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Go to search' })).toBeHidden()
  // everything else about the video is behind its ⋮
  for (const name of ['My List', 'Share', 'Search']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Video options' }).click(); const menu = page.getByRole('dialog', { name: 'Video options' })
  await menu.getByRole('button', { name: 'Add to My List' }).click(); await expect(menu.getByRole('button', { name: 'Remove from My List' })).toBeVisible()
  await expect(menu.getByRole('button', { name: 'Share' })).toBeVisible(); if (shots) await page.screenshot({ path: `${shots}/yt-menu.png` })
  await page.keyboard.press('Escape'); await expect(menu).toHaveCount(0)
  const related = page.getByRole('region', { name: 'Related videos' }); await expect(related.getByRole('listitem').first()).toBeVisible()
  const frame = page.getByTestId('video-frame'); const spot = (await frame.boundingBox())!
  expect(spot.x).toBe(0); expect(spot.y).toBe(0); expect(spot.width).toBe(390)
  await page.waitForTimeout(400); if (shots) await page.screenshot({ path: `${shots}/yt-watch.png` })
  await page.mouse.move(195, 60); await page.getByRole('button', { name: 'Settings', exact: true }).click(); await page.waitForTimeout(400)
  if (shots) await page.screenshot({ path: `${shots}/yt-settings.png` })
  await page.keyboard.press('Escape')
  const first = (await related.getByRole('listitem').first().boundingBox())!.y
  await page.mouse.move(195, 600); await page.mouse.wheel(0, 700); await page.waitForTimeout(500)
  expect(await frame.boundingBox()).toEqual(spot)
  expect((await related.getByRole('listitem').first().boundingBox())!.y).toBeLessThan(first - 600)
  if (shots) await page.screenshot({ path: `${shots}/yt-watch-scrolled.png` })
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(300)
  expect(await frame.boundingBox()).toEqual(spot)                  // to the very end of the list

  // collapsing goes back to the results, where they were left; the video keeps playing small
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.mouse.move(195, 60); await page.mouse.move(195, 64); await page.getByRole('button', { name: 'Collapse player' }).click()
  await expect(page.getByRole('region', { name: 'Video mini player' })).toBeVisible(); await expect(results).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(at)
  if (shots) await page.screenshot({ path: `${shots}/yt-collapsed.png` })
  await page.getByRole('button', { name: 'Close search' }).click()
  await expect(page.getByRole('heading', { name: 'Streaming', exact: true })).toBeVisible()
})

test('a video filmed upright stays upright: a tall picture on the page, and full screen without turning', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage()
  await start(page)
  // the picture in the video's own shape: A is upright, B is ordinary
  const svg = (w: number, h: number) => ({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"/>` })
  await page.route('**/oar2.jpg', (r) => r.fulfill(r.request().url().includes(A) ? svg(1080, 1920) : svg(1920, 1080)))
  await page.addInitScript(() => { const w = window as unknown as { __turn: string[] }; w.__turn = []; Object.defineProperty(ScreenOrientation.prototype, 'lock', { configurable: true, value: (o: string) => { w.__turn.push(o); return Promise.reject(new Error('refused')) } }) })
  await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check()
  await page.goto('/#/streaming'); await page.reload()
  await add(page, `https://www.youtube.com/shorts/${A}`); await add(page, `https://youtu.be/${B}`)
  const picture = page.getByTestId('video-picture'), size = async () => (await picture.boundingBox())!
  const turns = () => page.evaluate(() => (window as unknown as { __turn: string[] }).__turn)
  const watch = async (name: string) => { await page.getByRole('button', { name: `Open ${name}` }).first().click(); await expect(page.getByRole('heading', { name })).toBeVisible() }

  await watch('Episode One')
  await expect.poll(async () => { const b = await size(); return b.height / b.width }).toBeCloseTo(16 / 9, 1)
  expect((await size()).height).toBeGreaterThan(350); expect((await page.getByTestId('video-frame').boundingBox())!.height).toBeLessThan(844 * 0.6)     // the list still has room
  await page.getByRole('button', { name: 'Pause video' }).click()
  await page.getByRole('button', { name: 'Fullscreen' }).click()
  await expect.poll(async () => Math.round((await size()).width)).toBe(390)                         // edge to edge
  const b = await size(); expect(b.height).toBeCloseTo(390 * 16 / 9, 0); expect(Math.abs(b.y - (844 - b.height) / 2)).toBeLessThan(2)
  await expect.poll(turns).toEqual(['portrait'])
  await expect(page.getByTestId('turned-stage')).toHaveCSS('display', 'contents')                    // not laid on its side by the app either
  await page.getByRole('button', { name: 'Leave full screen' }).click(); await page.getByRole('button', { name: 'Collapse player' }).click()

  // an ordinary one still goes sideways
  await watch('Episode Two'); await page.getByRole('button', { name: 'Pause video' }).click(); await page.getByRole('button', { name: 'Fullscreen' }).click()
  await expect.poll(async () => (await turns()).at(-1)).toBe('landscape')
  await expect(page.getByTestId('turned-stage')).not.toHaveCSS('display', 'contents')
})

/** Two fingers, for real: from `a` apart to `b` apart around a spot. */
async function pinch(page: Page, x: number, y: number, a: number, b: number) {
  const c = await page.context().newCDPSession(page), at = (g: number) => [{ x: x - g / 2, y, id: 1 }, { x: x + g / 2, y, id: 2 }]
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(a)[0]] }); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(a) })
  for (let i = 1; i <= 8; i++) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(a + ((b - a) * i) / 8) })
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await c.detach()
}
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const c = await page.context().newCDPSession(page); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] })
  for (let i = 1; i <= 6; i++) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from[0] + ((to[0] - from[0]) * i) / 6, y: from[1] + ((to[1] - from[1]) * i) / 6 }] })
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await c.detach()
}
const scaleOf = (page: Page) => page.getByTestId('video-picture').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a)
const moved = (page: Page) => page.getByTestId('video-picture').evaluate((e) => { const m = new DOMMatrix(getComputedStyle(e).transform); return [Math.round(m.e), Math.round(m.f)] })

for (const kind of ['full screen', 'no full screen in the browser'] as const) test(`full screen on a phone held sideways: zoom, moving the picture and every button (${kind})`, async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })).newPage(); const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  if (kind !== 'full screen') await page.addInitScript(() => { Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }); Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined }) })
  await start(page); await page.route('**/oar2.jpg', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"/>' }))
  await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check(); await page.goto('/#/streaming'); await page.reload(); await add(page, `https://youtu.be/${A}`); await add(page, `https://youtu.be/${B}`)
  await page.getByRole('button', { name: 'Open Episode One' }).first().click(); await page.getByRole('button', { name: 'Pause video' }).click()
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click(), frame = page.getByTestId('video-frame'), box = async () => { const b = (await frame.boundingBox())!; return [b.x, b.y, b.width, b.height].map(Math.round) }
  // opened on a phone that is already on its side, it fills the screen by itself; leaving and pressing the button does it too
  await expect.poll(box).toEqual([0, 0, 844, 390]); await press('Exit full screen'); await press('Fullscreen'); await expect.poll(box).toEqual([0, 0, 844, 390])
  expect(await page.evaluate(() => { const e = document.elementFromPoint(422, 380); return !!e?.closest('[data-testid=video-frame]') })).toBe(true)                       // nothing of the page is over it

  // there is no zoom button: near the size that fills the long screen it takes exactly that, and near the whole picture that
  await expect(page.getByRole('button', { name: /zoom|original size/i })).toHaveCount(0); expect(await scaleOf(page)).toBe(1)
  await pinch(page, 422, 120, 100, 118); await expect.poll(() => scaleOf(page)).toBeCloseTo(844 / (390 * 16 / 9), 2); await expect(page.getByTestId('zoom-label')).toHaveText('Zoomed to fill')
  await pinch(page, 422, 120, 118, 98); await expect.poll(() => scaleOf(page)).toBe(1)
  // two fingers: it stays where they let go, one finger then moves it, and that neither leaves full screen nor plays
  await pinch(page, 422, 120, 80, 200); await expect.poll(() => scaleOf(page)).toBeCloseTo(2.5, 1); await expect(page.getByTestId('zoom-label')).toHaveText('2.5×')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/zoom-${kind.length}.png` })
  const was = await moved(page); await drag(page, [300, 100], [300, 260]); const now = await moved(page); expect(now[1]).toBeGreaterThan(was[1] + 50); await expect.poll(box).toEqual([0, 0, 844, 390]); await expect(page.getByRole('button', { name: 'Play video' })).toBeVisible()
  await drag(page, [300, 60], [300, 380]); await drag(page, [300, 60], [300, 380]); const b = (await page.getByTestId('video-picture').boundingBox())!; expect(b.y).toBeLessThanOrEqual(0.5); expect(b.y + b.height).toBeGreaterThanOrEqual(389.5)      // no black edge is pulled in
  await pinch(page, 422, 120, 220, 60); await expect.poll(() => scaleOf(page)).toBe(1)

  // Previous and Next are always there: on to what is next, back to where you came from, and full screen stays
  const title = frame.locator('p').first(); await press('Next video'); await expect(title).toHaveText('Episode Two'); await expect.poll(box).toEqual([0, 0, 844, 390])
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/next-${kind.length}.png` })
  await press('Previous video'); await expect(title).toHaveText('Episode One'); await press('Previous video'); await expect(title).toHaveText('Episode One'); await expect(page.getByText(/^0:0\d \/ 10:00$/)).toBeVisible()
  await press('Pause video')

  // every button does its job here
  await press('Play video'); await expect(page.getByRole('button', { name: 'Pause video' })).toBeVisible(); await press('Pause video')
  await expect(page.getByRole('button', { name: /mute/i })).toHaveCount(0); await expect(page.getByLabel('Video volume')).toBeHidden()
  await press('Captions'); await expect(page.getByRole('button', { name: 'Captions', exact: true })).toHaveAttribute('aria-pressed', 'true'); await press('Captions')
  await speed(page, '1.5×'); await press('Settings'); await expect(page.getByRole('dialog', { name: 'Video settings' })).toContainText('1.5×'); await page.keyboard.press('Escape').catch(() => undefined)
  if (!(await page.getByRole('button', { name: 'Leave full screen' }).count())) await press('Fullscreen')            // a real browser's Escape leaves full screen as well
  await expect(page.getByRole('dialog', { name: 'Video settings' })).toHaveCount(0)
  await page.keyboard.press('c'); await expect(page.getByRole('button', { name: 'Captions', exact: true })).toHaveAttribute('aria-pressed', 'true')         // keys go on working after a button was pressed
  await page.keyboard.press('5'); await expect(page.getByText('5:00 / 10:00')).toBeVisible()
  await press('Exit full screen'); await expect(page.getByRole('button', { name: 'Leave full screen' })).toHaveCount(0)
  await press('Fullscreen'); await expect.poll(box).toEqual([0, 0, 844, 390]); await drag(page, [300, 90], [305, 330]); await expect(page.getByRole('button', { name: 'Leave full screen' })).toHaveCount(0)       // swipe down leaves
  expect(await scaleOf(page)).toBe(1); expect(errors).toEqual([])
})

test('an upright phone whose browser has no full screen gets the player laid on its side, over everything, and zoom follows it', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage()
  await page.addInitScript(() => { Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }); Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined }); Object.defineProperty(ScreenOrientation.prototype, 'lock', { value: undefined }) })
  await start(page); await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check(); await page.goto('/#/streaming'); await page.reload(); await add(page, `https://youtu.be/${A}`)
  await page.getByRole('button', { name: 'Open Episode One' }).first().click(); await page.getByRole('button', { name: 'Pause video' }).click()
  // a swipe up on the picture opens it
  await drag(page, [100, 165], [104, 30]); await expect(page.getByRole('button', { name: 'Leave full screen' })).toBeVisible()
  await expect(page.getByTestId('turned-stage')).not.toHaveCSS('display', 'contents'); const p = (await page.getByTestId('video-picture').boundingBox())!; expect(Math.round(p.width)).toBe(390); expect(p.height).toBeCloseTo(390 * 16 / 9, 0)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/zoom-turned.png` })
  await pinch(page, 195, 250, 80, 160); await expect.poll(async () => (await page.getByTestId('video-picture').boundingBox())!.width).toBeGreaterThan(700)
  const was = (await page.getByTestId('video-picture').boundingBox())!; await drag(page, [120, 250], [120, 330]); const now = (await page.getByTestId('video-picture').boundingBox())!; expect(now.y - was.y).toBeCloseTo(80, -1); expect(Math.abs(now.x - was.x)).toBeLessThan(3)      // the picture follows the finger
  await page.getByRole('button', { name: 'Leave full screen' }).click(); await expect(page.getByTestId('turned-stage')).toHaveCSS('display', 'contents'); await expect(page.getByRole('heading', { name: 'Episode One' })).toBeVisible()
})

test('streaming: the search bar has a microphone, and ⋮ leads to history and saved videos, also while watching', async ({ page }) => {
  test.setTimeout(60_000); page.setDefaultTimeout(10_000); const shots = process.env.SHOTS
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    class Mic { onresult?: (e: unknown) => void; onend?: () => void; start() { (window as unknown as { __hear: unknown }).__hear = (t: string, isFinal: boolean) => { this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal })] }); if (isFinal) this.onend?.() } } stop() { this.onend?.() } abort() {} }
    Object.assign(window, { SpeechRecognition: Mic, webkitSpeechRecognition: Mic })
  })
  const hear = (t: string, final: boolean) => page.evaluate(([x, f]) => (window as unknown as { __hear: (t: string, f: boolean) => void }).__hear(x as string, f as boolean), [t, final])
  await start(page)
  await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check()
  const cors = { 'access-control-allow-origin': '*' }, asked: string[] = []
  await page.route('**/youtube/v3/search**', (r) => { asked.push(new URL(r.request().url()).searchParams.get('q')!); return r.fulfill({ json: { items: [{ id: { videoId: 'found000001' }, snippet: { title: 'Found song', channelTitle: 'Studio', channelId: 'c1', publishedAt: '2024-01-01T00:00:00Z' } }] }, headers: cors }) })
  await page.route('**/youtube/v3/videos**', (r) => r.fulfill({ json: { items: [] }, headers: cors }))
  await page.evaluate(() => localStorage.setItem('gm-yt-key', JSON.stringify('test-key')))
  await page.goto('/#/streaming'); await page.reload(); await add(page, `https://youtu.be/${A}`)

  await page.getByRole('button', { name: 'Go to search' }).click()
  await page.waitForTimeout(300); if (shots) await page.screenshot({ path: `${shots}/mic-bar.png` })
  const mic = page.getByRole('button', { name: 'Search with your voice' }), voice = page.getByRole('dialog', { name: 'Voice search' })
  await mic.click(); await expect(voice).toContainText('Listening…'); await page.waitForTimeout(400); if (shots) await page.screenshot({ path: `${shots}/mic-listening.png` })
  await hear('ilaiyaraaja', false); await expect(voice).toContainText('ilaiyaraaja'); if (shots) await page.screenshot({ path: `${shots}/mic-heard.png` })
  await hear('ilaiyaraaja songs', true); await expect(voice).toHaveCount(0)
  await expect(page.getByLabel('Search YouTube videos')).toHaveValue('ilaiyaraaja songs'); await expect(page.getByRole('list', { name: 'Search results' })).toContainText('Found song')
  await page.waitForTimeout(1200); expect(asked).toEqual(['ilaiyaraaja songs'])                          // one spoken search costs one search
  await mic.click(); await hear('show my watch history', true)
  await expect(page.getByRole('heading', { name: 'History', exact: true })).toBeVisible(); expect(asked).toHaveLength(1)

  // while watching, the video's own ⋮ leads there too, and the video goes on in the small player
  await page.goto('/#/streaming'); await page.getByRole('button', { name: 'Open Episode One' }).click()
  await expect.poll(async () => (await log(page)).some((l) => l.startsWith('play'))).toBe(true)
  const mine = page.getByRole('navigation', { name: 'Your videos' })
  await page.getByRole('button', { name: 'Video options' }).click(); await expect(mine).toBeVisible(); await page.waitForTimeout(300); if (shots) await page.screenshot({ path: `${shots}/mic-watch-menu.png` })
  await mine.getByRole('button', { name: 'History' }).click()
  await expect(page.getByRole('heading', { name: 'History', exact: true })).toBeVisible(); await expect(page.getByRole('button', { name: 'Remove Episode One from history' })).toBeVisible()
  await page.getByRole('button', { name: 'More options' }).click(); await page.waitForTimeout(300); if (shots) await page.screenshot({ path: `${shots}/mic-menu.png` })
  await page.getByRole('navigation', { name: 'Streaming sections' }).getByRole('button', { name: 'Saved videos', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Saved videos', exact: true })).toBeVisible(); await expect(page.getByRole('button', { name: 'Open Episode One' })).toBeVisible()
  expect(errors).toEqual([])
})

for (const phone of [true, false]) test(`a viewer saves videos, finds them again in every list after a reload, and watches from there (${phone ? 'phone' : 'desktop'})`, async ({ page }) => {
  test.setTimeout(180_000); await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1280, height: 800 })
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  const open = async (section: string) => { await page.getByRole('button', { name: 'More options' }).click(); await page.getByRole('navigation', { name: 'Streaming sections' }).getByRole('button', { name: section, exact: true }).click(); await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible() }
  const menu = async () => { await page.getByRole('button', { name: 'Video options' }).click(); return page.getByRole('dialog', { name: 'Video options' }) }
  const close = async () => { await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0) }
  const watch = async (title: string) => { await page.getByRole('button', { name: `Open ${title}`, exact: true }).first().click(); await expect(page.getByRole('heading', { name: title }).first()).toBeVisible(); await expect(page.getByRole('button', { name: /^(Pause|Play) video$/ })).toBeVisible() }
  const leave = async () => { await over(page); await page.getByRole('button', { name: 'Collapse player' }).click(); await page.getByRole('button', { name: 'Close video' }).click() }
  await start(page); await page.goto('/#/settings?s=modules'); await page.getByRole('switch', { name: /Enable Streaming/ }).check(); await page.goto('/#/streaming')
  await add(page, `https://youtu.be/${A}`); await add(page, `https://youtu.be/${B}`)

  // while watching: everything the ⋮ menu keeps
  await open('Saved videos'); await watch('Episode One'); let m = await menu()
  await m.getByRole('button', { name: 'Add to My List' }).click(); await expect(m.getByRole('button', { name: 'Remove from My List' })).toBeVisible()
  await m.getByRole('button', { name: 'Add to collection' }).click(); for (const n of ['Watch Later', 'Favourite Videos']) { await m.getByRole('button', { name: `Add to ${n}` }).click(); await expect(m.getByRole('checkbox', { name: n })).toBeChecked() }
  await m.getByRole('button', { name: 'New collection' }).click(); await page.getByPlaceholder('Name').fill('Road trip'); await page.getByRole('button', { name: 'Create', exact: true }).click(); await expect(m.getByRole('checkbox', { name: 'Road trip' })).toBeChecked()
  await expect(m.getByRole('button', { name: /Can’t be downloaded/ })).toBeDisabled()
  await m.getByRole('button', { name: 'More', exact: true }).click(); await m.getByLabel('Title').fill('My first'); await m.getByLabel('Title').blur(); await close(); await expect(page.getByRole('heading', { name: 'My first' })).toBeVisible()
  await expect.poll(async () => (await log(page)).filter((x) => x.startsWith('play')).length).toBe(1)                      // none of that restarted the video
  await page.waitForTimeout(4500); await leave()                                   // long enough to be in the history

  // after a reload it is in each list, and plays from there
  await page.reload()
  for (const n of ['My List', 'Watch Later', 'Favourite Videos', 'History', 'Saved videos']) { await open(n); await expect(page.getByRole('button', { name: n === 'History' ? /^My first .*watched/ : 'Open My first', exact: true }).first()).toBeVisible(); if (n !== 'Saved videos') await expect(page.getByRole('button', { name: 'Open Episode Two', exact: true })).toHaveCount(0) }
  await open('Watch Later'); await watch('My first'); m = await menu()
  await m.getByRole('button', { name: 'Remove from “Watch Later”' }).click(); await m.getByRole('button', { name: 'Remove from My List' }).click(); await expect(m.getByRole('button', { name: 'Add to My List' })).toBeVisible(); await close(); await leave()
  await open('Watch Later'); await expect(page.getByText('Nothing in Watch Later yet')).toBeVisible(); await open('Favourite Videos'); await expect(page.getByRole('button', { name: 'Open My first', exact: true }).first()).toBeVisible()
  await open('My Playlists'); await expect(page.getByRole('button', { name: /Road trip/ }).first()).toBeVisible()

  // the queue, then deleting for good
  await open('Saved videos'); await watch('My first'); await leave(); await watch('Episode Two'); m = await menu(); await m.getByRole('button', { name: 'More', exact: true }).click(); await m.getByRole('button', { name: 'Add to queue' }).click(); await expect(page.getByText('This video is playing now')).toBeVisible()
  m = await menu(); await m.getByRole('button', { name: 'More', exact: true }).click(); await m.getByRole('button', { name: 'Delete video' }).click(); await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click(); await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload(); await open('Saved videos'); await expect(page.getByRole('button', { name: 'Open My first', exact: true }).first()).toBeVisible(); await expect(page.getByRole('button', { name: 'Open Episode Two', exact: true })).toHaveCount(0)
  expect(errors).toEqual([])
})
