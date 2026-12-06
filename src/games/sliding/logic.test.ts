import { describe, it, expect } from 'vitest'
import { solvedTiles, isSolvable, isSolved, shuffled, slide, legalTiles, hint, inversions } from './logic'
import { mulberry32 } from '../shared/rng'

describe('Sliding puzzle', () => {
  it('solvability test: known solvable / unsolvable positions', () => {
    for (const n of [3, 4, 5]) expect(isSolvable(n, solvedTiles(n))).toBe(true)
    const swapped = solvedTiles(4); [swapped[13], swapped[14]] = [swapped[14], swapped[13]]   // classic 14-15 swap
    expect(isSolvable(4, swapped)).toBe(false)
    const swapped3 = solvedTiles(3); [swapped3[0], swapped3[1]] = [swapped3[1], swapped3[0]]
    expect(isSolvable(3, swapped3)).toBe(false); expect(inversions(swapped3)).toBe(1)
  })
  it('every generated shuffle is solvable, not already solved, and a permutation', () => {
    for (const n of [3, 4, 5]) for (let seed = 1; seed <= 25; seed++) {
      const t = shuffled(n, 40 + seed, mulberry32(seed))
      expect(isSolvable(n, t)).toBe(true); expect(isSolved(t)).toBe(false)
      expect([...t].sort((a, b) => a - b)).toEqual(solvedTiles(n).sort((a, b) => a - b))
    }
  })
  it('only tiles adjacent to the gap can move, and moving preserves solvability', () => {
    const t = solvedTiles(3)
    expect(slide(3, t, 0)).toBeNull(); expect(legalTiles(3, t).sort()).toEqual([5, 7])
    const m = slide(3, t, 7)!; expect(m[8]).toBe(8); expect(m[7]).toBe(0); expect(isSolvable(3, m)).toBe(true)
  })
  it('exact hints solve 3x3 puzzles optimally-ish (follow them to the end)', () => {
    for (let seed = 1; seed <= 6; seed++) {
      let t = shuffled(3, 60, mulberry32(seed * 11)), steps = 0
      while (!isSolved(t) && steps < 40) { const h = hint(3, t)!; expect(h.exact).toBe(true); t = slide(3, t, h.index)!; steps++ }
      expect(isSolved(t)).toBe(true); expect(steps).toBeLessThanOrEqual(31)   // 8-puzzle God's number
    }
  })
  it('greedy fallback on large boards always returns a legal tile', () => {
    const t = shuffled(5, 200, mulberry32(2)); const h = hint(5, t, 2000)!
    expect(legalTiles(5, t)).toContain(h.index)
  })
})
