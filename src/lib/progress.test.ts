import { describe, it, expect } from 'vitest'
import { advanceStreak, eloUpdate, levelFromXp, earnedAchievements } from './progress'

describe('progress maths', () => {
  it('elo moves toward the result', () => {
    expect(eloUpdate(1000, 1000, 1)).toBe(1016)
    expect(eloUpdate(1000, 1000, 0)).toBe(984)
    expect(eloUpdate(1000, 1000, 0.5)).toBe(1000)
    expect(eloUpdate(1000, 1600, 1)).toBeGreaterThan(1028)
  })
  it('levels increase with xp', () => {
    expect(levelFromXp(0).level).toBe(1)
    expect(levelFromXp(120).level).toBe(2)
    expect(levelFromXp(5000).level).toBeGreaterThan(5)
  })
  it('streak allows one rest day and then restarts gently', () => {
    const s0 = { current: 0, best: 0, lastDay: null }
    const s1 = advanceStreak(s0, '2026-03-01')
    expect(s1.current).toBe(1)
    expect(advanceStreak(s1, '2026-03-01')).toEqual(s1)
    expect(advanceStreak(s1, '2026-03-02').current).toBe(2)
    expect(advanceStreak(s1, '2026-03-03').current).toBe(2) // one rest day is fine
    const reset = advanceStreak({ current: 9, best: 9, lastDay: '2026-03-01' }, '2026-03-10')
    expect(reset.current).toBe(1)
    expect(reset.best).toBe(9)
  })
  it('awards achievements from context', () => {
    const ids = earnedAchievements({ gamesFinished: 1, wins: 1, bestBeatenLevel: 2, puzzlesSolved: 30, puzzleStreakBest: 5, solvedMateIn3: false, streakBest: 3, analyses: 0, bestAccuracy: 0, lessonsDone: 0, lessonsTotal: 5, openingsLearned: 0, trainingSessions: 0, perfectTraining: false, backups: 0, rating: 1000 })
    expect(ids).toEqual(expect.arrayContaining(['first-game', 'first-win', 'puzzles-25', 'puzzle-streak-5', 'streak-3']))
    expect(ids).not.toContain('beat-advanced')
  })
})
