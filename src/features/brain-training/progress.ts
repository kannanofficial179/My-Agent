import type { GameStats } from '@/db/types'
import { CAT_LABEL, GAMES, type Cat } from '@/games/registry'

/**
 * Per-game "performance" in 0..1, from the game's own data: average accuracy when the game
 * records one, otherwise the share of started games that were completed. It is deliberately
 * NOT combined into a single universal score — different games measure different things.
 */
export function gamePerformance(s: GameStats | undefined): number | null {
  if (!s || s.played < 3) return null
  if (s.accuracyN >= 3) return s.accuracySum / s.accuracyN
  return s.completed / s.played
}

export interface CategoryRow { cat: Cat; label: string; score: number | null; games: number }
/** Category comparison relative to the user's own other categories. */
export function categoryPerformance(stats: GameStats[]): CategoryRow[] {
  const byId = new Map(stats.map((s) => [s.gameId, s]))
  return (Object.keys(CAT_LABEL) as Cat[]).map((cat) => {
    const perfs = GAMES.filter((g) => g.cats.includes(cat) && g.id !== 'chess').map((g) => gamePerformance(byId.get(g.id))).filter((x): x is number => x !== null)
    return { cat, label: CAT_LABEL[cat], score: perfs.length ? perfs.reduce((a, b) => a + b, 0) / perfs.length : null, games: perfs.length }
  })
}

export function strongestAndWeakest(rows: CategoryRow[]) {
  const ranked = rows.filter((r) => r.score !== null).sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
  if (ranked.length < 2) return { strongest: [] as CategoryRow[], weakest: [] as CategoryRow[] }
  const half = Math.max(1, Math.floor(ranked.length / 2))
  return { strongest: ranked.slice(0, Math.min(2, half)), weakest: ranked.slice(-Math.min(2, half)).reverse() }
}

export const totalCompleted = (stats: GameStats[]) => stats.reduce((a, s) => a + s.completed, 0)
export const totalTimeMs = (stats: GameStats[]) => stats.reduce((a, s) => a + s.totalMs, 0)
export const overallAccuracy = (stats: GameStats[]) => { const n = stats.reduce((a, s) => a + s.accuracyN, 0); return n ? stats.reduce((a, s) => a + s.accuracySum, 0) / n : null }
