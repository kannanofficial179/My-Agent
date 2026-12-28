/** Budget section of Notes in real Chromium, against the production build: create, pay, spend, reload, go offline, mobile layout. */
import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = `http://localhost:${process.env.E2E_PORT ?? 4173}`
const open = async (ctx: BrowserContext) => { const p = await ctx.newPage(); p.setDefaultTimeout(15_000); await p.goto(`${BASE}/#/notes?tab=budget`); const name = p.getByLabel('Your name'); if (await name.waitFor({ timeout: 10_000 }).then(() => true, () => false)) { await name.fill('Tester'); await p.getByRole('button', { name: 'Start learning' }).click(); await p.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor({ timeout: 30_000 }); await p.goto(`${BASE}/#/notes?tab=budget`) }; await expect(p.getByRole('radio', { name: 'Budget' })).toBeVisible({ timeout: 30_000 }); return p }
const fill = (p: Page, label: string, v: string) => p.getByLabel(label, { exact: true }).fill(v)
const dialog = (p: Page) => p.getByRole('dialog')

test('budget manager: full flow, persistence, offline', async () => {
  test.setTimeout(180_000)
  const dir = mkdtempSync(join(tmpdir(), 'gm-budget-'))
  let ctx = await chromium.launchPersistentContext(dir, { headless: true, viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1'))
  let page = await open(ctx); const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))

  await expect(page.getByText('No budgets yet')).toBeVisible()
  await page.getByRole('button', { name: 'New budget' }).click()
  await fill(page, 'Budget title', 'Team fund'); await fill(page, 'Purpose', 'Events'); await fill(page, 'Total amount', '3000'); await fill(page, 'Participants', 'Ann\nBen\nCy')
  await dialog(page).getByRole('button', { name: 'Create budget' }).click()
  await expect(page.getByTestId('budget-detail')).toBeVisible()
  await expect(page.getByText('₹1,000 each')).toBeVisible()

  await page.getByRole('radio', { name: 'People' }).click()
  const row = (n: string) => page.getByRole('listitem').filter({ hasText: n }).first()
  await row('Ann').getByRole('button', { name: 'Pay' }).click(); await fill(page, 'Payment amount', '400'); await dialog(page).getByRole('button', { name: 'Record payment' }).click()
  await expect(row('Ann').getByText('Partial')).toBeVisible(); await expect(row('Ann').getByText('₹600 remaining')).toBeVisible()
  await row('Ann').getByRole('button', { name: 'Pay' }).click(); await expect(page.getByLabel('Payment amount')).toHaveValue('600'); await dialog(page).getByRole('button', { name: 'Record payment' }).click()
  await expect(row('Ann').getByText('Paid', { exact: true })).toBeVisible()
  await expect(page.getByText('₹1,000 remaining').first()).toBeVisible()

  // an invalid amount is refused and nothing is saved
  await page.getByRole('radio', { name: 'Expenses' }).click(); await page.getByRole('button', { name: 'Add expense' }).click()
  await fill(page, 'Expense name', 'Bad'); await fill(page, 'Expense amount', '-5'); await dialog(page).getByRole('button', { name: 'Add expense' }).click()
  await expect(page.getByText('Enter the amount, or add the items.')).toBeVisible(); await fill(page, 'Expense amount', '750'); await fill(page, 'Expense name', 'Venue'); await fill(page, 'Category', 'Hall'); await fill(page, 'Payment method', 'UPI')
  await dialog(page).getByRole('button', { name: 'Add expense' }).click(); await expect(page.getByText('Venue', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'e2e/shots/budget-desktop.png' })

  // reload: everything is still there
  await page.reload(); await expect(page.getByTestId('budget-detail')).toBeVisible(); await page.getByRole('radio', { name: 'People' }).click()
  await expect(row('Ann').getByText('Paid', { exact: true })).toBeVisible(); await page.getByRole('radio', { name: 'Expenses' }).click(); await expect(page.getByText('Venue', { exact: true })).toBeVisible()
  await page.getByRole('radio', { name: 'History' }).click(); await expect(page.getByRole('list', { name: 'Transaction history' }).getByRole('listitem')).toHaveCount(3)

  // offline, then restart the browser: a payment made offline survives
  await ctx.setOffline(true); await page.getByRole('radio', { name: 'People' }).click()
  await row('Ben').getByRole('button', { name: 'Pay' }).click(); await dialog(page).getByRole('button', { name: 'Record payment' }).click()
  await expect(row('Ben').getByText('Paid', { exact: true })).toBeVisible()
  await ctx.close()
  ctx = await chromium.launchPersistentContext(dir, { headless: true, viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1'))
  page = await open(ctx); await page.getByRole('list', { name: 'Budgets' }).getByText('Team fund').click(); await page.getByRole('radio', { name: 'People' }).click(); await expect(row('Ben').getByText('Paid', { exact: true })).toBeVisible(); await expect(row('Cy').getByText('Pending')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)   // no sideways scrolling on a phone
  await page.screenshot({ path: 'e2e/shots/budget-mobile.png' })

  // Notes still work next to it
  await page.getByRole('radio', { name: 'Notes' }).click(); await expect(page.getByRole('button', { name: 'New note' })).toBeVisible()
  expect(errors).toEqual([]); await ctx.close()
})

test('categories, itemised expense, who paid / who owes, settlement', async () => {
  test.setTimeout(180_000)
  const dir = mkdtempSync(join(tmpdir(), 'gm-budget2-'))
  const ctx = await chromium.launchPersistentContext(dir, { headless: true, viewport: { width: 1280, height: 900 } }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1'))
  const page = await open(ctx); const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await page.getByRole('button', { name: 'New budget' }).click()
  await fill(page, 'Budget title', 'Outing'); await fill(page, 'Total amount', '9000'); await fill(page, 'Participants', 'Ann\nBen\nCy')
  await dialog(page).getByRole('button', { name: 'Create budget' }).click(); await expect(page.getByTestId('budget-detail')).toBeVisible()

  await page.getByRole('radio', { name: 'Categories' }).click(); await expect(page.getByRole('list', { name: 'Categories' }).getByRole('listitem')).toHaveCount(8)
  await page.getByRole('button', { name: 'Add category' }).click(); await fill(page, 'Category name', 'Gifts'); await fill(page, 'Planned amount', '1000'); await dialog(page).getByRole('button', { name: 'Add category' }).click()
  await expect(page.getByText('Gifts')).toBeVisible(); await page.getByRole('button', { name: 'Move Gifts up' }).click()

  await page.getByRole('button', { name: /^Food/ }).click(); await expect(page.getByTestId('category-view')).toBeVisible(); await page.getByRole('button', { name: 'Add expense' }).first().click()
  await fill(page, 'Expense name', 'Dinner'); await expect(dialog(page).getByLabel('Category', { exact: true })).toHaveValue('Food')
  await page.getByRole('button', { name: 'Add item' }).click(); await fill(page, 'Item 1 name', 'Plate'); await fill(page, 'Item 1 quantity', '3'); await fill(page, 'Item 1 unit price', '120')
  await expect(page.getByLabel('Item 1 total')).toHaveText('₹360'); await page.getByRole('button', { name: 'Add item' }).click(); await fill(page, 'Item 2 name', 'Juice'); await fill(page, 'Item 2 quantity', '2'); await fill(page, 'Item 2 unit price', '40')
  await fill(page, 'Extra charges', '5%'); await fill(page, 'Discount', '20'); await expect(page.getByLabel('Final total')).toHaveText('₹442')   // 440 − 20 + 5% of 440 (22)
  await page.getByLabel('Paid by').selectOption({ label: 'Ann (out of pocket)' }); await page.getByLabel('Cy shares this').uncheck(); await expect(page.getByLabel('Ann share', { exact: true })).toHaveText('₹221')
  await dialog(page).getByRole('button', { name: 'Add expense' }).click()
  await expect(page.getByText('Dinner').first()).toBeVisible(); await expect(page.getByRole('region', { name: 'Who paid' }).or(page.getByLabel('Who paid')).first()).toContainText('Ann')

  await page.getByRole('radio', { name: 'Settle' }).click(); await expect(page.getByRole('list', { name: 'Suggested transfers' })).toContainText('Ben'); await expect(page.getByRole('list', { name: 'Suggested transfers' })).toContainText('₹221')
  await page.getByRole('list', { name: 'Suggested transfers' }).getByRole('button', { name: 'Record' }).click(); await expect(page.getByLabel('Settlement amount')).toHaveValue('221')
  await fill(page, 'Settlement amount', '100'); await fill(page, 'Reference', 'UPI-1'); await dialog(page).getByRole('button', { name: 'Record settlement' }).click()
  await expect(page.getByRole('list', { name: 'Settlement history' })).toContainText('UPI-1'); await expect(page.getByRole('list', { name: 'Suggested transfers' })).toContainText('₹121')
  await page.screenshot({ path: 'e2e/shots/budget-settle.png' })
  await page.getByRole('radio', { name: 'Overview' }).click(); await expect(page.getByText(/paid by people out of pocket/)).toBeVisible()
  expect(errors).toEqual([]); await ctx.close()
})
