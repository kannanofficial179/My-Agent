import { Chess, type Move } from 'chess.js'
import { gameStatus, START_FEN, uciOf, type Result, type EndReason } from './chessUtils'
import type { GameRecord } from '@/db/types'

export interface Replay { chess: Chess; fens: string[]; moves: Move[]; ok: boolean }

/** Rebuild a game (with full history for repetition detection) from its start position and SAN list. */
export function replay(startFen: string, sans: string[]): Replay {
  const chess = new Chess(startFen === START_FEN ? undefined : startFen)
  const fens = [chess.fen()]
  const moves: Move[] = []
  for (const san of sans) {
    try { moves.push(chess.move(san)) } catch { return { chess, fens, moves, ok: false } }
    fens.push(chess.fen())
  }
  return { chess, fens, moves, ok: true }
}

/** Can `color` still deliver checkmate with its material? (Used for flag-fall results.) */
export function hasMatingMaterial(chess: Chess, color: 'w' | 'b'): boolean {
  const pieces: string[] = []
  for (const row of chess.board()) for (const p of row) if (p && p.color === color && p.type !== 'k') pieces.push(p.type)
  if (pieces.some((t) => t === 'p' || t === 'r' || t === 'q')) return true
  if (pieces.length >= 2) return true // two minors can mate in some positions
  return false
}

export function timeoutResult(chess: Chess, flagged: 'w' | 'b'): { result: Result; reason: EndReason } {
  const winner = flagged === 'w' ? 'b' : 'w'
  if (!hasMatingMaterial(chess, winner)) return { result: '1/2-1/2', reason: 'insufficient' }
  return { result: winner === 'w' ? '1-0' : '0-1', reason: 'timeout' }
}

export function buildPgn(g: Pick<GameRecord, 'white' | 'black' | 'sans' | 'startFen' | 'result' | 'createdAt' | 'timeControl'>, extra: Record<string, string> = {}): string {
  const c = new Chess(g.startFen === START_FEN ? undefined : g.startFen)
  for (const san of g.sans) c.move(san)
  const d = new Date(g.createdAt)
  const pad = (n: number) => String(n).padStart(2, '0')
  c.setHeader('Event', 'GRANDMASTER AI game')
  c.setHeader('Site', 'Local')
  c.setHeader('Date', `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`)
  c.setHeader('White', g.white.name)
  c.setHeader('Black', g.black.name)
  c.setHeader('Result', g.result)
  if (g.timeControl) c.setHeader('TimeControl', `${Math.round(g.timeControl.baseMs / 1000)}+${Math.round(g.timeControl.incMs / 1000)}`)
  for (const [k, v] of Object.entries(extra)) c.setHeader(k, v)
  return c.pgn()
}

export { gameStatus, uciOf }

export function newId() {
  return (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`)
}

export const TIME_CONTROLS: { label: string; baseMs: number; incMs: number }[] = [
  { label: 'Unlimited', baseMs: 0, incMs: 0 },
  { label: '1+0 Bullet', baseMs: 60_000, incMs: 0 },
  { label: '3+2 Blitz', baseMs: 180_000, incMs: 2000 },
  { label: '5+0 Blitz', baseMs: 300_000, incMs: 0 },
  { label: '10+0 Rapid', baseMs: 600_000, incMs: 0 },
  { label: '15+10 Rapid', baseMs: 900_000, incMs: 10_000 },
  { label: '30+0 Classical', baseMs: 1_800_000, incMs: 0 },
]

export function fmtClock(ms: number): string {
  const t = Math.max(0, ms)
  if (t < 10_000) return `0:${(t / 1000).toFixed(1).padStart(4, '0')}`
  const s = Math.ceil(t / 1000)
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}
