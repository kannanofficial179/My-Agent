/**
 * Offline puzzle generator + verifier (build-time tool, not shipped to users).
 *
 *   npx tsx scripts/gen-puzzles.ts <seed> <games> <outFile>
 *
 * 1. Plays varied games with Stockfish (sound openings, then weakened play so blunders happen).
 * 2. Screens each position (depth 10) for a forcing tactic, mate, or only-move defence.
 * 3. Re-verifies survivors at depth 16: the first solver move must be unique/decisive,
 *    every further solver move must hold, and the whole line is replayed in chess.js.
 *
 * Nothing is accepted on the strength of the screen alone.
 */
import { Chess, type Square } from 'chess.js'
import { writeFileSync } from 'node:fs'
import { createNodeEngine } from '../src/test/nodeEngine'
import { lineToWhiteCp, type InfoLine, type UciEngine } from '../src/engine/uci'
import {
  applyUci, findLineAttacks, forkTargets, formatLine, materialDiff, nonPawnMaterial,
  opposite, pvToSan, uciOf, PIECE_VALUE, PIECE_NAME, flipTurn,
} from '../src/lib/chessUtils'

const [seedArg = '1', gamesArg = '10', outArg = 'puzzles-raw.json'] = process.argv.slice(2)
let seed = Number(seedArg) >>> 0
const rand = () => {
  seed = (seed + 0x6d2b79f5) >>> 0
  let t = seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export interface RawPuzzle {
  id: string
  fen: string
  solution: string[]
  themes: string[]
  goal: 'mate' | 'material' | 'defense'
  mateIn?: number
  rating: number
  explanation: string
}

const stmScore = (line: InfoLine | undefined, fen: string): number | null => {
  if (!line) return null
  const white = fen.split(' ')[1] === 'w'
  return lineToWhiteCp(line, white) * (white ? 1 : -1)
}

async function setFull(e: UciEngine) {
  e.setOption('UCI_LimitStrength', false)
  e.setOption('Skill Level', 20)
}

function boardKey(fen: string) { return fen.split(' ').slice(0, 2).join(' ') }

async function difficultyDepth(e: UciEngine, fen: string, first: string): Promise<number> {
  e.newGame()
  let found = 12
  for (let d = 10; d >= 1; d--) {
    const r = await e.search(fen, { depth: d })
    if (r.bestmove === first) found = d
    else break
  }
  return found
}

function detectThemes(fen: string, line: string[], goal: RawPuzzle['goal'], mateIn?: number): string[] {
  const themes = new Set<string>()
  const c = new Chess(fen)
  const solver = c.turn()
  const startMat = materialDiff(c) * (solver === 'w' ? 1 : -1)
  const first = applyUci(c, line[0])!
  const mover = first.to as Square
  const afterFirst = c.fen()

  if (goal === 'mate') {
    themes.add(`mateIn${mateIn}`)
    themes.add('checkmate')
  }
  if (goal === 'defense') themes.add('defensive')
  if (first.promotion) themes.add('promotion')

  // fork: moved piece (not king) hits >=2 meaningful targets
  if (goal !== 'mate' && first.piece !== 'k') {
    const t = forkTargets(afterFirst, mover, solver)
    if (t.length >= 2) themes.add('fork')
  }
  // pins / skewers created by the move
  const before = findLineAttacks(fen, solver)
  const after = findLineAttacks(afterFirst, solver)
  const sig = (a: { pinned: string; pinner: string; to: string }) => `${a.pinned}${a.pinner}${a.to}`
  const bp = new Set(before.pins.map(sig)); const bs = new Set(before.skewers.map(sig))
  if (goal !== 'mate' && after.pins.some((p) => !bp.has(sig(p)) && p.pinner === mover)) themes.add('pin')
  if (goal !== 'mate' && after.skewers.some((p) => !bs.has(sig(p)) && p.pinner === mover)) themes.add('skewer')

  // discovered check / double check
  if (c.isCheck()) {
    const king = c.board().flat().find((p) => p && p.type === 'k' && p.color === c.turn())!
    const atk = c.attackers(king.square, solver)
    if (atk.length >= 2) themes.add('doubleCheck')
    else if (atk.length === 1 && atk[0] !== mover) themes.add('discoveredAttack')
  }

  // sacrifice: solver is down >=2 pts after the opponent's reply but the line wins
  if (line.length >= 2) {
    const c2 = new Chess(fen)
    applyUci(c2, line[0]); applyUci(c2, line[1])
    const m2 = materialDiff(c2) * (solver === 'w' ? 1 : -1)
    if (m2 <= startMat - 2) themes.add('sacrifice')
  }

  // final-position mate patterns
  if (goal === 'mate') {
    const cf = new Chess(fen)
    let last = null
    for (const u of line) last = applyUci(cf, u)
    if (last && cf.isCheckmate()) {
      const ek = cf.board().flat().find((p) => p && p.type === 'k' && p.color === cf.turn())!
      const rank = ek.square[1]
      if ((rank === '8' || rank === '1') && (last.piece === 'r' || last.piece === 'q') && last.to[1] === rank) themes.add('backRankMate')
      if (last.piece === 'n') {
        let smothered = true
        const f = 'abcdefgh'.indexOf(ek.square[0]); const r = Number(ek.square[1])
        for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) {
          if (!df && !dr) continue
          const ff = f + df, rr = r + dr
          if (ff < 0 || ff > 7 || rr < 1 || rr > 8) continue
          const p = cf.get(`${'abcdefgh'[ff]}${rr}` as Square)
          if (!p || p.color !== ek.color) smothered = false
        }
        if (smothered) themes.add('smotheredMate')
      }
    }
  }

  if (nonPawnMaterial(c) <= 14) themes.add('endgame')
  if (goal === 'material' && themes.size === 0) themes.add('winMaterial')
  return [...themes]
}

function explain(fen: string, line: string[], goal: RawPuzzle['goal'], themes: string[], mateIn?: number): string {
  const c = new Chess(fen)
  const solver = c.turn() === 'w' ? 'White' : 'Black'
  const sans = pvToSan(fen, line, 12)
  const text = formatLine(fen, sans)
  const first = new Chess(fen)
  const m = applyUci(first, line[0])!
  const piece = PIECE_NAME[m.piece]
  const bits: string[] = []
  if (goal === 'mate') bits.push(`${solver} forces checkmate in ${mateIn}${mateIn === 1 ? ' move' : ' moves'}.`)
  else if (goal === 'defense') bits.push(`${solver} is under pressure and only one defence holds the position.`)
  else bits.push(`${solver} has a forcing tactic that wins material or a decisive advantage.`)
  if (themes.includes('fork')) bits.push(`The ${piece} move creates a fork — it attacks two targets at once, so one of them cannot be saved.`)
  if (themes.includes('pin')) bits.push('The move creates a pin: the pinned piece cannot move without exposing something more valuable.')
  if (themes.includes('skewer')) bits.push('The move creates a skewer: the more valuable piece must move and the piece behind it falls.')
  if (themes.includes('discoveredAttack')) bits.push('Moving this piece uncovers an attack from another piece (a discovered attack).')
  if (themes.includes('doubleCheck')) bits.push('Double check: the king has to move because two pieces give check at once.')
  if (themes.includes('sacrifice')) bits.push('It starts with a sacrifice — material is given up temporarily to win more back or to deliver mate.')
  if (themes.includes('backRankMate')) bits.push('Back-rank weakness: the king has no escape squares behind its own pawns.')
  if (themes.includes('smotheredMate')) bits.push('Smothered mate: the king is boxed in by its own pieces and a knight delivers mate.')
  if (themes.includes('promotion')) bits.push('Promotion decides the position.')
  if (themes.includes('endgame')) bits.push('In endgames, accurate calculation of forcing moves matters more than general principles.')
  bits.push(`Main line (verified by engine search): ${text}`)
  return bits.join(' ')
}

async function verifyAndBuild(a: UciEngine, fen: string, lastTo: string | null, kind: 'attack' | 'defense'): Promise<RawPuzzle | null> {
  const c0 = new Chess(fen)
  if (c0.moves().length < 3) return null
  let cur = new Chess(fen)
  const line: string[] = []
  let goal: RawPuzzle['goal'] = kind === 'defense' ? 'defense' : 'material'
  let mateIn: number | undefined
  let solverMoves = 0
  const maxSolver = kind === 'defense' ? 2 : 4

  for (let step = 1; step <= maxSolver; step++) {
    const res = await a.search(cur.fen(), { depth: 16, multipv: 2, timeoutMs: 60000 })
    const best = stmScore(res.lines[0], cur.fen())
    const second = stmScore(res.lines[1], cur.fen())
    if (best === null || !res.bestmove) return null
    const mate = res.lines[0].mate
    if (step === 1) {
      if (kind === 'attack') {
        if (mate !== undefined && mate > 0 && mate <= 4) {
          goal = 'mate'; mateIn = mate
        } else {
          if (best < 250) return null
          if (second !== null && best - second < 200) return null
        }
      } else {
        if (best < -100) return null
        if (second !== null && second > -300 && !(res.lines[1].mate !== undefined && res.lines[1].mate < 0)) return null
        if (res.lines[0].mate !== undefined && res.lines[0].mate < 0) return null
      }
      // exclude plain recaptures (capture on the square the opponent just moved to) unless it is mate
      if (goal !== 'mate' && lastTo && res.bestmove.slice(2, 4) === lastTo && c0.get(lastTo as Square)) return null
    } else if (goal !== 'mate') {
      // later solver moves must still be clearly best, otherwise end the puzzle here
      if (second !== null && best - second < 120) break
      if (best < 200 && kind === 'attack') break
    }
    const mv = applyUci(cur, res.bestmove)
    if (!mv) return null
    line.push(res.bestmove)
    solverMoves++
    if (cur.isCheckmate()) { if (goal !== 'mate') { goal = 'mate'; mateIn = solverMoves } break }
    if (cur.isGameOver()) { if (goal === 'mate') return null; break }
    if (goal === 'mate' && solverMoves >= mateIn!) return null // mate promised but not delivered
    const rep = await a.search(cur.fen(), { depth: 14, multipv: 1, timeoutMs: 60000 })
    if (!rep.bestmove) break
    if (!applyUci(cur, rep.bestmove)) return null
    line.push(rep.bestmove)
  }
  if (line.length % 2 === 0) line.pop() // end on a solver move
  if (!line.length) return null
  if (goal === 'mate' && !(() => { const t = new Chess(fen); line.forEach((u) => applyUci(t, u)); return t.isCheckmate() })()) return null

  // Final sanity for material puzzles: after the line the solver must be clearly better than at the start.
  if (goal === 'material') {
    const t = new Chess(fen)
    for (const u of line) if (!applyUci(t, u)) return null
    const r = await a.search(t.fen(), { depth: 14 })
    const sc = stmScore(r.lines[0], t.fen())
    if (sc === null) return null
    const solverIsWhite = fen.split(' ')[1] === 'w'
    const final = (t.turn() === (solverIsWhite ? 'w' : 'b') ? sc : -sc)
    if (final < 200) return null
  }

  const themes = detectThemes(fen, line, goal, mateIn)
  const findDepth = await difficultyDepth(a, fen, line[0])
  let rating = 650 + findDepth * 95 + (Math.ceil(line.length / 2) - 1) * 70
  if (themes.includes('sacrifice')) rating += 150
  if (goal === 'defense') rating += 100
  rating = Math.max(600, Math.min(2400, Math.round(rating / 10) * 10))
  void flipTurn; void PIECE_VALUE; void opposite; void uciOf
  return {
    id: '',
    fen,
    solution: line,
    themes,
    goal,
    mateIn,
    rating,
    explanation: explain(fen, line, goal, themes, mateIn),
  }
}

async function playGame(play: UciEngine, analysis: UciEngine, found: RawPuzzle[], seen: Set<string>) {
  const c = new Chess()
  play.newGame()
  const prevEval: (number | null)[] = []
  let lastTo: string | null = null
  let cooldown = 0
  while (!c.isGameOver() && c.history().length < 150) {
    const ply = c.history().length
    const fen = c.fen()
    // screen
    let screened: 'attack' | 'defense' | null = null
    let sc: { best: number | null; second: number | null; mate?: number } | null = null
    if (ply >= 6) {
      const r = await analysis.search(fen, { depth: 10, multipv: 2, timeoutMs: 30000 })
      const best = stmScore(r.lines[0], fen); const second = stmScore(r.lines[1], fen)
      sc = { best, second, mate: r.lines[0]?.mate }
      const prev = prevEval[ply - 1]
      if (best !== null) {
        if (sc.mate !== undefined && sc.mate > 0 && sc.mate <= 4 && (prev == null || prev < 400)) screened = 'attack'
        else if (best >= 250 && (second === null || best - second >= 200) && (prev == null || prev <= 100)) screened = 'attack'
        else if (best >= -100 && second !== null && second <= -300 && prev != null && prev >= -100 && c.isCheck() === false) screened = 'defense'
      }
      prevEval[ply] = best
      if (cooldown > 0) { cooldown--; screened = null }
      if (screened && !seen.has(boardKey(fen))) {
        const p = await verifyAndBuild(analysis, fen, lastTo, screened)
        if (p) {
          seen.add(boardKey(fen))
          cooldown = 12
          found.push(p)
          console.log(`  + ${p.goal}${p.mateIn ?? ''} [${p.themes.join(',')}] rating ${p.rating}`)
        }
      }
    }
    // move: sound opening via top-3 random choice, later weakened engine for blunders
    if (ply < 8) {
      const r = await play.search(fen, { depth: 6, multipv: 4 })
      const pool = r.lines.filter((l) => l.pv[0])
      const pick = pool[Math.floor(rand() * pool.length)]?.pv[0] ?? r.bestmove!
      lastTo = pick.slice(2, 4)
      applyUci(c, pick)
    } else {
      play.setOption('UCI_LimitStrength', true)
      play.setOption('UCI_Elo', 1320)
      play.setOption('Skill Level', 20)
      const r = await play.search(fen, { depth: 3, movetime: 25, multipv: 1 })
      let uci = r.bestmove
      if (!uci || rand() < 0.12) {
        const legal = c.moves({ verbose: true })
        const m = legal[Math.floor(rand() * legal.length)]
        uci = m.from + m.to + (m.promotion ?? '')
      }
      lastTo = uci.slice(2, 4)
      applyUci(c, uci)
    }
  }
}

function randomEndgame(): string | null {
  const squares: string[] = []
  for (const f of 'abcdefgh') for (let r = 1; r <= 8; r++) squares.push(f + r)
  const used = new Set<string>()
  const place = (pawn = false) => {
    for (let i = 0; i < 100; i++) {
      const sq = squares[Math.floor(rand() * 64)]
      if (used.has(sq)) continue
      if (pawn && (sq[1] === '1' || sq[1] === '8')) continue
      used.add(sq); return sq
    }
    return null
  }
  const board: Record<string, string> = {}
  const extras = ['r', 'n', 'b', 'q']
  for (const color of ['w', 'b'] as const) {
    const up = (ch: string) => (color === 'w' ? ch.toUpperCase() : ch)
    const k = place(); if (!k) return null
    board[k] = up('k')
    const nPawns = Math.floor(rand() * 4)
    for (let i = 0; i < nPawns; i++) { const sq = place(true); if (sq) board[sq] = up('p') }
    const nPieces = Math.floor(rand() * 3)
    for (let i = 0; i < nPieces; i++) {
      const t = extras[Math.floor(rand() * (rand() < 0.15 ? 4 : 3))]
      const sq = place(); if (sq) board[sq] = up(t)
    }
  }
  let fen = ''
  for (let r = 8; r >= 1; r--) {
    let empty = 0
    for (const f of 'abcdefgh') {
      const p = board[f + r]
      if (!p) empty++
      else { if (empty) fen += empty; empty = 0; fen += p }
    }
    if (empty) fen += empty
    if (r > 1) fen += '/'
  }
  const turn = rand() < 0.5 ? 'w' : 'b'
  fen += ` ${turn} - - 0 40`
  try {
    const c = new Chess(fen)
    const other = turn === 'w' ? 'b' : 'w'
    const ek = c.board().flat().find((p) => p && p.type === 'k' && p.color === other)!
    if (c.isAttacked(ek.square, turn)) return null // opponent king in check on our move = illegal
    return fen
  } catch { return null }
}

async function endgameMode(analysis: UciEngine, count: number, found: RawPuzzle[], seen: Set<string>) {
  for (let i = 0; i < count; i++) {
    const fen = randomEndgame()
    if (!fen || seen.has(boardKey(fen))) continue
    const c = new Chess(fen)
    if (c.isGameOver()) continue
    const r = await analysis.search(fen, { depth: 10, multipv: 2, timeoutMs: 30000 })
    const best = stmScore(r.lines[0], fen); const second = stmScore(r.lines[1], fen)
    if (best === null) continue
    const mate = r.lines[0].mate
    const ok = (mate !== undefined && mate > 0 && mate <= 4) || (best >= 250 && (second === null || best - second >= 200))
    if (!ok) continue
    const p = await verifyAndBuild(analysis, fen, null, 'attack')
    if (p) { seen.add(boardKey(fen)); found.push(p); console.log(`  + endgame ${p.goal}${p.mateIn ?? ''} [${p.themes.join(',')}] ${p.rating}`) }
    if (i % 20 === 0) writeFileSync(outArg, JSON.stringify(found, null, 1))
  }
}

async function main() {
  const games = Number(gamesArg)
  const play = await createNodeEngine()
  const analysis = await createNodeEngine()
  await setFull(analysis)
  const found: RawPuzzle[] = []
  const seen = new Set<string>()
  if (process.argv[5] === 'endgame') {
    await endgameMode(analysis, games, found, seen)
    writeFileSync(outArg, JSON.stringify(found, null, 1)); play.terminate(); analysis.terminate()
    console.log(`done: ${found.length} puzzles -> ${outArg}`); process.exit(0)
  }
  for (let g = 0; g < games; g++) {
    console.log(`game ${g + 1}/${games} (found ${found.length})`)
    try { await playGame(play, analysis, found, seen) } catch (e) { console.log('game aborted:', String(e).slice(0, 80)) }
    writeFileSync(outArg, JSON.stringify(found, null, 1))
  }
  play.terminate(); analysis.terminate()
  console.log(`done: ${found.length} puzzles -> ${outArg}`)
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
