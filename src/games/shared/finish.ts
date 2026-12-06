import { addRun, getDailyChallenge, putDailyChallenge, dailyKey } from '@/db/games'
import type { GameStats } from '@/db/types'
import { useApp } from '@/store/app'
import type { DailyType } from '../registry'
import { bus } from '@/agent/bus'

export interface FinishInput {
  gameId: string
  level: string
  won: boolean
  timeMs: number
  score?: number
  moves?: number
  accuracy?: number            // 0..1
  daily?: { date: string; type: DailyType }
}

/** Records a finished session: stats, XP, and (for daily mode) the daily-challenge row. */
export async function finishRun(r: FinishInput): Promise<GameStats> {
  const stats = await addRun({ gameId: r.gameId, level: r.daily ? `daily-${r.level}` : r.level, won: r.won, score: r.score, timeMs: r.timeMs, moves: r.moves, accuracy: r.accuracy, daily: r.daily?.date })
  if (r.daily && r.won) {
    const existing = await getDailyChallenge(r.daily.date, r.daily.type)
    if (!existing?.done) await putDailyChallenge({ key: dailyKey(r.daily.date, r.daily.type), date: r.daily.date, type: r.daily.type, done: true, timeMs: r.timeMs, accuracy: r.accuracy, score: r.score, at: Date.now() })
  }
  bus.emit('game.completed', { gameId: r.gameId, level: r.level, won: r.won })
  const app = useApp.getState()
  await app.award(r.won ? (r.daily ? 25 : 15) : 4, r.won ? 'Game completed' : undefined, 0)
  return stats
}

export const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
