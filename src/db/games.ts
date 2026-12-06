import { getDb, dayKey, bumpDaily } from './db'
import type { DailyChallengeRow, GameRun, GameSave, GameStats } from './types'

// ---------- saves ----------
export async function getSave(key: string): Promise<GameSave | undefined> { return (await getDb()).get('gameSaves', key) }
export async function putSave(s: GameSave) { await (await getDb()).put('gameSaves', s) }
export async function deleteSave(key: string) { await (await getDb()).delete('gameSaves', key) }
export async function listSaves(): Promise<GameSave[]> { return (await getDb()).getAll('gameSaves') }

// ---------- runs & stats ----------
export const emptyStats = (gameId: string): GameStats => ({ gameId, played: 0, completed: 0, totalMs: 0, lastAt: 0, accuracySum: 0, accuracyN: 0, byLevel: {}, top: {} })
export async function getStats(gameId: string): Promise<GameStats> { return (await (await getDb()).get('gameStats', gameId)) ?? emptyStats(gameId) }
export async function listStats(): Promise<GameStats[]> { return (await getDb()).getAll('gameStats') }
export async function listRuns(gameId?: string): Promise<GameRun[]> {
  const db = await getDb()
  return gameId ? db.getAllFromIndex('gameRuns', 'byGame', gameId) : db.getAll('gameRuns')
}

/** Pure: fold a finished run into the per-game statistics. */
export function applyRun(s: GameStats, r: GameRun): GameStats {
  const n: GameStats = JSON.parse(JSON.stringify(s))
  n.played++; n.totalMs += r.timeMs; n.lastAt = r.at
  if (r.accuracy !== undefined) { n.accuracySum += r.accuracy; n.accuracyN++ }
  const lv = (n.byLevel[r.level] ??= { completed: 0, played: 0 })
  lv.played++
  if (r.won) {
    n.completed++; lv.completed++
    if (r.score !== undefined) { n.bestScore = Math.max(n.bestScore ?? 0, r.score); lv.bestScore = Math.max(lv.bestScore ?? 0, r.score) }
    if (r.timeMs > 0) { n.bestTimeMs = Math.min(n.bestTimeMs ?? Infinity, r.timeMs); lv.bestTimeMs = Math.min(lv.bestTimeMs ?? Infinity, r.timeMs) }
    if (r.moves !== undefined) { n.bestMoves = Math.min(n.bestMoves ?? Infinity, r.moves); lv.bestMoves = Math.min(lv.bestMoves ?? Infinity, r.moves) }
    if (r.timeMs > 0) { const t = (n.top[r.level] ??= []); t.push({ timeMs: r.timeMs, at: r.at }); t.sort((a, b) => a.timeMs - b.timeMs); n.top[r.level] = t.slice(0, 5) }
  } else if (r.score !== undefined) {
    // non-winning runs still count toward score-based bests (e.g. 2048)
    n.bestScore = Math.max(n.bestScore ?? 0, r.score); lv.bestScore = Math.max(lv.bestScore ?? 0, r.score)
  }
  return n
}

export async function addRun(r: Omit<GameRun, 'id' | 'at'> & { at?: number }): Promise<GameStats> {
  const db = await getDb()
  const run: GameRun = { ...r, at: r.at ?? Date.now() }
  await db.add('gameRuns', run)
  const next = applyRun(await getStats(run.gameId), run)
  await db.put('gameStats', next)
  await bumpDaily({ training: 1, practiceMs: run.timeMs })
  return next
}

// ---------- daily challenges ----------
export const dailyKey = (date: string, type: string) => `${date}:${type}`
export async function getDailyChallenge(date: string, type: string): Promise<DailyChallengeRow | undefined> { return (await getDb()).get('dailyChallenges', dailyKey(date, type)) }
export async function putDailyChallenge(r: DailyChallengeRow) { await (await getDb()).put('dailyChallenges', r) }
export async function listDailyChallenges(date = dayKey()): Promise<DailyChallengeRow[]> { return (await getDb()).getAllFromIndex('dailyChallenges', 'byDate', date) }
export async function listAllDailyChallenges(): Promise<DailyChallengeRow[]> { return (await getDb()).getAll('dailyChallenges') }

// ---------- per-game reset ----------
export async function resetGameData(gameId: string) {
  const db = await getDb()
  const tx = db.transaction(['gameSaves', 'gameRuns', 'gameStats'], 'readwrite')
  for (const s of await tx.objectStore('gameSaves').index('byGame').getAllKeys(gameId)) tx.objectStore('gameSaves').delete(s)
  for (const k of await tx.objectStore('gameRuns').index('byGame').getAllKeys(gameId)) tx.objectStore('gameRuns').delete(k)
  tx.objectStore('gameStats').delete(gameId)
  await tx.done
}

/** Chess has its own stores. Resets games, analyses, puzzle/opening/lesson progress and coach history (and ratings). */
export async function resetChessData() {
  const db = await getDb()
  const tx = db.transaction(['games', 'analyses', 'puzzleProgress', 'puzzleAttempts', 'openingProgress', 'lessonProgress', 'coach', 'profile'], 'readwrite')
  await Promise.all([tx.objectStore('games').clear(), tx.objectStore('analyses').clear(), tx.objectStore('puzzleProgress').clear(), tx.objectStore('puzzleAttempts').clear(), tx.objectStore('openingProgress').clear(), tx.objectStore('lessonProgress').clear(), tx.objectStore('coach').clear()])
  const p = await tx.objectStore('profile').get('me')
  if (p) await tx.objectStore('profile').put({ ...p, rating: 800, ratingPeak: 800, puzzleRating: 800, puzzleStreak: { current: 0, best: 0 } })
  await tx.done
}
