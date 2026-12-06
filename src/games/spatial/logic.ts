import type { Rng } from '../shared/rng'
import { pick, randInt, shuffle } from '../shared/rng'

export type Level = 'easy' | 'medium' | 'hard'
export type Cell = [number, number]
export const normalize = (cells: Cell[]): Cell[] => {
  const mr = Math.min(...cells.map((c) => c[0])), mc = Math.min(...cells.map((c) => c[1]))
  return cells.map(([r, c]) => [r - mr, c - mc] as Cell).sort((a, b) => a[0] - b[0] || a[1] - b[1])
}
export const rot90 = (cells: Cell[]): Cell[] => normalize(cells.map(([r, c]) => [c, -r] as Cell))
export const rotate = (cells: Cell[], times: number): Cell[] => { let x = normalize(cells); for (let i = 0; i < ((times % 4) + 4) % 4; i++) x = rot90(x); return x }
export const hflip = (cells: Cell[]): Cell[] => normalize(cells.map(([r, c]) => [r, -c] as Cell))
export const keyOf = (cells: Cell[]) => normalize(cells).map((c) => c.join(',')).join(';')
export const rotations = (cells: Cell[]) => [0, 1, 2, 3].map((t) => rotate(cells, t))
const sameShape = (a: Cell[], b: Cell[]) => keyOf(a) === keyOf(b)
export const isRotationOf = (a: Cell[], b: Cell[]) => rotations(b).some((r) => sameShape(r, a))
/** All four rotations are visibly different (no rotational symmetry). */
const noRotationalSymmetry = (cells: Cell[]) => new Set(rotations(cells).map(keyOf)).size === 4
/** Chiral: the mirror image is not a rotation of the original. */
export const isChiral = (cells: Cell[]) => !isRotationOf(hflip(cells), cells)

export function randomPolyomino(k: number, rng: Rng): Cell[] {
  const cells: Cell[] = [[0, 0]]
  while (cells.length < k) {
    const [r, c] = pick(rng, cells)
    const [dr, dc] = pick(rng, [[1, 0], [-1, 0], [0, 1], [0, -1]] as Cell[])
    const n: Cell = [r + dr, c + dc]
    if (!cells.some((x) => x[0] === n[0] && x[1] === n[1])) cells.push(n)
  }
  const out = normalize(cells)
  const h = Math.max(...out.map((c) => c[0])) + 1, w = Math.max(...out.map((c) => c[1])) + 1
  return h > 4 || w > 4 ? randomPolyomino(k, rng) : out
}
/** A distinct polyomino with the same cell count, by moving one cell of the target. */
function perturb(cells: Cell[], rng: Rng): Cell[] | null {
  for (let t = 0; t < 40; t++) {
    const i = randInt(rng, 0, cells.length - 1)
    const rest = cells.filter((_, k) => k !== i)
    const [r, c] = pick(rng, rest); const [dr, dc] = pick(rng, [[1, 0], [-1, 0], [0, 1], [0, -1]] as Cell[])
    const n: Cell = [r + dr, c + dc]
    if (rest.some((x) => x[0] === n[0] && x[1] === n[1])) continue
    const cand = normalize([...rest, n])
    if (connected(cand) && !isRotationOf(cand, cells) && !isRotationOf(cand, hflip(cells))) return cand
  }
  return null
}
function connected(cells: Cell[]): boolean {
  const set = new Set(cells.map((c) => c.join(','))); const seen = new Set<string>([cells[0].join(',')]); const stack = [cells[0]]
  while (stack.length) { const [r, c] = stack.pop()!; for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${r + dr},${c + dc}`; if (set.has(k) && !seen.has(k)) { seen.add(k); stack.push([r + dr, c + dc]) } } }
  return seen.size === cells.length
}

export interface MatrixCell { shape: 'circle' | 'square' | 'triangle'; count: number; tone: number }
export type Display = { k: 'cells'; cells: Cell[]; colors?: string[]; size?: number } | { k: 'matrix'; cell: MatrixCell }
export type Qtype = 'rotation' | 'mirror' | 'matrix' | 'arrangement'
export interface Question { type: Qtype; level: Level; prompt: string; target: Display | null; matrix?: MatrixCell[][]; options: Display[]; answer: number; explanation: string }

const SIZE: Record<Level, number> = { easy: 4, medium: 5, hard: 6 }
const COLORS = ['#a98a52', '#5b8667', '#6b7f99', '#a1676a']

function chiralShape(level: Level, rng: Rng): Cell[] {
  for (;;) { const s = randomPolyomino(SIZE[level] + randInt(rng, 0, 1), rng); if (isChiral(s) && noRotationalSymmetry(s)) return s }
}
const shuffleOptions = (rng: Rng, opts: Display[], correct: number) => { const order = shuffle(rng, opts.map((_, i) => i)); return { options: order.map((i) => opts[i]), answer: order.indexOf(correct) } }
const cellsD = (cells: Cell[]): Display => ({ k: 'cells', cells: normalize(cells) })

function qRotation(level: Level, rng: Rng): Question {
  for (;;) {
    const t = chiralShape(level, rng)
    const times = pick(rng, [1, 2, 3]); const correct = rotate(t, times)
    const distract: Cell[][] = [hflip(t)]
    for (let tries = 0; tries < 10 && distract.length < 3; tries++) { const p = perturb(t, rng); if (p && !distract.some((d) => sameShape(d, rotate(p, 0)))) distract.push(rotate(p, randInt(rng, 0, 3))) }
    if (distract.length < 3) continue
    const opts = [correct, ...distract]
    if (new Set(opts.map(keyOf)).size !== 4 || opts.filter((o) => isRotationOf(o, t)).length !== 1) continue
    const { options, answer } = shuffleOptions(rng, opts.map(cellsD), 0)
    return { type: 'rotation', level, prompt: 'Which option is the shape on the left, rotated (not flipped)?', target: cellsD(t), options, answer, explanation: `Turn the shape ${times * 90}° clockwise. The option that is its mirror image can never be reached by rotating, and the others have a different arrangement of squares.` }
  }
}
function qMirror(level: Level, rng: Rng): Question {
  for (;;) {
    const t = chiralShape(level, rng); const mirror = hflip(t)
    const opts = [mirror, rotate(t, 1), rotate(t, 2), rotate(t, 3)]
    if (new Set(opts.map(keyOf)).size !== 4) continue
    const { options, answer } = shuffleOptions(rng, opts.map(cellsD), 0)
    return { type: 'mirror', level, prompt: 'Which option is the mirror image of the shape (flipped left ↔ right)?', target: cellsD(t), options, answer, explanation: 'A mirror image reverses left and right: every square keeps its row but swaps its column. The other options are rotations of the original, which look similar but are not reflections.' }
  }
}
export const matrixCell = (level: Level, r: number, c: number): MatrixCell => ({
  shape: (['circle', 'square', 'triangle'] as const)[(r + c) % 3], count: r + 1, tone: level === 'easy' ? 0 : (r + 2 * c) % 3,
})
function qMatrix(level: Level, rng: Rng): Question {
  const correct = matrixCell(level, 2, 2)
  const matrix = Array.from({ length: 3 }, (_, r) => Array.from({ length: 3 }, (_, c) => matrixCell(level, r, c)))
  const variants: MatrixCell[] = [
    { ...correct, shape: (['circle', 'square', 'triangle'] as const).find((s) => s !== correct.shape)! }, { ...correct, count: correct.count === 3 ? 2 : correct.count + 1 }, { ...correct, count: 1 },
    { ...correct, tone: (correct.tone + 1) % 3 }, { ...correct, shape: (['circle', 'square', 'triangle'] as const).filter((s) => s !== correct.shape)[1] },
  ].filter((v) => JSON.stringify(v) !== JSON.stringify(correct))
  const picks: MatrixCell[] = [correct]
  for (const v of shuffle(rng, variants)) { if (picks.length >= 4) break; if (!picks.some((p) => JSON.stringify(p) === JSON.stringify(v))) picks.push(v) }
  const { options, answer } = shuffleOptions(rng, picks.map((cell) => ({ k: 'matrix', cell }) as Display), 0)
  const toneRule = level === 'easy' ? '' : ' The fill style also never repeats in a row or column.'
  return { type: 'matrix', level, prompt: 'Which piece completes the pattern?', target: null, matrix, options, answer, explanation: `Each row has one more shape than the row above, and each row and column contains every shape type once.${toneRule} The missing piece is a ${correct.shape} with ${correct.count} shapes${level === 'easy' ? '' : ' in the matching fill style'}.` }
}
function qArrangement(level: Level, rng: Rng): Question {
  const n = level === 'hard' ? 4 : 3, k = level === 'easy' ? 3 : 4
  for (;;) {
    const cells = shuffle(rng, Array.from({ length: n * n }, (_, i) => [Math.floor(i / n), i % n] as Cell)).slice(0, k)
    const colors = COLORS.slice(0, k)
    const rot = (cs: Cell[], t: number) => { let x = cs; for (let i = 0; i < t; i++) x = x.map(([r, c]) => [c, n - 1 - r] as Cell); return x }
    const flip = (cs: Cell[]) => cs.map(([r, c]) => [r, n - 1 - c] as Cell)
    const cand = [rot(cells, 1), rot(cells, 3), rot(cells, 2), flip(cells)]
    const sig = (cs: Cell[]) => cs.map((c, i) => `${c.join(',')}:${colors[i]}`).sort().join('|')
    if (new Set(cand.map(sig)).size !== 4 || cand.some((c) => sig(c) === sig(cells))) continue
    const disp = (cs: Cell[]): Display => ({ k: 'cells', cells: cs, colors, size: n })
    const { options, answer } = shuffleOptions(rng, cand.map(disp), 0)
    return { type: 'arrangement', level, prompt: 'Rotate the board 90° clockwise. What does it look like?', target: disp(cells), options, answer, explanation: 'Turning the board a quarter-turn clockwise sends the top row to the right-hand column, the right column to the bottom row, and so on. Track one coloured marker at a time: a marker in the top-left corner ends up in the top-right.' }
  }
}

export function generate(level: Level, rng: Rng, type?: Qtype): Question {
  const t = type ?? pick(rng, level === 'easy' ? (['rotation', 'mirror', 'arrangement'] as Qtype[]) : (['rotation', 'mirror', 'matrix', 'arrangement'] as Qtype[]))
  return t === 'rotation' ? qRotation(level, rng) : t === 'mirror' ? qMirror(level, rng) : t === 'matrix' ? qMatrix(level, rng) : qArrangement(level, rng)
}
export function generateSession(level: Level, count: number, rng: Rng): Question[] {
  const order: Level[] = ['easy', 'medium', 'hard']; const base = order.indexOf(level)
  const types: Qtype[] = ['rotation', 'mirror', 'matrix', 'arrangement']
  return Array.from({ length: count }, (_, i) => {
    const bump = i < count / 3 ? -1 : i >= (2 * count) / 3 ? 1 : 0
    const lv = order[Math.min(2, Math.max(0, base + bump))]
    return generate(lv, rng, lv === 'easy' && types[i % 4] === 'matrix' ? 'rotation' : types[i % 4])
  })
}
