import { describe, expect, it } from 'vitest'
import { barFraction, focusX } from './focus'

const W = 160, H = 90
/** A dark picture with skin-coloured, textured blocks at the given columns. */
function picture(...people: [number, number][]) {
  const d = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4; const skin = people.some(([a, b]) => x >= a && x < b && y > 10 && y < 60); const t = (x + y) % 2 ? 18 : 0
    d.set(skin ? [200 - t, 140 - t, 110 - t, 255] : [20, 25, 60, 255], i)
  }
  return d
}
describe('square crop keeps the people', () => {
  it('moves left for people on the left, right for people on the right', () => {
    expect(focusX(picture([10, 40], [50, 75]), W, H)).toBeLessThan(0.2)
    expect(focusX(picture([115, 150]), W, H)).toBeGreaterThan(0.8)
  })
  it('stays centred when there is nobody to find, or the picture is already square', () => {
    expect(focusX(picture(), W, H)).toBe(0.5)
    expect(focusX(new Uint8ClampedArray(H * H * 4), H, H)).toBe(0.5)
  })
})

describe('cinema bars', () => {
  const frame = (bar: number) => { const d = new Uint8ClampedArray(160 * 90 * 4); for (let y = bar; y < 90 - bar; y++) for (let x = 0; x < 160; x++) d.set([120, 90, 70, 255], (y * 160 + x) * 4); return d }
  it('measures the bars, none on a full picture, unknown on a black frame', () => {
    expect(barFraction(frame(11), 160, 90)).toBeCloseTo(11 / 90); expect(barFraction(frame(0), 160, 90)).toBe(0); expect(barFraction(frame(45), 160, 90)).toBeNull()
  })
})
