import type { Level, Mode } from './types'

/** Each level plays inside a band of the 1–10 intensity scale. Performance moves the player inside the band. */
export const BAND: Record<Level, { min: number; max: number; start: number; mult: number }> = {
  easy: { min: 1, max: 4, start: 1, mult: 1 },
  normal: { min: 2, max: 7, start: 3, mult: 1.25 },
  hard: { min: 4, max: 9, start: 5, mult: 1.5 },
  expert: { min: 6, max: 10, start: 7, mult: 2 },
}
export const clampTier = (t: number, lv: Level) => Math.max(BAND[lv].min, Math.min(BAND[lv].max, Math.round(t)))
export const ROUNDS: Record<Mode, number> = { memory: 8, logic: 8, focus: 10, pattern: 8, dual: 6 }
export const DAILY_PLAN: Mode[] = ['memory', 'logic', 'focus', 'pattern', 'dual']
export const DAILY_ROUNDS_PER_MODE = 2

/**
 * Adaptive difficulty. Moves at most one step, only after at least two rounds at the current step,
 * and only on clear evidence: two strong rounds in a row to rise, two weak rounds in a row to fall.
 */
export const STRONG = 0.85
export const WEAK = 0.5
export function nextTier(tier: number, hist: number[], since: number, lv: Level): { tier: number; since: number } {
  const last2 = hist.slice(-2)
  if (since >= 2 && last2.length === 2) {
    if (last2.every((p) => p >= STRONG) && tier < BAND[lv].max) return { tier: tier + 1, since: 0 }
    if (last2.every((p) => p <= WEAK) && tier > BAND[lv].min) return { tier: tier - 1, since: 0 }
  }
  return { tier, since: since + 1 }
}
