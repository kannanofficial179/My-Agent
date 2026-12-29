import { expect, it } from 'vitest'
import { around, fillOf, hold, settle } from './zoom'
const R = 16 / 9
it('knows how much zoom fills a long phone, and that a 16:9 screen needs none', () => { expect(fillOf(844, 390, R)).toBeCloseTo(844 / (390 * R)); expect(fillOf(1920, 1080, R)).toBeCloseTo(1); expect(fillOf(390, 844, 9 / 16)).toBeCloseTo(844 / (390 * 16 / 9)); expect(fillOf(0, 0, R)).toBe(1) })
it('never leaves the range or pulls the edge of the picture into the screen', () => {
  expect(hold({ k: 0.4, x: 90, y: 90 }, 1600, 900, R)).toEqual({ k: 1, x: 0, y: 0 }); expect(hold({ k: 9, x: 0, y: 0 }, 1600, 900, R).k).toBe(5)
  expect(hold({ k: 2, x: 9999, y: -9999 }, 1600, 900, R)).toEqual({ k: 2, x: 800, y: -450 })
})
it('keeps the spot under the fingers under them', () => { const v = around({ k: 1, x: 0, y: 0 }, 2, { x: 100, y: 50 }); expect(v).toEqual({ k: 2, x: -100, y: -50 }); expect((100 - v.x) / v.k).toBe(100) })
it('settles on the whole picture or a filled screen when let go near them', () => { expect(settle(1.04, 1.22)).toBe(1); expect(settle(1.18, 1.22)).toBe(1.22); expect(settle(1.8, 1.22)).toBe(1.8); expect(settle(1.1, 1)).toBe(1.1) })
