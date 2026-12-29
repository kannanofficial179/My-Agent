import { test, expect, type Page } from '@playwright/test'

const ID = ['dQw4w9WgXcQ', '9bZkp7q19f0', 'kJQP7kiw5Fk']
const TITLES: Record<string, { title: string; author_name: string }> = {
  [ID[0]]: { title: 'Calm Piano (Official Video)', author_name: 'Nora - Topic' }, [ID[1]]: { title: 'Evening Tone', author_name: 'Sam' }, [ID[2]]: { title: 'Rain Loop', author_name: 'Mira' },
}
/** The song-name lookup is mocked so the test is deterministic and needs no internet. */
async function mockLookup(page: Page) {
  await page.route('**/oembed**', async (route) => {
    const u = decodeURIComponent(new URL(route.request().url()).searchParams.get('url') ?? ''); const id = ID.find((i) => u.includes(i))
    if (id) await route.fulfill({ json: TITLES[id], headers: { 'access-control-allow-origin': '*' } }); else await route.fulfill({ status: 404, body: 'no' })
  })
}

/** The add actions live on their own page, opened from Music. */
async function createAndAdd(page: Page, name: string) {
  await page.getByRole('button', { name: 'Create & add' }).click()
  await page.getByRole('link', { name, exact: true }).click()
}

async function start(page: Page) {
  await page.goto('/')
  await page.getByLabel('Your name').fill('Tester')
  await page.getByRole('button', { name: 'Start learning' }).click()
  await expect(page.getByText(/Good (morning|afternoon|evening), Tester/)).toBeVisible()
  await page.goto('/#/music')
  await expect(page.getByRole('heading', { name: 'Music', exact: true })).toBeVisible()
}

test('music library: paste many links, names fetched automatically, favourites, playlists, persistence', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await mockLookup(page); await start(page)
  await expect(page.getByText('Your library is empty')).toBeVisible()
  await expect(page.getByText(/import audio/i)).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText(/youtube/i)

  // --- bulk paste: three good links, one unsupported, one duplicate
  await createAndAdd(page, 'Add song link')
  const box = page.getByLabel(/Paste one link or many/)
  await box.fill([`https://youtu.be/${ID[0]}`, 'https://example.com/watch?v=dQw4w9WgXcQ', `https://www.youtube.com/watch?v=${ID[1]}`, `https://music.youtube.com/watch?v=${ID[2]}`, `https://youtu.be/${ID[0]}`].join('\n'))
  await expect(page.getByText(/1 link isn’t supported/)).toBeVisible()
  await expect(page.getByText(/3 songs detected/)).toBeVisible()
  const names = page.getByLabel('Song name')
  await expect(names).toHaveCount(3)
  await expect(names.nth(0)).toHaveValue('Calm Piano'); await expect(names.nth(1)).toHaveValue('Evening Tone'); await expect(names.nth(2)).toHaveValue('Rain Loop')
  await page.getByRole('button', { name: 'Save 3 songs' }).click()
  for (const t of ['Calm Piano', 'Evening Tone', 'Rain Loop']) await expect(page.getByRole('button', { name: `Play ${t}` }).first()).toBeVisible()

  // --- adding the same link again is recognised
  await createAndAdd(page, 'Add song link'); await page.getByLabel(/Paste one link or many/).fill(`https://youtu.be/${ID[0]}`)
  await expect(page.getByLabel('Song name')).toHaveValue('Calm Piano'); await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(/already in your library/).first()).toBeVisible()

  // --- favourites
  await page.getByRole('button', { name: 'Add Evening Tone to favourites' }).first().click()
  await page.getByRole('radio', { name: /Favourites/ }).click(); await expect(page.getByRole('button', { name: 'Play Evening Tone' })).toBeVisible(); await expect(page.getByRole('button', { name: 'Play Calm Piano' })).toHaveCount(0)

  // --- playlists
  await page.getByRole('radio', { name: 'Playlists' }).click()
  await createAndAdd(page, 'New playlist'); await page.getByLabel('Name').fill('Focus'); await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Skip' }).click()   // the new playlist offers to pick songs right away
  await expect(page.getByRole('heading', { name: 'Focus' })).toBeVisible(); await expect(page.getByText(/This playlist is empty/)).toBeVisible()
  await page.getByRole('button', { name: 'Search songs' }).click(); await page.getByLabel('Search music').fill('piano')
  await page.getByRole('button', { name: 'More options for Calm Piano' }).click(); await page.getByRole('button', { name: 'Add to playlist…' }).click(); await page.getByRole('button', { name: /^Focus/ }).click()
  await page.getByRole('radio', { name: 'Playlists' }).click(); await page.getByTestId('playlist-card').click()
  await expect(page.getByRole('button', { name: 'Play Calm Piano' })).toBeVisible()

  // --- persistence across a full reload
  await page.reload(); await expect(page.getByRole('heading', { name: 'Music', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Focus' })).toBeVisible()   // the playlist that was open is opened again
  await page.getByRole('radio', { name: 'Home' }).click()
  await expect(page.getByRole('button', { name: 'Play Rain Loop' }).first()).toBeVisible()
  await page.getByRole('radio', { name: 'Playlists' }).click(); await expect(page.getByTestId('playlist-card')).toContainText('1 track')
  expect(errors, errors.join('\n')).toEqual([])
})

test('assistant-facing navigation target exists and the library is empty-safe', async ({ page }) => {
  await start(page)
  await page.getByRole('radio', { name: 'Favourites' }).click(); await expect(page.getByText('No favourites yet')).toBeVisible()
  await page.getByRole('radio', { name: 'Playlists' }).click(); await expect(page.getByText('No playlists yet')).toBeVisible()
  await page.goto('/#/'); await expect(page.getByRole('link', { name: 'Music' }).first()).toBeVisible()
})

test('create a playlist with a custom name and add several songs at once', async ({ page }) => {
  test.setTimeout(90_000)
  await mockLookup(page); await start(page)
  await createAndAdd(page, 'Add song link')
  await page.getByLabel(/Paste one link or many/).fill(`https://youtu.be/${ID[0]}\nhttps://youtu.be/${ID[1]}\nhttps://youtu.be/${ID[2]}`)
  await page.getByRole('button', { name: 'Save 3 songs' }).click()
  await createAndAdd(page, 'New playlist'); await page.getByLabel('Name').fill('Night Drive'); await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog').getByText(/Add songs to “Night Drive”/)).toBeVisible()
  await page.getByRole('button', { name: /Evening Tone/ }).click(); await page.getByRole('button', { name: /Rain Loop/ }).click()
  await page.getByRole('button', { name: 'Add 2', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Night Drive', exact: true })).toBeVisible(); await expect(page.getByText('2 tracks')).toBeVisible()
  await page.getByRole('button', { name: 'Playlist options' }).click(); await page.getByRole('button', { name: 'Add songs' }).click(); await expect(page.getByText('Calm Piano').last()).toBeVisible(); await expect(page.getByRole('dialog').getByText('Evening Tone')).toHaveCount(0)   // already added songs are not offered again
})
