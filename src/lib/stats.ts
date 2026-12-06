import type { DailyStats, GameRecord, PuzzleAttempt, TrainingSession } from '@/db/types'
import { SKILL_THEMES } from '@/data/puzzles'

export function outcomeFor(g: GameRecord): 'win' | 'loss' | 'draw' | null {
  if (g.status !== 'finished' || g.mode !== 'ai' || !g.playerColor) return null
  if (g.result === '1/2-1/2') return 'draw'
  if (g.result === '*') return null
  return (g.result === '1-0') === (g.playerColor === 'w') ? 'win' : 'loss'
}

export function recordOf(games: GameRecord[]) {
  let w = 0, l = 0, d = 0
  for (const g of games) { const o = outcomeFor(g); if (o === 'win') w++; else if (o === 'loss') l++; else if (o === 'draw') d++ }
  const n = w + l + d
  return { wins: w, losses: l, draws: d, played: n, winPct: n ? Math.round((w / n) * 100) : 0 }
}

/** Local rating after each rated AI game, reconstructed from the stored per-game deltas. */
export function ratingHistory(games: GameRecord[], currentRating: number): { at: number; rating: number }[] {
  const rated = games.filter((g) => g.ratingDelta !== undefined && g.status === 'finished').sort((a, b) => a.updatedAt - b.updatedAt)
  const total = rated.reduce((a, g) => a + (g.ratingDelta ?? 0), 0)
  let r = currentRating - total
  const out = [{ at: rated[0]?.createdAt ?? Date.now(), rating: r }]
  for (const g of rated) { r += g.ratingDelta ?? 0; out.push({ at: g.updatedAt, rating: r }) }
  return out
}

export function puzzleHistory(attempts: PuzzleAttempt[]): { at: number; rating: number }[] {
  return attempts.map((a) => ({ at: a.at, rating: a.ratingAfter }))
}

export interface ThemeStat { theme: string; attempts: number; solved: number; pct: number }

/** Accuracy per tactical skill, from puzzle attempts. Only themes with >= `min` attempts are ranked. */
export function themeStats(attempts: PuzzleAttempt[], min = 3): { all: ThemeStat[]; weakest: ThemeStat[]; strongest: ThemeStat[] } {
  const map = new Map<string, { a: number; s: number }>()
  for (const t of SKILL_THEMES) map.set(t, { a: 0, s: 0 })
  for (const at of attempts) for (const th of at.themes) {
    const e = map.get(th)
    if (!e) continue
    e.a++; if (at.solved && at.hints === 0) e.s++
  }
  const all = [...map.entries()].map(([theme, v]) => ({ theme, attempts: v.a, solved: v.s, pct: v.a ? Math.round((v.s / v.a) * 100) : 0 }))
  const ranked = all.filter((x) => x.attempts >= min).sort((a, b) => a.pct - b.pct)
  return { all, weakest: ranked.slice(0, 3), strongest: [...ranked].reverse().slice(0, 3).filter((x) => x.pct >= 50) }
}

export const dayStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Last 7 days (oldest first) of practice minutes. */
export function weekMinutes(daily: DailyStats[], today = new Date()): { day: string; label: string; minutes: number }[] {
  const byDay = new Map(daily.map((d) => [d.day, d]))
  const out = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i)
    const k = dayStr(d)
    out.push({ day: k, label: d.toLocaleDateString(undefined, { weekday: 'short' }), minutes: Math.round(((byDay.get(k)?.practiceMs ?? 0) / 60000) * 10) / 10 })
  }
  return out
}

export function trainingByModule(sessions: TrainingSession[]) {
  const m = new Map<string, { n: number; correct: number; total: number }>()
  for (const s of sessions) { const e = m.get(s.module) ?? { n: 0, correct: 0, total: 0 }; e.n++; e.correct += s.correct; e.total += s.total; m.set(s.module, e) }
  return m
}
