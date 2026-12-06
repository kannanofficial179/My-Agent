import { Chess } from 'chess.js'
import { applyUci, PIECE_VALUE } from '../lib/chessUtils'
import { lineToWhiteCp, type InfoLine, type UciEngine } from './uci'
import { type Level, type PersonalityId } from './difficulty'

export interface AiMoveRequest {
  fen: string
  level: Level
  personality: PersonalityId
  /** Overrides the level's default thinking time. */
  movetime?: number
  onInfo?: (lines: InfoLine[]) => void
}

/** Apply the level's strength settings to the engine. */
export function configureStrength(engine: UciEngine, level: Level) {
  if (level.limitElo) {
    engine.setOption('UCI_LimitStrength', true)
    engine.setOption('UCI_Elo', level.limitElo)
    engine.setOption('Skill Level', 20)
  } else {
    engine.setOption('UCI_LimitStrength', false)
    engine.setOption('Skill Level', level.skill ?? 20)
  }
}

/** Style score of a candidate move. Higher = more in character. Pure and deterministic. */
export function styleScore(fen: string, uci: string, personality: PersonalityId): number {
  const c = new Chess(fen)
  const mover = c.turn()
  const m = applyUci(c, uci)
  if (!m) return -Infinity
  const capture = m.captured ? PIECE_VALUE[m.captured] : 0
  const check = c.isCheck() ? 1 : 0
  const quiet = !m.captured && !check
  const centre = ['d4', 'e4', 'd5', 'e5'].includes(m.to) ? 1 : 0
  const retreat = (mover === 'w' ? Number(m.to[1]) < Number(m.from[1]) : Number(m.to[1]) > Number(m.from[1])) ? 1 : 0
  switch (personality) {
    case 'attacker': return capture * 1.2 + check * 3 + (m.piece === 'p' ? 0.3 : 0) - retreat * 1.5
    case 'tactician': return check * 3 + capture * 1.5 + (m.promotion ? 3 : 0)
    case 'defender': return (quiet ? 1.5 : 0) + retreat * 1 - (m.captured ? 0 : 0) + (m.san.startsWith('O-O') ? 2 : 0) - check * 0.5
    case 'positional': return (quiet ? 1.5 : 0) + centre * 1.2 + (m.piece === 'p' ? 0.6 : 0) + (m.san.startsWith('O-O') ? 1.5 : 0)
    default: return 0
  }
}

/** Pure selection among engine candidates: stay within `tolerance` cp of the best, then pick by style. */
export function chooseCandidate(
  fen: string,
  lines: InfoLine[],
  personality: PersonalityId,
  tolerance: number,
  rand: () => number = Math.random,
): string | null {
  const white = fen.split(' ')[1] === 'w'
  const scored = lines
    .filter((l) => l.pv[0])
    .map((l) => ({ uci: l.pv[0], cp: lineToWhiteCp(l, white) * (white ? 1 : -1) })) // mover's perspective
  if (!scored.length) return null
  const best = Math.max(...scored.map((s) => s.cp))
  const pool = scored.filter((s) => s.cp >= best - tolerance)
  if (personality === 'random') return pool[Math.floor(rand() * pool.length)].uci
  let top = pool[0]; let topScore = -Infinity
  for (const s of pool) {
    const sc = styleScore(fen, s.uci, personality) + rand() * 0.01
    if (sc > topScore) { topScore = sc; top = s }
  }
  return top.uci
}

/** Ask the engine for a legal move at the given level and personality. Always verified legal. */
export async function chooseAiMove(engine: UciEngine, req: AiMoveRequest): Promise<{ uci: string; san: string; evalCp?: number }> {
  configureStrength(engine, req.level)
  const styled = req.personality !== 'coach'
  const multipv = styled ? 4 : 1
  const res = await engine.search(req.fen, {
    depth: req.level.depth,
    movetime: req.movetime ?? req.level.movetime,
    multipv,
    onInfo: req.onInfo,
  })
  let uci = res.bestmove
  if (styled && res.lines.length > 1) {
    // Wider tolerance for weaker levels; tight for strong ones so strength is preserved.
    const tolerance = req.level.id >= 7 ? 20 : req.level.id >= 5 ? 45 : 90
    uci = chooseCandidate(req.fen, res.lines, req.personality, tolerance) ?? uci
  }
  const c = new Chess(req.fen)
  let move = uci ? applyUci(c, uci) : null
  if (!move) {
    // Never return an illegal move: fall back to any legal move (engine glitch / no result).
    const legal = new Chess(req.fen).moves({ verbose: true })
    if (!legal.length) throw new Error('No legal moves')
    const pick = legal[Math.floor(Math.random() * legal.length)]
    move = new Chess(req.fen).move(pick)
    uci = pick.from + pick.to + (pick.promotion ?? '')
  }
  const top = res.lines[0]
  const white = req.fen.split(' ')[1] === 'w'
  return { uci: uci!, san: move.san, evalCp: top ? lineToWhiteCp(top, white) : undefined }
}
