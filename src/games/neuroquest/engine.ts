import { seededRng, randomSeed } from '../shared/rng'
import { BAND, DAILY_PLAN, DAILY_ROUNDS_PER_MODE, ROUNDS, clampTier, nextTier } from './rules'
import { genMemory, judgeMemory } from './gen-memory'
import { genLogic } from './gen-logic'
import { genFocus } from './gen-focus'
import { genPattern } from './gen-pattern'
import { genDual, judgeDigits } from './gen-dual'
import { scoreRound, summarize, type Outcome } from './scoring'
import { MODES, type Level, type Mode, type Round, type RoundResult, type Session } from './types'

export type Answer =
  | { mode: 'memory'; taps: number[] }
  | { mode: 'logic'; value: number | null }
  | { mode: 'focus'; cell: number | null }
  | { mode: 'pattern'; option: number | null }
  | { mode: 'dual'; typed: number[]; probes: { hit: boolean; rtMs: number }[] }

export interface CreateOptions {
  mode: Mode | 'daily'; level: Level; timed: boolean; seed?: number; date?: string
  /** Where each mode starts. Falls back to the level's own starting step. */
  startTiers?: Partial<Record<Mode, number>>
  /** Puzzle signatures to skip (the daily challenge avoids what you saw recently). */
  avoid?: (sig: string) => boolean
  now?: number
}

const roundMode = (s: Pick<Session, 'mode'>, index: number): Mode => (s.mode === 'daily' ? DAILY_PLAN[Math.min(DAILY_PLAN.length - 1, Math.floor(index / DAILY_ROUNDS_PER_MODE))] : s.mode)
const totalRounds = (mode: Session['mode']) => (mode === 'daily' ? DAILY_PLAN.length * DAILY_ROUNDS_PER_MODE : ROUNDS[mode])

function makeRound(mode: Mode, tier: number, seed: number, index: number, avoid?: (sig: string) => boolean): Round {
  let r: Round | null = null
  for (let k = 0; k < 24; k++) {
    const rng = seededRng(`${seed}:${index}:${k}`)
    r = mode === 'memory' ? genMemory(rng, tier) : mode === 'logic' ? genLogic(rng, tier, avoid) : mode === 'focus' ? genFocus(rng, tier) : mode === 'pattern' ? genPattern(rng, tier) : genDual(rng, tier)
    if (!avoid || !avoid(r.sig)) return r
  }
  return r!
}

/** The one place that creates sessions, judges answers, adapts difficulty and finishes. Everything is a pure function of its inputs, so the same seed always plays the same game. */
export const NeuroQuestEngine = {
  totalRounds,
  roundMode,

  create(o: CreateOptions): Session {
    const seed = o.seed ?? randomSeed()
    const tiers = {} as Record<Mode, number>, since = {} as Record<Mode, number>, hist = {} as Record<Mode, number[]>
    for (const m of MODES) { tiers[m] = clampTier(o.startTiers?.[m] ?? BAND[o.level].start, o.level); since[m] = 0; hist[m] = [] }
    const base = { mode: o.mode, level: o.level, timed: o.timed, seed, date: o.date }
    return { v: 1, ...base, total: totalRounds(o.mode), index: 0, tiers, since, hist, streak: 0, bestStreak: 0, results: [], sigs: [], activeMs: 0, startedAt: o.now ?? Date.now(), status: 'playing', round: makeRound(roundMode(base, 0), tiers[roundMode(base, 0)], seed, 0, o.avoid) }
  },

  /** Rebuild the round on screen from the seed (used when a saved session is resumed). */
  rebuild(s: Session, avoid?: (sig: string) => boolean): Session {
    if (s.status === 'done') return s
    const m = roundMode(s, s.index)
    return { ...s, round: makeRound(m, s.tiers[m], s.seed, s.index, avoid) }
  },

  /** Turn what the player did into a right/wrong count. Pure and independent of the UI. */
  evaluate(round: Round, a: Answer, rtMs: number, timedOut: boolean): Outcome {
    if (round.mode === 'memory' && a.mode === 'memory') {
      const j = judgeMemory(round, a.taps)
      return { correct: timedOut ? 0 : j.correct, total: round.seq.length, rtMs, limitMs: round.seq.length * 1500 + 2000, timedOut }
    }
    if (round.mode === 'logic' && a.mode === 'logic') return { correct: !timedOut && a.value === round.answer ? 1 : 0, total: 1, rtMs, limitMs: round.limitMs, timedOut }
    if (round.mode === 'focus' && a.mode === 'focus') return { correct: !timedOut && a.cell === round.target ? 1 : 0, total: 1, rtMs, limitMs: round.limitMs, timedOut }
    if (round.mode === 'pattern' && a.mode === 'pattern') return { correct: !timedOut && a.option === round.answer ? 1 : 0, total: 1, rtMs, limitMs: round.limitMs, timedOut }
    if (round.mode === 'dual' && a.mode === 'dual') {
      const digits = judgeDigits(round, a.typed), hits = a.probes.filter((p) => p.hit).length
      const hitRt = a.probes.filter((p) => p.hit).map((p) => p.rtMs)
      return { correct: digits + hits, total: round.digits.length + round.probes.length, rtMs, limitMs: round.probes.length * round.probeLimitMs, timedOut,
        parts: { memory: round.digits.length ? digits / round.digits.length : 0, focus: round.probes.length ? hits / round.probes.length : 0, focusRtMs: hitRt.length ? hitRt.reduce((x, y) => x + y, 0) / hitRt.length : 0, focusRefMs: round.probeLimitMs } }
    }
    throw new Error('answer does not match the round')
  },

  /** Record the outcome, adapt the next round's difficulty and move on. */
  submit(s: Session, o: Outcome, avoid?: (sig: string) => boolean): Session {
    if (s.status === 'done') return s
    const mode = s.round.mode
    const sc = scoreRound(o, mode, s.round.tier, s.level, s.timed, s.streak)
    const result: RoundResult = { mode, tier: s.round.tier, correctness: sc.correctness, correct: o.correct, total: o.total, right: o.correct, wrong: o.total - o.correct, rtMs: Math.round(o.rtMs), limitMs: o.limitMs, timedOut: o.timedOut, rapid: sc.rapid, score: sc.score, parts: o.parts, streakAfter: sc.streakAfter }
    const hist = { ...s.hist, [mode]: [...s.hist[mode], sc.correctness] }
    const adapted = nextTier(s.tiers[mode], hist[mode], s.since[mode], s.level)
    const tiers = { ...s.tiers, [mode]: adapted.tier }, since = { ...s.since, [mode]: adapted.since }
    const index = s.index + 1, results = [...s.results, result]
    const base = { ...s, sigs: [...s.sigs, s.round.sig], tiers, since, hist, results, index, streak: sc.streakAfter, bestStreak: Math.max(s.bestStreak, sc.streakAfter) }
    if (index >= s.total) return { ...base, status: 'done' }
    const next = roundMode(s, index)
    return { ...base, round: makeRound(next, tiers[next], s.seed, index, avoid) }
  },

  summary: (s: Session) => summarize(s.results, s.level),

  /** Same settings, fresh puzzles. */
  restart(s: Session, startTiers?: CreateOptions['startTiers']): Session {
    return NeuroQuestEngine.create({ mode: s.mode, level: s.level, timed: s.timed, startTiers, now: Date.now() })
  },
}
