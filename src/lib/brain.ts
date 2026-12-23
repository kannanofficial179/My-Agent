/**
 * Brain-training exercise generators. Every answer is derived from chess.js (rules) or from
 * verified puzzle lines / Intelligence evaluations — nothing is hand-guessed. These scores are
 * practice feedback only and are NOT an IQ or intelligence measure.
 */
import { Chess, type Color, type Square, type PieceSymbol } from 'chess.js'
import { PUZZLES, type Puzzle } from '@/data/puzzles'
import { OPENINGS } from '@/data/openings'
import { FILES, PIECE_NAME, applyUci, hangingPieces, flipTurn, materialDiff, pvToSan } from './chessUtils'
import { planFor, threatsAgainst } from './coach'

export type ModuleId = 'visual' | 'tactics' | 'strategy' | 'decision' | 'memory' | 'calc'
export type Rng = () => number

export const MODULES: { id: ModuleId; title: string; blurb: string; needsEngine?: boolean }[] = [
  { id: 'visual', title: 'Visualization', blurb: 'Follow a sequence of moves in your head — without moving the pieces.' },
  { id: 'tactics', title: 'Tactical recognition', blurb: 'Spot hanging pieces, name the motif, find the mate.' },
  { id: 'strategy', title: 'Strategic thinking', blurb: 'Find weak pawns and choose sensible plans.' },
  { id: 'decision', title: 'Decision-making', blurb: 'Compare candidate moves and identify real threats.', needsEngine: true },
  { id: 'memory', title: 'Memory challenges', blurb: 'Memorise a position, then rebuild it or spot what changed.' },
  { id: 'calc', title: 'Calculation', blurb: 'Predict the opponent’s best reply and the end of a line.' },
]

interface Base { module: ModuleId; fen: string; orientation: 'white' | 'black'; prompt: string; explain: string }
export type Exercise =
  | (Base & { kind: 'choice'; showBoard: boolean; moves?: string; options: string[]; correct: number[] })
  | (Base & { kind: 'squares'; targets: string[] })
  | (Base & { kind: 'move'; answers: string[] })
  | (Base & { kind: 'rebuild'; memorizeMs: number })
  | (Base & { kind: 'diff'; fenB: string; memorizeMs: number; targets: string[] })

const pick = <T,>(a: T[], r: Rng): T => a[Math.floor(r() * a.length)]
export function shuffle<T>(a: T[], r: Rng): T[] { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [x[i], x[j]] = [x[j], x[i]] } return x }

/** Mix of puzzle starting positions and opening-book positions. */
let poolCache: string[] | null = null
export function positionPool(): string[] {
  if (poolCache) return poolCache
  const out = PUZZLES.map((p) => p.fen)
  for (const o of OPENINGS) {
    const sans = o.moves.split(' ')
    const c = new Chess()
    sans.forEach((m, i) => { c.move(m); if (i >= 4 && i % 2 === 1) out.push(c.fen()) })
  }
  return (poolCache = out)
}

const pieceName = (c: Color, t: PieceSymbol) => `${c === 'w' ? 'White' : 'Black'} ${PIECE_NAME[t]}`

function randomLine(fen: string, plies: number, r: Rng): { sans: string[]; chess: Chess } | null {
  const c = new Chess(fen)
  const sans: string[] = []
  for (let i = 0; i < plies; i++) {
    const legal = c.moves({ verbose: true })
    if (!legal.length) return null
    const caps = legal.filter((m) => m.captured)
    const m = r() < 0.35 && caps.length ? pick(caps, r) : pick(legal, r)
    sans.push(m.san); c.move(m)
  }
  return { sans, chess: c }
}

function orient(fen: string): 'white' | 'black' { return fen.split(' ')[1] === 'w' ? 'white' : 'black' }

// ---------- A. visualization ----------
function visual(d: number, r: Rng): Exercise {
  const fen = pick(positionPool(), r)
  const n = 2 + d
  const line = randomLine(fen, n, r)
  if (!line || line.chess.isGameOver()) return visual(d, r)
  const c = line.chess
  const kind = Math.floor(r() * 3)
  const base = { module: 'visual' as const, fen, orientation: orient(fen), showBoard: true, moves: line.sans.join(' ') }
  if (kind === 0) {
    // piece on the destination square of the last move (it may have been recaptured → empty)
    const start = new Chess(fen)
    let sq = ''
    for (const s of line.sans) sq = start.move(s).to
    const p = c.get(sq as Square)
    const truth = p ? pieceName(p.color, p.type) : 'Empty square'
    const opts = new Set<string>([truth])
    const all = ['White pawn', 'White knight', 'White bishop', 'White rook', 'White queen', 'Black pawn', 'Black knight', 'Black bishop', 'Black rook', 'Black queen', 'Empty square']
    while (opts.size < 4) opts.add(pick(all, r))
    const options = shuffle([...opts], r)
    return { ...base, kind: 'choice', prompt: `After these moves, what is on ${sq}?`, options, correct: [options.indexOf(truth)], explain: `After ${line.sans.join(' ')}, ${sq} holds: ${truth.toLowerCase()}.` }
  }
  if (kind === 1) {
    const chk = c.isCheck()
    const side = c.turn() === 'w' ? 'White' : 'Black'
    return { ...base, kind: 'choice', prompt: `After these moves, is the ${side} king in check?`, options: ['Yes', 'No'], correct: [chk ? 0 : 1], explain: chk ? 'Yes — the king is attacked.' : 'No — the king is not attacked.' }
  }
  const color: Color = r() < 0.5 ? 'w' : 'b'
  const sqs: Square[] = []
  for (let rk = 1; rk <= 8; rk++) for (const f of FILES) sqs.push(`${f}${rk}` as Square)
  const attacked = sqs.filter((s) => c.isAttacked(s, color))
  const quiet = sqs.filter((s) => !c.isAttacked(s, color))
  const sq = r() < 0.5 ? pick(attacked, r) : pick(quiet, r)
  const truth = c.isAttacked(sq, color)
  return { ...base, kind: 'choice', prompt: `After these moves, is ${sq} attacked by ${color === 'w' ? 'White' : 'Black'}?`, options: ['Yes', 'No'], correct: [truth ? 0 : 1], explain: truth ? `Yes, a ${color === 'w' ? 'White' : 'Black'} piece attacks ${sq}.` : `No, no ${color === 'w' ? 'White' : 'Black'} piece attacks ${sq}.` }
}

// ---------- B. tactical recognition ----------
const MOTIFS: [string, string][] = [['fork', 'A fork'], ['pin', 'A pin'], ['skewer', 'A skewer'], ['discoveredAttack', 'A discovered attack'], ['sacrifice', 'A sacrifice'], ['checkmate', 'A forced checkmate']]

function tactics(d: number, r: Rng): Exercise {
  const t = Math.floor(r() * 3)
  if (t === 0) {
    for (let tries = 0; tries < 200; tries++) {
      const fen = pick(positionPool(), r)
      const color: Color = r() < 0.5 ? 'w' : 'b'
      const h = hangingPieces(fen, color)
      if (h.length < 1 || h.length > 1 + d) continue
      return { module: 'tactics', kind: 'squares', fen, orientation: orient(fen), prompt: `Click every ${color === 'w' ? 'White' : 'Black'} piece that is loose: attacked and either undefended or attacked by a cheaper piece.`, targets: h.map((x) => x.square), explain: `Loose ${color === 'w' ? 'White' : 'Black'} pieces: ${h.map((x) => `${PIECE_NAME[x.type]} on ${x.square}`).join(', ')}.` }
    }
  }
  if (t === 1) {
    const cands = PUZZLES.filter((p) => MOTIFS.some(([th]) => p.themes.includes(th)) && p.goal !== 'defense')
    const p = pick(cands, r)
    const truth = MOTIFS.find(([th]) => p.themes.includes(th))!
    const opts = shuffle([truth, ...shuffle(MOTIFS.filter((m) => m[0] !== truth[0]), r).slice(0, 3)], r).map((m) => m[1])
    return { module: 'tactics', kind: 'choice', fen: p.fen, orientation: orient(p.fen), showBoard: true, prompt: `${p.fen.split(' ')[1] === 'w' ? 'White' : 'Black'} to move wins. What is the key idea?`, options: opts, correct: [opts.indexOf(truth[1])], explain: p.explanation }
  }
  const p = pick(PUZZLES.filter((p) => p.mateIn === 1), r)
  const c = new Chess(p.fen)
  const answers = c.moves({ verbose: true }).filter((m) => { const t2 = new Chess(p.fen); t2.move(m); return t2.isCheckmate() }).map((m) => m.from + m.to + (m.promotion ?? ''))
  return { module: 'tactics', kind: 'move', fen: p.fen, orientation: orient(p.fen), prompt: 'Find the checkmate in one move.', answers, explain: p.explanation }
}

// ---------- C. strategic thinking ----------
export function weakPawns(fen: string, color: Color): Square[] {
  const c = new Chess(fen)
  const byFile: Square[][] = Array.from({ length: 8 }, () => [])
  for (const row of c.board()) for (const p of row) if (p && p.type === 'p' && p.color === color) byFile[FILES.indexOf(p.square[0])].push(p.square)
  const out = new Set<Square>()
  byFile.forEach((sqs, f) => {
    if (sqs.length > 1) sqs.forEach((s) => out.add(s))
    if (sqs.length && !byFile[f - 1]?.length && !byFile[f + 1]?.length) sqs.forEach((s) => out.add(s))
  })
  return [...out]
}

const BAD_PLANS = ['Ignore development and attack with the queen alone.', 'Move the same piece again and again.', 'Leave the king in the centre and open the position.', 'Give up the centre and push the edge pawns.', 'Trade your developed pieces for the opponent’s undeveloped ones.']

function strategy(d: number, r: Rng): Exercise {
  if (r() < 0.5) {
    for (let i = 0; i < 300; i++) {
      const fen = pick(positionPool(), r)
      const color: Color = r() < 0.5 ? 'w' : 'b'
      const w = weakPawns(fen, color)
      if (w.length < 1 || w.length > 2 + d) continue
      return { module: 'strategy', kind: 'squares', fen, orientation: orient(fen), prompt: `Click ${color === 'w' ? 'White' : 'Black'}’s weak pawns — isolated (no friendly pawn on a neighbouring file) or doubled.`, targets: w, explain: `Weak ${color === 'w' ? 'White' : 'Black'} pawns: ${w.join(', ')}.` }
    }
  }
  for (let i = 0; i < 300; i++) {
    const fen = pick(OPENINGS.flatMap((o) => { const c = new Chess(); const out: string[] = []; o.moves.split(' ').forEach((m, k) => { c.move(m); if (k >= 3 && k <= 9) out.push(c.fen()) }); return out }), r)
    const c = new Chess(fen)
    const plan = planFor(fen, c.turn(), 'beginner')
    const first = plan[0]
    if (!first || !/^(Castle|Develop|Fight for the centre)/.test(first)) continue
    const opts = shuffle([first, ...shuffle(BAD_PLANS, r).slice(0, 3)], r)
    return { module: 'strategy', kind: 'choice', fen, orientation: c.turn() === 'w' ? 'white' : 'black', showBoard: true, prompt: `${c.turn() === 'w' ? 'White' : 'Black'} to move. Which plan makes the most sense?`, options: opts, correct: [opts.indexOf(first)], explain: `${first} (Opening priorities: centre, development, king safety.)` }
  }
  return strategy(d, r)
}

// ---------- D. decision-making (needs the engine) ----------
export interface EngineLike { search(fen: string, o: { depth: number; multipv: number }): Promise<{ bestmove: string | null; lines: { pv: string[]; cp?: number; mate?: number }[] }> }

async function decision(d: number, r: Rng, engine: EngineLike): Promise<Exercise> {
  if (r() < 0.5) {
    for (let i = 0; i < 200; i++) {
      const fen = pick(positionPool(), r)
      const c = new Chess(fen)
      if (c.isGameOver() || c.isCheck()) continue
      const th = threatsAgainst(fen)
      if (!th.length) continue
      const threat = th[0].san
      const opp = new Chess(flipTurn(fen))
      const others = shuffle(opp.moves().filter((m) => !th.some((t) => t.san === m)), r).slice(0, 2)
      if (others.length < 2) continue
      const opts = shuffle([threat, ...others], r)
      return { module: 'decision', kind: 'choice', fen, orientation: orient(fen), showBoard: true, prompt: 'If it were your opponent’s move, which of these would hurt you most?', options: opts, correct: [opts.indexOf(threat)], explain: th[0].detail }
    }
  }
  for (let i = 0; i < 50; i++) {
    const fen = pick(positionPool(), r)
    const c = new Chess(fen)
    if (c.isGameOver()) continue
    const res = await engine.search(fen, { depth: 10 + d, multipv: 4 })
    const white = c.turn() === 'w'
    const scored = res.lines.filter((l) => l.pv[0]).map((l) => ({ san: pvToSan(fen, [l.pv[0]], 1)[0], cp: ((l.mate !== undefined ? (l.mate > 0 ? 9000 - l.mate : -9000 - l.mate) : l.cp ?? 0)) * 1 }))
    if (scored.length < 3) continue
    void white
    const best = scored[0]
    const near = scored.filter((s) => s.cp >= best.cp - 25).length
    if (near > 2) continue
    const choices = shuffle(scored.slice(0, 3), r)
    const acceptable = choices.map((s, k) => (s.cp >= best.cp - 25 ? k : -1)).filter((k) => k >= 0)
    return { module: 'decision', kind: 'choice', fen, orientation: orient(fen), showBoard: true, prompt: 'Which move is the most practical?', options: choices.map((s) => s.san), correct: acceptable, explain: scored.slice(0, 3).map((s) => `${s.san}: ${(s.cp / 100).toFixed(2)}`).join(' · ') + ' (evaluations from the mover’s perspective, Intelligence depth ' + (10 + d) + ')' }
  }
  throw new Error('no decision exercise found')
}

// ---------- E. memory ----------
function placementToFen(map: Record<string, string>): string {
  let fen = ''
  for (let rk = 8; rk >= 1; rk--) {
    let e = 0
    for (const f of FILES) { const p = map[`${f}${rk}`]; if (!p) e++; else { if (e) fen += e; e = 0; fen += p } }
    if (e) fen += e
    if (rk > 1) fen += '/'
  }
  return `${fen} w - - 0 1`
}
export function fenToMap(fen: string): Record<string, string> {
  const m: Record<string, string> = {}
  fen.split(' ')[0].split('/').forEach((row, i) => { let f = 0; for (const ch of row) { if (/\d/.test(ch)) f += Number(ch); else { m[`${FILES[f]}${8 - i}`] = ch; f++ } } })
  return m
}
export { placementToFen }

function memory(d: number, r: Rng): Exercise {
  const fen = pick(positionPool(), r)
  const map = fenToMap(fen)
  if (r() < 0.5) {
    const keep = [4, 7, 11][d - 1] ?? 7
    const kings = Object.keys(map).filter((k) => map[k].toLowerCase() === 'k')
    const others = shuffle(Object.keys(map).filter((k) => !kings.includes(k)), r).slice(0, Math.max(0, keep - kings.length))
    const m2: Record<string, string> = {}
    for (const k of [...kings, ...others]) m2[k] = map[k]
    const f2 = placementToFen(m2)
    return { module: 'memory', kind: 'rebuild', fen: f2, orientation: 'white', prompt: 'Memorise this position, then rebuild it from memory.', memorizeMs: [6000, 9000, 12000][d - 1] ?? 9000, explain: 'Chunk the position: group pieces by structure (pawn chains, castled king, knights near the centre).' }
  }
  const changes = 1 + d
  const m2 = { ...map }
  const targets = new Set<string>()
  const all: string[] = []
  for (let rk = 1; rk <= 8; rk++) for (const f of FILES) all.push(`${f}${rk}`)
  let guard = 0
  while (targets.size < changes && guard++ < 100) {
    const occ = Object.keys(m2).filter((k) => m2[k].toLowerCase() !== 'k')
    const k = pick(occ, r)
    if (targets.has(k)) continue
    if (r() < 0.4) { delete m2[k]; targets.add(k) }
    else {
      const empties = all.filter((s) => !m2[s] && !(m2[k].toLowerCase() === 'p' && (s[1] === '1' || s[1] === '8')) && !targets.has(s))
      if (!empties.length) continue
      const to = pick(empties, r)
      m2[to] = m2[k]; delete m2[k]; targets.add(k); targets.add(to)
    }
  }
  return { module: 'memory', kind: 'diff', fen: placementToFen(map), fenB: placementToFen(m2), orientation: 'white', prompt: 'Memorise the first position. Then click every square that is different in the second.', memorizeMs: [5000, 7000, 9000][d - 1] ?? 7000, targets: [...targets], explain: `Changed squares: ${[...targets].sort().join(', ')}.` }
}

// ---------- F. calculation ----------
function material(c: Chess): string {
  if (c.isCheckmate()) return 'Checkmate'
  const m = materialDiff(c)
  return m > 0 ? 'White is ahead' : m < 0 ? 'Black is ahead' : 'Material is equal'
}

function calc(d: number, r: Rng): Exercise {
  const longEnough = PUZZLES.filter((p: Puzzle) => p.solution.length >= 3)
  if (r() < 0.5) {
    const p = pick(PUZZLES.filter((p) => p.solution.length >= 3 && p.goal !== 'defense'), r)
    const c = new Chess(p.fen)
    const first = applyUci(c, p.solution[0])!
    const replyUci = p.solution[1]
    const replies = c.moves({ verbose: true })
    const truth = replies.find((m) => m.from + m.to + (m.promotion ?? '') === replyUci)
    if (!truth || replies.length < 3) return calc(d, r)
    const others = shuffle(replies.filter((m) => m.san !== truth.san), r).slice(0, 2).map((m) => m.san)
    const opts = shuffle([truth.san, ...others], r)
    return { module: 'calc', kind: 'choice', fen: p.fen, orientation: orient(p.fen), showBoard: true, moves: first.san, prompt: `You play ${first.san}. What is the opponent’s best reply?`, options: opts, correct: [opts.indexOf(truth.san)], explain: `The best defence is ${truth.san}. ${p.explanation}` }
  }
  const p = pick(longEnough, r)
  const plies = Math.min(p.solution.length, 2 + d)
  const c = new Chess(p.fen)
  const sans: string[] = []
  for (let i = 0; i < plies; i++) sans.push(applyUci(c, p.solution[i])!.san)
  const truth = material(c)
  const options = ['White is ahead', 'Black is ahead', 'Material is equal', 'Checkmate']
  return { module: 'calc', kind: 'choice', fen: p.fen, orientation: orient(p.fen), showBoard: true, moves: sans.join(' '), prompt: 'Calculate the line. What is the situation at the end?', options, correct: [options.indexOf(truth)], explain: `After ${sans.join(' ')}: ${truth.toLowerCase()}. ${p.explanation}` }
}

export async function makeExercises(module: ModuleId, difficulty: 1 | 2 | 3, n: number, r: Rng = Math.random, engine?: EngineLike): Promise<Exercise[]> {
  const out: Exercise[] = []
  for (let i = 0; i < n; i++) {
    switch (module) {
      case 'visual': out.push(visual(difficulty, r)); break
      case 'tactics': out.push(tactics(difficulty, r)); break
      case 'strategy': out.push(strategy(difficulty, r)); break
      case 'decision': if (!engine) throw new Error('Engine required'); out.push(await decision(difficulty, r, engine)); break
      case 'memory': out.push(memory(difficulty, r)); break
      case 'calc': out.push(calc(difficulty, r)); break
    }
  }
  return out
}
