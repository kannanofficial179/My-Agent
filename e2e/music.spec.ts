import { test, expect, type Page } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A real, decodable 3-second 440 Hz WAV (so the browser's actual audio pipeline is exercised). */
function makeWav(path: string, seconds = 25) {
  const rate = 8000, n = rate * seconds, buf = Buffer.alloc(44 + n * 2)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), 44 + i * 2)
  writeFileSync(path, buf)
}

async function start(page: Page) {
  await page.goto('/')
  await page.getByLabel('Your name').fill('Tester')
  await page.getByRole('button', { name: 'Start learning' }).click()
  await expect(page.getByText(/Good (morning|afternoon|evening), Tester/)).toBeVisible()
  await page.goto('/#/music')
  await expect(page.getByRole('heading', { name: 'Music', exact: true })).toBeVisible()
}

test('music library: YouTube links, local audio, playback, favourites, playlists, persistence, offline', async ({ page, context }) => {
  test.setTimeout(120_000)
  const dir = mkdtempSync(join(tmpdir(), 'gm-music-')); const wav = join(dir, 'Evening_Tone.wav'); makeWav(wav)
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await start(page)
  await expect(page.getByText('Your library is empty')).toBeVisible()

  // --- YouTube link validation (no network is used to save a reference)
  await page.getByRole('button', { name: 'Add YouTube link' }).click()
  const link = page.getByLabel(/YouTube link/)
  await link.fill('https://example.com/watch?v=dQw4w9WgXcQ'); await expect(page.getByRole('alert')).toContainText(/isn’t a YouTube link/)
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await link.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ'); await expect(page.getByText(/YouTube video detected/)).toBeVisible()
  await page.getByLabel(/^Title/).fill('Calm Piano'); await page.getByRole('button', { name: 'Save', exact: true }).click()

  // --- local audio import
  await page.getByLabel('Import audio files').setInputFiles(wav)
  await expect(page.getByRole('button', { name: 'Play Evening Tone' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Play Calm Piano' })).toBeVisible()

  // --- real playback through HTMLAudioElement
  await page.getByRole('button', { name: 'Play Evening Tone' }).click()
  const mini = page.getByRole('region', { name: 'Mini player' }); await expect(mini).toBeVisible()
  await expect(mini.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await mini.getByRole('button', { name: 'Open full-screen player' }).click()
  const full = page.getByRole('dialog', { name: 'Now playing' }); await expect(full.getByRole('heading', { name: 'Evening Tone' })).toBeVisible()
  await expect.poll(async () => page.evaluate(() => [...document.querySelectorAll('audio')].length >= 0 && (document.querySelector('[aria-label="Seek"]') as HTMLInputElement).value), { timeout: 8000 }).not.toBe('0')
  await full.getByRole('button', { name: 'Add to favourites' }).click(); await expect(full.getByRole('button', { name: 'Remove from favourites' })).toBeVisible()
  await full.getByRole('button', { name: 'Pause', exact: true }).click(); await expect(full.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await full.getByRole('button', { name: 'Play', exact: true }).click(); await expect(full.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await full.getByLabel('Seek').fill('1000'); await full.getByLabel('Seek').dispatchEvent('pointerup')
  await full.getByRole('button', { name: 'Repeat: off' }).click(); await expect(full.getByRole('button', { name: 'Repeat: all' })).toHaveAttribute('aria-pressed', 'true')
  await full.getByRole('button', { name: 'Shuffle' }).click(); await expect(full.getByRole('button', { name: 'Shuffle' })).toHaveAttribute('aria-pressed', 'true')
  await full.getByRole('button', { name: 'Shuffle' }).click(); await full.getByRole('button', { name: 'Repeat: all' }).click(); await full.getByRole('button', { name: 'Repeat: one' }).click()
  await full.getByRole('button', { name: 'Open queue' }).click(); await expect(page.getByRole('dialog', { name: 'Queue' })).toBeVisible(); await page.getByRole('button', { name: 'Close queue' }).click()
  await full.getByRole('button', { name: 'Minimise player' }).click(); await expect(mini).toBeVisible()

  // --- favourites tab
  await page.getByRole('radio', { name: /Favourites/ }).click(); await expect(page.getByRole('button', { name: 'Play Evening Tone' })).toBeVisible(); await expect(page.getByRole('button', { name: 'Play Calm Piano' })).toHaveCount(0)

  // --- playlists
  await page.getByRole('radio', { name: 'Playlists' }).click()
  await page.getByRole('button', { name: 'New playlist' }).click(); await page.getByLabel('Name').fill('Focus'); await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Focus' })).toBeVisible(); await expect(page.getByText(/This playlist is empty/)).toBeVisible()
  await page.getByRole('radio', { name: 'Search' }).click(); await page.getByLabel('Search music').fill('piano')
  await page.getByRole('button', { name: 'More options for Calm Piano' }).click(); await page.getByRole('button', { name: 'Add to playlist…' }).click(); await page.getByRole('button', { name: /^Focus/ }).click()
  await page.getByRole('radio', { name: 'Playlists' }).click(); await page.getByTestId('playlist-card').click()
  await expect(page.getByRole('button', { name: 'Play Calm Piano' })).toBeVisible()

  // --- persistence across a full reload
  await page.reload(); await expect(page.getByRole('heading', { name: 'Music', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Play Evening Tone' }).first()).toBeVisible(); await expect(page.getByRole('button', { name: 'Play Calm Piano' }).first()).toBeVisible()
  await page.getByRole('radio', { name: 'Playlists' }).click(); await expect(page.getByTestId('playlist-card')).toContainText('1 track')

  // --- offline: local audio still plays; YouTube is clearly marked as needing internet
  await context.setOffline(true)
  await page.getByRole('radio', { name: 'Library' }).click()
  await expect(page.getByText(/You’re offline — imported audio plays normally/)).toBeVisible()
  await expect(page.getByLabel('Needs internet').first()).toBeVisible()
  await page.getByRole('button', { name: 'Play Evening Tone' }).first().click(); await expect(page.getByRole('region', { name: 'Mini player' }).getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await context.setOffline(false)
  expect(errors, errors.join('\n')).toEqual([])
})

test('assistant-facing navigation target exists and the library is empty-safe', async ({ page }) => {
  await start(page)
  await page.getByRole('radio', { name: 'Favourites' }).click(); await expect(page.getByText('No favourites yet')).toBeVisible()
  await page.getByRole('radio', { name: 'Playlists' }).click(); await expect(page.getByText('No playlists yet')).toBeVisible()
  await page.goto('/#/'); await expect(page.getByRole('link', { name: 'Music' }).first()).toBeVisible()
})
