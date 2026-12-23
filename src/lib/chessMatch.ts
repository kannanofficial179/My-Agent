import type { GameRecord } from '@/db/types'
import { levelById } from '@/engine/difficulty'
import { START_FEN } from './chessUtils'
import { newId, TIME_CONTROLS } from './game'
import { getActiveGame, putGame } from '@/db/db'

export interface MatchCfg { color: 'w' | 'b' | 'random'; levelId: number; personality: string; tcIndex: number; rated: boolean }

/** A fresh, saved-ready chess match vs Intelligence. Shared by the Play screen and the assistant. */
export function makeGame(cfg: MatchCfg, color: 'w' | 'b', humanName: string): GameRecord {
  const level = levelById(cfg.levelId)
  const tc = TIME_CONTROLS[cfg.tcIndex]
  const human = { name: humanName, kind: 'human' as const }
  const ai = { name: `Intelligence · ${level.name}`, kind: 'ai' as const, levelId: level.id, personality: cfg.personality }
  const t = Date.now()
  return {
    id: newId(), createdAt: t, updatedAt: t, mode: 'ai', status: 'active',
    white: color === 'w' ? human : ai, black: color === 'w' ? ai : human, playerColor: color,
    startFen: START_FEN, fen: START_FEN, sans: [], pgn: '', result: '*', reason: null,
    rated: cfg.rated, timeControl: tc.baseMs ? { baseMs: tc.baseMs, incMs: tc.incMs } : null,
    clocks: tc.baseMs ? { w: tc.baseMs, b: tc.baseMs } : null, durationMs: 0,
  }
}

/** Create and persist a match. Any unfinished AI game is closed (kept in history as a resignation). */
export async function createMatch(cfg: MatchCfg, humanName: string): Promise<GameRecord> {
  const color = cfg.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : cfg.color
  const active = await getActiveGame()
  if (active && active.mode === 'ai') await putGame({ ...active, status: 'finished', reason: 'resignation', updatedAt: Date.now() })
  const g = makeGame(cfg, color, humanName)
  await putGame(g)
  return g
}
