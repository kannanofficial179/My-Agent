import { type Rng, shuffle } from '../shared/rng'

export interface Spec { n: number; br: number; bc: number }   // box = br rows × bc columns
export const SPECS: Record<number, Spec> = { 4: { n: 4, br: 2, bc: 2 }, 6: { n: 6, br: 2, bc: 3 }, 9: { n: 9, br: 3, bc: 3 } }
export type Level = 'easy' | 'medium' | 'hard' | 'expert'
export const LEVELS: Level[] = ['easy', 'medium', 'hard', 'expert']
const CLUES: Record<number, Record<Level, number>> = {
  4: { easy: 10, medium: 8, hard: 7, expert: 6 },
  6: { easy: 24, medium: 20, hard: 17, expert: 15 },
  9: { easy: 42, medium: 36, hard: 30, expert: 26 },
}

export const row = (s: Spec, i: number) => Math.floor(i / s.n)
export const col = (s: Spec, i: number) => i % s.n
export const box = (s: Spec, i: number) => Math.floor(row(s, i) / s.br) * (s.n / s.bc) + Math.floor(col(s, i) / s.bc)

/** All units (rows, columns, boxes) as index lists. */
export function units(s: Spec): number[][] {
  const u: number[][] = []
  for (let r = 0; r < s.n; r++) u.push(Array.from({ length: s.n }, (_, c) => r * s.n + c))
  for (let c = 0; c < s.n; c++) u.push(Array.from({ length: s.n }, (_, r) => r * s.n + c))
  const boxes = new Map<number, number[]>()
  for (let i = 0; i < s.n * s.n; i++) { const b = box(s, i); (boxes.get(b) ?? boxes.set(b, []).get(b)!).push(i) }
  return [...u, ...boxes.values()]
}
const unitCache = new Map<number, number[][]>()
const unitsOf = (s: Spec) => unitCache.get(s.n) ?? (unitCache.set(s.n, units(s)), unitCache.get(s.n)!)

const full = (s: Spec) => (1 << s.n) - 1
const bitCount = (m: number) => { let c = 0; while (m) { m &= m - 1; c++ } return c }

/** Candidate bitmask (bit v-1 ⇒ value v) for an empty cell given the current filled values. */
export function candidates(s: Spec, g: number[], i: number): number {
  let used = 0
  for (const u of unitsContaining(s, i)) for (const j of u) if (g[j]) used |= 1 << (g[j] - 1)
  return full(s) & ~used
}
const containing = new Map<string, number[][]>()
function unitsContaining(s: Spec, i: number): number[][] {
  const k = `${s.n}:${i}`
  let r = containing.get(k)
  if (!r) { r = unitsOf(s).filter((u) => u.includes(i)); containing.set(k, r) }
  return r
}

/** Count solutions (up to `limit`) with MRV backtracking. Optionally randomised for generation. */
export function countSolutions(s: Spec, grid: number[], limit = 2, rng?: Rng, outFirst?: number[]): number {
  const g = grid.slice()
  let count = 0
  const rec = (): void => {
    if (count >= limit) return
    let best = -1, bestMask = 0, bestN = 99
    for (let i = 0; i < g.length; i++) {
      if (g[i]) continue
      const m = candidates(s, g, i)
      const c = bitCount(m)
      if (c === 0) return
      if (c < bestN) { best = i; bestMask = m; bestN = c; if (c === 1) break }
    }
    if (best < 0) { count++; if (count === 1 && outFirst) for (let k = 0; k < g.length; k++) outFirst[k] = g[k]; return }
    let vals: number[] = []
    for (let v = 1; v <= s.n; v++) if (bestMask & (1 << (v - 1))) vals.push(v)
    if (rng) vals = shuffle(rng, vals)
    for (const v of vals) { g[best] = v; rec(); if (count >= limit) break }
    g[best] = 0
  }
  rec()
  return count
}

export function generateSolved(s: Spec, rng: Rng): number[] {
  const out = new Array(s.n * s.n).fill(0)
  const empty = new Array(s.n * s.n).fill(0)
  countSolutions(s, empty, 1, rng, out)
  return out
}

export interface Puzzle { spec: Spec; level: Level; puzzle: number[]; solution: number[] }

export function generate(n: 4 | 6 | 9, level: Level, rng: Rng): Puzzle {
  const spec = SPECS[n]
  const solution = generateSolved(spec, rng)
  const puzzle = solution.slice()
  const target = CLUES[n][level]
  let clues = puzzle.length
  for (const i of shuffle(rng, Array.from({ length: puzzle.length }, (_, k) => k))) {
    if (clues <= target) break
    const keep = puzzle[i]
    puzzle[i] = 0
    if (countSolutions(spec, puzzle, 2) === 1) clues--
    else puzzle[i] = keep
  }
  return { spec, level, puzzle, solution }
}

export function isValidSolution(s: Spec, g: number[]): boolean {
  if (g.some((v) => v < 1 || v > s.n)) return false
  for (const u of unitsOf(s)) { let seen = 0; for (const i of u) seen |= 1 << (g[i] - 1); if (seen !== full(s)) return false }
  return true
}

/** Indices whose value duplicates another value in a row, column or box. */
export function conflicts(s: Spec, g: number[]): Set<number> {
  const bad = new Set<number>()
  for (const u of unitsOf(s)) {
    const seen = new Map<number, number>()
    for (const i of u) {
      if (!g[i]) continue
      if (seen.has(g[i])) { bad.add(i); bad.add(seen.get(g[i])!) } else seen.set(g[i], i)
    }
  }
  return bad
}

export const mistakesVs = (g: number[], solution: number[]) => g.map((v, i) => (v && v !== solution[i] ? i : -1)).filter((i) => i >= 0)

export type Technique = 'naked-single' | 'hidden-single' | 'reveal' | 'fix'
export interface Hint { idx: number; value: number; technique: Technique; explanation: string }

const cellName = (s: Spec, i: number) => `row ${row(s, i) + 1}, column ${col(s, i) + 1}`
const unitName = (s: Spec, ui: number) => (ui < s.n ? `row ${ui + 1}` : ui < 2 * s.n ? `column ${ui - s.n + 1}` : `box ${ui - 2 * s.n + 1}`)

/** One logical step (naked/hidden single) from the filled values. */
export function logicStep(s: Spec, g: number[]): Hint | null {
  for (let i = 0; i < g.length; i++) {
    if (g[i]) continue
    const m = candidates(s, g, i)
    if (bitCount(m) === 1) { const v = Math.log2(m) + 1; return { idx: i, value: v, technique: 'naked-single', explanation: `${cellName(s, i)} can only be ${v}: every other number already appears in its row, column or box.` } }
  }
  const us = unitsOf(s)
  for (let ui = 0; ui < us.length; ui++) {
    for (let v = 1; v <= s.n; v++) {
      if (us[ui].some((i) => g[i] === v)) continue
      const spots = us[ui].filter((i) => !g[i] && candidates(s, g, i) & (1 << (v - 1)))
      if (spots.length === 1) return { idx: spots[0], value: v, technique: 'hidden-single', explanation: `In ${unitName(s, ui)}, the number ${v} has only one possible cell left — ${cellName(s, spots[0])}.` }
    }
  }
  return null
}

/** Hint for the current board: fixes mistakes first, then a logical step, else reveals a cell. */
export function findHint(s: Spec, g: number[], solution: number[]): Hint | null {
  const wrong = mistakesVs(g, solution)
  if (wrong.length) return { idx: wrong[0], value: solution[wrong[0]], technique: 'fix', explanation: `The ${g[wrong[0]]} in ${cellName(s, wrong[0])} breaks the solution — it should be ${solution[wrong[0]]}.` }
  const step = logicStep(s, g)
  if (step && solution[step.idx] === step.value) return step
  const empty = g.findIndex((v) => !v)
  if (empty < 0) return null
  return { idx: empty, value: solution[empty], technique: 'reveal', explanation: `No simple single is available. ${cellName(s, empty)} is ${solution[empty]} (found by deeper search).` }
}

export interface SolutionReport { solvedByLogic: boolean; naked: number; hidden: number; guessed: number; text: string }
/** Solves with logic only and reports which techniques were needed. */
export function explainSolution(p: Puzzle): SolutionReport {
  const g = p.puzzle.slice()
  let naked = 0, hidden = 0
  for (;;) {
    const st = logicStep(p.spec, g)
    if (!st) break
    g[st.idx] = st.value
    if (st.technique === 'naked-single') naked++; else hidden++
  }
  const guessed = g.filter((v) => !v).length
  const solvedByLogic = guessed === 0
  const text = solvedByLogic
    ? `This puzzle can be solved without guessing: ${naked} cells follow from naked singles (only one number fits) and ${hidden} from hidden singles (a number fits only one cell in a row, column or box).`
    : `Logic alone (naked and hidden singles) fills ${naked + hidden} cells; the remaining ${guessed} need deeper reasoning such as pairs or trial and error. The grid still has exactly one solution.`
  return { solvedByLogic, naked, hidden, guessed, text }
}

export const emptyNotes = (s: Spec) => new Array(s.n * s.n).fill(0) as number[]
export const clueCount = (g: number[]) => g.filter(Boolean).length
