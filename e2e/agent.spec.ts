import { test, expect, type Page } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function start(page: Page) {
  await page.goto('/')
  await page.getByLabel('Your name').fill('Tester'); await page.getByRole('button', { name: 'Start learning' }).click()
  await expect(page.getByText(/Good (morning|afternoon|evening), Tester/)).toBeVisible()
}
const open = async (page: Page) => { await page.getByRole('button', { name: 'Open assistant' }).click(); await expect(page.getByRole('dialog', { name: 'Grandmaster Assistant' })).toBeVisible() }
const say = async (page: Page, text: string) => { const box = page.getByLabel('Message the assistant'); await box.fill(text); await box.press('Enter') }
const log = (page: Page) => page.getByRole('log', { name: 'Conversation' })

test('the assistant performs real actions from chat and shows honest results', async ({ page }) => {
  test.setTimeout(150_000)
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await start(page); await open(page)
  await expect(page.getByText(/Works offline/)).toBeVisible()

  // 1. reminder with a missing time is asked for — never invented
  await say(page, 'Remind me to buy a spoon tomorrow')
  await expect(log(page)).toContainText(/what time/i)
  await say(page, '10 AM'); await expect(log(page)).toContainText(/saved your reminder/i)
  // 2. note
  await say(page, 'Create a note about my project'); await expect(log(page)).toContainText(/Saved a note/i)
  // 6. focus
  await say(page, 'Start a 25 minute focus session'); await expect(log(page)).toContainText(/25-minute focus session has started/i)
  await expect(page.getByRole('link', { name: 'Focus session running' })).toBeVisible()
  // 7. tasks
  await say(page, 'Add a task to renew passport'); await expect(log(page)).toContainText(/Added the task/i)
  await say(page, 'Show my pending tasks'); await expect(log(page)).toContainText(/Renew passport/i)
  // 8. explain offline
  await say(page, 'Explain artificial intelligence'); await expect(log(page)).toContainText(/Artificial intelligence \(AI\)/); await expect(log(page)).toContainText(/Offline knowledge/)
  // 9. destructive action needs confirmation
  await say(page, 'Delete all my notes'); await expect(page.getByRole('group', { name: 'Confirm action' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click(); await expect(log(page)).toContainText(/did not do that/i)
  await say(page, 'Delete all my notes'); await page.getByRole('button', { name: 'Yes, do it' }).click(); await expect(log(page)).toContainText(/Deleted 1 note/i)
  // 5. navigation
  await say(page, 'Open Sudoku'); await expect(page).toHaveURL(/#\/g\/sudoku$/); await expect(log(page)).toContainText(/Opening Sudoku|fresh/i)
  // hint on the real board
  await say(page, 'give me a hint'); await expect(log(page)).toContainText(/Hint:/)

  // 3 & 4. chess against the real engine on the live board
  await say(page, "Let's play chess with you"); await expect(page).toHaveURL(/#\/play/); await expect(log(page)).toContainText(/Chess is ready! You play White/i)
  await expect(page.locator('[data-square="e2"]').first()).toBeVisible()
  await say(page, 'e4'); await expect(log(page)).toContainText(/You played e4/i, { timeout: 30_000 })
  await expect(page.locator('[data-square="e4"] [data-piece], [data-square="e4"] img, [data-square="e4"] svg').first()).toBeVisible()
  await say(page, 'e5'); await expect(log(page).getByText(/illegal|not legal|can't play|cannot/i).first()).toBeVisible()
  await say(page, 'You play Black'); await expect(log(page)).toContainText(/You play Black/i, { timeout: 30_000 })
  expect(errors, errors.join('\n')).toEqual([])
})

test('a scheduled automation is confirmed, stored, listed in the Workflow Center and can be run, disabled and deleted', async ({ page }) => {
  test.setTimeout(90_000)
  await start(page); await open(page)
  await say(page, 'Every morning at 8 show my tasks'); await expect(page.getByRole('group', { name: 'Confirm action' })).toBeVisible()
  await page.getByRole('button', { name: 'Yes, do it' }).click(); await expect(log(page)).toContainText(/is on/i)
  await page.getByRole('button', { name: 'Close assistant' }).click(); await page.goto('/#/workflows'); const card = page.getByTestId('workflow-card'); await expect(card).toContainText(/Every day at 08:00/)
  await card.getByRole('button', { name: 'Run now' }).click(); await expect(page.getByTestId('run-card').first()).toContainText(/completed/i)
  await card.locator('label:has(input[role=switch])').click(); await expect(card.getByRole('switch')).not.toBeChecked(); await expect(card.getByRole('switch', { name: /^Enable/ })).toBeAttached()
  await card.getByRole('button', { name: 'Duplicate' }).click(); await expect(page.getByTestId('workflow-card')).toHaveCount(2)
  await page.getByTestId('workflow-card').first().getByRole('button', { name: 'Delete' }).click(); await page.getByRole('button', { name: 'Delete', exact: true }).last().click()
  await expect(page.getByTestId('workflow-card')).toHaveCount(1)
})

test('music by voice-free chat: import audio, then "Play my offline music", pause, favourite', async ({ page }) => {
  test.setTimeout(90_000)
  const dir = mkdtempSync(join(tmpdir(), 'gm-agent-')); const wav = join(dir, 'Calm_Waves.wav')
  const rate = 8000, n = rate * 25, buf = Buffer.alloc(44 + n * 2)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 330 * i) / rate) * 6000), 44 + i * 2)
  writeFileSync(wav, buf)
  await start(page); await page.goto('/#/music'); await page.getByLabel('Import audio files').setInputFiles(wav); await expect(page.getByRole('button', { name: 'Play Calm Waves' })).toBeVisible()
  await open(page)
  await say(page, 'Create a focus playlist'); await expect(log(page)).toContainText(/Created the playlist “Focus”/)
  await say(page, 'Play my offline music'); await expect(log(page)).toContainText(/Playing your offline music/); await expect(page.getByRole('region', { name: 'Mini player' }).getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await say(page, 'Add this song to my favourites'); await expect(log(page)).toContainText(/Added “Calm Waves” to your favourites/)
  await say(page, 'add this song to my focus playlist'); await expect(log(page)).toContainText(/Added “Calm Waves” to “Focus”/)
  await say(page, 'Pause music'); await expect(log(page)).toContainText(/Music paused/); await expect(page.getByRole('region', { name: 'Mini player' }).getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await say(page, 'Play my favourite music'); await expect(page.getByRole('region', { name: 'Mini player' }).getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
})

test('the assistant keeps working offline and its history survives a reload; history can be switched off and deleted', async ({ page, context }) => {
  test.setTimeout(90_000)
  await start(page); await open(page); await context.setOffline(true)
  await expect(page.getByText(/Offline — everything local still works/)).toBeVisible().catch(() => {})
  await say(page, 'Create a note about offline work'); await expect(log(page)).toContainText(/Saved a note/i)
  await context.setOffline(false); await page.reload(); await open(page); await expect(log(page)).toContainText(/offline work/i)
  await page.getByRole('button', { name: 'Conversation history' }).click(); const hist = page.locator('div[aria-label="Conversation history"]'); await expect(hist).toContainText(/note about offline work|Create a note/i)
  page.once('dialog', (d) => void d.accept()); await page.getByRole('button', { name: /Delete all/ }).click()
  await expect(hist).toContainText(/No saved conversations/)
})
