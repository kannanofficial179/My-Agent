import type { Rng } from '../shared/rng'
import { shuffle } from '../shared/rng'

export type Level = 'beginner' | 'intermediate' | 'expert'
export const CONFIGS: Record<Level, { w: number; h: number; mines: number }> = {
  beginner: { w: 9, h: 9, mines: 10 }, intermediate: { w: 16, h: 16, mines: 40 }, expert: { w: 30, h: 16, mines: 99 },
}
export const HIDDEN = 0, REVEALED = 1, FLAGGED = 2

export interface Board {
  w: number; h: number; mines: number
  mine: boolean[] | null          // null until the first reveal (first-click safety)
  state: number[]
  status: 'ready' | 'playing' | 'won' | 'lost'
  revealed: number
  hit: number                     // index of the mine that was triggered, or -1
}

export const newBoard = (level: Level): Board => { const c = CONFIGS[level]; return { ...c, mine: null, state: new Array(c.w * c.h).fill(HIDDEN), status: 'ready', revealed: 0, hit: -1 } }

export function neighbors(w: number, h: number, i: number): number[] {
  const x = i % w, y = Math.floor(i / w), out: number[] = []
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue
    const nx = x + dx, ny = y + dy
    if (nx >= 0 && nx < w && ny >= 0 && ny < h) out.push(ny * w + nx)
  }
  return out
}

/** Place mines avoiding the first-clicked cell and (when possible) all of its neighbours. */
export function placeMines(w: number, h: number, mines: number, safe: number, rng: Rng): boolean[] {
  const total = w * h
  let forbidden = new Set([safe, ...neighbors(w, h, safe)])
  if (total - forbidden.size < mines) forbidden = new Set([safe])
  const cells = shuffle(rng, Array.from({ length: total }, (_, i) => i).filter((i) => !forbidden.has(i)))
  const m = new Array(total).fill(false)
  for (let k = 0; k < mines; k++) m[cells[k]] = true
  return m
}

export const adjacentMines = (b: Board, i: number) => (b.mine ? neighbors(b.w, b.h, i).filter((j) => b.mine![j]).length : 0)
export const flagsUsed = (b: Board) => b.state.filter((s) => s === FLAGGED).length

const clone = (b: Board): Board => ({ ...b, state: b.state.slice() })

export function reveal(board: Board, i: number, rng: Rng): Board {
  if (board.status === 'won' || board.status === 'lost') return board
  if (board.state[i] !== HIDDEN) return board
  const b = clone(board)
  if (!b.mine) { b.mine = placeMines(b.w, b.h, b.mines, i, rng); b.status = 'playing' }
  if (b.mine[i]) { b.status = 'lost'; b.hit = i; for (let k = 0; k < b.mine.length; k++) if (b.mine[k] && b.state[k] !== FLAGGED) b.state[k] = REVEALED; return b }
  const stack = [i]
  while (stack.length) {
    const c = stack.pop()!
    if (b.state[c] !== HIDDEN) continue
    b.state[c] = REVEALED; b.revealed++
    if (adjacentMines(b, c) === 0) for (const n of neighbors(b.w, b.h, c)) if (b.state[n] === HIDDEN) stack.push(n)
  }
  if (b.revealed === b.w * b.h - b.mines) { b.status = 'won'; for (let k = 0; k < b.mine.length; k++) if (b.mine[k]) b.state[k] = FLAGGED }
  return b
}

export function toggleFlag(board: Board, i: number): Board {
  if (board.status === 'won' || board.status === 'lost' || board.state[i] === REVEALED) return board
  const b = clone(board); b.state[i] = b.state[i] === FLAGGED ? HIDDEN : FLAGGED; return b
}

/** Reveal all unflagged neighbours of a revealed number whose flag count matches it. */
export function chord(board: Board, i: number, rng: Rng): Board {
  if (board.status !== 'playing' || board.state[i] !== REVEALED) return board
  const ns = neighbors(board.w, board.h, i)
  if (ns.filter((n) => board.state[n] === FLAGGED).length !== adjacentMines(board, i)) return board
  let b = board
  for (const n of ns) if (b.state[n] === HIDDEN) b = reveal(b, n, rng)
  return b
}
