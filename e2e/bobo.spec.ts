import { chromium, expect, test } from '@playwright/test'
import { existsSync } from 'node:fs'

// Real speech through a fake microphone into the real on-device model. Set BOBO_WAV to a 16 kHz mono recording of "Bobo, open notes".
const wav = process.env.BOBO_WAV
test('saying “Bobo, open notes” opens Notes, and switching Bobo off releases the microphone', async ({ baseURL }) => {
  test.skip(!wav || !existsSync(wav), 'needs a recording')
  test.setTimeout(240_000)
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required'] })
  const page = await browser.newPage({ baseURL, permissions: ['microphone'] })
  await page.addInitScript(() => { localStorage.setItem('gm-auth-skipped', '1'); if (!localStorage.getItem('gm-bobo')) localStorage.setItem('gm-bobo', JSON.stringify({ enabled: true, speak: false })) })
  await page.goto('/')
  await page.getByLabel('Your name').fill('Tester')
  await page.getByRole('button', { name: 'Start learning' }).click()
  await expect(page).toHaveURL(/#\/notes/, { timeout: 200_000 })
  // ready for the next command, not stuck on the last one
  await expect(page.getByRole('status', { name: 'Bobo voice' })).toContainText('Say “Bobo”')
  await page.goto('/#/settings?s=assistant')
  await page.getByRole('checkbox', { name: /Listen for/ }).uncheck()
  await expect(page.getByRole('status', { name: 'Bobo voice' })).toHaveCount(0)
  await browser.close()
})
