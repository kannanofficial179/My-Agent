import { randInt, shuffle, type Rng } from '../shared/rng'
import type { PatternRound, Shape } from './types'

export const ATTRS: (keyof Shape)[] = ['shape', 'color', 'rot', 'size']
export const DOMAIN: Record<keyof Shape, number> = { shape: 4, color: 4, rot: 4, size: 3 }
/** All four shapes look different when turned, so rotation is always visible. */
export const SHAPE_NAMES = ['triangle', 'arrow', 'wedge', 'corner']
export const COLOR_NAMES = ['coral', 'gold', 'teal', 'plum']
export const SIZE_NAMES = ['small', 'medium', 'large']
const mod = (a: number, m: number) => ((a % m) + m) % m

export const shapeSig = (s: Shape) => `${s.shape}${s.color}${s.rot}${s.size}`
export const describe = (s: Shape) => `${SIZE_NAMES[s.size]} ${COLOR_NAMES[s.color]} ${SHAPE_NAMES[s.shape]}, turned ${s.rot * 90}°`
const patternLimit = (tier: number) => Math.max(10_000, 32_000 - tier * 2200)

/** tier → how many attributes change, and whether the 3×3 matrix is used. */
const varying = (tier: number) => (tier <= 2 ? 1 : tier <= 8 ? 2 : 3)
const useMatrix = (rng: Rng, tier: number) => tier >= 4 && rng() < (tier >= 7 ? 0.65 : 0.4)

interface Rule { attr: keyof Shape; v0: number; sr: number; sc: number }   // value = v0 + sr*row + sc*col (mod domain); a sequence is one row

function sayRule(r: Rule, matrix: boolean): string {
  const name = { shape: 'shape', color: 'colour', rot: 'rotation', size: 'size' }[r.attr]
  const step = (s: number) => r.attr === 'rot' ? `${s * 90}° clockwise` : `${s} step${s === 1 ? '' : 's'} along its list`
  if (!matrix) return `The ${name} moves ${step(r.sc)} each time.`
  const parts = [r.sc ? `across a row it moves ${step(r.sc)} per cell` : '', r.sr ? `down a column it moves ${step(r.sr)} per cell` : ''].filter(Boolean)
  return `The ${name}: ${parts.join(', and ')}.`
}

function build(rng: Rng, tier: number): { rules: Rule[]; matrix: boolean } {
  const matrix = useMatrix(rng, tier)
  const attrs = shuffle(rng, ATTRS).slice(0, varying(tier))
  const rules: Rule[] = ATTRS.map((attr) => {
    const m = DOMAIN[attr], v0 = randInt(rng, 0, m - 1)
    if (!attrs.includes(attr)) return { attr, v0, sr: 0, sc: 0 }
    if (matrix) { let sr = 0, sc = 0; while (!sr && !sc) { sr = randInt(rng, 0, m - 1); sc = randInt(rng, 0, m - 1) } return { attr, v0, sr, sc } }
    return { attr, v0, sr: 0, sc: randInt(rng, 1, m - 1) }
  })
  return { rules, matrix }
}
const at = (rules: Rule[], row: number, col: number): Shape => {
  const o = {} as Shape
  for (const r of rules) o[r.attr] = mod(r.v0 + r.sr * row + r.sc * col, DOMAIN[r.attr])
  return o
}

/** For each attribute: every (v0, row step, column step) that fits the visible cells, and what each predicts for the missing cell. */
export function predictions(cells: (Shape | null)[], cols: number, missing: number, matrix: boolean): Record<keyof Shape, Set<number>> {
  const out = {} as Record<keyof Shape, Set<number>>
  const mr = Math.floor(missing / cols), mc = missing % cols
  for (const attr of ATTRS) {
    const m = DOMAIN[attr], set = new Set<number>()
    for (let v0 = 0; v0 < m; v0++) for (let sr = 0; sr < (matrix ? m : 1); sr++) for (let sc = 0; sc < m; sc++) {
      let ok = true
      for (let i = 0; i < cells.length && ok; i++) { const c = cells[i]; if (c && c[attr] !== mod(v0 + sr * Math.floor(i / cols) + sc * (i % cols), m)) ok = false }
      if (ok) set.add(mod(v0 + sr * mr + sc * mc, m))
    }
    out[attr] = set
  }
  return out
}

export function genPattern(rng: Rng, tier: number): PatternRound {
  const t = Math.max(1, Math.min(10, tier))
  for (let attempt = 0; attempt < 200; attempt++) {
    const { rules, matrix } = build(rng, t)
    const cols = matrix ? 3 : 5, count = matrix ? 9 : 5
    const full = Array.from({ length: count }, (_, i) => at(rules, matrix ? Math.floor(i / 3) : 0, matrix ? i % 3 : i))
    const answerShape = full[count - 1]
    const cells: (Shape | null)[] = full.map((s, i) => (i === count - 1 ? null : s))
    const varies = rules.filter((r) => r.sr || r.sc).map((r) => r.attr)
    // the shown cells must pin the rule down: one prediction per attribute
    const pred = predictions(cells, cols, count - 1, matrix)
    if (ATTRS.some((a) => pred[a].size !== 1 || !pred[a].has(answerShape[a]))) continue
    // a sequence where nothing visibly differs between two neighbours would be a guess
    if (!matrix && new Set(full.slice(0, 4).map(shapeSig)).size < 3) continue
    const taken = new Map<string, Shape>([[shapeSig(answerShape), answerShape]])
    const poolOne: Shape[] = [], poolTwo: Shape[] = []
    for (const a of varies) for (let v = 0; v < DOMAIN[a]; v++) if (v !== answerShape[a]) poolOne.push({ ...answerShape, [a]: v })
    for (let i = 0; i < varies.length; i++) for (let j = i + 1; j < varies.length; j++) poolTwo.push({ ...answerShape, [varies[i]]: mod(answerShape[varies[i]] + 1, DOMAIN[varies[i]]), [varies[j]]: mod(answerShape[varies[j]] + 1, DOMAIN[varies[j]]) })
    for (const s of [...shuffle(rng, poolOne), ...shuffle(rng, poolTwo)]) { if (taken.size >= (t >= 7 ? 6 : 4)) break; taken.set(shapeSig(s), s) }
    for (const a of shuffle(rng, ATTRS)) { if (taken.size >= 4) break; const s = { ...answerShape, [a]: mod(answerShape[a] + 1, DOMAIN[a]) }; taken.set(shapeSig(s), s) }
    if (taken.size < 4) continue
    const options = shuffle(rng, [...taken.values()])
    const r: PatternRound = {
      mode: 'pattern', tier: t, kind: matrix ? 'matrix' : 'sequence', cells, cols, options, answer: options.findIndex((o) => shapeSig(o) === shapeSig(answerShape)), varies,
      explanation: `${rules.filter((x) => x.sr || x.sc).map((x) => sayRule(x, matrix)).join(' ')} Everything else stays the same, so the answer is the ${describe(answerShape)}.`,
      limitMs: patternLimit(t), sig: `p${matrix ? 'm' : 's'}:${cells.map((c) => (c ? shapeSig(c) : '_')).join('-')}`,
    }
    if (validatePattern(r) === null) return r
  }
  const base: Shape = { shape: 0, color: 0, rot: 0, size: 1 }
  const cells = [0, 1, 2, 3].map((i) => ({ ...base, rot: i })), options = [0, 1, 2, 3].map((i) => ({ ...base, rot: i }))
  return { mode: 'pattern', tier: t, kind: 'sequence', cells: [...cells, null], cols: 5, options, answer: 0, varies: ['rot'], explanation: 'The shape turns 90° each time, so the next one is back at the start.', limitMs: patternLimit(t), sig: 'p:fallback' }
}

export function validatePattern(r: PatternRound): string | null {
  const matrix = r.kind === 'matrix'
  if (r.cells.length !== (matrix ? 9 : 5) || r.cells[r.cells.length - 1] !== null) return 'layout'
  if (new Set(r.options.map(shapeSig)).size !== r.options.length) return 'duplicate options'
  const pred = predictions(r.cells, r.cols, r.cells.length - 1, matrix)
  const right = r.options.filter((o) => ATTRS.every((a) => pred[a].size === 1 && pred[a].has(o[a])))
  if (right.length !== 1) return 'not exactly one option fits the rule'
  return shapeSig(right[0]) === shapeSig(r.options[r.answer]) ? null : 'answer index'
}
