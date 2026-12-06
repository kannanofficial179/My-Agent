import { describe, it, expect } from 'vitest'
import { gamePerformance, categoryPerformance, strongestAndWeakest, totalCompleted, overallAccuracy } from './progress'
import { applyRun, emptyStats } from '@/db/games'
import type { GameStats } from '@/db/types'

const mk = (gameId: string, over: Partial<GameStats>): GameStats => ({ ...emptyStats(gameId), ...over })

describe('brain-training progress', () => {
  it('applyRun accumulates plays, wins, bests, level records and the local leaderboard', () => {
    let s = emptyStats('minesweeper')
    s = applyRun(s, { gameId: 'minesweeper', at: 1, level: 'beginner', won: true, timeMs: 50000 })
    s = applyRun(s, { gameId: 'minesweeper', at: 2, level: 'beginner', won: true, timeMs: 30000 })
    s = applyRun(s, { gameId: 'minesweeper', at: 3, level: 'beginner', won: false, timeMs: 9000 })
    expect(s).toMatchObject({ played: 3, completed: 2, bestTimeMs: 30000, totalMs: 89000 })
    expect(s.byLevel.beginner).toMatchObject({ played: 3, completed: 2, bestTimeMs: 30000 })
    expect(s.top.beginner.map((t) => t.timeMs)).toEqual([30000, 50000])          // losses never enter the leaderboard
    s = applyRun(s, { gameId: 'minesweeper', at: 4, level: 'expert', won: true, timeMs: 99000 })
    expect(s.byLevel.expert.completed).toBe(1); expect(s.byLevel.beginner.completed).toBe(2)   // levels are independent
  })
  it('leaderboard keeps only the five fastest', () => {
    let s = emptyStats('x'); for (const t of [9, 3, 7, 1, 5, 8, 2]) s = applyRun(s, { gameId: 'x', at: t, level: 'a', won: true, timeMs: t * 1000 })
    expect(s.top.a.map((r) => r.timeMs / 1000)).toEqual([1, 2, 3, 5, 7])
  })
  it('score-based games keep the best score even for non-winning runs (2048)', () => {
    let s = emptyStats('2048'); s = applyRun(s, { gameId: '2048', at: 1, level: 'classic', won: false, timeMs: 1, score: 1200 }); s = applyRun(s, { gameId: '2048', at: 2, level: 'classic', won: false, timeMs: 1, score: 800 })
    expect(s.bestScore).toBe(1200); expect(s.completed).toBe(0)
  })
  it('performance needs ≥3 plays and prefers accuracy over completion rate', () => {
    expect(gamePerformance(mk('a', { played: 2, completed: 2 }))).toBeNull()
    expect(gamePerformance(mk('a', { played: 4, completed: 2 }))).toBe(0.5)
    expect(gamePerformance(mk('a', { played: 4, completed: 4, accuracySum: 3, accuracyN: 4 }))).toBe(0.75)
  })
  it('categories are compared relative to each other; with too little data nothing is ranked', () => {
    const rows = categoryPerformance([mk('memory-match', { played: 5, completed: 5, accuracySum: 4.5, accuracyN: 5 }), mk('sudoku', { played: 5, completed: 1 }), mk('sequence', { played: 5, completed: 5, accuracySum: 2, accuracyN: 5 })])
    const { strongest, weakest } = strongestAndWeakest(rows)
    expect(strongest[0].cat).toBe('memory'); expect(weakest.map((w) => w.cat)).toContain('number')
    expect(strongestAndWeakest(categoryPerformance([])).strongest).toEqual([])
  })
  it('totals and overall accuracy', () => {
    const a = mk('a', { completed: 2, accuracySum: 1.5, accuracyN: 2 }), b = mk('b', { completed: 3, accuracySum: 3, accuracyN: 3 })
    expect(totalCompleted([a, b])).toBe(5); expect(overallAccuracy([a, b])).toBeCloseTo(0.9); expect(overallAccuracy([mk('c', {})])).toBeNull()
  })
})
