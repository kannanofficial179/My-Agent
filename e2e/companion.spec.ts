/** The production web app in real Chromium, paired with the companion's real core on this computer (scripted pages stand in for Chrome).
 *  Needs: node companion/harness/run.mjs once to compile, then HARNESS_JAVA=<java> HARNESS_CP=<classes;json.jar>. */
import { test, expect, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'

test.skip(!process.env.HARNESS_JAVA, 'needs a JDK')
let proc: ChildProcess; const lines: Record<string, unknown>[] = []
const tell = async (w: string, key: string) => { const n = lines.length; proc.stdin!.write(`${w}\n`); await expect.poll(() => lines.slice(n).some((l) => key in l)).toBe(true); return lines.slice(n).find((l) => key in l)![key] }
test.beforeAll(async () => { proc = spawn(process.env.HARNESS_JAVA!, ['-DSAMPLE=150', '-cp', process.env.HARNESS_CP!, 'Harness', '47821']); createInterface(proc.stdout!).on('line', (l) => { try { lines.push(JSON.parse(l)) } catch { /* log line */ } }); await expect.poll(() => lines.some((l) => 'port' in l)).toBe(true) })
test.afterAll(() => { proc.kill() })
const say = async (p: Page, t: string) => { const i = p.getByLabel('Message the assistant'); if (!(await i.isVisible().catch(() => false))) await p.getByRole('button', { name: 'Open assistant' }).click(); await i.fill(t); await i.press('Enter') }

test('pair, warn, connect, browse, learn on one site, refresh, emergency stop', async ({ page }) => {
  test.setTimeout(120_000); page.setDefaultTimeout(15_000); await page.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1')); await page.goto('/#/settings?s=control')
  const you = page.getByLabel('Your name'); await you.waitFor({ timeout: 15_000 }).catch(() => undefined); if (await you.isVisible()) { await you.fill('Tester'); await page.getByRole('button', { name: 'Start learning' }).click(); await page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor(); await page.goto('/#/settings?s=control') }
  await page.getByLabel('Pairing code').fill(String(await tell('code', 'code'))); await page.getByRole('button', { name: 'Pair device' }).click()
  const sw = page.getByRole('switch', { name: 'Enable Chromium Access' }), dialog = page.getByTestId('access-dialog'); await expect.poll(async () => (await tell('log', 'paired'))).toBe(true); if (!(await dialog.isVisible())) await sw.click({ force: true })
  await expect(dialog.getByRole('button', { name: 'Enable access' })).toBeDisabled(); await page.screenshot({ path: 'e2e/shots/access-warning.png' }); await dialog.getByRole('checkbox').check(); await dialog.getByRole('button', { name: 'Enable access' }).click(); await expect(sw).toBeChecked()

  const panel = page.getByTestId('learning-panel'), ask = page.getByTestId('learning-consent'); await panel.getByRole('button', { name: 'Learn my browsing' }).click(); await ask.getByLabel('Sites to learn from').fill('react.test'); await ask.getByRole('button', { name: 'Start learning' }).click(); await expect(page.getByTestId('learning-sign')).toBeVisible()
  const log = page.getByRole('log', { name: 'Conversation' })
  await say(page, 'open react.test/learn in chrome'); await expect(log.getByText('React Tutorial is open.')).toBeVisible(); await expect(page.getByTestId('learning-sign')).toContainText('React Tutorial')
  await say(page, 'open guide.test/react in chrome'); await expect(page.getByTestId('learning-sign')).toContainText('Approved pages only')
  await page.reload(); await expect(page.getByTestId('learning-panel')).toBeVisible(); await expect(page.getByTestId('access-status')).toHaveText('Not connected'); expect(await tell('log', 'connected')).toBe(false); await expect(page.getByTestId('learning-sign')).toHaveCount(0)

  await page.getByRole('button', { name: /^(?:Connect|Reconnect)/ }).first().click(); await expect(page.getByTestId('access-status')).toHaveText('Connected')
  await tell('slow 5000', 'slow'); await say(page, 'open react.test/two in chrome'); await page.waitForTimeout(700)
  // the same light and orb as when Bobo plays chess
  await expect(page.getByTestId('control-border')).toHaveAttribute('data-state', 'navigating'); await expect(page.getByTestId('control-panel').getByTestId('energy-orb')).toBeVisible(); await expect(page.getByTestId('control-panel')).toContainText('Bobo is using the browser'); await page.screenshot({ path: 'e2e/shots/browser-light.png' })
  await page.getByTestId('emergency-stop').first().dispatchEvent('pointerdown', { button: 0 })
  await expect.poll(async () => (await tell('log', 'connected')), { timeout: 3000 }).toBe(false); await tell('slow 0', 'slow'); expect(JSON.stringify(await tell('log', 'log'))).not.toContain('open https://react.test/two'); expect(await tell('log', 'armed')).toBe(false); await expect(sw).not.toBeChecked()
})
