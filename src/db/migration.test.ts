import { describe, it, expect } from 'vitest'
import { openDB } from 'idb'
import { closeDb, getDb, getProfile, listGames, STORES, DB_NAME } from './db'
import { getStats, addRun, putSave, getSave, listSaves, resetGameData, resetChessData, putDailyChallenge, listDailyChallenges } from './games'
import { createBackup, parseBackup, applyBackup } from './backup'

describe('database migration v1 → current', () => {
  it('keeps every existing chess row and adds the new game stores', async () => {
    // Build a genuine version-1 database exactly as the previous release did.
    const v1 = await openDB(DB_NAME, 1, {
      upgrade(db) {
        db.createObjectStore('profile', { keyPath: 'id' }); db.createObjectStore('settings')
        const g = db.createObjectStore('games', { keyPath: 'id' }); g.createIndex('byUpdated', 'updatedAt'); g.createIndex('byStatus', 'status')
        db.createObjectStore('analyses', { keyPath: 'gameId' }); db.createObjectStore('puzzleProgress', { keyPath: 'puzzleId' })
        db.createObjectStore('puzzleAttempts', { keyPath: 'id', autoIncrement: true }).createIndex('byAt', 'at')
        db.createObjectStore('training', { keyPath: 'id', autoIncrement: true }).createIndex('byAt', 'at')
        db.createObjectStore('achievements', { keyPath: 'id' }); db.createObjectStore('openingProgress', { keyPath: 'id' }); db.createObjectStore('lessonProgress', { keyPath: 'id' })
        db.createObjectStore('coach', { keyPath: 'id', autoIncrement: true }).createIndex('byGame', 'gameId'); db.createObjectStore('daily', { keyPath: 'day' })
      },
    })
    await v1.put('profile', { id: 'me', name: 'Old User', rating: 1234, xp: 99 })
    await v1.put('games', { id: 'old-game', updatedAt: 5, status: 'finished', sans: ['e4'] })
    v1.close()

    await closeDb()
    const db = await getDb()                                // current code opens at v2 → runs the upgrade
    expect(db.version).toBe(12)
    expect((await getProfile())?.name).toBe('Old User'); expect((await listGames()).map((g) => g.id)).toEqual(['old-game'])
    for (const s of ['gameSaves', 'gameRuns', 'gameStats', 'dailyChallenges', 'notes', 'tasks', 'reminders', 'alarms', 'events', 'focusSessions', 'conversations', 'messages', 'agentActions', 'agentContext', 'workflows', 'workflowRuns']) expect(db.objectStoreNames.contains(s as never)).toBe(true)
    expect(STORES).toContain('gameStats')
  })
})

describe('game storage', () => {
  it('saves, resumes and resets per game without touching other games', async () => {
    await closeDb(); await getDb()
    await putSave({ key: 'sudoku', gameId: 'sudoku', state: { grid: [1, 2] }, status: 'active', updatedAt: 1 })
    await putSave({ key: 'minesweeper', gameId: 'minesweeper', state: { a: 1 }, status: 'active', updatedAt: 2 })
    await addRun({ gameId: 'sudoku', level: '9x9-easy', won: true, timeMs: 1000 }); await addRun({ gameId: 'minesweeper', level: 'beginner', won: true, timeMs: 2000 })
    await closeDb()                                          // "close and reopen the app"
    expect((await getSave('sudoku'))?.state).toEqual({ grid: [1, 2] })
    expect((await listSaves()).map((s) => s.gameId).sort()).toEqual(['minesweeper', 'sudoku'])
    await resetGameData('sudoku')
    expect(await getSave('sudoku')).toBeUndefined(); expect((await getStats('sudoku')).played).toBe(0)
    expect((await getSave('minesweeper'))?.gameId).toBe('minesweeper'); expect((await getStats('minesweeper')).played).toBe(1)
  })
  it('backup round-trips game saves, stats and daily challenges', async () => {
    await (await getDb()).clear('games')   // drop the intentionally minimal fixture rows from the migration test
    await putDailyChallenge({ key: '2026-01-01:sudoku', date: '2026-01-01', type: 'sudoku', done: true, timeMs: 5, at: 1 })
    const text = await createBackup(); const parsed = parseBackup(text)
    expect(parsed.ok).toBe(true); if (!parsed.ok) return
    expect(parsed.summary.counts.gameStats).toBeGreaterThan(0); expect(parsed.summary.counts.dailyChallenges).toBe(1)
    await resetGameData('minesweeper'); await applyBackup(parsed.data, 'replace')
    expect((await getStats('minesweeper')).played).toBe(1); expect(await listDailyChallenges('2026-01-01')).toHaveLength(1)
  })
  it('resetting chess data clears chess stores and ratings only', async () => {
    const db = await getDb(); await db.put('profile', { id: 'me', name: 'X', color: '#000', createdAt: 1, rating: 1500, ratingPeak: 1600, puzzleRating: 1400, xp: 5, streak: { current: 0, best: 0, lastDay: null }, puzzleStreak: { current: 3, best: 4 }, weeklyGoalMinutes: 60 })
    await db.put('games', { id: 'g', updatedAt: 1, status: 'finished' } as never)
    await resetChessData()
    expect(await listGames()).toHaveLength(0); expect((await getProfile())?.rating).toBe(800); expect((await getStats('minesweeper')).played).toBe(1)
  })
})
