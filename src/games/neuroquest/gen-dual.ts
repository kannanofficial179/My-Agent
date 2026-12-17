import { randInt, type Rng } from '../shared/rng'
import { genFocus } from './gen-focus'
import type { DualRound, FocusRound } from './types'

/** tier → digits to hold, and how many target hunts happen while holding them. */
export const DUAL_TIERS: { digits: number; probes: number; grid: number }[] = [
  { digits: 3, probes: 2, grid: 3 }, { digits: 3, probes: 3, grid: 3 }, { digits: 4, probes: 3, grid: 3 }, { digits: 4, probes: 3, grid: 4 }, { digits: 5, probes: 4, grid: 4 },
  { digits: 5, probes: 4, grid: 4 }, { digits: 6, probes: 5, grid: 5 }, { digits: 6, probes: 5, grid: 5 }, { digits: 7, probes: 6, grid: 5 }, { digits: 7, probes: 6, grid: 6 },
]
const spec = (t: number) => DUAL_TIERS[Math.max(1, Math.min(10, t)) - 1]
export const probeLimitMs = (tier: number) => Math.max(3000, 6000 - tier * 280)

export function genDual(rng: Rng, tier: number): DualRound {
  const { digits, probes, grid } = spec(tier)
  const seq: number[] = []
  while (seq.length < digits) { const d = randInt(rng, 0, 9); if (seq[seq.length - 1] !== d) seq.push(d) }
  const ps: FocusRound[] = Array.from({ length: probes }, () => genFocus(rng, Math.min(tier, 6), grid))
  return { mode: 'dual', tier, digits: seq, showMs: 900 + digits * 650, probes: ps, probeLimitMs: probeLimitMs(tier), sig: `d:${seq.join('')}:${ps.map((p) => p.sig).join('|')}` }
}
export function judgeDigits(r: DualRound, typed: number[]): number {
  let ok = 0; for (let i = 0; i < r.digits.length; i++) if (typed[i] === r.digits[i]) ok++
  return ok
}
export function validateDual(r: DualRound): string | null {
  if (r.digits.length !== spec(r.tier).digits) return 'digit count'
  if (r.digits.some((d, i) => !Number.isInteger(d) || d < 0 || d > 9 || (i > 0 && d === r.digits[i - 1]))) return 'bad digits'
  return null
}
