/** Films in Music: the home shelf, a search that names a film, and hearts. Wikipedia's and Google's answers are scripted. */
import { test, expect, type Page } from '@playwright/test'
test.use({ serviceWorkers: 'block' })
const cors = { 'access-control-allow-origin': '*' }
const TEXT = `{{Infobox film\n| name = Leo\n| music = Anirudh Ravichander\n| language = Tamil\n}}\n==Music==\n{{Track listing\n| title1 = Naa Ready\n| extra1 = Vijay\n| length1 = 4:08\n| title2 = Badass\n| extra2 = Anirudh Ravichander\n| length2 = 3:48\n}}`
const HITS = [['dQw4w9WgXcQ', 'Leo - Naa Ready Lyric Video | Vijay | Anirudh Ravichander'], ['9bZkp7q19f0', 'Leo - Badass Lyric Video | Vijay | Anirudh Ravichander'], ['kJQP7kiw5Fk', 'Other Film - Some Song | Tamil']]
async function start(page: Page, width: number, height: number) {
  if (process.env.E2E_DEV) await page.route(/\/src\/lib\/firebase\.ts/, async (r) => { const res = await r.fetch(), body = await res.text(); await r.fulfill({ response: res, body: body.replace(/("VITE_FIREBASE_API_KEY": )"[^"]*"/, '$1""') }) })
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e))); await page.setViewportSize({ width, height }); await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => { localStorage.setItem('gm-auth-skipped', '1'); localStorage.setItem('gm-yt-key', JSON.stringify('AIza-test-key')) })
  await page.route(/wikidata\.org|commons\.wikimedia\.org|\/api\/tmdb/, (r) => r.fulfill({ json: {}, headers: cors }))
  await page.route('https://en.wikipedia.org/**', (r) => {
    const q = new URL(r.request().url()).searchParams
    if (q.get('action') === 'parse') return r.fulfill({ json: { parse: { wikitext: TEXT } }, headers: cors })
    if (q.get('generator') === 'search') return r.fulfill({ json: { query: { pages: /leo/i.test(q.get('gsrsearch') ?? '') ? [{ title: 'Leo (2023 Indian film)', description: '2023 Indian Tamil-language film', index: 1 }] : [] } }, headers: cors })
    return r.fulfill({ json: { query: { pages: [] } }, headers: cors })
  })
  await page.route('https://www.googleapis.com/youtube/v3/**', (r) => { const search = r.request().url().includes('/search?'), items = HITS.map(([id, title]) => ({ id: search ? { kind: 'youtube#video', videoId: id } : id, snippet: { title, channelTitle: 'Sony Music South', categoryId: '10', tags: ['tamil', 'song'], description: 'Tamil song', thumbnails: {}, publishedAt: '2023-10-01T00:00:00Z', liveBroadcastContent: 'none' }, contentDetails: { duration: 'PT4M8S' }, status: { embeddable: true, privacyStatus: 'public' }, statistics: { viewCount: '1000000' } })); return r.fulfill({ json: { items }, headers: cors }) })
  await page.goto('/#/music'); const you = page.getByLabel('Your name'); await you.waitFor({ timeout: 8000 }).catch(() => undefined); if (await you.isVisible()) { await you.fill('Tester'); await page.getByRole('button', { name: 'Start learning' }).click(); await page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor() }
  await page.evaluate(() => new Promise<void>((res) => { const q = indexedDB.open('grandmaster-ai'); q.onsuccess = () => { const t = q.result.transaction(['settings', 'tracks'], 'readwrite'); t.objectStore('settings').put(true, 'agentAutoFetch'); t.objectStore('settings').put(false, 'musicAutoCurate'); for (let i = 0; i < 6; i++) t.objectStore('tracks').put({ id: `s${i}`, kind: 'local', title: `Tune ${i}`, artist: 'Sam', addedAt: 100 + i, favourite: false, playCount: i, lastPlayedAt: i ? i : undefined }); t.oncomplete = () => { q.result.close(); res() } } }))
  await page.goto('/#/music'); await page.reload(); await expect(page.getByRole('region', { name: 'Movies' })).toBeVisible({ timeout: 15_000 }); return errors
}
for (const [name, w, h] of [['desktop', 1280, 860], ['phone', 390, 844]] as const) test(`films on home and in search, and hearts (${name})`, async ({ page }) => {
  test.setTimeout(55_000); const errors = await start(page, w, h)
  // --- hearts on home
  await expect(page.getByRole('region', { name: 'Songs you like' })).toHaveCount(0)
  await page.getByRole('region', { name: 'Recently added' }).getByRole('button', { name: 'Add Tune 5 to favourites' }).click()
  await expect(page.getByRole('region', { name: 'Songs you like' }).getByRole('button', { name: 'Play Tune 5' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Songs', exact: true }).getByRole('button', { name: 'Remove Tune 5 from favourites' })).toBeVisible()
  await expect(page.getByTestId('film-card')).toHaveCount(12)
  await page.screenshot({ path: `e2e/shots/music-home-${name}.png` })
  // --- a search that names a film shows the film first
  await page.getByRole('button', { name: 'Search songs' }).click(); await expect(page.getByRole('button', { name: 'Melody' })).toBeVisible(); await page.screenshot({ path: `e2e/shots/music-browse-${name}.png` })
  await page.getByLabel('Search music').fill('leo movie songs')
  await expect(page.getByRole('button', { name: 'Open songs' })).toBeVisible({ timeout: 10_000 })
  await expect(page.getByTestId('online-song')).toHaveCount(2, { timeout: 10_000 }); await expect(page.locator('body')).not.toContainText('Other Film')
  await page.screenshot({ path: `e2e/shots/music-film-search-${name}.png` })
  await page.getByRole('radio', { name: 'Movies' }).click(); await expect(page.getByTestId('online-song')).toHaveCount(0); await page.getByRole('radio', { name: 'All', exact: true }).click()
  await page.getByRole('radio', { name: 'Playlists', exact: true }).first().click(); await expect(page.getByRole('button', { name: 'Discovery settings' })).toBeVisible(); await expect(page.locator('main input[type=search]')).toHaveCount(0); await page.screenshot({ path: `e2e/shots/music-playlists-${name}.png` })
  await page.getByRole('button', { name: 'Search songs' }).click(); await expect(page.getByRole('button', { name: 'Open songs' })).toBeVisible()
  // --- opening it makes the playlist and finds its songs
  await page.getByRole('button', { name: 'Open songs' }).click()
  await expect(page.getByRole('heading', { name: /^Leo/ })).toBeVisible({ timeout: 10_000 }); await expect(page.getByTestId('track-row')).toHaveCount(2, { timeout: 10_000 })
  await page.screenshot({ path: `e2e/shots/music-film-${name}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true); expect(errors).toEqual([])
})
