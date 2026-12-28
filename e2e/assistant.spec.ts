import { test, expect, chromium, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = `http://localhost:${process.env.E2E_PORT ?? 4173}`
async function newProfile(page: Page) {
  await page.goto(BASE)
  await page.getByLabel('Your name').fill('Tester')
  await page.getByRole('button', { name: 'Start learning' }).click()
  await expect(page.getByTestId('greeting')).toBeVisible()
}
const go = (page: Page, route: string) => page.goto(`${BASE}/#${route}`)
const quick = (page: Page, name: string) => page.getByRole('group', { name: 'Quick actions' }).getByRole('button', { name, exact: true })

test.describe('personal assistant home', () => {
  test.beforeEach(async ({ page }) => { page.on('pageerror', (e) => { throw e }) })

  test('home has the required hierarchy: Personal Assistant → Games & Brain Training → Daily Overview, and the six-item navigation', async ({ page }) => {
    await newProfile(page)
    const y = async (id: string) => (await page.getByTestId(id).boundingBox())!.y
    const [pa, games, overview] = [await y('pa-section'), await y('games-section'), await y('overview-section')]
    expect(pa).toBeLessThan(games); expect(games).toBeLessThan(overview)
    expect(await y('greeting')).toBeLessThanOrEqual(pa + 200)                                  // the greeting opens the page
    for (const id of ['today-tasks', 'quick-notes', 'reminders', 'alarms', 'calendar', 'deadlines', 'productivity']) await expect(page.getByTestId(id)).toBeVisible()
    for (const id of ['upcoming', 'focus-section', 'productivity-charts', 'recent-activity']) await expect(page.getByTestId(id)).toBeVisible()
    await expect(page.getByRole('group', { name: 'Quick actions' }).getByRole('button')).toHaveCount(7)
    const nav = page.getByRole('navigation', { name: 'Main' })
    for (const n of ['Home', 'Games', 'Music', 'Tasks', 'Progress']) await expect(nav.getByRole('link', { name: n, exact: true })).toBeVisible()
    await expect(nav.getByRole('link')).toHaveCount(5 + 7 + 8)        // five primary items, the Chess group, and Nutrition, Driving Mode, Cloud, Browser, Automations, Notes, Share and Settings
    await expect(page.getByRole('link', { name: 'Settings', exact: true }).first()).toBeVisible()
    await expect(page.getByTestId('greeting').getByRole('heading', { level: 1 })).toContainText(/(Good (morning|afternoon|evening)|Hello, night owl), Tester/)
    await expect(page.getByLabel('Current time')).toBeVisible()
  })

  test('tasks, notes, reminders, alarms and events are created from Home and persist after a reload', async ({ page }) => {
    await newProfile(page)
    await page.getByLabel('Add a task for today').fill('Pay rent'); await page.keyboard.press('Enter')
    await expect(page.getByTestId('today-tasks').getByText('Pay rent')).toBeVisible()
    await page.getByLabel('Quick note').fill('Shopping list\nMilk, eggs, tea'); await page.getByRole('button', { name: 'Save note' }).click()
    await expect(page.getByTestId('quick-notes').getByRole('link', { name: /Shopping list/ })).toBeVisible()

    await quick(page, 'Reminder').click(); await page.getByLabel('Reminder title').fill('Call the bank'); await page.getByRole('button', { name: 'Add reminder' }).click()
    await expect(page.getByTestId('reminders').getByText('Call the bank')).toBeVisible()
    await quick(page, 'Alarm').click(); await page.getByLabel('Alarm time').fill('23:45'); await page.getByLabel('Alarm label').fill('Bedtime'); await page.getByRole('button', { name: 'Add alarm' }).click()
    await expect(page.getByTestId('alarms').getByText('Bedtime · Once')).toBeVisible(); await expect(page.getByTestId('alarms').getByText(/rings in/)).toBeVisible()
    await quick(page, 'Event').click(); await page.getByLabel('Event title').fill('Dentist'); await page.getByRole('button', { name: 'Add event', exact: true }).click()
    await expect(page.getByTestId('calendar').getByText('Dentist')).toBeVisible()
    await quick(page, 'Task').click(); await page.getByLabel('Task title').fill('Submit tax form'); await page.getByRole('checkbox', { name: /Important deadline/ }).check(); await page.getByRole('button', { name: 'Add task' }).click()
    await expect(page.getByTestId('deadlines').getByText('Submit tax form')).toBeVisible()

    await page.getByRole('checkbox', { name: /Complete: Pay rent/ }).click()                   // complete a task → productivity updates
    await expect(page.getByTestId('productivity').getByText('Done today').locator('xpath=following-sibling::div[1]')).toHaveText('1')
    await page.waitForTimeout(500); await page.reload()
    for (const [id, text] of [['today-tasks', 'Pay rent'], ['quick-notes', 'Shopping list'], ['reminders', 'Call the bank'], ['alarms', 'Bedtime · Once'], ['calendar', 'Dentist'], ['deadlines', 'Submit tax form']] as const) await expect(page.getByTestId(id).getByText(text)).toBeVisible()
    await expect(page.getByRole('checkbox', { name: /Mark not done: Pay rent/ })).toBeVisible()  // completion persisted
  })

  test('Notes page: open, edit with autosave, search, pin and delete', async ({ page }) => {
    await newProfile(page)
    await page.getByLabel('Quick note').fill('Meeting notes\nAgenda: budget'); await page.getByRole('button', { name: 'Save note' }).click()
    await go(page, '/notes'); await page.getByRole('list', { name: 'Notes' }).getByText('Meeting notes').click()
    await page.getByLabel('Note body').fill('Agenda: budget, hiring'); await expect(page.getByText('Saved')).toBeVisible()
    await page.waitForTimeout(700); await page.reload()
    await page.getByRole('list', { name: 'Notes' }).getByText('Meeting notes').click()
    await expect(page.getByLabel('Note body')).toHaveValue('Agenda: budget, hiring')
    await page.getByLabel('Search notes').fill('zzz'); await expect(page.getByText('No matching notes')).toBeVisible(); await page.getByLabel('Search notes').fill('budget')
    await page.getByRole('list', { name: 'Notes' }).getByText('Meeting notes').click()
    await page.getByRole('button', { name: 'Pin' }).click(); await expect(page.getByRole('button', { name: 'Unpin' })).toBeVisible()
    await page.getByRole('button', { name: 'Delete' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText('Select a note').or(page.getByText('No notes yet')).first()).toBeVisible()
  })

  test('Tasks page: add with due date and priority, filter, edit, complete and delete', async ({ page }) => {
    await newProfile(page); await go(page, '/tasks')
    await page.getByRole('button', { name: 'New task' }).click(); await page.getByLabel('Task title').fill('Write report'); await page.getByLabel('Priority').selectOption('high'); await page.getByRole('button', { name: 'Add task' }).click()
    await expect(page.getByTestId('task-row')).toHaveCount(1); await expect(page.getByText('high', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: /Edit Write report/ }).click(); await page.getByLabel('Task title').fill('Write annual report'); await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Write annual report')).toBeVisible()
    await page.getByRole('checkbox', { name: /Complete: Write annual report/ }).click()
    await expect(page.getByTestId('task-row')).toHaveCount(0)                                   // moved out of "All open"
    await page.getByRole('radio', { name: /Completed/ }).click(); await expect(page.getByTestId('task-row')).toHaveCount(1)
    await page.getByRole('button', { name: /Delete Write annual report/ }).click(); await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click(); await expect(page.getByTestId('task-row')).toHaveCount(0)
  })

  test('Calendar page shows events, tasks and reminders for the selected day', async ({ page }) => {
    await newProfile(page); await go(page, '/calendar')
    await page.getByRole('button', { name: 'New event' }).click(); await page.getByLabel('Event title').fill('Team lunch'); await page.getByLabel('Event start').fill('12:30'); await page.getByRole('button', { name: 'Add event', exact: true }).click()
    await expect(page.getByTestId('day-agenda').getByText('Team lunch')).toBeVisible(); await expect(page.getByTestId('day-agenda').getByText('12:30 PM')).toBeVisible()
    await page.getByRole('button', { name: 'Delete Team lunch' }).click(); await expect(page.getByTestId('day-agenda').getByText('Team lunch')).toHaveCount(0)
  })

  test('games section: selector switches the selected game, saved state is previewed, Continue opens it, and back returns Home', async ({ page }) => {
    await newProfile(page)
    const section = page.getByTestId('games-section')
    await expect(section.getByRole('tab', { name: 'Chess' })).toHaveAttribute('aria-selected', 'true')            // default game is Chess
    await expect(page.getByTestId('selected-game').getByRole('heading', { name: 'Chess' })).toBeVisible()
    await section.getByRole('tab', { name: 'Sudoku' }).click()
    await expect(page.getByTestId('selected-game').getByRole('heading', { name: 'Sudoku' })).toBeVisible()
    await page.getByTestId('play-selected').click(); await expect(page).toHaveURL(/g\/sudoku/)
    await page.getByRole('radio', { name: '4×4' }).click()
    await page.locator('[role=gridcell][aria-label$="empty"]').first().click(); await page.keyboard.press('1')
    await page.waitForTimeout(600)
    await page.getByRole('link', { name: 'Back to Home' }).click(); await expect(page).toHaveURL(/#\/$/)
    await expect(page.getByTestId('selected-game').getByRole('heading', { name: 'Sudoku' })).toBeVisible()      // selection remembered
    await expect(page.getByTestId('selected-game').getByText('Unfinished session')).toBeVisible()               // saved state loaded
    await expect(page.getByTestId('selected-game').getByText(/4×4 · \w+ · \d+\/16 filled/)).toBeVisible()      // preview of the saved grid
    await expect(page.getByTestId('play-selected')).toContainText('Continue Sudoku')
    await page.getByRole('button', { name: 'Select Minesweeper' }).click()
    await expect(page.getByTestId('selected-game').getByRole('heading', { name: 'Minesweeper' })).toBeVisible()
    await page.reload(); await expect(page.getByTestId('selected-game').getByRole('heading', { name: 'Minesweeper' })).toBeVisible()   // persisted
    await section.getByRole('link', { name: /Explore all games/ }).click(); await expect(page).toHaveURL(/#\/hub/)
  })
})

test.describe('alarms, reminders and focus ring on schedule (fake clock)', () => {
  test.beforeEach(async ({ page }) => { page.on('pageerror', (e) => { throw e }); await page.clock.install({ time: new Date(2026, 11, 7, 6, 59, 30) }) })

  test('an alarm rings at its time, can be snoozed, rings again, then stops and switches itself off', async ({ page }) => {
    await newProfile(page)
    await quick(page, 'Alarm').click(); await page.getByLabel('Alarm time').fill('07:00'); await page.getByLabel('Alarm label').fill('Wake up'); await page.getByRole('button', { name: 'Add alarm' }).click()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await page.clock.fastForward('00:40')
    const ring = page.getByRole('alertdialog', { name: 'Wake up' }); await expect(ring).toBeVisible()
    await ring.getByRole('button', { name: 'Snooze 5 min' }).click(); await page.clock.fastForward(800); await expect(ring).toHaveCount(0)
    await page.clock.fastForward('04:00'); await expect(ring).toHaveCount(0)                     // still snoozing
    await page.clock.fastForward('01:30'); await expect(ring).toBeVisible()                      // rings again after 5 minutes
    await ring.getByRole('button', { name: 'Stop' }).click(); await page.clock.fastForward(800); await expect(ring).toHaveCount(0)
    await expect(page.getByRole('switch', { name: 'Alarm 07:00 off' })).toBeVisible()            // one-time alarm turned itself off
    await page.clock.fastForward('10:00'); await expect(page.getByRole('alertdialog')).toHaveCount(0)
    // the ring was also pushed to the notification panel; tapping it opens the alarms on Home
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.getByRole('button', { name: 'Notifications' }).click()
    await page.getByRole('button', { name: /Wake up/ }).first().click()
    await expect(page).toHaveURL(/#\/$/)
    await expect(page.getByTestId('alarms')).toBeInViewport()
  })

  test('a reminder becomes due and rings; Done completes it', async ({ page }) => {
    await newProfile(page)
    await quick(page, 'Reminder').click(); await page.getByLabel('Reminder title').fill('Call the bank'); await page.getByRole('button', { name: 'Add reminder' }).click()
    await expect(page.getByTestId('reminders').getByText('Call the bank')).toBeVisible()
    await page.clock.fastForward('01:05:00')
    const ring = page.getByRole('alertdialog', { name: 'Call the bank' }); await expect(ring).toBeVisible()
    await ring.getByRole('button', { name: 'Done' }).click(); await page.clock.fastForward(800); await expect(ring).toHaveCount(0)
    await expect(page.getByTestId('reminders').getByText('Call the bank')).toHaveCount(0)
  })

  test('a focus session counts down, completes with a chime-card and is logged in today’s total', async ({ page }) => {
    await newProfile(page)
    await quick(page, 'Focus').click(); await page.getByRole('dialog').getByLabel('Focus label').fill('Deep work')
    await page.getByRole('dialog').getByRole('button', { name: /Start 25-minute focus/ }).click()
    await expect(page.getByRole('link', { name: 'Focus session running' })).toBeVisible()
    await page.clock.fastForward('10:00')
    await expect(page.getByTestId('focus-section').getByRole('timer')).toHaveText(/1[45]:\d\d/)
    await page.getByTestId('focus-section').getByRole('button', { name: 'Pause' }).click()
    await page.clock.fastForward('30:00'); await expect(page.getByRole('alertdialog')).toHaveCount(0)        // paused time does not count
    await page.getByTestId('focus-section').getByRole('button', { name: 'Resume' }).click()
    await page.clock.fastForward('15:05')
    await expect(page.getByRole('alertdialog', { name: 'Focus session complete' })).toBeVisible()
    await page.getByRole('button', { name: 'Nice work' }).click()
    await expect(page.getByTestId('focus-section').getByText(/Today: 25 min in 1 session/)).toBeVisible()
  })
})

test('the assistant works offline and its data survives restarting the browser', async () => {
  test.setTimeout(240_000)
  const dir = mkdtempSync(join(tmpdir(), 'gm-pa-'))
  let ctx = await chromium.launchPersistentContext(dir, { headless: true }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1'))
  let page = await ctx.newPage()
  await newProfile(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(() => page.evaluate(async () => { for (const k of await caches.keys()) { const c = await caches.open(k); if ((await c.keys()).some((r) => r.url.includes('/assets/Home-'))) return true } return false }), { timeout: 60_000 }).toBe(true)
  await page.reload(); await ctx.close()

  ctx = await chromium.launchPersistentContext(dir, { headless: true }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1')); await ctx.setOffline(true)
  page = await ctx.newPage(); await page.goto(BASE)
  await expect(page.getByTestId('greeting')).toBeVisible({ timeout: 30_000 })
  await page.getByLabel('Add a task for today').fill('Offline task'); await page.keyboard.press('Enter')
  await page.getByLabel('Quick note').fill('Offline note\nwritten without internet'); await page.getByRole('button', { name: 'Save note' }).click()
  await expect(page.getByTestId('today-tasks').getByText('Offline task')).toBeVisible()
  await page.waitForTimeout(600); await ctx.close()

  ctx = await chromium.launchPersistentContext(dir, { headless: true }); await ctx.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1')); await ctx.setOffline(true)
  page = await ctx.newPage(); await page.goto(BASE)
  await expect(page.getByTestId('today-tasks').getByText('Offline task')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('quick-notes').getByText('Offline note')).toBeVisible()
  expect(await page.evaluate(() => navigator.onLine)).toBe(false)
  await ctx.close()
})
