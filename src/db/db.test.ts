import { describe, it, expect, beforeEach } from 'vitest'
import { Chess } from 'chess.js'
import { closeDb, getDb, putGame, getGame, listGames, deleteGame, putAnalysis, getAnalysis, wipeAll, saveProfile, getProfile, saveSettingsRaw, getSettingsRaw, bumpDaily, getActiveGame, addCoachMessage, listCoachMessages } from './db'
import { createBackup, parseBackup, applyBackup } from './backup'
import type { GameRecord, Profile } from './types'
import { START_FEN } from '@/lib/chessUtils'

const mkGame = (id: string, over: Partial<GameRecord> = {}): GameRecord => {
  const c = new Chess(); c.move('e4'); c.move('e5')
  return {
    id, createdAt: 1, updatedAt: 1, mode: 'ai', status: 'finished',
    white: { name: 'You', kind: 'human' }, black: { name: 'AI', kind: 'ai', levelId: 3 }, playerColor: 'w',
    startFen: START_FEN, fen: c.fen(), sans: c.history(), pgn: c.pgn(), result: '1-0', reason: 'resignation',
    rated: true, timeControl: null, clocks: null, durationMs: 1000, ...over,
  }
}
const profile: Profile = {
  id: 'me', name: 'Tester', color: '#7c6cf0', createdAt: 1, rating: 1000, ratingPeak: 1000, puzzleRating: 1000, xp: 5,
  streak: { current: 1, best: 1, lastDay: '2026-01-01' }, puzzleStreak: { current: 0, best: 0 }, weeklyGoalMinutes: 60,
}

beforeEach(async () => { await getDb(); await wipeAll() })

describe('IndexedDB persistence', () => {
  it('saves a game and still has it after the connection is closed and reopened', async () => {
    await putGame(mkGame('g1'))
    await closeDb() // simulates closing the app / refreshing
    const g = await getGame('g1')
    expect(g?.sans).toEqual(['e4', 'e5'])
    expect((await listGames()).map((x) => x.id)).toEqual(['g1'])
  })

  it('resumes the most recent active game', async () => {
    await putGame(mkGame('old', { status: 'active', updatedAt: 5 }))
    await putGame(mkGame('new', { status: 'active', updatedAt: 9 }))
    await putGame(mkGame('done', { status: 'finished', updatedAt: 99 }))
    expect((await getActiveGame())?.id).toBe('new')
  })

  it('deleting a game removes its analysis and coach messages', async () => {
    await putGame(mkGame('g2'))
    await putAnalysis('g2', { version: 1, depth: 8, analyzedAt: 1, startFen: START_FEN, evals: [0], moves: [], critical: [], white: {} as never, black: {} as never })
    await addCoachMessage({ gameId: 'g2', at: 1, role: 'user', text: 'hi' })
    await deleteGame('g2')
    expect(await getGame('g2')).toBeUndefined()
    expect(await getAnalysis('g2')).toBeUndefined()
    expect(await listCoachMessages('g2')).toHaveLength(0)
  })

  it('accumulates daily stats', async () => {
    await bumpDaily({ puzzles: 1, practiceMs: 1000 }, '2026-02-02')
    const d = await bumpDaily({ puzzles: 2 }, '2026-02-02')
    expect(d.puzzles).toBe(3)
    expect(d.practiceMs).toBe(1000)
  })
})

describe('backup and restore', () => {
  it('round-trips everything through JSON', async () => {
    await saveProfile(profile)
    await saveSettingsRaw({ theme: 'dark', sound: false })
    await putGame(mkGame('a')); await putGame(mkGame('b'))
    const text = await createBackup()
    await wipeAll()
    expect(await listGames()).toHaveLength(0)
    const parsed = parseBackup(text)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.summary.counts.games).toBe(2)
    await applyBackup(parsed.data, 'replace')
    expect((await listGames()).length).toBe(2)
    expect((await getProfile())?.name).toBe('Tester')
    expect((await getSettingsRaw()).sound).toBe(false)
  })

  it('replace discards existing rows, merge keeps them', async () => {
    await putGame(mkGame('keep'))
    const text = JSON.stringify({ app: 'grandmaster-ai', version: 1, exportedAt: 1, data: { games: [mkGame('imported')] } })
    const p = parseBackup(text); if (!p.ok) throw new Error(p.error)
    await applyBackup(p.data, 'merge')
    expect((await listGames()).map((g) => g.id).sort()).toEqual(['imported', 'keep'])
    await applyBackup(p.data, 'replace')
    expect((await listGames()).map((g) => g.id)).toEqual(['imported'])
  })

  it('rejects invalid or foreign files without touching data', async () => {
    await putGame(mkGame('safe'))
    expect(parseBackup('not json').ok).toBe(false)
    expect(parseBackup('{"app":"other","version":1,"exportedAt":1,"data":{}}').ok).toBe(false)
    expect(parseBackup('{"app":"grandmaster-ai","version":99,"exportedAt":1,"data":{}}').ok).toBe(false)
    const bad = parseBackup(JSON.stringify({ app: 'grandmaster-ai', version: 1, exportedAt: 1, data: { games: [{ id: 'x' }] } }))
    expect(bad.ok).toBe(false)
    expect((await listGames()).length).toBe(1)
  })
})
