import { Chess } from 'chess.js'
import type { UciEngine } from '../engine/uci'
import { lineToWhiteCp } from '../engine/uci'
import { gamePhase, gameStatus, pvToSan, formatLine, uciOf, START_FEN } from './chessUtils'

/** Win probability (0–100) for the side whose perspective `cp` is given in. Lichess logistic model. */
export function winPct(cp: number): number {
  const c = Math.max(-1000, Math.min(1000, cp))
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1)
}

/** Per-move accuracy (0–100) from the win% the mover gave up. Same shape as Lichess' formula. */
export function moveAccuracy(winLoss: number): number {
  const a = 103.1668 * Math.exp(-0.04354 * Math.max(0, winLoss)) - 3.1669
  return Math.max(0, Math.min(100, a))
}

export type Quality = 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder'

/** Thresholds are in win-probability percentage points lost by the mover. */
export const THRESHOLDS = { excellent: 2, good: 5, inaccuracy: 10, mistake: 20 }

export function classify(winLoss: number, playedIsBest: boolean): Quality {
  if (playedIsBest || winLoss <= 0.5) return 'best'
  if (winLoss < THRESHOLDS.excellent) return 'excellent'
  if (winLoss < THRESHOLDS.good) return 'good'
  if (winLoss < THRESHOLDS.inaccuracy) return 'inaccuracy'
  if (winLoss < THRESHOLDS.mistake) return 'mistake'
  return 'blunder'
}

export interface MoveAnalysis {
  ply: number                // 1-based
  color: 'w' | 'b'
  san: string
  uci: string
  fenBefore: string
  fenAfter: string
  evalBefore: number         // white-perspective centipawns (mate capped ±10000)
  evalAfter: number
  mateBefore?: number        // mate-in-N for side to move, if the engine saw one
  bestUci: string | null
  bestSan: string | null
  bestLine: string           // formatted SAN line starting with the best move
  replyUci: string | null    // engine's best reply for the opponent after the move that was played
  replySan: string | null
  winLoss: number            // win% points lost by the mover
  accuracy: number
  quality: Quality
  phase: 'opening' | 'middlegame' | 'endgame'
  missedWin: boolean
  missedMate: boolean
  missedDefense: boolean
}

export interface PhaseStat { moves: number; accuracy: number | null }
export interface SideSummary {
  accuracy: number | null
  counts: Record<Quality, number>
  missedWins: number
  missedDefenses: number
  phases: Record<'opening' | 'middlegame' | 'endgame', PhaseStat>
}
export interface GameAnalysis {
  version: 1
  depth: number
  analyzedAt: number
  startFen: string
  evals: number[]            // white-perspective cp for every position (length = moves+1)
  moves: MoveAnalysis[]
  white: SideSummary
  black: SideSummary
  critical: number[]         // indices into `moves`, largest swings first
}

function terminalEval(c: Chess): number | null {
  const s = gameStatus(c)
  if (!s.over) return null
  if (s.reason === 'checkmate') return c.turn() === 'w' ? -10000 : 10000
  return 0
}

function emptySummary(): SideSummary {
  return {
    accuracy: null,
    counts: { best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
    missedWins: 0, missedDefenses: 0,
    phases: { opening: { moves: 0, accuracy: null }, middlegame: { moves: 0, accuracy: null }, endgame: { moves: 0, accuracy: null } },
  }
}

export function summarize(moves: MoveAnalysis[], color: 'w' | 'b'): SideSummary {
  const s = emptySummary()
  const mine = moves.filter((m) => m.color === color)
  const sums: Record<string, number> = { opening: 0, middlegame: 0, endgame: 0 }
  for (const m of mine) {
    s.counts[m.quality]++
    if (m.missedWin) s.missedWins++
    if (m.missedDefense) s.missedDefenses++
    s.phases[m.phase].moves++
    sums[m.phase] += m.accuracy
  }
  for (const p of ['opening', 'middlegame', 'endgame'] as const) {
    if (s.phases[p].moves) s.phases[p].accuracy = sums[p] / s.phases[p].moves
  }
  if (mine.length) s.accuracy = mine.reduce((a, m) => a + m.accuracy, 0) / mine.length
  return s
}

export interface AnalyzeOptions {
  depth?: number
  startFen?: string
  onProgress?: (done: number, total: number) => void
  signal?: { cancelled: boolean }
}

/**
 * Analyse a finished or in-progress game with the engine. Every evaluation, best move
 * and classification below comes from Stockfish search; nothing is estimated by hand.
 */
export async function analyzeGame(engine: UciEngine, sans: string[], opts: AnalyzeOptions = {}): Promise<GameAnalysis> {
  const depth = opts.depth ?? 12
  const startFen = opts.startFen ?? START_FEN
  engine.setOption('UCI_LimitStrength', false)
  engine.setOption('Skill Level', 20)
  engine.newGame()

  // Collect positions.
  const game = new Chess(startFen)
  const fens: string[] = [game.fen()]
  const ucis: string[] = []
  const played: ReturnType<Chess['move']>[] = []
  for (const san of sans) {
    const m = game.move(san)
    played.push(m)
    ucis.push(uciOf(m))
    fens.push(game.fen())
  }

  const evals: number[] = []
  const bests: (string | null)[] = []
  const mates: (number | undefined)[] = []
  const pvs: string[][] = []
  for (let i = 0; i < fens.length; i++) {
    if (opts.signal?.cancelled) throw new Error('cancelled')
    const c = new Chess(fens[i])
    const t = terminalEval(c)
    if (t !== null) {
      evals.push(t); bests.push(null); mates.push(undefined); pvs.push([])
    } else {
      const res = await engine.search(fens[i], { depth, multipv: 1, timeoutMs: 45000 })
      const line = res.lines[0]
      const white = c.turn() === 'w'
      evals.push(line ? lineToWhiteCp(line, white) : 0)
      mates.push(line?.mate)
      bests.push(res.bestmove)
      pvs.push(line?.pv ?? (res.bestmove ? [res.bestmove] : []))
    }
    opts.onProgress?.(i + 1, fens.length)
  }

  const moves: MoveAnalysis[] = played.map((m, i) => {
    const color = m.color
    const persp = color === 'w' ? 1 : -1
    const before = winPct(evals[i] * persp)
    const after = winPct(evals[i + 1] * persp)
    // The engine's best-move eval is the eval of the position before; played-move eval is the next position.
    const loss = Math.max(0, before - after)
    const isBest = bests[i] === ucis[i]
    const quality = classify(loss, isBest)
    const bestSan = bests[i] ? pvToSan(fens[i], [bests[i]!], 1)[0] ?? null : null
    const line = pvToSan(fens[i], pvs[i], 6)
    const mateForMover = mates[i] !== undefined && mates[i]! > 0
    const afterEvalMover = evals[i + 1] * persp
    const bef = evals[i] * persp
    return {
      ply: i + 1,
      color,
      san: m.san,
      uci: ucis[i],
      fenBefore: fens[i],
      fenAfter: fens[i + 1],
      evalBefore: evals[i],
      evalAfter: evals[i + 1],
      mateBefore: mates[i],
      bestUci: bests[i],
      bestSan,
      bestLine: line.length ? formatLine(fens[i], line) : '',
      replyUci: bests[i + 1] ?? null,
      replySan: bests[i + 1] ? pvToSan(fens[i + 1], [bests[i + 1]!], 1)[0] ?? null : null,
      winLoss: loss,
      accuracy: moveAccuracy(loss),
      quality,
      phase: gamePhase(new Chess(fens[i]), i + 1),
      missedWin: !isBest && before >= 85 && after < 65 && loss >= 10,
      missedMate: !isBest && mateForMover && !(afterEvalMover >= 9000),
      missedDefense: !isBest && before < 45 && loss >= 10 && bef > -9000,
    }
  })

  const critical = moves
    .map((m, i) => ({ i, l: m.winLoss }))
    .filter((x) => x.l >= THRESHOLDS.inaccuracy)
    .sort((a, b) => b.l - a.l)
    .slice(0, 6)
    .map((x) => x.i)

  return {
    version: 1,
    depth,
    analyzedAt: Date.now(),
    startFen,
    evals,
    moves,
    white: summarize(moves, 'w'),
    black: summarize(moves, 'b'),
    critical,
  }
}

export function evalLabel(cp: number): string {
  if (Math.abs(cp) >= 9000) {
    const n = Math.round((10000 - Math.abs(cp)) / 10)
    return `${cp > 0 ? '+' : '-'}M${Math.max(1, n)}`
  }
  const v = cp / 100
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}`
}
