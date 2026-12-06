import { describe, it, expect } from 'vitest'
import { generate, generateSession, termAt, same, type Level } from './logic'
import { mulberry32, seededRng } from '../shared/rng'

describe('Sequence Challenge', () => {
  it('every question: exactly one blank, a unique correct option, and the answer follows the rule', () => {
    for (const level of ['easy', 'medium', 'hard'] as Level[]) for (let seed = 1; seed <= 120; seed++) {
      const q = generate(level, mulberry32(seed))
      expect(q.items.filter((i) => i.k === 'blank')).toHaveLength(1)
      expect(q.items[q.blank].k).toBe('blank')
      const truth = termAt(q.rule, q.blank)
      expect(same(q.options[q.answer], truth)).toBe(true)
      expect(q.options.filter((o) => same(o, truth))).toHaveLength(1)
      expect(new Set(q.options.map((o) => JSON.stringify(o))).size).toBe(4)
      q.items.forEach((it, i) => { if (i !== q.blank) expect(same(it, termAt(q.rule, i))).toBe(true) })
      expect(q.explanation.length).toBeGreaterThan(15)
    }
  })
  it('numeric answers are consistent with the stated rule (spot checks)', () => {
    expect(termAt({ t: 'arithmetic', a: 3, d: 4 }, 3)).toEqual({ k: 'num', v: 15 })
    expect(termAt({ t: 'geometric', a: 2, r: 3 }, 3)).toEqual({ k: 'num', v: 54 })
    expect([0, 1, 2, 3, 4, 5].map((i) => (termAt({ t: 'fibonacci', a: 1, b: 2 }, i) as { v: number }).v)).toEqual([1, 2, 3, 5, 8, 13])
    expect([0, 1, 2, 3].map((i) => (termAt({ t: 'second-diff', a: 1, d: 1, dd: 2 }, i) as { v: number }).v)).toEqual([1, 2, 5, 10])   // diffs 1,3,5
    expect([0, 1, 2, 3].map((i) => (termAt({ t: 'alternating', a1: 1, d1: 2, a2: 20, d2: -3 }, i) as { v: number }).v)).toEqual([1, 20, 3, 17])
    expect(termAt({ t: 'letters', start: 0, step: 2 }, 3)).toEqual({ k: 'let', v: 'G' })
  })
  it('sessions have the requested length and are deterministic per seed', () => {
    const a = generateSession('medium', 5, seededRng('2026-12-06:logic')), b = generateSession('medium', 5, seededRng('2026-12-06:logic'))
    expect(a).toHaveLength(5); expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(generateSession('medium', 5, seededRng('2026-12-07:logic'))))
  })
})
