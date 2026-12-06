import type { Rng } from '../shared/rng'
import { shuffle } from '../shared/rng'

export const press = (n: number, cells: boolean[], i: number): boolean[] => {
  const out = cells.slice(); const r = Math.floor(i / n), c = i % n
  for (const [dr, dc] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < n && cc >= 0 && cc < n) out[rr * n + cc] = !out[rr * n + cc] }
  return out
}
export const isSolved = (cells: boolean[]) => cells.every((c) => !c)

/** Random solvable start: press random distinct cells on an all-off board. */
export function scramble(n: number, presses: number, rng: Rng): boolean[] {
  let cells = new Array(n * n).fill(false)
  for (const i of shuffle(rng, Array.from({ length: n * n }, (_, k) => k)).slice(0, presses)) cells = press(n, cells, i)
  return isSolved(cells) ? scramble(n, presses + 1, rng) : cells
}

/**
 * Minimum-press solution via Gaussian elimination over GF(2). Pressing is commutative and
 * self-inverse, so a solution is a *set* of cells. Returns null if the position is unsolvable.
 */
export function solve(n: number, cells: boolean[]): number[] | null {
  const N = n * n
  // Augmented matrix rows = lights, columns = presses, last column = current state.
  const A: number[][] = Array.from({ length: N }, (_, r) => {
    const row = new Array(N + 1).fill(0)
    const lr = Math.floor(r / n), lc = r % n
    for (const [dr, dc] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const rr = lr + dr, cc = lc + dc; if (rr >= 0 && rr < n && cc >= 0 && cc < n) row[rr * n + cc] = 1 }
    row[N] = cells[r] ? 1 : 0
    return row
  })
  const pivotCol: number[] = []
  let rank = 0
  for (let c = 0; c < N && rank < N; c++) {
    let p = rank; while (p < N && !A[p][c]) p++
    if (p === N) continue
    ;[A[rank], A[p]] = [A[p], A[rank]]
    for (let r = 0; r < N; r++) if (r !== rank && A[r][c]) for (let k = c; k <= N; k++) A[r][k] ^= A[rank][k]
    pivotCol.push(c); rank++
  }
  for (let r = rank; r < N; r++) if (A[r][N]) return null
  const free = Array.from({ length: N }, (_, c) => c).filter((c) => !pivotCol.includes(c))
  let best: number[] | null = null
  for (let mask = 0; mask < 1 << free.length; mask++) {
    const x = new Array(N).fill(0)
    free.forEach((f, k) => { x[f] = (mask >> k) & 1 })
    for (let r = rank - 1; r >= 0; r--) { let v = A[r][N]; for (const f of free) v ^= A[r][f] & x[f]; x[pivotCol[r]] = v }
    const sol = x.map((v, i) => (v ? i : -1)).filter((i) => i >= 0)
    if (!best || sol.length < best.length) best = sol
  }
  return best
}
