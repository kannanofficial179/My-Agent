import type { Rng } from '../shared/rng'
import { pick } from '../shared/rng'

export const solvedTiles = (n: number) => Array.from({ length: n * n }, (_, i) => (i === n * n - 1 ? 0 : i + 1))
export const isSolved = (t: number[]) => t.every((v, i) => v === (i === t.length - 1 ? 0 : i + 1))

export function inversions(t: number[]): number {
  const a = t.filter(Boolean); let c = 0
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) if (a[i] > a[j]) c++
  return c
}
/** Classic solvability test for an n×n sliding puzzle with the gap at 0. */
export function isSolvable(n: number, t: number[]): boolean {
  const inv = inversions(t)
  if (n % 2 === 1) return inv % 2 === 0
  const rowFromBottom = n - Math.floor(t.indexOf(0) / n)
  return (inv + rowFromBottom) % 2 === 1
}

export const adjacent = (n: number, a: number, b: number) => { const ar = Math.floor(a / n), ac = a % n, br = Math.floor(b / n), bc = b % n; return Math.abs(ar - br) + Math.abs(ac - bc) === 1 }
export const legalTiles = (n: number, t: number[]) => { const z = t.indexOf(0); return t.map((_, i) => i).filter((i) => adjacent(n, i, z)) }
/** Slide the tile at index i into the gap. Returns null if it is not adjacent to the gap. */
export function slide(n: number, t: number[], i: number): number[] | null {
  const z = t.indexOf(0)
  if (!adjacent(n, i, z)) return null
  const o = t.slice(); o[z] = o[i]; o[i] = 0; return o
}

/** Shuffle by random legal moves from the solved state — solvable by construction. */
export function shuffled(n: number, moves: number, rng: Rng): number[] {
  let t = solvedTiles(n), prevGap = -1
  for (let k = 0; k < moves; k++) {
    const gap = t.indexOf(0)
    const opts = legalTiles(n, t).filter((i) => i !== prevGap)
    const i = pick(rng, opts); prevGap = gap; t = slide(n, t, i)!
  }
  if (isSolved(t)) return shuffled(n, moves + 1, rng)
  return t
}

const manhattan = (n: number, t: number[]) => { let d = 0; t.forEach((v, i) => { if (v) { const g = v - 1; d += Math.abs(Math.floor(g / n) - Math.floor(i / n)) + Math.abs((g % n) - (i % n)) } }); return d }

/** Next tile to slide: exact (IDA*) when the node budget allows, otherwise a Manhattan-greedy suggestion. */
export function hint(n: number, t: number[], budget = 250000): { index: number; exact: boolean } | null {
  if (isSolved(t)) return null
  let nodes = 0, found: number | null = null
  const dfs = (b: number[], g: number, limit: number, lastGap: number, first: number | null): number => {
    const f = g + manhattan(n, b)
    if (f > limit) return f
    if (manhattan(n, b) === 0) { found = first; return -1 }
    if (++nodes > budget) return Infinity
    let min = Infinity
    const gap = b.indexOf(0)
    for (const i of legalTiles(n, b)) {
      if (i === lastGap) continue
      const r = dfs(slide(n, b, i)!, g + 1, limit, gap, first ?? i)
      if (r === -1) return -1
      if (r < min) min = r
    }
    return min
  }
  let limit = manhattan(n, t)
  while (nodes <= budget) { const r = dfs(t, 0, limit, -1, null); if (r === -1 && found !== null) return { index: found, exact: true }; if (!isFinite(r)) break; limit = r }
  let best = -1, bestD = Infinity
  for (const i of legalTiles(n, t)) { const d = manhattan(n, slide(n, t, i)!); if (d < bestD) { bestD = d; best = i } }
  return { index: best, exact: false }
}
