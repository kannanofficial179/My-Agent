import { Chess } from 'chess.js'
import type { GameRecord } from '@/db/types'
import { gameStatus, START_FEN, type Result, type EndReason } from './chessUtils'
import { newId } from './game'

export function splitPgn(text: string): string[] {
  const norm = text.replace(/\r\n/g, '\n').trim()
  if (!norm) return []
  const parts = norm.split(/\n(?=\[Event ")/).map((s) => s.trim()).filter(Boolean)
  return parts.length ? parts : [norm]
}

export interface ImportOutcome { games: GameRecord[]; errors: string[] }

/** Parse one or many PGN games into GameRecords. Never throws. */
export function importPgn(text: string, now = Date.now()): ImportOutcome {
  const games: GameRecord[] = []
  const errors: string[] = []
  const chunks = splitPgn(text)
  chunks.forEach((chunk, i) => {
    try {
      const c = new Chess()
      c.loadPgn(chunk)
      const h = c.getHeaders()
      const hist = c.history()
      if (!hist.length) { errors.push(`Game ${i + 1}: no moves found.`); return }
      const startFen = h.SetUp === '1' && h.FEN ? h.FEN : START_FEN
      const st = gameStatus(c)
      let result: Result = (['1-0', '0-1', '1/2-1/2'] as string[]).includes(h.Result) ? (h.Result as Result) : st.result
      let reason: EndReason = st.reason
      if (!reason && result !== '*') reason = result === '1/2-1/2' ? 'agreement' : 'resignation'
      const finished = result !== '*' || st.over
      if (st.over) result = st.result
      const t = now - i
      games.push({
        id: newId(), createdAt: t, updatedAt: t, mode: 'local', status: finished ? 'finished' : 'active',
        white: { name: h.White || 'White', kind: 'human' }, black: { name: h.Black || 'Black', kind: 'human' }, playerColor: null,
        startFen, fen: c.fen(), sans: hist, pgn: c.pgn(), result: finished ? result : '*', reason: finished ? reason : null,
        rated: false, timeControl: null, clocks: null, durationMs: 0,
      })
    } catch (e) {
      errors.push(`Game ${i + 1}: ${(e as Error).message.split('\n')[0]}`)
    }
  })
  return { games, errors }
}
