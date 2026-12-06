import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js'

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
export const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
export const PIECE_NAME: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }
export const FILES = 'abcdefgh'

export type Result = '1-0' | '0-1' | '1/2-1/2' | '*'
export type EndReason =
  | 'checkmate' | 'stalemate' | 'insufficient' | 'threefold' | 'fifty'
  | 'timeout' | 'resignation' | 'agreement' | null

export interface Status {
  over: boolean
  result: Result
  reason: EndReason
  check: boolean
}

export function gameStatus(c: Chess): Status {
  const check = c.isCheck()
  if (c.isCheckmate()) return { over: true, result: c.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate', check }
  if (c.isStalemate()) return { over: true, result: '1/2-1/2', reason: 'stalemate', check }
  if (c.isInsufficientMaterial()) return { over: true, result: '1/2-1/2', reason: 'insufficient', check }
  if (c.isThreefoldRepetition()) return { over: true, result: '1/2-1/2', reason: 'threefold', check }
  if (c.isDrawByFiftyMoves()) return { over: true, result: '1/2-1/2', reason: 'fifty', check }
  return { over: false, result: '*', reason: null, check }
}

export function reasonText(reason: EndReason, result: Result): string {
  switch (reason) {
    case 'checkmate': return `Checkmate — ${result === '1-0' ? 'White' : 'Black'} wins`
    case 'stalemate': return 'Draw by stalemate'
    case 'insufficient': return 'Draw — insufficient material'
    case 'threefold': return 'Draw by threefold repetition'
    case 'fifty': return 'Draw by the fifty-move rule'
    case 'timeout': return `${result === '1-0' ? 'White' : 'Black'} wins on time`
    case 'resignation': return `${result === '1-0' ? 'White' : 'Black'} wins by resignation`
    case 'agreement': return 'Draw by agreement'
    default: return 'In progress'
  }
}

export const opposite = (c: Color): Color => (c === 'w' ? 'b' : 'w')

/** Apply a UCI move (e2e4, e7e8q) to a Chess instance. Returns the Move or null if illegal. */
export function applyUci(c: Chess, uci: string): Move | null {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null
  try {
    return c.move({ from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, promotion: uci[4] })
  } catch {
    return null
  }
}

export function uciOf(m: { from: string; to: string; promotion?: string }): string {
  return m.from + m.to + (m.promotion ?? '')
}

/** SAN of a UCI move in a given position, or null if illegal. Does not mutate. */
export function uciToSan(fen: string, uci: string): string | null {
  const c = new Chess(fen)
  return applyUci(c, uci)?.san ?? null
}

/** Convert a UCI principal variation to SAN, stopping at the first illegal move. */
export function pvToSan(fen: string, pv: string[], max = 8): string[] {
  const c = new Chess(fen)
  const out: string[] = []
  for (const u of pv.slice(0, max)) {
    const m = applyUci(c, u)
    if (!m) break
    out.push(m.san)
  }
  return out
}

/** Format SAN list with move numbers starting from a FEN, e.g. "12. Nxe5 Qd4 13. Nf3". */
export function formatLine(fen: string, sans: string[]): string {
  const parts = fen.split(' ')
  let white = parts[1] === 'w'
  let n = Number(parts[5] ?? 1)
  return sans
    .map((s, i) => {
      let pre = ''
      if (white) pre = `${n}. `
      else if (i === 0) pre = `${n}… `
      if (!white) n++
      white = !white
      return pre + s
    })
    .join(' ')
}

export function pieceCount(c: Chess) {
  let w = 0, b = 0
  for (const row of c.board()) for (const p of row) if (p && p.type !== 'k') (p.color === 'w' ? (w += PIECE_VALUE[p.type]) : (b += PIECE_VALUE[p.type]))
  return { w, b }
}

/** Material difference from White's perspective, in pawns. */
export function materialDiff(c: Chess): number {
  const { w, b } = pieceCount(c)
  return w - b
}

/** Non-pawn, non-king material of both sides combined. */
export function nonPawnMaterial(c: Chess): number {
  let t = 0
  for (const row of c.board()) for (const p of row) if (p && p.type !== 'k' && p.type !== 'p') t += PIECE_VALUE[p.type]
  return t
}

export function gamePhase(c: Chess, ply: number): 'opening' | 'middlegame' | 'endgame' {
  if (nonPawnMaterial(c) <= 24) return 'endgame'
  if (ply <= 20) return 'opening'
  return 'middlegame'
}

/** The same position with the other side to move (en-passant cleared). Used to ask "what would the opponent threaten?" */
export function flipTurn(fen: string): string {
  const p = fen.split(' ')
  p[1] = p[1] === 'w' ? 'b' : 'w'
  p[3] = '-'
  return p.join(' ')
}

export interface Hanging { square: Square; type: PieceSymbol; color: Color }

/**
 * Pieces of `color` that can be won by a simple capture: attacked and either
 * undefended or attacked by a cheaper piece. (A one-step heuristic, not full SEE.)
 */
export function hangingPieces(fen: string, color: Color): Hanging[] {
  const c = new Chess(fen)
  const out: Hanging[] = []
  const board = c.board()
  for (const row of board) {
    for (const p of row) {
      if (!p || p.color !== color || p.type === 'k') continue
      const atk = c.attackers(p.square, opposite(color))
      if (!atk.length) continue
      const def = c.attackers(p.square, color)
      const cheapest = Math.min(...atk.map((s) => PIECE_VALUE[c.get(s)!.type] || 100))
      if (!def.length || cheapest < PIECE_VALUE[p.type]) out.push({ square: p.square, type: p.type, color })
    }
  }
  return out
}

/** Squares attacked by `color` (squares that at least one of its pieces attacks). */
export function attackedSquares(fen: string, color: Color): Square[] {
  const c = new Chess(fen)
  const out: Square[] = []
  for (let r = 1; r <= 8; r++) for (const f of FILES) {
    const sq = `${f}${r}` as Square
    if (c.isAttacked(sq, color)) out.push(sq)
  }
  return out
}

const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
const sqAt = (f: number, r: number) => (f < 0 || f > 7 || r < 0 || r > 7 ? null : (`${FILES[f]}${r + 1}` as Square))

export interface Pin { pinned: Square; pinner: Square; to: Square; absolute: boolean }

/** Pieces of `victim` colour pinned (or skewered) by sliders of the other colour, scanning rays from every slider. */
export function findLineAttacks(fen: string, attacker: Color): { pins: Pin[]; skewers: Pin[] } {
  const c = new Chess(fen)
  const pins: Pin[] = []
  const skewers: Pin[] = []
  for (const row of c.board()) {
    for (const p of row) {
      if (!p || p.color !== attacker || !['b', 'r', 'q'].includes(p.type)) continue
      const f0 = FILES.indexOf(p.square[0]); const r0 = Number(p.square[1]) - 1
      for (const [df, dr] of DIRS) {
        const diag = df !== 0 && dr !== 0
        if (p.type === 'b' && !diag) continue
        if (p.type === 'r' && diag) continue
        let f = f0 + df, r = r0 + dr
        let first: { sq: Square; t: PieceSymbol } | null = null
        while (true) {
          const s = sqAt(f, r)
          if (!s) break
          const q = c.get(s)
          if (q) {
            if (q.color === attacker) break
            if (!first) first = { sq: s, t: q.type }
            else {
              // second enemy piece on the ray
              if (q.type === 'k') pins.push({ pinned: first.sq, pinner: p.square, to: s, absolute: true })
              else if (PIECE_VALUE[q.type] > PIECE_VALUE[first.t] && first.t !== 'k') pins.push({ pinned: first.sq, pinner: p.square, to: s, absolute: false })
              else if (first.t === 'k' || PIECE_VALUE[first.t] > PIECE_VALUE[q.type]) skewers.push({ pinned: first.sq, pinner: p.square, to: s, absolute: first.t === 'k' })
              break
            }
          }
          f += df; r += dr
        }
      }
    }
  }
  return { pins, skewers }
}

/** After `move` is played, which enemy targets does the moved piece attack that are worth more than it or undefended? */
export function forkTargets(afterFen: string, moverSquare: Square, moverColor: Color): Square[] {
  const c = new Chess(afterFen)
  const mover = c.get(moverSquare)
  if (!mover) return []
  const targets: Square[] = []
  const enemy = opposite(moverColor)
  for (const row of c.board()) {
    for (const p of row) {
      if (!p || p.color !== enemy) continue
      if (!c.attackers(p.square, moverColor).includes(moverSquare)) continue
      const defended = c.attackers(p.square, enemy).length > 0
      if (p.type === 'k' || PIECE_VALUE[p.type] > PIECE_VALUE[mover.type] || !defended) targets.push(p.square)
    }
  }
  return targets
}

export function sideName(c: Color) { return c === 'w' ? 'White' : 'Black' }

export function pgnWithHeaders(headers: Record<string, string>, history: Move[] | string[], startFen?: string): string {
  const c = new Chess(startFen && startFen !== START_FEN ? startFen : undefined)
  if (startFen && startFen !== START_FEN) { c.setHeader('SetUp', '1'); c.setHeader('FEN', startFen) }
  for (const m of history) {
    const san = typeof m === 'string' ? m : m.san
    c.move(san)
  }
  for (const [k, v] of Object.entries(headers)) c.setHeader(k, v)
  return c.pgn()
}
