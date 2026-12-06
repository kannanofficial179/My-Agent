import { describe, it, expect } from 'vitest'
import { Chess } from 'chess.js'
import { PUZZLES, CATEGORIES, dailyPuzzle } from './puzzles'
import { applyUci } from '@/lib/chessUtils'

describe('puzzle library', () => {
  it('is non-trivial and ids are unique', () => {
    expect(PUZZLES.length).toBeGreaterThan(150)
    expect(new Set(PUZZLES.map((p) => p.id)).size).toBe(PUZZLES.length)
    expect(new Set(PUZZLES.map((p) => p.fen.split(' ').slice(0, 2).join(' '))).size).toBe(PUZZLES.length)
  })
  it('covers beginner, intermediate and advanced tiers', () => {
    for (const tier of ['beginner', 'intermediate', 'advanced'] as const) expect(PUZZLES.filter((p) => p.tier === tier).length).toBeGreaterThan(20)
  })
  it('every category has puzzles', () => {
    for (const c of CATEGORIES.filter((c) => c.theme && c.id !== 'discovered')) expect(PUZZLES.filter((p) => p.themes.includes(c.theme)).length, c.label).toBeGreaterThan(0)
  })
  it('every solution is a legal line from a legal position, ending on the solver’s move', () => {
    for (const p of PUZZLES) {
      const c = new Chess(p.fen)
      expect(c.isGameOver(), p.id).toBe(false)
      expect(p.solution.length % 2, `${p.id} must end on a solver move`).toBe(1)
      for (const u of p.solution) expect(applyUci(c, u), `${p.id} ${u}`).not.toBeNull()
      expect(p.explanation.length, p.id).toBeGreaterThan(30)
    }
  })
  it('mate puzzles end in checkmate in exactly the stated number of solver moves', () => {
    for (const p of PUZZLES.filter((p) => p.goal === 'mate')) {
      const c = new Chess(p.fen)
      for (const u of p.solution) applyUci(c, u)
      expect(c.isCheckmate(), p.id).toBe(true)
      expect((p.solution.length + 1) / 2, p.id).toBe(p.mateIn)
      expect(p.themes).toContain(`mateIn${p.mateIn}`)
    }
  })
  it('daily puzzle is stable within a day and exists', () => {
    const a = dailyPuzzle(new Date(2026, 5, 1)), b = dailyPuzzle(new Date(2026, 5, 1, 23))
    expect(a.id).toBe(b.id)
    expect(PUZZLES.map((p) => p.id)).toContain(a.id)
  })
})
