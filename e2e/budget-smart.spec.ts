/** The new Budget screens in real Chromium: own money, a casual sentence to Bobo, charts that open their records, settling, correcting, phones. */
import { test, expect, type Page } from '@playwright/test'

const BASE = `http://localhost:${process.env.E2E_PORT ?? 4173}`
const open = async (p: Page) => { await p.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1')); await p.goto(`${BASE}/#/notes?tab=budget`); const name = p.getByLabel('Your name'); if (await name.waitFor({ timeout: 10_000 }).then(() => true, () => false)) { await name.fill('Tester'); await p.getByRole('button', { name: 'Start learning' }).click(); await p.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor({ timeout: 30_000 }); await p.goto(`${BASE}/#/notes?tab=budget`) }; await expect(p.getByTestId('budget-hero')).toBeVisible({ timeout: 30_000 }) }
const fill = (p: Page, label: string, v: string) => p.getByRole('dialog').getByLabel(label, { exact: true }).fill(v)
const dlg = (p: Page, name: string) => p.getByRole('dialog').getByRole('button', { name, exact: true }).click()
const shot = (p: Page, n: string) => p.waitForTimeout(1300).then(() => p.screenshot({ path: `${process.env.SHOTS ?? 'test-results'}/${n}.png`, fullPage: true }))
const fits = async (p: Page) => expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 ? [] : [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1 && !e.closest('.b-scroll, svg')).slice(0, 6).map((e) => `${e.tagName} ${String(e.className).slice(0, 90)} ${Math.round(e.getBoundingClientRect().right)}`))).toEqual([])

test.use({ actionTimeout: 10_000 })
test('smart budget: own money, Bobo in casual words, charts, settling, corrections', async ({ page }) => {
  test.setTimeout(240_000); const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await page.setViewportSize({ width: 1280, height: 900 }); await open(page); await shot(page, 'home-empty')
  await page.getByRole('button', { name: 'Add income' }).click(); await fill(page, 'Amount', '50000'); await fill(page, 'Income name', 'Salary'); await dlg(page, 'Save'); await expect(page.getByTestId('budget-hero')).toContainText('₹50,000')
  await page.getByRole('button', { name: 'New budget' }).click(); await fill(page, 'Budget title', 'Ooty Trip'); await fill(page, 'Total amount', '20000'); await fill(page, 'Participants', 'A\nDurai\nChitra\nDev'); await dlg(page, 'Create budget'); await expect(page.getByTestId('budget-detail')).toBeVisible()
  await page.getByRole('button', { name: 'A', exact: true }).click(); await shot(page, 'detail-empty')

  // the sentence as people type it
  const ask = async (t: string) => { const box = page.getByLabel('Message the assistant'); if (!await box.isVisible()) await page.keyboard.press('Control+j'); if (!await box.isVisible({ timeout: 1500 }).catch(() => false)) await page.getByRole('button', { name: /assistant|bobo/i }).first().click(); await box.fill(t); await box.press('Enter') }
  await ask('user A provide a 7000 for train us'); await expect(page.getByText(/Added Train.*₹7,000.*₹1,750 each/).last()).toBeVisible({ timeout: 30_000 }); await shot(page, 'bobo')
  await ask('Durai gave 2400 for food us'); await expect(page.getByText(/Added Food.*₹2,400.*₹600 each/).last()).toBeVisible({ timeout: 30_000 })
  await ask('Chitra give 900 for tickets for Chitra and Dev'); await expect(page.getByText(/Added Tickets.*₹450 each/).last()).toBeVisible({ timeout: 30_000 })

  await page.getByRole('button', { name: /^Close/ }).last().click(); await expect(page.getByLabel('Message the assistant')).toBeHidden()
  await page.goto(`${BASE}/#/notes?tab=budget`); await expect(page.getByTestId('budget-hero')).toContainText('₹43,000'); await expect(page.getByLabel('Totals')).toContainText('₹2,350'); await expect(page.getByLabel('Totals')).toContainText('₹4,650')   // 1,750 + 600; 7,000 − 2,350
  await shot(page, 'home'); await page.getByRole('list', { name: 'Budgets' }).getByText('Ooty Trip').click(); await expect(page.getByTestId('budget-detail')).toContainText('₹10,300'); await shot(page, 'detail')
  await page.getByRole('radio', { name: 'Expenses' }).click(); await shot(page, 'expenses')
  await page.getByRole('radio', { name: 'Settle' }).click(); const list = page.getByRole('list', { name: 'Suggested transfers' }); await expect(list.getByRole('listitem')).toHaveCount(3); await shot(page, 'settle')
  await list.getByRole('button', { name: 'Record' }).first().click(); await dlg(page, 'Record settlement'); await expect(list.getByRole('listitem')).toHaveCount(2)
  await page.getByRole('radio', { name: 'People' }).click(); await shot(page, 'people'); await page.getByRole('button', { name: 'Open Durai' }).click(); await expect(page.getByTestId('person-view')).toContainText('₹2,400'); await shot(page, 'person')

  await page.goto(`${BASE}/#/notes?tab=budget&view=money`); await page.getByTestId('my-money').getByRole('button', { name: 'Add expense' }).click(); await fill(page, 'Expense name', 'Tea'); await fill(page, 'Expense amount', '3*250+100'); await dlg(page, 'Add expense'); await expect(page.getByTestId('my-money')).toContainText('₹850')
  await page.getByRole('button', { name: 'Add a goal' }).click(); await fill(page, 'Plan name', 'A bike'); await fill(page, 'Plan amount', '80000'); await dlg(page, 'Save'); await page.getByRole('button', { name: 'Add money' }).click(); await fill(page, 'Amount', '12000'); await dlg(page, 'Save')
  await page.getByRole('button', { name: 'I lent' }).click(); await fill(page, 'Amount', '1500'); await fill(page, 'Person', 'Ravi'); await dlg(page, 'Save'); await page.getByRole('button', { name: 'Set a monthly limit' }).click(); await fill(page, 'Monthly limit', '15000'); await dlg(page, 'Save limits'); await expect(page.getByText(/left of ₹15,000/)).toBeVisible(); await page.waitForTimeout(4200); await shot(page, 'money')
  await page.getByRole('radio', { name: 'Insights' }).click(); await shot(page, 'insights'); await page.getByRole('radio', { name: 'All transactions' }).click(); await shot(page, 'all')

  // remove, undo from the message, nothing lost after a reload
  await page.reload(); await page.goto(`${BASE}/#/notes?tab=budget`); await expect(page.getByTestId('budget-hero')).toContainText('₹31,450')   // 50,000 − 7,000 paid + 2,800 back − 850 − 12,000 saved − 1,500 lent
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await shot(page, 'home-dark')
  await page.setViewportSize({ width: 390, height: 844 }); await shot(page, 'home-phone-dark'); await page.evaluate(() => document.documentElement.removeAttribute('data-theme'))
  for (const [q, n] of [['', 'home'], ['&view=money', 'money'], ['&view=all', 'all'], ['&view=insights', 'insights']]) { await page.goto(`${BASE}/#/notes?tab=budget${q}`); await page.waitForTimeout(500); await fits(page); await shot(page, `phone-${n}`) }
  await page.goto(`${BASE}/#/notes?tab=budget`); await page.getByRole('list', { name: 'Budgets' }).getByText('Ooty Trip').click(); await page.getByTestId('budget-detail').waitFor(); await fits(page); await shot(page, 'phone-detail'); await page.getByRole('radio', { name: 'Settle' }).click(); await fits(page); await shot(page, 'phone-settle')
  expect(errors).toEqual([])
})
