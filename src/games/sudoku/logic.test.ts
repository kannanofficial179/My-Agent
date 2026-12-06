import { describe, it, expect } from 'vitest'
import { SPECS, generate, countSolutions, isValidSolution, conflicts, findHint, explainSolution, logicStep, mistakesVs, clueCount, LEVELS, units } from './logic'
import { seededRng } from '../shared/rng'

describe('Sudoku', () => {
  it('units: 3n units of n cells, each cell in exactly 3 units', () => {
    for (const n of [4, 6, 9] as const) {
      const u = units(SPECS[n]); expect(u).toHaveLength(3 * n)
      const hits = new Array(n * n).fill(0); for (const x of u) { expect(x).toHaveLength(n); x.forEach((i) => hits[i]++) }
      expect(hits.every((h) => h === 3)).toBe(true)
    }
  })
  for (const n of [4, 6, 9] as const) {
    it(`${n}x${n}: every level yields a valid, uniquely solvable puzzle consistent with its solution`, () => {
      for (const level of LEVELS) {
        const p = generate(n, level, seededRng(`t-${n}-${level}`))
        expect(isValidSolution(p.spec, p.solution)).toBe(true)
        expect(countSolutions(p.spec, p.puzzle, 2)).toBe(1)
        p.puzzle.forEach((v, i) => { if (v) expect(v).toBe(p.solution[i]) })
        expect(conflicts(p.spec, p.puzzle).size).toBe(0)
      }
    })
  }
  it('harder levels leave fewer clues (9x9)', () => {
    const c = LEVELS.map((l) => clueCount(generate(9, l, seededRng('clues')).puzzle))
    expect(c[0]).toBeGreaterThan(c[3])
  })
  it('is deterministic for a given seed (daily challenge)', () => {
    expect(generate(6, 'medium', seededRng('2026-12-06:sudoku')).puzzle).toEqual(generate(6, 'medium', seededRng('2026-12-06:sudoku')).puzzle)
    expect(generate(6, 'medium', seededRng('2026-12-06:sudoku')).puzzle).not.toEqual(generate(6, 'medium', seededRng('2026-12-07:sudoku')).puzzle)
  })
  it('detects conflicts and mistakes', () => {
    const p = generate(4, 'easy', seededRng('c'))
    const g = p.puzzle.slice(); const empty = g.findIndex((v) => !v)
    const wrong = [1, 2, 3, 4].find((v) => v !== p.solution[empty])!
    g[empty] = wrong
    expect(mistakesVs(g, p.solution)).toContain(empty)
    expect(isValidSolution(p.spec, g)).toBe(false)
  })
  it('hints always agree with the unique solution and eventually complete the grid', () => {
    for (const n of [4, 6, 9] as const) {
      const p = generate(n, 'medium', seededRng(`h${n}`))
      const g = p.puzzle.slice()
      for (let k = 0; k < 90; k++) {
        const h = findHint(p.spec, g, p.solution); if (!h) break
        expect(h.value).toBe(p.solution[h.idx]); expect(h.explanation.length).toBeGreaterThan(10)
        g[h.idx] = h.value
      }
      expect(g).toEqual(p.solution)
    }
  })
  it('hint flags a wrong entry first', () => {
    const p = generate(4, 'easy', seededRng('w')); const g = p.puzzle.slice(); const e = g.findIndex((v) => !v)
    g[e] = [1, 2, 3, 4].find((v) => v !== p.solution[e])!
    expect(findHint(p.spec, g, p.solution)).toMatchObject({ idx: e, technique: 'fix' })
  })
  it('logic steps are sound and the explanation reports techniques', () => {
    const p = generate(9, 'easy', seededRng('e')); const g = p.puzzle.slice()
    const st = logicStep(p.spec, g); expect(st && st.value === p.solution[st.idx]).toBe(true)
    const rep = explainSolution(p); expect(rep.naked + rep.hidden + rep.guessed).toBe(p.puzzle.filter((v) => !v).length)
    expect(rep.text.length).toBeGreaterThan(20)
  })
})
