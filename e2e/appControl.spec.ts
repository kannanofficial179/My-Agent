import { test, expect, type Page } from '@playwright/test'

const say = async (page: Page, text: string) => { const box = page.getByLabel('Message the assistant'); if (!(await box.isVisible())) await page.getByRole('button', { name: 'Open assistant' }).click(); await box.fill(text); await box.press('Enter') }
const log = (page: Page) => page.getByRole('log', { name: 'Conversation' })
const theme = (page: Page) => page.evaluate(() => (document.documentElement.classList.contains('dark') || document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'))

test('the assistant operates the app: screens, theme, back, plugins, reminders, chess', async ({ page }) => {
  test.setTimeout(200_000)
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/'); await page.getByLabel('Your name').fill('Tester'); await page.getByRole('button', { name: 'Start learning' }).click()
  await expect(page.getByText(/Good (morning|afternoon|evening), Tester/)).toBeVisible()

  await say(page, 'Switch to dark mode'); await expect(log(page)).toContainText('Switched to dark mode'); await expect.poll(() => theme(page)).toBe('dark')
  await say(page, 'Make light screen default'); await expect(log(page)).toContainText('Light is now your default theme'); await expect.poll(() => theme(page)).toBe('light')
  await say(page, 'Where are the plugins?'); await expect(log(page)).toContainText('Settings → Plugins'); await say(page, 'Open plugins'); await expect(page).toHaveURL(/#\/settings\?s=plugins$/); await expect(page.getByTestId('plugins-card')).toBeVisible()
  await say(page, 'Open my music'); await expect(page).toHaveURL(/#\/music$/)
  await say(page, 'Show my tasks'); await expect(page).toHaveURL(/#\/tasks$/)
  await say(page, 'Create a note called Project Ideas'); await expect(log(page)).toContainText('Saved a note')
  await say(page, 'Show my reminders'); await expect(page).toHaveURL(/#\/$/); await expect(log(page)).toContainText(/upcoming reminders/)
  await say(page, 'Open video player'); await expect(log(page)).toContainText('Streaming is switched off')
  await say(page, 'Pause the song'); await expect(log(page)).toContainText('Nothing is playing')
  await say(page, 'Go back'); await expect(page).toHaveURL(/#\/tasks$/)
  await say(page, 'Connect Gmail'); await expect(page).toHaveURL(/p=google/); await expect(log(page)).toContainText(/Gmail & Google Calendar is switched off/)
  await say(page, 'Show my weekly progress'); await expect(page).toHaveURL(/#\/progress$/)
  await say(page, 'Switch to dark mode and open plugins'); await expect(page).toHaveURL(/s=plugins$/); await expect.poll(() => theme(page)).toBe('dark')
  await say(page, 'Create a reminder tomorrow morning at 6'); await expect(log(page)).toContainText(/for tomorrow at 6:00 am/i)
  await say(page, 'Show completed tasks'); await expect(page).toHaveURL(/f=done/); await expect(page.getByText('Nothing completed yet')).toBeVisible()
  await say(page, 'Open playlists'); await expect(page.getByRole('radio', { name: 'Playlists' }).or(page.getByRole('tab', { name: 'Playlists' }))).toBeVisible()
  await say(page, 'plugins enga irukku'); await expect(log(page)).toContainText(/plugins enga irukku[\s\S]*Plugins/)
  await say(page, 'Open github plugin'); await expect(page).toHaveURL(/p=github/)
  await say(page, 'Connect this one'); await expect(log(page)).toContainText('Fine-grained tokens')
  await say(page, 'en profile open pannu'); await expect(page).toHaveURL(/#\/profile$/)
  // saved after a restart
  await page.reload(); await expect.poll(() => theme(page)).toBe('dark')
  await say(page, 'Open chess'); await expect(page).toHaveURL(/#\/play/); await expect(log(page)).toContainText(/Chess is ready/)
  expect(errors).toEqual([])
})
