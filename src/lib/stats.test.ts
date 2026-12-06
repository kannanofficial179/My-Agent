import { describe, it, expect } from 'vitest'
import { recordOf, ratingHistory, themeStats, weekMinutes } from './stats'
import type { GameRecord, PuzzleAttempt } from '@/db/types'

const g = (over: Partial<GameRecord>): GameRecord => ({ id: 'x', createdAt: 1, updatedAt: 1, mode: 'ai', status: 'finished', white: { name: 'a', kind: 'human' }, black: { name: 'b', kind: 'ai' }, playerColor: 'w', startFen: '', fen: '', sans: [], pgn: '', result: '1-0', reason: 'checkmate', rated: true, timeControl: null, clocks: null, durationMs: 0, ...over })

describe('stats', () => {
  it('counts wins/losses/draws from the human’s perspective', () => {
    const r = recordOf([g({ result: '1-0' }), g({ result: '0-1' }), g({ result: '1/2-1/2' }), g({ playerColor: 'b', result: '0-1' }), g({ status: 'active', result: '*' })])
    expect(r).toMatchObject({ wins: 2, losses: 1, draws: 1, played: 4, winPct: 50 })
  })
  it('reconstructs rating history ending at the current rating', () => {
    const h = ratingHistory([g({ updatedAt: 1, ratingDelta: 10 }), g({ updatedAt: 2, ratingDelta: -4 })], 806)
    expect(h.map((x) => x.rating)).toEqual([800, 810, 806])
  })
  it('ranks weakest and strongest themes only with enough attempts', () => {
    const at = (themes: string[], solved: boolean): PuzzleAttempt => ({ puzzleId: 'p', at: 1, solved, timeMs: 1, hints: 0, ratingBefore: 1, ratingAfter: 1, themes })
    const a = [...Array(4).fill(0).map(() => at(['fork'], true)), ...Array(4).fill(0).map(() => at(['pin'], false)), at(['skewer'], false)]
    const s = themeStats(a)
    expect(s.weakest[0].theme).toBe('pin')
    expect(s.strongest[0].theme).toBe('fork')
    expect(s.weakest.find((x) => x.theme === 'skewer')).toBeUndefined()
  })
  it('builds a 7-day practice series', () => {
    const w = weekMinutes([{ day: '2026-03-10', practiceMs: 600000, xp: 0, puzzles: 0, puzzlesSolved: 0, games: 0, lessons: 0, training: 0 }], new Date(2026, 2, 10))
    expect(w).toHaveLength(7)
    expect(w[6].minutes).toBe(10)
  })
})
