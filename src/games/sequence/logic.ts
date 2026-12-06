import type { Rng } from '../shared/rng'
import { pick, randInt, shuffle } from '../shared/rng'

export type Level = 'easy' | 'medium' | 'hard'
export type Shape = 'circle' | 'square' | 'triangle' | 'diamond'
export type Item =
  | { k: 'num'; v: number }
  | { k: 'let'; v: string }
  | { k: 'vis'; shape: Shape; rot: number; fill: boolean; n: number }
  | { k: 'blank' }

export type Rule =
  | { t: 'arithmetic'; a: number; d: number }
  | { t: 'geometric'; a: number; r: number }
  | { t: 'square'; offset: number; add: number }
  | { t: 'fibonacci'; a: number; b: number }
  | { t: 'alternating'; a1: number; d1: number; a2: number; d2: number }
  | { t: 'second-diff'; a: number; d: number; dd: number }
  | { t: 'letters'; start: number; step: number }
  | { t: 'vis-cycle'; shapes: Shape[] }
  | { t: 'vis-rotate'; shape: Shape; start: number; step: number }
  | { t: 'vis-grow'; shape: Shape }
  | { t: 'vis-fill'; shape: Shape; n: number }

export interface Question {
  rule: Rule; level: Level
  items: Item[]            // shown sequence; exactly one 'blank'
  blank: number            // index of the blank
  options: Item[]; answer: number
  prompt: string; explanation: string
}

const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const SHAPES: Shape[] = ['circle', 'square', 'triangle', 'diamond']

/** The i-th element (0-based) of a sequence defined by a rule. */
export function termAt(rule: Rule, i: number): Item {
  switch (rule.t) {
    case 'arithmetic': return { k: 'num', v: rule.a + rule.d * i }
    case 'geometric': return { k: 'num', v: rule.a * rule.r ** i }
    case 'square': return { k: 'num', v: (i + 1 + rule.offset) ** 2 + rule.add }
    case 'fibonacci': { let x = rule.a, y = rule.b; for (let k = 0; k < i; k++) [x, y] = [y, x + y]; return { k: 'num', v: x } }
    case 'alternating': return { k: 'num', v: i % 2 === 0 ? rule.a1 + rule.d1 * (i / 2) : rule.a2 + rule.d2 * ((i - 1) / 2) }
    case 'second-diff': return { k: 'num', v: rule.a + rule.d * i + (rule.dd * i * (i - 1)) / 2 }
    case 'letters': return { k: 'let', v: A[(rule.start + rule.step * i) % 26] }
    case 'vis-cycle': return { k: 'vis', shape: rule.shapes[i % rule.shapes.length], rot: 0, fill: true, n: 1 }
    case 'vis-rotate': return { k: 'vis', shape: rule.shape, rot: (rule.start + rule.step * i) % 360, fill: true, n: 1 }
    case 'vis-grow': return { k: 'vis', shape: rule.shape, rot: 0, fill: true, n: (i % 5) + 1 }
    case 'vis-fill': return { k: 'vis', shape: rule.shape, rot: 0, fill: i % 2 === 0, n: rule.n }
  }
}

export const same = (a: Item, b: Item) => JSON.stringify(a) === JSON.stringify(b)
const sub = (n: number) => (n < 0 ? `−${-n}` : `${n}`)

export function explain(rule: Rule, answer: Item): string {
  const val = answer.k === 'num' ? sub(answer.v) : answer.k === 'let' ? answer.v : ''
  switch (rule.t) {
    case 'arithmetic': return `Each term ${rule.d >= 0 ? 'adds' : 'subtracts'} ${Math.abs(rule.d)} to the previous one (arithmetic sequence), so the missing term is ${val}.`
    case 'geometric': return `Each term is multiplied by ${sub(rule.r)} (geometric sequence), so the missing term is ${val}.`
    case 'square': return `The terms are perfect squares${rule.add ? ` ${rule.add > 0 ? 'plus' : 'minus'} ${Math.abs(rule.add)}` : ''}: n², starting from ${(1 + rule.offset) ** 2 + rule.add}. The missing term is ${val}.`
    case 'fibonacci': return `Each term is the sum of the two terms before it (Fibonacci-style), so the missing term is ${val}.`
    case 'alternating': return `Two interleaved sequences: odd positions change by ${sub(rule.d1)}, even positions by ${sub(rule.d2)}. The missing term is ${val}.`
    case 'second-diff': return `The differences between terms are themselves growing by ${rule.dd} each step (a quadratic pattern), so the missing term is ${val}.`
    case 'letters': return `Move forward ${rule.step} letters in the alphabet each time, so the missing letter is ${val}.`
    case 'vis-cycle': return `The shapes repeat in a cycle of ${rule.shapes.length}: ${rule.shapes.join(' → ')}.`
    case 'vis-rotate': return `The ${rule.shape} turns ${rule.step}° clockwise at each step.`
    case 'vis-grow': return 'The number of shapes increases by one each step, then starts over after five.'
    case 'vis-fill': return 'The shape alternates between filled and outlined.'
  }
}

function numberOptions(correct: number, rng: Rng, rule: Rule): Item[] {
  const set = new Set<number>([correct])
  const near = [correct + 1, correct - 1, correct + 2, correct - 2, correct + 10, correct - 10, correct * 2, Math.round(correct / 2)]
  if (rule.t === 'arithmetic') near.push(correct + rule.d, correct - rule.d)
  for (const c of shuffle(rng, near)) { if (set.size >= 4) break; if (c !== correct) set.add(c) }
  let guard = 0
  while (set.size < 4 && guard++ < 50) set.add(correct + randInt(rng, -15, 15))
  return shuffle(rng, [...set]).map((v) => ({ k: 'num', v }))
}
function visOptions(correct: Item & { k: 'vis' }, rng: Rng): Item[] {
  const out: Item[] = [correct]
  const variants: Item[] = [
    { ...correct, shape: pick(rng, SHAPES.filter((s) => s !== correct.shape)) },
    { ...correct, rot: (correct.rot + 90) % 360 }, { ...correct, rot: (correct.rot + 180) % 360 },
    { ...correct, fill: !correct.fill }, { ...correct, n: correct.n === 5 ? 4 : correct.n + 1 }, { ...correct, n: correct.n === 1 ? 2 : correct.n - 1 },
  ]
  for (const v of shuffle(rng, variants)) { if (out.length >= 4) break; if (!out.some((o) => same(o, v))) out.push(v) }
  return shuffle(rng, out)
}

function makeRule(level: Level, rng: Rng): Rule {
  const pools: Record<Level, Rule['t'][]> = {
    easy: ['arithmetic', 'arithmetic', 'geometric', 'vis-cycle', 'vis-fill', 'letters'],
    medium: ['arithmetic', 'geometric', 'square', 'alternating', 'letters', 'vis-rotate', 'vis-grow', 'vis-cycle'],
    hard: ['fibonacci', 'alternating', 'second-diff', 'square', 'geometric', 'arithmetic', 'vis-rotate', 'vis-grow'],
  }
  const t = pick(rng, pools[level])
  const neg = level !== 'easy'
  switch (t) {
    case 'arithmetic': return { t, a: randInt(rng, level === 'easy' ? 1 : -10, 30), d: pick(rng, level === 'easy' ? [2, 3, 4, 5] : neg ? [-7, -5, -3, 6, 7, 9, 11] : [2]) }
    case 'geometric': return { t, a: randInt(rng, 1, level === 'hard' ? 5 : 3), r: level === 'hard' ? pick(rng, [2, 3, -2]) : pick(rng, [2, 3]) }
    case 'square': return { t, offset: randInt(rng, 0, 4), add: level === 'hard' ? pick(rng, [-3, 1, 2, 5]) : 0 }
    case 'fibonacci': return { t, a: randInt(rng, 1, 4), b: randInt(rng, 2, 6) }
    case 'alternating': return { t, a1: randInt(rng, 1, 10), d1: pick(rng, [2, 3, 4]), a2: randInt(rng, 20, 40), d2: pick(rng, [-2, -3, 5]) }
    case 'second-diff': return { t, a: randInt(rng, 1, 6), d: randInt(rng, 1, 3), dd: pick(rng, [1, 2]) }
    case 'letters': return { t, start: randInt(rng, 0, 8), step: pick(rng, level === 'easy' ? [1, 2] : [2, 3, 4, 5]) }
    case 'vis-cycle': return { t, shapes: shuffle(rng, SHAPES).slice(0, level === 'easy' ? 2 : 3) }
    case 'vis-rotate': return { t, shape: pick(rng, ['triangle', 'square', 'diamond'] as Shape[]), start: 0, step: pick(rng, level === 'hard' ? [45, 135] : [90, 45]) }
    case 'vis-grow': return { t, shape: pick(rng, SHAPES) }
    case 'vis-fill': return { t, shape: pick(rng, SHAPES), n: randInt(rng, 1, 3) }
  }
}

export function generate(level: Level, rng: Rng): Question {
  for (;;) {
    const rule = makeRule(level, rng)
    const len = rule.t === 'fibonacci' || rule.t === 'second-diff' ? 6 : rule.t === 'vis-grow' ? 5 : 6
    const terms = Array.from({ length: len }, (_, i) => termAt(rule, i))
    // magnitude guard keeps numbers readable
    if (terms.some((t) => t.k === 'num' && Math.abs(t.v) > 999)) continue
    const blank = rule.t === 'vis-grow' || level === 'easy' ? len - 1 : randInt(rng, 2, len - 1)
    const answer = terms[blank]
    const items: Item[] = terms.map((t, i) => (i === blank ? { k: 'blank' } : t))
    const options = answer.k === 'num' ? numberOptions(answer.v, rng, rule) : answer.k === 'let'
      ? shuffle(rng, [answer.v, ...shuffle(rng, [1, -1, 2, -2, 3].map((d) => A[(A.indexOf(answer.v) + d + 26) % 26])).slice(0, 3)]).map((v) => ({ k: 'let', v }) as Item)
      : visOptions(answer as Item & { k: 'vis' }, rng)
    if (options.length !== 4 || new Set(options.map((o) => JSON.stringify(o))).size !== 4) continue
    const idx = options.findIndex((o) => same(o, answer))
    if (idx < 0) continue
    const prompt = answer.k === 'vis' ? 'Which shape completes the pattern?' : blank === len - 1 ? 'What comes next?' : 'Which number or letter is missing?'
    return { rule, level, items, blank, options, answer: idx, prompt, explanation: explain(rule, answer) }
  }
}

export const sessionLength = (daily: boolean) => (daily ? 5 : 10)
/** Difficulty ramps up through a session: the first third easier than the chosen level, the last third harder. */
export function generateSession(level: Level, count: number, rng: Rng): Question[] {
  const order: Level[] = ['easy', 'medium', 'hard']
  const base = order.indexOf(level)
  return Array.from({ length: count }, (_, i) => {
    const bump = i < count / 3 ? -1 : i >= (2 * count) / 3 ? 1 : 0
    return generate(order[Math.min(2, Math.max(0, base + bump))], rng)
  })
}
