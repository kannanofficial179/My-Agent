import { test, expect } from '@playwright/test'

const ROUTES = ['', 'music', 'workflows', 'hub', 'notes', 'tasks', 'calendar', 'progress', 'g/sudoku', 'g/nonogram', 'g/hanoi', 'g/minesweeper', 'g/2048', 'g/lights-out', 'g/sliding', 'g/memory-match', 'g/sequence', 'g/river', 'g/spatial', 'play', 'versus', 'puzzles', 'openings', 'learn', 'coach', 'games', 'brain', 'leaderboard', 'achievements', 'profile', 'settings']
const SIZES = [{ w: 390, h: 844 }, { w: 768, h: 1024 }, { w: 1280, h: 800 }]

for (const s of SIZES) {
  test(`no horizontal overflow on any screen at ${s.w}px`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: s.w, height: s.h })
    await page.goto('/')
    await page.getByLabel('Your name').fill('Tester')
    await page.getByRole('button', { name: 'Start learning' }).click()
    await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible()
    for (const r of ROUTES) {
      await page.goto(`/#/${r}`)
      await page.waitForTimeout(500)
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(over, `route /${r} overflows by ${over}px`).toBeLessThanOrEqual(1)
    }
  })
}
