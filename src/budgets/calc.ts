/**
 * The calculator. Reads + − × ÷, brackets and decimals and nothing else: text is split into numbers and signs and worked out by the small
 * parser below, never run as code. Exact fractions are kept until the end, so 750 ÷ 7 × 7 is 750 again.
 */
import { CURRENCIES } from './types'
import { parseAmount } from './logic'

interface Frac { n: bigint; d: bigint }
export type Sum = { minor: number; /** The exact result had less than one paisa left over. */ rounded: boolean; /** Tidied for showing: “3 × 250 + 100”. */ text: string }
class Bad extends Error {}
const MAX = 120

const clean = (raw: string) => raw.replace(/[₹$€£¥]|\b(?:rs\.?|inr|rupees?)(?=\s|\d|$)/gi, ' ').replace(/(\d),(?=\d)/g, '$1').replace(/[×xX*]/g, '*').replace(/[÷/]/g, '/').replace(/[−–—]/g, '-').trim()
/** Has a sign between numbers, so it is a sum and not just an amount. */
export const isSum = (raw: string) => /[\d)]\s*[-+*/]\s*[\d(.]/.test(clean(raw))

function tokens(s: string): string[] {
  const out: string[] = []; let i = 0
  while (i < s.length) {
    const c = s[i]
    if (c === ' ') { i++; continue }
    if ('+-*/()'.includes(c)) { out.push(c); i++; continue }
    const m = /^\d{1,13}(?:\.\d{1,6})?(?![\d.])/.exec(s.slice(i)); if (!m) throw new Bad('Use only numbers, + − × ÷ and brackets.')
    out.push(m[0]); i += m[0].length
  }
  return out
}
const num = (t: string): Frac => { const [a, b = ''] = t.split('.'); return { n: BigInt(a + b), d: 10n ** BigInt(b.length) } }

function solve(t: string[]): Frac {
  let i = 0, depth = 0
  const atom = (): Frac => {
    const c = t[i++]
    if (c === undefined) throw new Bad('The sum is not finished.')
    if (c === '-' || c === '+') { const v = atom(); return c === '-' ? { n: -v.n, d: v.d } : v }
    if (c === '(') { if (++depth > 20) throw new Bad('Too many brackets.'); const v = add(); if (t[i++] !== ')') throw new Bad('A bracket is not closed.'); depth--; return v }
    if (/^\d/.test(c)) return num(c)
    throw new Bad('The sum is not finished.')
  }
  const mul = (): Frac => { let a = atom(); while (t[i] === '*' || t[i] === '/') { const op = t[i++], b = atom(); if (op === '/' && b.n === 0n) throw new Bad('Nothing can be divided by zero.'); a = op === '*' ? { n: a.n * b.n, d: a.d * b.d } : b.n < 0n ? { n: -a.n * b.d, d: a.d * -b.n } : { n: a.n * b.d, d: a.d * b.n } } return a }
  const add = (): Frac => { let a = mul(); while (t[i] === '+' || t[i] === '-') { const op = t[i++], b = mul(); a = { n: op === '+' ? a.n * b.d + b.n * a.d : a.n * b.d - b.n * a.d, d: a.d * b.d } } return a }
  const v = add(); if (i < t.length) throw new Bad(t[i] === ')' ? 'There is a bracket too many.' : 'Put a sign between the numbers.')
  return v
}

/** “3 × 250 + 100” → whole paise. Zero, negative and very large results are refused. */
export function calculate(raw: string, currency = 'INR'): Sum | { error: string } {
  try {
    if (raw.length > MAX) throw new Bad('That sum is too long.')
    const t = tokens(clean(raw)); if (!t.length) throw new Bad('Enter an amount.')
    const v = solve(t), scaled = v.n * 10n ** BigInt((CURRENCIES[currency] ?? CURRENCIES.INR).decimals)
    if (scaled <= 0n) throw new Bad('The result must be above zero.')
    const minor = (scaled * 2n + v.d) / (v.d * 2n); if (minor > 1_000_000_000_000n) throw new Bad('That is too large.')
    if (minor === 0n) throw new Bad('The result must be above zero.')
    return { minor: Number(minor), rounded: scaled % v.d !== 0n, text: pretty(t) }
  } catch (e) { if (e instanceof Bad) return { error: e.message }; throw e }
}
function pretty(t: string[]) {
  return t.reduce((s, c, i) => { const unary = (c === '-' || c === '+') && (i === 0 || '+-*/('.includes(t[i - 1])); const x = c === '*' ? '×' : c === '/' ? '÷' : c === '-' ? '−' : c
    return s + (unary || c === '(' || c === ')' || /^\d/.test(c) ? x : ` ${x} `) }, '')
}
/** An amount field takes a plain amount (“1,500”, “1.5k”) or a sum. `calc` is set only for a sum. */
export function readAmount(raw: string, currency = 'INR'): { minor: number; calc?: string; rounded?: boolean } | { error: string } {
  if (!isSum(raw)) { const v = parseAmount(raw, currency); return v === null ? { error: raw.trim() ? 'Enter an amount above zero.' : 'Enter an amount.' } : { minor: v } }
  const r = calculate(raw, currency); return 'error' in r ? r : { minor: r.minor, calc: r.text, rounded: r.rounded }
}
