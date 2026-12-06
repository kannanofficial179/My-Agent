import { describe, it, expect } from 'vitest'
import { Chess } from 'chess.js'
import { OPENINGS, detectOpening } from './openings'
import { LESSONS } from './lessons'

const play = (moves: string) => { const c = new Chess(); for (const m of moves.split(' ')) c.move(m); return c }

describe('opening book is legal', () => {
  for (const o of OPENINGS) {
    it(`${o.name}: main line, variations and traps are legal`, () => {
      expect(() => play(o.moves)).not.toThrow()
      for (const v of o.variations) expect(() => play(v.moves), v.name).not.toThrow()
      for (const t of o.traps) expect(() => play(t.moves), t.name).not.toThrow()
      expect(o.ideas.length && o.plans.length && o.mistakes.length).toBeTruthy()
      expect(o.variations.length).toBeGreaterThan(0)
    })
  }
  it('mate traps really end in checkmate', () => {
    expect(play(OPENINGS[0].traps[0].moves).isCheckmate()).toBe(true)
    expect(play(OPENINGS[4].traps[0].moves).isCheckmate()).toBe(true)
  })
  it('detects opening names from move lists', () => {
    expect(detectOpening('e4 e5 Nf3 Nc6 Bb5 a6'.split(' '))).toMatch(/Ruy Lopez/)
    expect(detectOpening('e4 c5 Nf3'.split(' '))).toBe('Sicilian Defense')
    expect(detectOpening('a3 a6'.split(' '))).toBeNull()
  })
})

describe('lessons are legal', () => {
  it('has unique ids and non-empty steps', () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length)
    for (const l of LESSONS) expect(l.steps.length).toBeGreaterThan(1)
  })
  for (const l of LESSONS) {
    it(`${l.title}: every position and quiz answer is legal`, () => {
      for (const s of l.steps) {
        if (s.type === 'board' || s.type === 'quiz') {
          const c = new Chess(s.fen)
          if (s.type === 'quiz') {
            const legal = c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''))
            if (s.accept === 'check') {
              expect(legal.some((u) => { const t = new Chess(s.fen); t.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); return t.isCheck() }), s.prompt).toBe(true)
            } else {
              expect(s.answers.length, s.prompt).toBeGreaterThan(0)
              for (const a of s.answers) expect(legal, `${s.prompt} -> ${a}`).toContain(a)
            }
          }
        }
        if (s.type === 'mc') { expect(s.correct).toBeLessThan(s.options.length) }
      }
    })
  }
})
