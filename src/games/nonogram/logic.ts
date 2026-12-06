import type { Rng } from '../shared/rng'

export const UNKNOWN = -1, EMPTY = 0, FILLED = 1
export type Line = number[]

export function clueOf(line: number[]): number[] {
  const out: number[] = []; let run = 0
  for (const v of line) { if (v === FILLED) run++; else if (run) { out.push(run); run = 0 } }
  if (run) out.push(run)
  return out.length ? out : [0]
}
export const rowsOf = (g: number[], n: number) => Array.from({ length: n }, (_, r) => g.slice(r * n, r * n + n))
export const colsOf = (g: number[], n: number) => Array.from({ length: n }, (_, c) => Array.from({ length: n }, (_, r) => g[r * n + c]))
export const cluesFor = (g: number[], n: number) => ({ rows: rowsOf(g, n).map(clueOf), cols: colsOf(g, n).map(clueOf) })

/** Refine a line given a clue by intersecting all arrangements that fit the known cells. null = contradiction. */
export function lineSolve(cur: Line, clue: number[]): Line | null {
  const n = cur.length
  const blocks = clue.length === 1 && clue[0] === 0 ? [] : clue
  const canFill = new Array(n).fill(false), canEmpty = new Array(n).fill(false)
  let any = false
  const path = new Array(n).fill(EMPTY)
  const place = (b: number, pos: number): void => {
    if (b === blocks.length) {
      for (let i = pos; i < n; i++) if (cur[i] === FILLED) return
      any = true
      for (let i = 0; i < n; i++) (path[i] === FILLED ? (canFill[i] = true) : (canEmpty[i] = true))
      return
    }
    const rest = blocks.slice(b + 1).reduce((a, x) => a + x + 1, 0)
    for (let s = pos; s + blocks[b] + rest <= n; s++) {
      let ok = true
      for (let i = pos; i < s && ok; i++) if (cur[i] === FILLED) ok = false
      if (!ok) break                                      // a filled cell was skipped; later starts also skip it
      for (let i = s; i < s + blocks[b] && ok; i++) if (cur[i] === EMPTY) ok = false
      const after = s + blocks[b]
      if (ok && after < n && cur[after] === FILLED) ok = false
      if (!ok) continue
      for (let i = pos; i < s; i++) path[i] = EMPTY
      for (let i = s; i < after; i++) path[i] = FILLED
      if (after < n) path[after] = EMPTY
      place(b + 1, Math.min(n, after + 1))
    }
  }
  place(0, 0)
  if (!any) return null
  return cur.map((v, i) => (v !== UNKNOWN ? v : canFill[i] && !canEmpty[i] ? FILLED : canEmpty[i] && !canFill[i] ? EMPTY : UNKNOWN))
}

export interface SolveResult { grid: number[]; solved: boolean; order: number[]; contradiction: boolean }
/** Pure line-logic solver. `order` lists cells in the order they were deduced (used for hints). */
export function solveByLogic(n: number, rows: number[][], cols: number[][], start?: number[]): SolveResult {
  const g = start ? start.slice() : new Array(n * n).fill(UNKNOWN)
  const order: number[] = []
  for (let changed = true; changed;) {
    changed = false
    for (let r = 0; r < n; r++) {
      const cur = g.slice(r * n, r * n + n); const res = lineSolve(cur, rows[r])
      if (!res) return { grid: g, solved: false, order, contradiction: true }
      res.forEach((v, c) => { if (v !== cur[c]) { g[r * n + c] = v; order.push(r * n + c); changed = true } })
    }
    for (let c = 0; c < n; c++) {
      const cur = Array.from({ length: n }, (_, r) => g[r * n + c]); const res = lineSolve(cur, cols[c])
      if (!res) return { grid: g, solved: false, order, contradiction: true }
      res.forEach((v, r) => { if (v !== cur[r]) { g[r * n + c] = v; order.push(r * n + c); changed = true } })
    }
  }
  return { grid: g, solved: g.every((v) => v !== UNKNOWN), order, contradiction: false }
}

export interface Puzzle { n: number; solution: number[]; rows: number[][]; cols: number[][]; order: number[] }
const DENSITY: Record<number, number> = { 5: 0.6, 8: 0.58, 10: 0.58, 15: 0.56 }

/** Generate a random picture whose clues are solvable by line logic alone (so the solution is unique and guess-free). */
export function generate(n: number, rng: Rng): Puzzle {
  for (let tries = 0; tries < 4000; tries++) {
    const d = (DENSITY[n] ?? 0.58) + (rng() - 0.5) * 0.12
    const g = Array.from({ length: n * n }, () => (rng() < d ? FILLED : EMPTY))
    if (rowsOf(g, n).some((r) => !r.includes(FILLED)) || colsOf(g, n).some((c) => !c.includes(FILLED))) continue
    const { rows, cols } = cluesFor(g, n)
    const res = solveByLogic(n, rows, cols)
    if (res.solved && res.grid.every((v, i) => v === g[i])) return { n, solution: g, rows, cols, order: res.order }
  }
  throw new Error('Could not generate a logic-solvable nonogram')
}

/** Player marks: 0 unknown, 1 filled, 2 crossed. */
export const isComplete = (n: number, marks: number[], rows: number[][], cols: number[][]) => {
  const g = marks.map((m) => (m === 1 ? FILLED : EMPTY))
  const c = cluesFor(g, n)
  return JSON.stringify(c.rows) === JSON.stringify(rows) && JSON.stringify(c.cols) === JSON.stringify(cols)
}
export const wrongCells = (marks: number[], solution: number[]) => marks.map((m, i) => ((m === 1 && solution[i] !== FILLED) || (m === 2 && solution[i] === FILLED) ? i : -1)).filter((i) => i >= 0)

/** Next hint: the earliest logically deducible cell the player has not marked correctly. */
export function nextHint(p: Puzzle, marks: number[]): { index: number; value: number } | null {
  for (const i of p.order) { const want = p.solution[i] === FILLED ? 1 : 2; if (marks[i] !== want) return { index: i, value: want } }
  const i = marks.findIndex((m, k) => (p.solution[k] === FILLED ? m !== 1 : m === 1)); return i < 0 ? null : { index: i, value: p.solution[i] === FILLED ? 1 : 2 }
}
