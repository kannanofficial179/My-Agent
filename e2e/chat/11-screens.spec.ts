import { box, expect, full, say, shot, test } from './kit'
for (const [w, h] of [[1440, 900], [1366, 768], [768, 1024], [390, 844]] as const) test.describe(`${w}×${h}`, () => {
  test.use({ viewport: { width: w, height: h }, hasTouch: w < 800, contextOptions: { reducedMotion: w === 1366 ? 'reduce' : 'no-preference' } })
  test('everything fits and can be reached', async ({ ready: p }) => {
    await full(p); await shot(p, `11-empty-${w}`); await say(p, 'Compare these two documents', 'Project_Report_A.pdf', 'Project_Report_B.pdf'); await say(p, 'Create a professional report containing the findings from our analysis.'); await p.waitForTimeout(400); await shot(p, `11-chat-${w}`)
    expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    const off = await p.getByTestId('workspace').evaluate((el) => [...el.querySelectorAll('button, textarea, a, input:not([type=file])')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && !b.closest('[inert]') && getComputedStyle(b).visibility !== 'hidden' && !b.closest('[aria-label=Table]') && (r.left < -1 || r.right > innerWidth + 1) }).map((b) => b.getAttribute('aria-label') ?? b.textContent)); expect(off).toEqual([])
    const nameless = await p.getByTestId('workspace').evaluate((el) => [...el.querySelectorAll('button, textarea, input:not([type=file]), select')].filter((b) => !(b.getAttribute('aria-label') || b.textContent?.trim() || b.closest('label')?.textContent?.trim())).map((b) => b.outerHTML.slice(0, 120))); expect(nameless).toEqual([])
    const b = (await box(p).boundingBox())!; expect(b.y + b.height).toBeLessThanOrEqual(h); expect(b.width).toBeGreaterThan(w < 500 ? 180 : 400)
    if (w < 800) { await expect(p.getByLabel('Search chats')).toBeHidden(); await p.getByLabel('Open chat list').click(); await expect(p.getByLabel('Search chats')).toBeInViewport(); await p.waitForTimeout(350); await shot(p, `11-list-${w}`); await p.getByRole('button', { name: 'New chat' }).click(); await expect(p.getByLabel('Search chats')).not.toBeInViewport(); await p.getByLabel('Open chat list').click(); await p.keyboard.press('Escape'); await expect(p.getByTestId('workspace')).toBeVisible(); await expect(p.getByLabel('Search chats')).not.toBeInViewport() }
    await p.getByLabel('Context window').first().click(); await p.waitForTimeout(350); await shot(p, `11-context-${w}`); await expect(p.getByLabel('Close context window')).toBeInViewport(); await p.getByLabel('Close context window').click()
  })
})
test.describe('less motion', () => { test.use({ contextOptions: { reducedMotion: 'reduce' } }); test('the chat works without moving parts', async ({ ready: p }) => { await full(p); expect(await say(p, 'What is 8 times 8?')).toContain('64') }) })
