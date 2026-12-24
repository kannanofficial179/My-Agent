/** Hobbay's browser in real Chromium: real frames, a site that refuses, tabs, Bobo's commands, the safety switches and what is kept. The websites are scripted. */
import { test, expect, type Page } from '@playwright/test'

const html = (title: string, body: string) => `<!doctype html><title>${title}</title><meta charset=utf-8><body style="font:18px sans-serif;padding:40px;background:#fffaf0"><h1>${title}</h1>${body}`
const PAGES: Record<string, { title: string; body: string }> = {
  'https://tea.test/': { title: 'All about tea', body: '<p>Green tea is picked early and dried quickly, which keeps the taste light.</p><a id=in href="/black">Black tea</a><div style="height:1600px"></div><h2 id="brew">Brewing</h2><p>Cool the water.</p><div style="height:1600px"></div><h2 id="orders">Orders</h2><p>Buy.</p><div style="height:900px"></div>' },
  'https://tea.test/contact': { title: 'Contact', body: '<p>Tea House, 12 Leaf Street</p>' },
  'https://tea.test/black': { title: 'Black tea', body: '<p>Fully oxidised leaves.</p>' }, 'https://cup.test/': { title: 'Cups', body: '<p>A cup.</p>' },
}
const calls: string[] = []; let slow = 0
async function start(page: Page, hash = '/browser', size = { width: 1280, height: 860 }) {
  calls.length = 0; slow = 0; await page.setViewportSize(size); await page.emulateMedia({ reducedMotion: 'reduce' }); await page.addInitScript(() => localStorage.setItem('gm-auth-skipped', '1')); const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)))
  await page.route('**/api/page?**', async (r) => {
    const q = new URL(r.request().url()).searchParams, url = q.get('url')!, p = PAGES[url]; calls.push(`${q.get('frame') ? 'check' : 'read'} ${url}`)
    if (q.get('frame')) return r.fulfill({ json: { state: 'ok', frame: url.includes('locked') ? 'denied' : 'allowed', url, title: p?.title } })
    if (slow) await new Promise((x) => setTimeout(x, slow))
    if (url.includes('locked')) return r.fulfill({ json: { state: 'blocked', reason: 'It needs a sign-in.' } }).catch(() => undefined)
    return r.fulfill({ json: { state: 'ok', url, title: p.title, text: '', blocks: url.endsWith('/contact') ? [{ text: 'Tea House, 12 Leaf Street, Erode' }, { text: 'E-Mail : sales@tea.test' }] : [{ h: 2, text: 'About', id: 'in' }, { h: 2, text: 'Brewing', id: 'brew' }, { h: 2, text: 'Orders', id: 'orders' }, ...Array.from({ length: 40 }, (_, i) => ({ text: `Paragraph ${i + 1}: green tea is picked early and dried quickly, which keeps the leaves green and the taste light.` })), ], links: [{ text: 'Black tea', url: 'https://tea.test/black' }, { text: 'Contact Us', url: 'https://tea.test/contact' }], contacts: [] } }).catch(() => undefined)
  })
  await page.route('**/api/search?**', (r) => { calls.push('search'); return r.fulfill({ json: { results: [{ title: 'All about tea', url: 'https://tea.test/', snippet: 'Everything on tea' }, { title: 'Cups', url: 'https://cup.test/', snippet: 'Cups' }] } }) })
  await page.context().route(/^https:\/\/[a-z]+\.test\//, (r) => { const u = r.request().url(), p = PAGES[u]; return r.fulfill(p ? { contentType: 'text/html', body: html(p.title, p.body) } : { status: 404, body: 'no' }) })
  await page.goto(`/#${hash}`); const you = page.getByLabel('Your name'); await you.waitFor({ timeout: 8000 }).catch(() => undefined)
  if (await you.isVisible()) { await you.fill('Tester'); await page.getByRole('button', { name: 'Start learning' }).click(); await page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor(); await page.goto(`/#${hash}`) }
  return errors
}
const address = (p: Page) => p.getByLabel('Address or search'), to = async (p: Page, t: string) => { await address(p).click(); await p.waitForTimeout(60); await address(p).fill(t); await address(p).press('Enter') }
const site = (p: Page) => p.frameLocator('[data-browser-frame-scroll] iframe')
async function say(p: Page, t: string) { const i = p.getByLabel('Message the assistant'); if (!await i.isVisible()) { await p.getByRole('button', { name: 'Bobo', exact: true }).click(); await p.getByRole('button', { name: 'Ask something else' }).click() } await expect(p.getByTestId('control-stop')).toHaveCount(0); await i.fill(t); await expect(async () => { if (await i.isVisible() && await i.inputValue({ timeout: 300 }).catch(() => '') === t) { await i.press('Enter', { timeout: 500 }); throw new Error('not taken yet') } }).toPass({ timeout: 10_000, intervals: [150] }) }
const reply = (p: Page, m: RegExp) => expect(p.getByRole('log', { name: 'Conversation' }).getByText(m).last()).toBeVisible({ timeout: 15_000 })
const closeChat = (p: Page) => p.getByRole('button', { name: 'Close assistant' }).click()

test.describe('without the service worker', () => {
  test.use({ serviceWorkers: 'block' })
  test('real pages, refusals, tabs, history and restoring', async ({ page }) => {
    test.setTimeout(90_000); const errors = await start(page); await expect(page.getByRole('heading', { name: 'Where to?' })).toBeVisible(); await page.screenshot({ path: 'e2e/shots/browser-start.png' })
    await to(page, 'tea.test'); await expect(site(page).getByText('Green tea is picked')).toBeVisible(); await page.screenshot({ path: 'e2e/shots/browser-page.png' })
    expect(await page.locator('iframe[data-testid=browser-frame]').getAttribute('sandbox')).not.toContain('top-navigation')
    // following a link inside: Hobbay admits it lost the address, and Back returns to the known page
    await site(page).getByRole('link', { name: 'Black tea' }).click(); await expect(site(page).getByText('Fully oxidised')).toBeVisible(); await expect(page.getByTestId('browser-moved')).toBeVisible(); await page.getByRole('button', { name: 'Back', exact: true }).click(); await expect(site(page).getByText('Green tea is picked')).toBeVisible()
    // a site that refuses is never framed
    await to(page, 'locked.test'); await expect(page.getByTestId('browser-blocked')).toBeVisible(); await expect(page.locator('iframe[data-testid=browser-frame]')).toHaveCount(0); await page.screenshot({ path: 'e2e/shots/browser-blocked.png' })
    const [out] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Open in system browser' }).click()]); expect(out.url()).toContain('locked.test'); await out.close()
    await page.getByRole('button', { name: 'Reading view' }).click(); await expect(page.getByText('It needs a sign-in.')).toBeVisible()
    await page.getByRole('button', { name: 'Back', exact: true }).click(); await expect(site(page).getByText('Green tea is picked')).toBeVisible(); await page.getByRole('button', { name: 'Forward' }).click(); await expect(address(page)).toHaveValue('locked.test')
    // words go to a real results page, shown here
    await page.context().route(/^https:\/\/www\.bing\.com\/search/, (r) => r.fulfill({ contentType: 'text/html', body: html('Bing', '<p>Real results</p>') })); await to(page, 'egg powder'); await expect(site(page).getByText('Real results')).toBeVisible(); await expect(page.getByTestId('browser-moved')).toHaveCount(0); await page.getByRole('button', { name: 'Back', exact: true }).click()
    // tabs, and no more frames than allowed
    await page.getByRole('button', { name: 'New tab' }).click(); await to(page, 'cup.test'); await expect(site(page).getByText('A cup.')).toBeVisible(); await expect(page.getByRole('tab')).toHaveCount(2); await page.getByRole('button', { name: 'New tab' }).click(); await to(page, 'tea.test'); await expect(site(page).getByText('Green tea is picked')).toBeVisible(); expect(await page.locator('iframe[data-testid=browser-frame]').count()).toBeLessThanOrEqual(2)
    await page.getByRole('button', { name: 'Bookmark this page' }).click(); await page.getByRole('tab', { name: 'Cups' }).click(); await page.getByRole('button', { name: 'Close Cups' }).click(); await expect(page.getByRole('tab')).toHaveCount(2)
    // leaving releases every frame; a reload brings the tabs back
    await page.goto('/#/tasks'); await expect(page.getByTestId('browser')).toHaveCount(0); await expect(page.locator('iframe[data-testid=browser-frame]')).toHaveCount(0); await page.goto('/#/browser'); await page.reload(); await expect(page.getByRole('tab')).toHaveCount(2)
    await page.getByRole('button', { name: 'Browser menu' }).click(); await page.getByRole('button', { name: 'Bookmarks' }).click(); await expect(page.getByRole('dialog').getByText('All about tea')).toBeVisible(); expect(errors).toEqual([])
  })
  test('Bobo searches, reads with permission, stops, and stays stopped', async ({ page }) => {
    test.setTimeout(120_000); const errors = await start(page)
    await say(page, 'search for tea'); await reply(page, /Results for/); await say(page, 'open the first result'); await reply(page, /is open/)
    await say(page, 'scroll down'); await expect(page.getByTestId('control-confirm')).toContainText('tea.test'); await expect(page.getByTestId('control-border')).toBeAttached(); await page.screenshot({ path: 'e2e/shots/browser-bobo.png' }); await page.getByTestId('control-confirm-yes').click(); await reply(page, /Moved to “About”/); await say(page, 'scroll down'); await reply(page, /Moved to “Brewing”/)
    const y = () => page.frames().find((f) => f.url().startsWith('https://tea.test/'))!.evaluate(() => scrollY); expect(await y()).toBeGreaterThan(1200); await expect(page.getByTestId('browser-moved')).toHaveCount(0); await say(page, 'scroll to the top'); await reply(page, /Back at the top/); await expect.poll(y).toBe(0)
    // plain words are about the page: Bobo finds the link, opens it and answers from it
    await say(page, 'where is the contact page'); await reply(page, /I opened “Contact Us”[\s\S]*sales@tea\.test/); await expect(site(page).getByText('12 Leaf Street')).toBeVisible(); await page.screenshot({ path: 'e2e/shots/browser-contact.png' }); await say(page, 'go back'); await reply(page, /“All about tea” is open/); await say(page, 'reading mode'); await reply(page, /open in the reading view/)
    await say(page, 'scroll down'); await reply(page, /Scrolled/); expect(await page.locator('[data-browser-scroll]').evaluate((e) => e.scrollTop)).toBeGreaterThan(100); await say(page, 'summarize this page'); await reply(page, /page’s own sentences/)
    // a slow page, cut off by the emergency stop
    slow = 8000; await say(page, 'open cup.test'); await reply(page, /“Cups” is open/); await say(page, 'explain this page'); await page.getByTestId('control-confirm-yes').click(); await expect.poll(() => calls.includes('read https://cup.test/')).toBe(true); const t = Date.now(); const panel = page.getByTestId('control-panel'); await expect(panel.getByRole('button', { name: /stop/i })).toHaveCount(1); await panel.getByTestId('control-stop').click(); await expect(page.getByTestId('control-stop')).toHaveCount(0); expect(Date.now() - t).toBeLessThan(2000); await expect(site(page).getByText('A cup.')).toBeVisible()
    // the emergency stop, from the menu, also keeps Bobo stopped
    await closeChat(page); await expect(page.getByRole('dialog', { name: 'Hobbay Assistant' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Bobo', exact: true }).click(); await page.getByTestId('emergency-stop').click(); await expect(page.getByTestId('browser-stopped')).toBeVisible()
    const n = calls.length; await say(page, 'open tea.test'); await reply(page, /Bobo is stopped in the browser/); expect(calls).toHaveLength(n); await closeChat(page); await page.reload(); await expect(page.getByTestId('browser-stopped')).toBeVisible(); await page.getByRole('button', { name: 'Resume Bobo' }).click(); await expect(page.getByTestId('browser-stopped')).toHaveCount(0); expect(errors).toEqual([])
  })
  test('goes through a whole site on screen, answers from it, and prepares a form', async ({ page }) => {
    test.setTimeout(120_000); const errors = await start(page, '/browser', { width: 390, height: 844 }), form = '<form method=post action=/send><p>Name *: <input name=name></p><p>Email: <input name=email></p><p>Password: <input type=password name=pw></p><input type=submit></form>'
    const FARM: Record<string, { title: string; text: string; links?: { text: string; url: string }[]; body?: string }> = {
      'https://farm.test/': { title: 'Sun Farm', text: 'Sun Farm grows vegetables for families in Erode and sells them fresh every morning.', links: [{ text: 'Our team', url: 'https://farm.test/team' }, { text: 'Enquiry', url: 'https://farm.test/enquiry' }, { text: 'Log out', url: 'https://farm.test/logout' }] },
      'https://farm.test/team': { title: 'Our team', text: 'The managing director is Asha Raman, who started the farm in 1998.' }, 'https://farm.test/enquiry': { title: 'Enquiry', text: 'Write to us and we will answer within one day of your message.', body: form },
    }, posted: string[] = [], opened: string[] = []
    await page.route(/api\/page\?.*farm\.test/, (r) => { const q = new URL(r.request().url()).searchParams, url = q.get('url')!, p = FARM[url]; return r.fulfill({ json: q.get('frame') ? { state: 'ok', frame: 'allowed', url, title: p?.title } : p ? { state: 'ok', url, title: p.title, text: '', blocks: [{ h: 1, text: p.title }, { text: p.text }], links: p.links ?? [], contacts: [], forms: p.body ? [{ method: 'post', action: 'https://farm.test/send', fields: [{ name: 'name', label: 'Name *', type: 'text', required: true }, { name: 'email', label: 'Email', type: 'text' }] }] : [] } : { state: 'failed', reason: 'no' } }) })
    await page.context().route(/^https:\/\/farm\.test\//, (r) => { const u = r.request().url(), p = FARM[u]; opened.push(u); if (r.request().method() === 'POST') posted.push(u); return r.fulfill(p ? { contentType: 'text/html', body: html(p.title, `<p>${p.text}</p>${p.body ?? ''}<div style="height:1800px"></div><p>The end</p>`) } : { status: 404, body: 'no' }) })
    await to(page, 'farm.test'); await expect(site(page).getByText('Sun Farm grows')).toBeVisible()
    await say(page, 'analyse the full website'); await page.getByTestId('control-confirm-yes').click(); await expect(page.getByTestId('control-border')).toBeAttached()
    // the pages really open and really move
    await page.getByRole('button', { name: 'Show checklist' }).click(); const pct = async () => Number(await page.getByRole('progressbar', { name: 'Progress' }).getAttribute('aria-valuenow'))
    await expect(site(page).getByText('Asha Raman')).toBeVisible({ timeout: 20_000 }); const early = await pct(); expect(early).toBeGreaterThan(5); expect(early).toBeLessThan(95); await expect(page.getByTestId('control-percent')).toContainText('of 100%'); await expect.poll(pct, { timeout: 15_000 }).toBeGreaterThan(early); const scroller = page.locator('[data-browser-frame-scroll]:not([hidden])'); await expect.poll(() => scroller.evaluate((e) => e.scrollTop), { timeout: 6000 }).toBeGreaterThan(80); await page.screenshot({ path: 'e2e/shots/browser-site-phone.png' })
    await reply(page, /went through 3 pages of farm\.test/); await page.screenshot({ path: 'e2e/shots/browser-site-done-phone.png' }); expect(opened.join(' ')).not.toContain('logout'); await expect(site(page).getByText('Sun Farm grows')).toBeAttached()
    await say(page, 'who is the managing director'); await reply(page, /Our team[\s\S]*Asha Raman/)
    await say(page, 'scroll down'); await reply(page, /Scrolled/); expect(await scroller.evaluate((e) => e.scrollTop)).toBeGreaterThan(80)
    await say(page, 'fill the enquiry form with name Asha Raman and email asha@farm.test'); await reply(page, /press Submit yourself/); await expect(site(page).getByText('Write to us')).toBeAttached(); await expect(page.getByRole('dialog', { name: 'Hobbay Assistant' })).toHaveCount(0)
    const f = page.getByTestId('browser-form'); await expect(f.getByLabel('Name *')).toHaveValue('Asha Raman'); await expect(f.getByLabel('Email')).toHaveValue('asha@farm.test'); await page.screenshot({ path: 'e2e/shots/browser-form-phone.png' }); expect(posted).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1); expect(errors).toEqual([])
  })
  test('settings: disable, clear everything, and no trace of Chrome control', async ({ page }) => {
    test.setTimeout(90_000); const errors = await start(page); await to(page, 'tea.test'); await expect(site(page).getByText('Green tea is picked')).toBeVisible(); await page.goto('/#/settings?s=browser'); const s = page.getByTestId('browser-settings'); await expect(s).toBeVisible(); await page.screenshot({ path: 'e2e/shots/browser-settings.png', fullPage: true })
    await s.getByRole('button', { name: 'Disable and disconnect' }).click(); await expect(s.getByText('Switched off. The browser still works for you.')).toBeVisible(); await s.getByRole('button', { name: 'Turn Bobo on again' }).click()
    await s.getByRole('button', { name: 'Clear all browser data' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Clear' }).click(); await expect(s.getByText('0 pages')).toBeVisible()
    for (const where of ['/settings', '/settings?s=control', '/settings?s=browser']) { await page.goto(`/#${where}`); await page.waitForTimeout(400); expect(await page.locator('body').innerText()).not.toMatch(/chromium|companion|pair(?:ing)? code|accessibility service/i) } expect(errors).toEqual([])
  })
  test('on a phone', async ({ page }) => {
    test.setTimeout(60_000); const errors = await start(page, '/', { width: 390, height: 844 }); await page.getByRole('link', { name: 'Browser' }).click(); await expect(page.getByRole('heading', { name: 'Where to?' })).toBeVisible(); await page.screenshot({ path: 'e2e/shots/browser-start-phone.png' }); await to(page, 'tea.test'); await expect(site(page).getByText('Green tea is picked')).toBeVisible()
    const box = (await page.getByTestId('browser').boundingBox())!, nav = (await page.getByRole('navigation', { name: 'Quick navigation' }).locator('> div').boundingBox())!; expect(box.y + box.height).toBeLessThanOrEqual(nav.y + 2); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1); await page.screenshot({ path: 'e2e/shots/browser-page-phone.png' })
    await page.getByRole('button', { name: /^Tabs, 1/ }).click(); await page.getByRole('dialog').getByRole('button', { name: 'New tab' }).click(); await page.getByRole('button', { name: /^Tabs, 2/ }).click(); await expect(page.getByRole('dialog').getByText('All about tea')).toBeVisible(); await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click(); await page.getByRole('button', { name: 'Browser menu' }).click(); await page.screenshot({ path: 'e2e/shots/browser-menu-phone.png' });
    // a cut-off site can be shrunk to the screen, and back
    await page.getByRole('button', { name: 'Home', exact: true }).last().click(); await to(page, 'tea.test'); await expect(site(page).getByText('Green tea is picked')).toBeVisible(); const w = () => site(page).locator('body').evaluate(() => innerWidth); const before = await w(); await page.getByRole('button', { name: 'Browser menu' }).click(); await page.getByRole('button', { name: /^Fit to screen/ }).click(); await expect.poll(w).toBe(980); expect((await page.locator('[data-browser-frame-scroll] iframe').boundingBox())!.width).toBeLessThanOrEqual(before + 2)
    await page.getByRole('button', { name: 'Browser menu' }).click(); await page.getByRole('button', { name: 'Show at full size' }).click(); await expect.poll(w).toBe(before); expect(errors).toEqual([])
  })
})
test('installed app: opens offline after a visit and says why a site will not load', async ({ page, context }) => {
  test.setTimeout(60_000); await start(page); await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(2500); await page.reload(); await expect(page.getByTestId('browser')).toBeVisible(); await context.setOffline(true); await page.reload(); await expect(page.getByTestId('browser')).toBeVisible({ timeout: 15_000 }); await to(page, 'tea.test'); await expect(page.getByText('You appear to be offline.')).toBeVisible(); await context.setOffline(false)
})
