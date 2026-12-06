import { describe, it, expect } from 'vitest'
import { press, scramble, solve, isSolved } from './logic'
import { mulberry32 } from '../shared/rng'

describe('Lights Out', () => {
  it('a press toggles the cell and its orthogonal neighbours only (edges handled)', () => {
    const off = new Array(9).fill(false)
    expect(press(3, off, 4).map(Number)).toEqual([0, 1, 0, 1, 1, 1, 0, 1, 0])
    expect(press(3, off, 0).map(Number)).toEqual([1, 1, 0, 1, 0, 0, 0, 0, 0])
    expect(press(3, press(3, off, 4), 4)).toEqual(off)    // pressing twice undoes it
  })
  it('scrambled boards are never solved and always solvable with the minimal solution', () => {
    for (const n of [3, 4, 5, 6]) for (let seed = 1; seed <= 20; seed++) {
      const cells = scramble(n, 4 + seed % 8, mulberry32(seed + n))
      expect(isSolved(cells)).toBe(false)
      const sol = solve(n, cells)!; expect(sol).not.toBeNull()
      let b = cells; for (const i of sol) b = press(n, b, i)
      expect(isSolved(b)).toBe(true)
      expect(sol.length).toBeLessThanOrEqual(4 + seed % 8)       // never longer than the scramble that made it
    }
  })
  it('detects genuinely unsolvable 5x5 positions', () => {
    // On 5x5 a single lit corner cell is not solvable (the null-space constraint fails).
    const one = new Array(25).fill(false); one[0] = true
    expect(solve(5, one)).toBeNull()
    expect(solve(3, new Array(9).fill(false))).toEqual([])
  })
})
