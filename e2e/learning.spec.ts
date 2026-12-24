/** Chromium Access and Universal learning in a real browser, with no companion installed. */
import { test, expect } from '@playwright/test'

for (const [name, size] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const)
  test(`consent, honest status and learning controls (${name})`, async ({ page }) => {
    test.setTimeout(120_000); await page.setViewportSize(size); await page.emulateMedia({ reducedMotion: 'reduce' }); await page.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1')); const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
    await page.goto('/#/settings?s=control'); const you = page.getByLabel('Your name'); await you.waitFor({ timeout: 15_000 }).catch(() => undefined)
    if (await you.isVisible()) { await you.fill('Tester'); await page.getByRole('button', { name: 'Start learning' }).click(); await page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor(); await page.goto('/#/settings?s=control') }
    const panel = page.getByTestId('learning-panel'); await expect(panel).toBeVisible()
    await page.screenshot({ path: `e2e/shots/learning-access-${name}.png` })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    await expect(panel.getByRole('button', { name: 'Learn my browsing' })).toBeDisabled(); await expect(panel.getByTestId('learning-phase')).toHaveText('Not learning')
    await panel.getByRole('button', { name: 'Learn my reading' }).click(); const ask = page.getByTestId('learning-consent'); await expect(ask).toBeVisible(); await page.screenshot({ path: `e2e/shots/learning-consent-${name}.png` })
    await ask.getByRole('button', { name: 'Cancel' }).click(); await expect(page.getByTestId('learning-sign')).toHaveCount(0)
    await panel.getByRole('button', { name: 'Learn my reading' }).click(); await ask.getByRole('button', { name: 'Start learning' }).click()
    const sign = page.getByTestId('learning-sign'); await expect(sign).toBeVisible(); await expect(panel.getByTestId('learning-phase')).toHaveText('Observing')
    await sign.getByRole('button', { name: 'Pause learning' }).click(); await expect(panel.getByTestId('learning-phase')).toHaveText('Paused'); await panel.scrollIntoViewIfNeeded(); await page.screenshot({ path: `e2e/shots/learning-panel-${name}.png` })
    await page.reload(); await expect(panel).toBeVisible(); await expect(sign).toHaveCount(0); await expect(panel.getByText('Hobbay was closed or refreshed')).toBeVisible()
    await panel.getByRole('button', { name: 'Delete all' }).click(); await page.getByRole('button', { name: 'Delete', exact: true }).last().click(); await expect(panel.getByText('Hobbay was closed or refreshed')).toHaveCount(0)
    expect(errors).toEqual([])
  })
