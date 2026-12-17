import { pick, randInt, shuffle, type Rng } from '../shared/rng'
import type { LogicRound } from './types'

// ---------- sequence families ----------
// A family is a rule with parameters. `ranges` lists every parameter set we are willing to consider, which is what
// the ambiguity check searches: a puzzle is only used when every rule that fits what is shown gives the same answer.
interface Family {
  id: string
  minTier: number
  /** Term number `i` (from 0) of the rule with parameters `p`. */
  at: (p: number[], i: number) => number
  ranges: [number, number][]
  choose: (rng: Rng, tier: number) => number[]
  say: (p: number[]) => string
}
const sgn = (n: number) => (n < 0 ? `subtracts ${-n} from` : `adds ${n} to`)
const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71]
const recur = (a: number, step: (prev: number, prev2: number, i: number) => number, b?: number) => (i: number) => { let x = a, y = b ?? 0; for (let k = 1; k <= i; k++) { const n = step(x, y, k); y = x; x = n } return x }

const FAMILIES: Family[] = [
  { id: 'arith', minTier: 1, at: ([a, d], i) => a + d * i, ranges: [[-30, 100], [-15, 15]],
    choose: (r, t) => [randInt(r, 1, t < 3 ? 20 : 60), pick(r, [-9, -7, -6, -5, -4, -3, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13])], say: ([, d]) => `Each number ${sgn(d)} the one before it.` },
  { id: 'geom', minTier: 2, at: ([a, m], i) => a * m ** i, ranges: [[1, 12], [-4, 4]],
    choose: (r, t) => [randInt(r, 1, 5), pick(r, t < 6 ? [2, 3] : [2, 3, 4, -2])], say: ([, m]) => `Each number is the one before it multiplied by ${m}.` },
  { id: 'quad', minTier: 3, at: ([a, d1, d2], i) => a + d1 * i + (d2 * i * (i - 1)) / 2, ranges: [[-10, 30], [-10, 10], [-4, 4]],
    choose: (r) => [randInt(r, 1, 15), randInt(r, 1, 6), pick(r, [1, 2, 3, -1])], say: ([, d1, d2]) => `The gaps change by ${d2 > 0 ? '+' : ''}${d2} each step (${d1}, ${d1 + d2}, ${d1 + 2 * d2}, …).` },
  { id: 'alt', minTier: 3, at: ([a, p, q], i) => a + Math.ceil(i / 2) * p + Math.floor(i / 2) * q, ranges: [[0, 40], [-9, 12], [-9, 12]],
    choose: (r) => { const p = pick(r, [2, 3, 4, 5, 6, 8, 9]); let q = pick(r, [-4, -3, -2, 1, 2, 3, 5]); if (q === p) q = -q; return [randInt(r, 5, 30), p, q] }, say: ([, p, q]) => `The rule alternates: ${p > 0 ? '+' : ''}${p}, then ${q > 0 ? '+' : ''}${q}, then ${p > 0 ? '+' : ''}${p} again.` },
  { id: 'square', minTier: 3, at: ([c, k], i) => (i + c) ** 2 + k, ranges: [[0, 8], [-10, 10]],
    choose: (r) => [randInt(r, 1, 5), pick(r, [-3, -2, -1, 0, 1, 2, 3, 4])], say: ([c, k]) => `Square numbers (${c * c}, ${(c + 1) ** 2}, ${(c + 2) ** 2}, …)${k ? ` ${k > 0 ? 'plus' : 'minus'} ${Math.abs(k)}` : ''}.` },
  { id: 'fib', minTier: 5, at: ([a, b], i) => (i === 0 ? a : i === 1 ? b : recur(b, (x, y) => x + y, a)(i - 1)), ranges: [[0, 12], [0, 12]],
    choose: (r) => [randInt(r, 1, 6), randInt(r, 2, 9)], say: () => 'Each number is the sum of the two before it.' },
  { id: 'affine', minTier: 5, at: ([a, m, k], i) => recur(a, (x) => x * m + k)(i), ranges: [[1, 10], [2, 3], [-5, 5]],
    choose: (r) => [randInt(r, 1, 6), pick(r, [2, 3]), pick(r, [-2, -1, 1, 2, 3])], say: ([, m, k]) => `Multiply by ${m}, then ${k > 0 ? 'add' : 'subtract'} ${Math.abs(k)}.` },
  { id: 'cube', minTier: 6, at: ([c, k], i) => (i + c) ** 3 + k, ranges: [[1, 5], [-5, 5]],
    choose: (r) => [randInt(r, 1, 3), pick(r, [-2, 0, 0, 1, 2])], say: ([c, k]) => `Cube numbers (${c ** 3}, ${(c + 1) ** 3}, ${(c + 2) ** 3}, …)${k ? ` ${k > 0 ? 'plus' : 'minus'} ${Math.abs(k)}` : ''}.` },
  { id: 'prime', minTier: 7, at: ([c], i) => PRIMES[i + c] ?? NaN, ranges: [[0, 8]],
    choose: (r) => [randInt(r, 0, 5)], say: () => 'These are consecutive prime numbers.' },
  { id: 'weave', minTier: 7, at: ([a1, d1, a2, d2], i) => (i % 2 === 0 ? a1 + d1 * (i / 2) : a2 + d2 * ((i - 1) / 2)), ranges: [[0, 30], [-6, 6], [0, 30], [-6, 6]],
    choose: (r) => [randInt(r, 2, 20), pick(r, [2, 3, 4, 5, -2, -3]), randInt(r, 2, 25), pick(r, [1, 2, 3, 6, -1, -4])], say: ([, d1, , d2]) => `Two interleaved sequences: positions 1, 3, 5… ${sgn(d1)} the previous one, and positions 2, 4, 6… ${sgn(d2)} the previous one.` },
]
const byId = (id: string) => FAMILIES.find((f) => f.id === id)!
const sane = (xs: number[]) => xs.every((x) => Number.isInteger(x) && Math.abs(x) <= 9999)
const termsOf = (f: Family, p: number[], n: number) => Array.from({ length: n }, (_, i) => f.at(p, i))

/** Every value that every rule fitting the shown terms (with `null` as unknown) gives for position `at`. */
export function candidates(shown: (number | null)[], at: number): Set<number> {
  const out = new Set<number>()
  const known: number[] = []; shown.forEach((s, i) => { if (s !== null) known.push(i) })
  for (const f of FAMILIES) {
    const R = f.ranges, p = R.map((r) => r[0])
    for (;;) {
      let ok = true
      for (const i of known) { if (f.at(p, i) !== shown[i]) { ok = false; break } }
      if (ok) { const v = f.at(p, at); if (Number.isInteger(v) && Math.abs(v) <= 9999) out.add(v) }
      let k = R.length - 1
      while (k >= 0) { if (p[k] < R[k][1]) { p[k]++; break } p[k] = R[k][0]; k-- }
      if (k < 0) break
    }
  }
  return out
}

// ---------- the other kinds ----------
const PROPS: { id: string; test: (n: number) => boolean; say: (yes: boolean) => string }[] = [
  { id: 'div3', test: (n) => n % 3 === 0, say: (y) => (y ? 'a multiple of 3' : 'not a multiple of 3') },
  { id: 'div4', test: (n) => n % 4 === 0, say: (y) => (y ? 'a multiple of 4' : 'not a multiple of 4') },
  { id: 'div5', test: (n) => n % 5 === 0, say: (y) => (y ? 'a multiple of 5' : 'not a multiple of 5') },
  { id: 'div7', test: (n) => n % 7 === 0, say: (y) => (y ? 'a multiple of 7' : 'not a multiple of 7') },
  { id: 'prime', test: (n) => n > 1 && Array.from({ length: Math.floor(Math.sqrt(n)) - 1 }, (_, i) => i + 2).every((d) => n % d !== 0), say: (y) => (y ? 'a prime number' : 'not a prime number') },
  { id: 'square', test: (n) => Number.isInteger(Math.sqrt(n)), say: (y) => (y ? 'a square number' : 'not a square number') },
  { id: 'odd', test: (n) => n % 2 !== 0, say: (y) => (y ? 'odd' : 'even') },
  { id: 'dsum', test: (n) => String(n).split('').reduce((a, d) => a + +d, 0) % 2 === 0, say: (y) => (y ? 'has an even digit sum' : 'has an odd digit sum') },
]
/** Indexes that some single property isolates (it holds for exactly one number, or fails for exactly one). */
export function outliers(nums: number[]): Map<number, string[]> {
  const out = new Map<number, string[]>()
  for (const p of PROPS) {
    const yes = nums.map((n) => p.test(n))
    const y = yes.filter(Boolean).length
    if (y === 1) { const i = yes.indexOf(true); out.set(i, [...(out.get(i) ?? []), p.say(true)]) }
    else if (y === nums.length - 1) { const i = yes.indexOf(false); out.set(i, [...(out.get(i) ?? []), p.say(false)]) }
  }
  return out
}

const limit = (tier: number) => Math.max(12_000, 30_000 - tier * 1800)
const near = (rng: Rng, ans: number, taken: Set<number>, spread: number) => {
  for (let k = 0; k < 40; k++) {
    const v = ans + pick(rng, [-1, 1]) * randInt(rng, 1, spread)
    if (!taken.has(v) && v !== ans) return v
  }
  let v = ans + taken.size + 1; while (taken.has(v)) v++; return v
}
function options(rng: Rng, answer: number, spread: number, extra: number[] = []): number[] {
  const taken = new Set<number>([answer])
  for (const e of extra) if (Number.isInteger(e) && !taken.has(e) && taken.size < 4) taken.add(e)
  while (taken.size < 4) taken.add(near(rng, answer, taken, spread))
  return shuffle(rng, [...taken])
}
const fmt = (xs: (number | null)[]) => xs.map((x) => (x === null ? '?' : String(x))).join(', ')

function sequenceRound(rng: Rng, tier: number, missing: boolean): LogicRound | null {
  const fams = FAMILIES.filter((f) => f.minTier <= tier)
  // newer rules are favoured as the tier rises, so a hard session is not just easy rules with bigger numbers
  const f = pick(rng, [...fams, ...fams.filter((x) => x.minTier > tier - 3)])
  const p = f.choose(rng, tier)
  const len = missing ? (tier < 5 ? 6 : 7) : (tier < 5 ? 5 : 6)
  const full = termsOf(f, p, len + 1)
  if (!sane(full) || new Set(full).size < 3) return null
  let shown: (number | null)[], at: number
  if (missing) { at = randInt(rng, 1, len - 2); shown = full.slice(0, len); shown[at] = null }
  else { at = len; shown = full.slice(0, len) }
  const answer = full[at]
  const set = candidates(shown, at)
  if (set.size !== 1 || !set.has(answer)) return null
  const last = full[Math.max(0, at - 1)] ?? 0, gap = (full[Math.max(1, at - 1)] ?? 0) - (full[Math.max(0, at - 2)] ?? 0)
  const opts = options(rng, answer, tier < 4 ? 6 : 12, [last + gap, last + gap * 2, answer + 1, answer - 1])
  return {
    mode: 'logic', tier, kind: missing ? 'missing' : 'sequence', prompt: missing ? 'Which number is missing?' : 'Which number comes next?', shown, options: opts, answer, data: full.slice(0, len),
    explanation: `${f.say(p)} So the ${missing ? 'missing' : 'next'} number is ${answer}.`, limitMs: limit(tier), sig: `l:${f.id}:${fmt(shown)}`,
  }
}

function equationRound(rng: Rng, tier: number): LogicRound | null {
  const x = pick(rng, [-1, 1, 1, 1]) * randInt(rng, 1, tier < 4 ? 9 : 15)
  const a = randInt(rng, 2, tier < 4 ? 5 : 9), b = randInt(rng, -12, 15)
  let c: number, d: number
  if (tier < 4) { c = 0; d = a * x + b } else { c = pick(rng, [1, 2, 3, 4].filter((k) => k !== a)); d = a * x + b - c * x }
  if (a === c || x === 0) return null
  const side = (k: number, n: number) => `${k === 0 ? '' : `${k === 1 ? '' : k}x`}${n === 0 ? '' : k === 0 ? `${n}` : `${n > 0 ? ' + ' : ' − '}${Math.abs(n)}`}`
  const lhs = `${a}x${b === 0 ? '' : b > 0 ? ` + ${b}` : ` − ${-b}`}`
  const rhs = c === 0 ? String(d) : side(c, d)
  const opts = options(rng, x, 5, [-x, x + 1, x - 1])
  return { mode: 'logic', tier, kind: 'equation', prompt: `Solve for x:  ${lhs} = ${rhs}`, shown: [], options: opts, answer: x, data: [a, b, c, d],
    explanation: c === 0 ? `Take ${b} away from both sides: ${a}x = ${d - b}. Divide by ${a}: x = ${x}.` : `Collect the x terms: ${a - c}x = ${d - b}. Divide by ${a - c}: x = ${x}.`, limitMs: limit(tier), sig: `e:${lhs}=${rhs}` }
}
export const solveEquation = ([a, b, c, d]: number[]) => (d - b) / (a - c)

function systemRound(rng: Rng, tier: number): LogicRound | null {
  const x = randInt(rng, 2, 14), y = randInt(rng, 1, x - 1), S = x + y, D = x - y
  const askProduct = tier >= 6
  const answer = askProduct ? x * y : x
  const opts = options(rng, answer, askProduct ? 12 : 4, askProduct ? [y * S, x * x - y * y] : [y, S, D])
  return { mode: 'logic', tier, kind: 'system', prompt: `x + y = ${S}  and  x − y = ${D}.  What is ${askProduct ? 'x × y' : 'x'}?`, shown: [], options: opts, answer, data: [S, D, askProduct ? 1 : 0],
    explanation: `Add the two equations: 2x = ${S + D}, so x = ${x}. Then y = ${S} − ${x} = ${y}.${askProduct ? ` x × y = ${x * y}.` : ''}`, limitMs: limit(tier), sig: `s:${S}:${D}:${askProduct ? 'p' : 'x'}` }
}
export const solveSystem = ([S, D, ask]: number[]) => { const x = (S + D) / 2, y = (S - D) / 2; return ask ? x * y : x }

function oddRound(rng: Rng, tier: number): LogicRound | null {
  const prop = pick(rng, PROPS), majority = rng() < 0.5
  const hi = tier < 4 ? 40 : tier < 7 ? 99 : 199
  const pool = (want: boolean) => { for (let k = 0; k < 200; k++) { const n = randInt(rng, 3, hi); if (prop.test(n) === want) return n } return null }
  const nums: number[] = []
  for (let i = 0; i < 4; i++) { const v = pool(majority); if (v === null || nums.includes(v)) { i--; if (nums.length > 40) return null; continue } nums.push(v) }
  let odd: number | null = null; for (let k = 0; k < 60; k++) { const v = pool(!majority); if (v !== null && !nums.includes(v)) { odd = v; break } }
  if (odd === null) return null
  const at = randInt(rng, 0, 4); const all = nums.slice(); all.splice(at, 0, odd)
  const out = outliers(all)
  if (out.size !== 1 || !out.has(at)) return null
  const why = out.get(at)![0]
  return { mode: 'logic', tier, kind: 'odd', prompt: 'Which number does not belong?', shown: all, options: all.slice(), answer: odd, data: all,
    explanation: `${odd} is ${why}, and none of the others are like that.`, limitMs: limit(tier), sig: `o:${all.join('.')}` }
}

export function genLogic(rng: Rng, tier: number, avoid?: (sig: string) => boolean): LogicRound {
  const t = Math.max(1, Math.min(10, tier))
  const kinds: ('seq' | 'miss' | 'eq' | 'sys' | 'odd')[] = t < 2 ? ['seq', 'seq', 'miss', 'odd'] : t < 4 ? ['seq', 'miss', 'eq', 'odd'] : ['seq', 'miss', 'eq', 'sys', 'odd']
  for (let attempt = 0; attempt < 300; attempt++) {
    const k = pick(rng, kinds)
    const r = k === 'seq' ? sequenceRound(rng, t, false) : k === 'miss' ? sequenceRound(rng, t, true) : k === 'eq' ? equationRound(rng, t) : k === 'sys' ? systemRound(rng, t) : oddRound(rng, t)
    if (r && !(avoid && avoid(r.sig)) && validateLogic(r) === null) return r
  }
  // cannot happen with these rule sets, but never leave the player without a round
  const full = termsOf(byId('arith'), [5, 3], 6)
  return { mode: 'logic', tier: t, kind: 'sequence', prompt: 'Which number comes next?', shown: full.slice(0, 5), options: [20, 17, 18, 21], answer: full[5], data: full.slice(0, 5), explanation: 'Each number adds 3 to the one before it. So the next number is 20.', limitMs: limit(t), sig: 'l:fallback' }
}

/** Independent check: recompute the answer from the data and make sure exactly one option is right. */
export function validateLogic(r: LogicRound): string | null {
  const opts = r.options
  if (new Set(opts).size !== opts.length) return 'duplicate options'
  if (opts.filter((o) => o === r.answer).length !== 1) return 'answer not exactly once in options'
  if (!opts.every(Number.isInteger)) return 'non-integer option'
  switch (r.kind) {
    case 'sequence': { const c = candidates(r.data, r.data.length); return c.size === 1 && c.has(r.answer) ? null : 'ambiguous sequence' }
    case 'missing': { const at = r.shown.indexOf(null); const c = candidates(r.shown, at); return at > 0 && c.size === 1 && c.has(r.answer) ? null : 'ambiguous gap' }
    case 'equation': { const x = solveEquation(r.data); return Number.isInteger(x) && x === r.answer && r.data[0] !== r.data[2] ? null : 'equation answer' }
    case 'system': return solveSystem(r.data) === r.answer ? null : 'system answer'
    case 'odd': { const o = outliers(r.data); return o.size === 1 && r.data[[...o.keys()][0]] === r.answer ? null : 'ambiguous odd one' }
  }
}
