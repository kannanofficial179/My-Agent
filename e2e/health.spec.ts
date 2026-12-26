/** Small things that annoy: each of these was once wrong. */
import { test, expect, type Page } from '@playwright/test'

async function start(page: Page) { const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e))); await page.goto('/#/'); await page.getByLabel('Your name').fill('Tester'); await page.getByRole('button', { name: 'Start learning' }).click(); await expect(page.getByTestId('greeting')).toBeVisible(); return errors }
const bells = (page: Page) => page.getByRole('button', { name: /^Notifications/ })

test('offline there is one bell, not two, and becoming ready for offline use never pops up over the page', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 }); const errors = await start(page)
  await page.evaluate(() => navigator.serviceWorker.ready); await expect.poll(() => page.evaluate(() => (localStorage.getItem('gm-notices') ?? '').includes('Ready for offline use')), { timeout: 40_000 }).toBe(true); await expect(page.getByText('Ready for offline use')).toHaveCount(0)
  await expect(bells(page)).toHaveCount(1); await context.setOffline(true); await expect(page.getByRole('status').filter({ hasText: 'Offline' })).toBeVisible(); await expect(bells(page)).toHaveCount(1)
  await page.reload(); await expect(page.getByTestId('greeting')).toBeVisible(); await expect(bells(page)).toHaveCount(1); await page.goto('/#/tasks'); await expect(bells(page)).toHaveCount(1); await context.setOffline(false); expect(errors).toEqual([])
})
test('every Settings page opens and shows something', async ({ page }) => {
  const errors = await start(page); await page.goto('/#/settings'); const ids = ['account', 'privacy', 'appearance', 'notifications', 'assistant', 'control', 'browser', 'commands', 'memory', 'modules', 'share', 'driving', 'images', 'plugins', 'games', 'play', 'data', 'usage', 'about']
  for (const id of ids) { await page.goto(`/#/settings?s=${id}`); await expect.poll(async () => (await page.locator('main').innerText()).length, { message: id }).toBeGreaterThan(80); await expect(page.getByText(/something went wrong|couldn’t be shown/i), id).toHaveCount(0) }
  expect(errors).toEqual([])
})
test('a message sent while Bobo is still answering goes out by itself afterwards', async ({ page }) => {
  await start(page); await page.getByRole('button', { name: 'Open assistant' }).click(); const box = page.getByLabel('Message the assistant'), log = page.getByRole('log', { name: 'Conversation' })
  for (const t of ['tell me a joke', 'how are you']) { await box.fill(t); await box.press('Enter') }
  await expect(log).toContainText('how are you'); await expect(log).toContainText(/how are you\S.{10,}/); await expect(box).toHaveValue('')
})
