import { describe, it, expect } from 'vitest'
import { clueOf, lineSolve, generate, solveByLogic, cluesFor, isComplete, nextHint, wrongCells, UNKNOWN, FILLED } from './logic'
import { mulberry32 } from '../shared/rng'

describe('Nonogram', () => {
  it('computes clues', () => {
    expect(clueOf([1, 1, 0, 1, 0])).toEqual([2, 1]); expect(clueOf([0, 0, 0])).toEqual([0]); expect(clueOf([1, 1, 1])).toEqual([3])
  })
  it('line solver: overlap, full lines, empty lines and contradictions', () => {
    expect(lineSolve([-1, -1, -1, -1, -1], [3])).toEqual([UNKNOWN, UNKNOWN, FILLED, UNKNOWN, UNKNOWN])
    expect(lineSolve([-1, -1, -1, -1, -1], [5])).toEqual([1, 1, 1, 1, 1])
    expect(lineSolve([-1, -1, -1, -1, -1], [2, 2])).toEqual([1, 1, 0, 1, 1])           // only one arrangement
    expect(lineSolve([-1, -1, -1, -1, -1, -1], [2, 2])).toEqual([-1, 1, -1, -1, 1, -1]) // overlap only
    expect(lineSolve([-1, -1, -1], [0])).toEqual([0, 0, 0])
    expect(lineSolve([0, 0, 0], [2])).toBeNull()
    expect(lineSolve([1, -1, -1, -1, -1], [1, 1])).toEqual([1, 0, -1, -1, -1])
  })
  for (const n of [5, 8, 10, 15]) {
    it(`${n}×${n}: generated puzzles are solved completely, uniquely and consistently by pure logic`, () => {
      for (let seed = 1; seed <= 4; seed++) {
        const p = generate(n, mulberry32(seed * 13 + n))
        const res = solveByLogic(n, p.rows, p.cols)
        expect(res.solved).toBe(true); expect(res.grid).toEqual(p.solution)
        const c = cluesFor(p.solution, n); expect(c.rows).toEqual(p.rows); expect(c.cols).toEqual(p.cols)
        expect(isComplete(n, p.solution.map((v) => (v === FILLED ? 1 : 2)), p.rows, p.cols)).toBe(true)
      }
    }, 60000)
  }
  it('hints follow the logical order and detect wrong marks', () => {
    const p = generate(5, mulberry32(4)); const marks = new Array(25).fill(0)
    for (let k = 0; k < 40; k++) { const h = nextHint(p, marks); if (!h) break; marks[h.index] = h.value }
    expect(isComplete(5, marks, p.rows, p.cols)).toBe(true); expect(wrongCells(marks, p.solution)).toEqual([])
    marks[0] = p.solution[0] === FILLED ? 2 : 1; expect(wrongCells(marks, p.solution)).toEqual([0])
  })
  it('an incomplete or wrong picture is not complete', () => {
    const p = generate(5, mulberry32(8)); const marks = p.solution.map((v) => (v === FILLED ? 1 : 0)); marks[marks.indexOf(1)] = 0
    expect(isComplete(5, marks, p.rows, p.cols)).toBe(false)
  })
})
