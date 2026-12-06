import { mulberry32 } from '../shared/rng'

export type Dir = 'up' | 'down' | 'left' | 'right'
export interface Tile { id: number; v: number; r: number; c: number; merged?: boolean; fresh?: boolean }
export interface State {
  size: number; tiles: Tile[]; ghosts: Tile[]; score: number; seed: number; steps: number; nextId: number
  won: boolean; over: boolean; keepGoing: boolean
}

/** Spawn is a pure function of (seed, steps) so a saved game replays identically. */
function spawn(s: State): State {
  const taken = new Set(s.tiles.map((t) => t.r * s.size + t.c))
  const empty = Array.from({ length: s.size * s.size }, (_, i) => i).filter((i) => !taken.has(i))
  if (!empty.length) return s
  const rng = mulberry32(s.seed + s.steps * 7919)
  const cell = empty[Math.floor(rng() * empty.length)]
  const v = rng() < 0.9 ? 2 : 4
  return { ...s, tiles: [...s.tiles, { id: s.nextId, v, r: Math.floor(cell / s.size), c: cell % s.size, fresh: true }], nextId: s.nextId + 1 }
}

export function newGame(seed: number, size = 4): State {
  let s: State = { size, tiles: [], ghosts: [], score: 0, seed, steps: 0, nextId: 1, won: false, over: false, keepGoing: false }
  s = spawn(s); s = { ...s, steps: 1 }; s = spawn(s)
  return { ...s, steps: 2 }
}

export const canMove = (s: State): boolean => {
  if (s.tiles.length < s.size * s.size) return true
  const g = grid(s)
  for (let r = 0; r < s.size; r++) for (let c = 0; c < s.size; c++) {
    const v = g[r][c]!.v
    if (c + 1 < s.size && g[r][c + 1]!.v === v) return true
    if (r + 1 < s.size && g[r + 1][c]!.v === v) return true
  }
  return false
}
function grid(s: State): (Tile | null)[][] {
  const g: (Tile | null)[][] = Array.from({ length: s.size }, () => new Array(s.size).fill(null))
  for (const t of s.tiles) g[t.r][t.c] = t
  return g
}

/** Slide in a direction. Returns null when nothing moves (an invalid move spawns nothing and costs nothing). */
export function move(s: State, dir: Dir): State | null {
  const n = s.size
  const g = grid(s)
  // map (line index, position along line) → (r, c) so every direction reuses the same "slide toward 0" code
  const at = (line: number, k: number): [number, number] =>
    dir === 'left' ? [line, k] : dir === 'right' ? [line, n - 1 - k] : dir === 'up' ? [k, line] : [n - 1 - k, line]
  const out: Tile[] = [], ghosts: Tile[] = []
  let gained = 0, changed = false
  for (let line = 0; line < n; line++) {
    const seq: Tile[] = []
    for (let k = 0; k < n; k++) { const [r, c] = at(line, k); if (g[r][c]) seq.push(g[r][c]!) }
    let pos = 0
    for (let i = 0; i < seq.length; i++) {
      const [r, c] = at(line, pos)
      const a = seq[i]
      if (i + 1 < seq.length && seq[i + 1].v === a.v) {
        const b = seq[i + 1]
        const nv = a.v * 2; gained += nv
        out.push({ id: a.id, v: nv, r, c, merged: true })
        ghosts.push({ ...b, r, c })
        if (a.r !== r || a.c !== c || b.r !== r || b.c !== c) changed = true
        changed = true
        i++
      } else {
        out.push({ id: a.id, v: a.v, r, c })
        if (a.r !== r || a.c !== c) changed = true
      }
      pos++
    }
  }
  if (!changed) return null
  let next: State = { ...s, tiles: out, ghosts, score: s.score + gained, steps: s.steps + 1 }
  next = spawn(next)
  const won = s.won || next.tiles.some((t) => t.v >= 2048)
  return { ...next, won, over: !canMove(next) }
}

export const maxTile = (s: State) => Math.max(0, ...s.tiles.map((t) => t.v))
export const toGrid = (s: State): number[][] => { const g = Array.from({ length: s.size }, () => new Array(s.size).fill(0)); for (const t of s.tiles) g[t.r][t.c] = t.v; return g }

/** Pure line-merge helper used for testing the core rule: slide toward index 0. */
export function mergeLine(line: number[]): { line: number[]; gained: number } {
  const vals = line.filter(Boolean); const out: number[] = []; let gained = 0
  for (let i = 0; i < vals.length; i++) { if (vals[i] === vals[i + 1]) { out.push(vals[i] * 2); gained += vals[i] * 2; i++ } else out.push(vals[i]) }
  while (out.length < line.length) out.push(0)
  return { line: out, gained }
}
