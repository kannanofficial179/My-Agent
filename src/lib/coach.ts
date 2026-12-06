/**
 * Offline rules-based coach. Every statement is derived from (a) chess.js board facts and
 * (b) Stockfish evaluations produced by analysis.ts. Nothing here guesses at moves: if the
 * engine data is missing, the coach says so instead of inventing an answer.
 */
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js'
import type { MoveAnalysis, Quality } from './analysis'
import { evalLabel } from './analysis'
import {
  FILES, PIECE_NAME, PIECE_VALUE, findLineAttacks, flipTurn, forkTargets, hangingPieces, nonPawnMaterial, opposite, uciOf,
} from './chessUtils'

export type Audience = 'beginner' | 'advanced'

export interface Explanation {
  headline: string
  paragraphs: string[]
  tips: string[]
  bestMoveSan?: string | null
  arrow?: { from: string; to: string }
}

const QUALITY_TEXT: Record<Quality, string> = {
  best: 'the engine’s top choice', excellent: 'an excellent move', good: 'a good move',
  inaccuracy: 'an inaccuracy', mistake: 'a mistake', blunder: 'a blunder',
}

const name = (t: PieceSymbol) => PIECE_NAME[t]
const side = (c: Color) => (c === 'w' ? 'White' : 'Black')

export function evalWords(cpFromMover: number): string {
  if (cpFromMover >= 9000) return 'a forced win'
  if (cpFromMover <= -9000) return 'a forced loss'
  if (cpFromMover >= 600) return 'winning'
  if (cpFromMover >= 200) return 'clearly better'
  if (cpFromMover >= 60) return 'slightly better'
  if (cpFromMover > -60) return 'about equal'
  if (cpFromMover > -200) return 'slightly worse'
  if (cpFromMover > -600) return 'clearly worse'
  return 'losing'
}

function moveFacts(fenBefore: string, uci: string) {
  const c = new Chess(fenBefore)
  const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  return { m, after: c.fen(), gives: { check: c.isCheck(), mate: c.isCheckmate() } }
}

/** Why was a good move good? One short human clause, from board facts only. */
function purposeOf(fenBefore: string, uci: string, audience: Audience): string {
  const { m, gives } = moveFacts(fenBefore, uci)
  if (gives.mate) return 'it delivers checkmate'
  if (m.promotion) return `it promotes the pawn to a ${name(m.promotion)}`
  if (m.san.startsWith('O-O')) return 'it castles, tucking the king away and activating the rook'
  if (m.captured) return `it captures the ${name(m.captured)}${PIECE_VALUE[m.captured] >= PIECE_VALUE[m.piece] ? ' and wins material' : ''}`
  if (gives.check) return 'it gives check, forcing a reply'
  const back = m.color === 'w' ? '1' : '8'
  if ((m.piece === 'n' || m.piece === 'b') && m.from[1] === back) return 'it develops a minor piece toward the centre'
  if (['d4', 'e4', 'd5', 'e5'].includes(m.to) && m.piece === 'p') return audience === 'beginner' ? 'it takes space in the centre' : 'it stakes a claim in the centre'
  if (m.piece === 'r') return 'it activates the rook'
  if (m.piece === 'k') return 'it improves the king’s safety or activity'
  return 'it improves the position of the piece'
}

interface Reason { text: string; tip: string }

function badMoveReasons(m: MoveAnalysis, audience: Audience): Reason[] {
  const reasons: Reason[] = []
  const mover = m.color
  const moverCp = (cp: number) => (mover === 'w' ? cp : -cp)

  // 1. Allowed mate.
  if (moverCp(m.evalAfter) <= -9000) {
    reasons.push({
      text: `It allows a forced checkmate${m.replySan ? `, starting with ${m.replySan}` : ''}.`,
      tip: 'Before every move, ask: can my opponent give check, and where would my king run?',
    })
  }
  // 2. New hanging pieces of the mover.
  const before = new Set(hangingPieces(m.fenBefore, mover).map((h) => h.square))
  const afterHang = hangingPieces(m.fenAfter, mover).filter((h) => !before.has(h.square) || h.square === m.uci.slice(2, 4))
  if (afterHang.length) {
    const h = afterHang.sort((a, b) => PIECE_VALUE[b.type] - PIECE_VALUE[a.type])[0]
    const undefended = new Chess(m.fenAfter).attackers(h.square, mover).length === 0
    reasons.push({
      text: undefended
        ? `Your ${name(h.type)} on ${h.square} is left undefended and can be captured.`
        : `Your ${name(h.type)} on ${h.square} can be taken by a less valuable piece.`,
      tip: audience === 'beginner' ? 'After you move, check each of your pieces: is anything attacked and not defended?' : 'Run a blunder check on loose pieces (LPDO) after every candidate move.',
    })
  }
  // 3. Punished by an opponent capture / check.
  if (m.replySan && m.replySan.includes('x') && !reasons.length && m.winLoss >= 10) {
    reasons.push({ text: `It lets your opponent play ${m.replySan}, which wins material or a lasting advantage.`, tip: 'Look at every capture and check your opponent has after your move — forcing moves first.' })
  }
  // 4. Missed things the best move would have done.
  if (m.bestUci && m.bestUci !== m.uci && m.bestSan) {
    const bf = moveFacts(m.fenBefore, m.bestUci)
    if (m.mateBefore !== undefined && m.mateBefore > 0 && !(moverCp(m.evalAfter) >= 9000)) {
      reasons.push({ text: `You missed a forced checkmate in ${m.mateBefore}: ${m.bestLine || m.bestSan}.`, tip: 'When your opponent’s king looks exposed, calculate every check first — they are the shortest road to mate.' })
    } else if (bf.m.captured && (PIECE_VALUE[bf.m.captured] >= PIECE_VALUE[bf.m.piece] || hangingPieces(m.fenBefore, opposite(mover)).some((h) => h.square === bf.m.to))) {
      reasons.push({ text: `You missed a chance to win the ${name(bf.m.captured)} on ${bf.m.to} with ${m.bestSan}.`, tip: 'Start every move by asking: what is hanging — on either side?' })
    } else if (bf.m.piece !== 'k' && forkTargets(bf.after, bf.m.to as Square, mover).length >= 2) {
      reasons.push({ text: `${m.bestSan} would have forked two targets with the ${name(bf.m.piece)}.`, tip: 'Knights and queens love forks: look for squares that attack two pieces at once.' })
    } else if (bf.gives.check) {
      reasons.push({ text: `${m.bestSan} gave check and kept the initiative.`, tip: 'Checks, captures and threats — examine them in that order.' })
    } else if (moverCp(m.evalBefore) < -100 && m.missedDefense) {
      reasons.push({ text: `You were under pressure, and ${m.bestSan} was the move that held the position together.`, tip: 'When you are worse, find the opponent’s main threat first, then the move that stops it.' })
    }
  }
  if (m.missedWin) reasons.push({ text: 'You were clearly winning, but this move let most of the advantage slip away.', tip: 'When ahead, simplify and avoid risks: trade pieces and keep your king safe.' })

  if (!reasons.length) {
    reasons.push({
      text: m.bestSan
        ? `The engine prefers ${m.bestSan}: it keeps the position healthier (${m.bestLine}).`
        : 'The engine found a stronger continuation.',
      tip: 'Compare two or three candidate moves before committing.',
    })
  }
  return reasons
}

/** The core "Explain this move" answer. */
export function explainMove(m: MoveAnalysis, audience: Audience = 'beginner'): Explanation {
  const mover = m.color
  const sign = mover === 'w' ? 1 : -1
  const lossTxt = audience === 'advanced'
    ? ` (evaluation ${evalLabel(m.evalBefore)} → ${evalLabel(m.evalAfter)}, ${m.winLoss.toFixed(1)}% win-probability lost)`
    : ''
  const headline = `${m.san} was ${QUALITY_TEXT[m.quality]}.`
  const out: Explanation = { headline, paragraphs: [], tips: [], bestMoveSan: m.bestSan, arrow: m.bestUci && m.bestUci !== m.uci ? { from: m.bestUci.slice(0, 2), to: m.bestUci.slice(2, 4) } : undefined }

  if (m.quality === 'best' || m.quality === 'excellent' || m.quality === 'good') {
    out.paragraphs.push(`${headline.slice(0, -1)} — ${purposeOf(m.fenBefore, m.uci, audience)}.${lossTxt}`)
    if (m.bestUci && m.bestUci !== m.uci && m.bestSan) out.paragraphs.push(`The engine’s very top line was ${m.bestSan}, but the difference is small.`)
    out.paragraphs.push(`After it the position is ${evalWords(sign * m.evalAfter)} for ${side(mover)}.`)
    out.tips.push('Good habit: you picked a move with a clear purpose. Keep checking your opponent’s threats first.')
    return out
  }

  out.paragraphs.push(`${headline.slice(0, -1)}.${lossTxt}`)
  out.paragraphs.push(`Before it ${side(mover)} was ${evalWords(sign * m.evalBefore)}; afterwards ${evalWords(sign * m.evalAfter)}.`)
  const reasons = badMoveReasons(m, audience)
  for (const r of reasons.slice(0, 3)) { out.paragraphs.push(r.text); out.tips.push(r.tip) }
  if (m.bestSan && m.bestUci !== m.uci) {
    out.paragraphs.push(audience === 'beginner'
      ? `A better move was ${m.bestSan}.`
      : `Better was ${m.bestSan}${m.bestLine ? ` — main line: ${m.bestLine}` : ''}.`)
  }
  out.tips = [...new Set(out.tips)]
  return out
}

/** Hint without spoiling the answer: describe the *idea* of the best move. */
export function hintFor(fen: string, bestUci: string, stage: 1 | 2 | 3): string {
  const { m, gives } = moveFacts(fen, bestUci)
  if (stage === 1) {
    if (gives.mate) return 'Look for a forcing move — your opponent’s king may have no escape.'
    if (m.captured) return 'Something on the board can be captured profitably. Check what is hanging.'
    if (gives.check) return 'Consider moves that give check; they limit your opponent’s replies.'
    return 'Think about which of your pieces is least active, and how to improve it.'
  }
  if (stage === 2) return `Try moving your ${name(m.piece)}.`
  return `The engine likes ${m.san}.`
}

export interface Threat { san: string; kind: 'mate' | 'check' | 'win-material'; detail: string }

/** What would the opponent do if it were their turn? Shown as "threats" against the side to move. */
export function threatsAgainst(fen: string): Threat[] {
  const c = new Chess(fen)
  if (c.isGameOver()) return []
  const me = c.turn()
  let opp: Chess
  try { opp = new Chess(flipTurn(fen)) } catch { return [] }
  if (c.isCheck()) return []
  const out: Threat[] = []
  for (const mv of opp.moves({ verbose: true })) {
    const t = new Chess(flipTurn(fen))
    t.move(mv)
    if (t.isCheckmate()) { out.push({ san: mv.san, kind: 'mate', detail: `${mv.san} would be checkmate.` }); continue }
    if (mv.captured) {
      const defended = new Chess(fen).attackers(mv.to, me).length > 0
      if (!defended || PIECE_VALUE[mv.captured] > PIECE_VALUE[mv.piece]) {
        out.push({ san: mv.san, kind: 'win-material', detail: `${mv.san} would win your ${name(mv.captured)} on ${mv.to}${defended ? ' (it is defended, but the exchange favours your opponent)' : ' (it is undefended)'}.` })
        continue
      }
    }
    if (t.isCheck() && mv.piece !== 'k') {
      const forks = forkTargets(t.fen(), mv.to, mv.color)
      if (forks.length >= 2) out.push({ san: mv.san, kind: 'check', detail: `${mv.san} would give check while attacking more pieces.` })
    }
  }
  const rank = { mate: 0, 'win-material': 1, check: 2 } as const
  const seen = new Set<string>()
  return out.sort((a, b) => rank[a.kind] - rank[b.kind]).filter((t) => (seen.has(t.san) ? false : (seen.add(t.san), true))).slice(0, 4)
}

function pawnStructure(c: Chess, color: Color) {
  const files: number[] = Array(8).fill(0)
  for (const row of c.board()) for (const p of row) if (p && p.type === 'p' && p.color === color) files[FILES.indexOf(p.square[0])]++
  const doubled = files.filter((n) => n > 1).length
  const isolated = files.filter((n, i) => n > 0 && !(files[i - 1] > 0) && !(files[i + 1] > 0)).length
  let passed = 0
  for (const row of c.board()) for (const p of row) {
    if (!p || p.type !== 'p' || p.color !== color) continue
    const f = FILES.indexOf(p.square[0]); const r = Number(p.square[1])
    let blocked = false
    for (const row2 of c.board()) for (const q of row2) {
      if (!q || q.type !== 'p' || q.color === color) continue
      const qf = FILES.indexOf(q.square[0]); const qr = Number(q.square[1])
      if (Math.abs(qf - f) <= 1 && (color === 'w' ? qr > r : qr < r)) blocked = true
    }
    if (!blocked) passed++
  }
  return { doubled, isolated, passed }
}

export interface PlanItem { text: string }

/** Strategic suggestions for `color` in the given position, derived from concrete features. */
export function planFor(fen: string, color: Color, audience: Audience = 'beginner'): string[] {
  const c = new Chess(fen)
  const plan: string[] = []
  const back = color === 'w' ? '1' : '8'
  const mine = pawnStructure(c, color); const theirs = pawnStructure(c, opposite(color))
  let undeveloped = 0, bishops = 0, king: Square | null = null
  const rooks: Square[] = []
  for (const row of c.board()) for (const p of row) {
    if (!p || p.color !== color) continue
    if ((p.type === 'n' || p.type === 'b') && p.square[1] === back) undeveloped++
    if (p.type === 'b') bishops++
    if (p.type === 'k') king = p.square
    if (p.type === 'r') rooks.push(p.square)
  }
  const rights = c.getCastlingRights(color)
  const endgame = nonPawnMaterial(c) <= 14

  if (endgame) plan.push(audience === 'beginner' ? 'It is an endgame: bring your king toward the centre — it is a strong piece now.' : 'Endgame: activate the king and calculate pawn races concretely.')
  else {
    if (rights.k || rights.q) plan.push('Castle soon to protect your king and connect your rooks.')
    else if (king && king[1] !== back && !endgame) plan.push('Your king has left its back rank — keep it safe and avoid opening lines toward it.')
    if (undeveloped > 0) plan.push(`Develop your ${undeveloped} remaining minor piece${undeveloped > 1 ? 's' : ''} (knights and bishops) before launching an attack.`)
  }
  for (const r of rooks) {
    const f = r[0]
    let own = 0, enemy = 0
    for (const row of c.board()) for (const p of row) if (p && p.type === 'p' && p.square[0] === f) (p.color === color ? own++ : enemy++)
    if (!own && !enemy) plan.push(`Your rook on ${r} is on an open file — double rooks there or invade the 7th rank.`)
    else if (!own && enemy) plan.push(`The ${f}-file is half-open: pressure the enemy pawn with your rook.`)
  }
  if (mine.passed) plan.push(`You have ${mine.passed} passed pawn${mine.passed > 1 ? 's' : ''}: support ${mine.passed > 1 ? 'them' : 'it'} with pieces and push when safe.`)
  if (theirs.passed) plan.push('Your opponent has a passed pawn — blockade it with a knight and keep a piece in front of it.')
  if (theirs.isolated) plan.push(`Target the ${theirs.isolated} isolated enemy pawn${theirs.isolated > 1 ? 's' : ''}: they cannot be defended by other pawns.`)
  if (theirs.doubled) plan.push('The enemy doubled pawns are a long-term weakness; trade pieces to emphasise it.')
  if (mine.isolated) plan.push('Watch your isolated pawn: keep pieces active to compensate, and avoid passive defence.')
  if (mine.doubled) plan.push('Your doubled pawns limit your structure; use the open file they give you.')
  if (bishops === 2) plan.push('You have the bishop pair — open the position with pawn breaks so the bishops can breathe.')
  const centre = ['d4', 'e4', 'd5', 'e5'].filter((sq) => c.get(sq as Square)?.type === 'p' && c.get(sq as Square)?.color === color).length
  if (!endgame && centre === 0) plan.push('Fight for the centre with a pawn on d4/e4 (or d5/e5), or control it with pieces.')
  const m = (() => { let s = 0; for (const row of c.board()) for (const p of row) if (p && p.type !== 'k') s += (p.color === color ? 1 : -1) * PIECE_VALUE[p.type]; return s })()
  if (m >= 3) plan.push('You are ahead in material: trade pieces, avoid unnecessary risks and keep your pieces defended.')
  if (m <= -3) plan.push('You are behind in material: keep pieces on, create complications and look for tactics against the king.')
  const pins = findLineAttacks(fen, opposite(color)).pins.filter((p) => p.absolute)
  if (pins.length) plan.push(`Unpin your piece on ${pins[0].pinned} (for example by moving the king or blocking), or the opponent may add pressure on it.`)
  if (!plan.length) plan.push('Improve your worst-placed piece, keep your pawns protected and wait for your opponent to overextend.')
  return plan.slice(0, 5)
}

export type Intent = 'explain' | 'better' | 'hint' | 'threats' | 'plan' | 'beginner' | 'advanced' | 'opening' | 'endgame' | 'habits' | 'help'

export function detectIntent(text: string): Intent {
  const t = text.toLowerCase()
  if (/\b(beginner|simple|simpler|easy words|eli5)\b/.test(t)) return 'beginner'
  if (/\b(advanced|in depth|detailed|deeper|technical)\b/.test(t)) return 'advanced'
  if (/\bhint|nudge|stuck|clue\b/.test(t)) return 'hint'
  if (/\b(better|best|alternative|instead|should have|what should)\b/.test(t)) return 'better'
  if (/\b(threat|danger|attacking me|opponent want|opponent.*plan|what.*opponent)\b/.test(t)) return 'threats'
  if (/\b(plan|strategy|strategic|what now|how do i improve|positional)\b/.test(t)) return 'plan'
  if (/\b(why|explain|wrong|bad|mistake|blunder|good move)\b/.test(t)) return 'explain'
  if (/\bopening\b/.test(t)) return 'opening'
  if (/\bendgame\b/.test(t)) return 'endgame'
  if (/\b(habit|repeat|always|common mistakes|avoid)\b/.test(t)) return 'habits'
  return 'help'
}

export const OPENING_PRINCIPLES = [
  'Control the centre with pawns and pieces.',
  'Develop knights and bishops before moving the same piece twice.',
  'Castle early to protect your king.',
  'Do not bring the queen out too soon — it becomes a target.',
  'Connect your rooks, then place them on open or semi-open files.',
]
export const ENDGAME_PRINCIPLES = [
  'Activate your king — in the endgame it is a fighting piece.',
  'Rooks belong behind passed pawns, yours or the enemy’s.',
  'Create a passed pawn and push it with support.',
  'Know the opposition: with kings facing each other, the player who does not have to move usually wins.',
  'Count pawn races move by move; a single tempo often decides it.',
]
export const CANDIDATE_CHECKLIST = ['What changed with my opponent’s last move?', 'What are all the checks, captures and threats — for both sides?', 'Which of my pieces is hanging or poorly defended?', 'What is my plan, and does this move serve it?', 'Blunder check: after my move, what can my opponent do?']

export { uciOf }
