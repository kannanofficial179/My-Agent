import { BAND } from './rules'
import type { Level, Mode, RoundResult } from './types'

/** A wrong pick costs more than a blind guess can win, so guessing never pays. */
export const PENALTY = 50
/** Answers faster than this on a choice round are not credited with speed or streak: nobody read the question that quickly. */
export const RAPID_MS: Record<Mode, number> = { memory: 0, logic: 600, focus: 250, pattern: 600, dual: 0 }
export const STREAK_STEP = 0.05
export const STREAK_CAP = 10
const GUESSED: Mode[] = ['logic', 'focus', 'pattern']

export interface Outcome { correct: number; total: number; rtMs: number; limitMs: number; timedOut: boolean; parts?: RoundResult['parts'] }

export function scoreRound(o: Outcome, mode: Mode, tier: number, level: Level, timed: boolean, streakBefore: number): Pick<RoundResult, 'score' | 'rapid' | 'streakAfter' | 'correctness'> {
  const correctness = o.total ? o.correct / o.total : 0
  const full = correctness === 1 && !o.timedOut
  const rapid = full && o.rtMs < RAPID_MS[mode]
  const speed = timed && full && !rapid && o.limitMs > 0 ? Math.round(30 * Math.max(0, 1 - o.rtMs / o.limitMs)) : 0
  const mult = full && !rapid ? 1 + STREAK_STEP * Math.min(streakBefore, STREAK_CAP) : 1
  const tierBoost = 1 + (tier - 1) * 0.04
  const gain = (100 * correctness + speed) * mult * tierBoost * BAND[level].mult
  // scaled like the reward, so guessing never pays at any tier or level
  const penalty = !full && !o.timedOut && GUESSED.includes(mode) ? PENALTY * tierBoost * BAND[level].mult : 0
  return { correctness, rapid, score: Math.round(gain - penalty), streakAfter: full ? (rapid ? streakBefore : streakBefore + 1) : 0 }
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
export const stdev = (xs: number[]) => { if (xs.length < 2) return 0; const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) }

export function summarize(results: RoundResult[], level: Level) {
  const right = results.reduce((a, r) => a + r.right, 0), wrong = results.reduce((a, r) => a + r.wrong, 0)
  const accuracy = right + wrong ? right / (right + wrong) : 0
  const perfs = results.map((r) => r.correctness)
  /** 1 when every round was equally good, falling as the rounds get uneven. A run of equally bad rounds earns nothing because it is scaled by accuracy. */
  const consistency = results.length > 1 ? Math.max(0, 1 - stdev(perfs) * 2) : 0
  const bonus = Math.round(consistency * accuracy * 10 * results.length * BAND[level].mult)
  const raw = results.reduce((a, r) => a + r.score, 0)
  return { score: Math.max(0, raw + bonus), raw, bonus, accuracy, consistency, right, wrong, timeMs: results.reduce((a, r) => a + r.rtMs, 0) }
}
