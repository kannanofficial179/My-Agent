import type { GameStats } from '@/db/types'
import type { GameDef } from './registry'
import { fmtTime } from './shared/finish'

export function bestText(def: GameDef, st?: GameStats, chessRating?: number): string {
  if (def.id === 'chess') return chessRating ? `Rating ${chessRating}` : '—'
  if (!st || !st.completed && !st.bestScore) return '—'
  if (def.best === 'time') return st.bestTimeMs ? fmtTime(st.bestTimeMs) : '—'
  if (def.best === 'moves') return st.bestMoves !== undefined ? `${st.bestMoves} moves` : '—'
  return st.bestScore !== undefined ? st.bestScore.toLocaleString() : '—'
}
