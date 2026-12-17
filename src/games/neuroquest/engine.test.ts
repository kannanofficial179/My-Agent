import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../shared/rng'
import { genMemory, judgeMemory, validateMemory, MEMORY_TIERS } from './gen-memory'
import { candidates, genLogic, outliers, solveEquation, solveSystem, validateLogic } from './gen-logic'
import { genFocus, validateFocus } from './gen-focus'
import { genPattern, validatePattern, shapeSig } from './gen-pattern'
import { genDual, judgeDigits, validateDual } from './gen-dual'
import { BAND, nextTier } from './rules'
import { PENALTY, scoreRound, summarize } from './scoring'
import { NeuroQuestEngine, type Answer } from './engine'
import { MODES, type Level, type Mode, type Round } from './types'

const TIERS = Array.from({ length: 10 }, (_, i) => i + 1)

describe('Memory Matrix generator', () => {
  it('every tier gives a valid, non-repeating sequence of the right length inside the grid', () => {
    for (const t of TIERS) for (let s = 1; s <= 30; s++) { const r = genMemory(mulberry32(s * 7 + t), t); expect(validateMemory(r)).toBeNull(); expect(r.seq).toHaveLength(MEMORY_TIERS[t - 1].len) }
  })
  it('difficulty never goes down as the tier rises', () => {
    for (let t = 2; t <= 10; t++) { const a = MEMORY_TIERS[t - 2], b = MEMORY_TIERS[t - 1]; expect(b.len * b.size).toBeGreaterThanOrEqual(a.len * a.size - 0); expect(b.len).toBeGreaterThanOrEqual(a.len) }
  })
  it('judges taps in order: first wrong tap ends the round, full match completes it', () => {
    const r = genMemory(mulberry32(5), 2)
    expect(judgeMemory(r, [])).toEqual({ correct: 0, mistake: false, done: false })
    expect(judgeMemory(r, r.seq.slice(0, 2))).toEqual({ correct: 2, mistake: false, done: false })
    expect(judgeMemory(r, r.seq)).toEqual({ correct: r.seq.length, mistake: false, done: true })
    const wrong = (r.seq[1] + 1) % (r.size * r.size)
    const w = judgeMemory(r, [r.seq[0], r.seq.includes(wrong) && wrong === r.seq[1] ? wrong : (r.seq.find((x) => x !== r.seq[1]) as number)])
    expect(w.mistake).toBe(true); expect(w.correct).toBe(1)
  })
  it('is deterministic for a seed', () => { expect(genMemory(mulberry32(9), 4)).toEqual(genMemory(mulberry32(9), 4)) })
})

describe('Number Logic generator', () => {
  it('250 puzzles across all tiers are unambiguous: one right option, answer re-derived independently', { timeout: 60000 }, () => {
    const kinds = new Set<string>()
    for (const t of TIERS) for (let s = 1; s <= 25; s++) {
      const r = genLogic(mulberry32(s * 131 + t), t); kinds.add(r.kind)
      expect(validateLogic(r)).toBeNull(); expect(r.options).toContain(r.answer); expect(new Set(r.options).size).toBe(r.options.length); expect(r.explanation.length).toBeGreaterThan(10)
    }
    expect(kinds.size).toBe(5)
  })
  it('the ambiguity check really rejects ambiguous sequences', () => {
    // 2, 4, 8 could be doubling (16) or +2,+4 (gaps grow, 14): two different next numbers
    expect(candidates([2, 4, 8], 3).size).toBeGreaterThan(1)
    // a long arithmetic run has one continuation
    expect([...candidates([5, 8, 11, 14, 17], 5)]).toEqual([20])
  })
  it('a gap in a sequence is pinned down by the other terms', () => { expect([...candidates([3, 6, null, 12, 15, 18], 2)]).toEqual([9]) })
  it('equation and system answers are exact', () => {
    expect(solveEquation([3, 7, 5, -5])).toBe(6); expect(solveSystem([14, 4, 0])).toBe(9); expect(solveSystem([14, 4, 1])).toBe(45)
  })
  it('odd-one-out has exactly one isolated number', () => { expect([...outliers([4, 8, 12, 16, 9]).keys()]).toEqual([4]); expect(outliers([3, 6, 9, 12, 14]).size).toBeGreaterThan(1) })
  it('does not repeat itself: 40 puzzles at one tier are nearly all different', () => {
    const sigs = new Set(Array.from({ length: 40 }, (_, s) => genLogic(mulberry32(s + 1000), 4).sig)); expect(sigs.size).toBeGreaterThan(34)
  })
  it('honours an avoid list', () => {
    const a = genLogic(mulberry32(3), 3); const b = genLogic(mulberry32(3), 3, (sig) => sig === a.sig); expect(b.sig).not.toBe(a.sig)
  })
})

describe('Focus Hunter generator', () => {
  it('exactly one odd cell at every tier, and the grid grows while time shrinks', () => {
    let prevSize = 0, prevLimit = Infinity
    for (const t of TIERS) { const r = genFocus(mulberry32(t), t); expect(validateFocus(r)).toBeNull(); expect(r.size).toBeGreaterThanOrEqual(prevSize); expect(r.limitMs).toBeLessThanOrEqual(prevLimit); prevSize = r.size; prevLimit = r.limitMs }
    for (let s = 0; s < 200; s++) expect(validateFocus(genFocus(mulberry32(s), 1 + (s % 10)))).toBeNull()
  })
  it('a corrupted grid is caught', () => { const r = genFocus(mulberry32(1), 3); r.cells[(r.target + 1) % r.cells.length] = { ...r.cells[r.target] }; expect(validateFocus(r)).not.toBeNull() })
})

describe('Pattern Master generator', () => {
  it('200 puzzles: every one has exactly one option that satisfies the rule, and options are visually distinct', () => {
    const kinds = new Set<string>()
    for (const t of TIERS) for (let s = 1; s <= 20; s++) { const r = genPattern(mulberry32(s * 17 + t), t); kinds.add(r.kind); expect(validatePattern(r)).toBeNull(); expect(new Set(r.options.map(shapeSig)).size).toBe(r.options.length); expect(r.options.length).toBeGreaterThanOrEqual(4) }
    expect(kinds.has('sequence') && kinds.has('matrix')).toBe(true)
  })
  it('tampering with the right answer is detected', () => {
    const r = genPattern(mulberry32(3), 5); r.answer = (r.answer + 1) % r.options.length; expect(validatePattern(r)).not.toBeNull()
  })
})

describe('Dual Task generator', () => {
  it('digits never repeat back to back, and load grows with the tier', () => {
    let prev = 0
    for (const t of TIERS) { const r = genDual(mulberry32(t), t); expect(validateDual(r)).toBeNull(); expect(r.digits.length).toBeGreaterThanOrEqual(prev); prev = r.digits.length; r.probes.forEach((p) => expect(validateFocus(p)).toBeNull()) }
  })
  it('scores the two tasks independently', () => {
    const r = genDual(mulberry32(2), 3)
    const out = NeuroQuestEngine.evaluate(r, { mode: 'dual', typed: r.digits, probes: r.probes.map((_, i) => ({ hit: i === 0, rtMs: 900 })) }, 5000, false)
    expect(out.parts!.memory).toBe(1); expect(out.parts!.focus).toBeCloseTo(1 / r.probes.length); expect(out.parts!.focusRtMs).toBe(900)
    expect(judgeDigits(r, [...r.digits.slice(0, -1), (r.digits[r.digits.length - 1] + 1) % 10])).toBe(r.digits.length - 1)
  })
})

describe('adaptive difficulty', () => {
  it('rises only after two strong rounds that follow at least two rounds at the current step', () => {
    expect(nextTier(3, [1], 1, 'normal')).toEqual({ tier: 3, since: 2 })
    expect(nextTier(3, [1, 1], 2, 'normal')).toEqual({ tier: 4, since: 0 })
    expect(nextTier(3, [1, 1], 1, 'normal').tier).toBe(3)        // cool-down: not yet two rounds here
  })
  it('falls after two weak rounds, never below the level or above it', () => {
    expect(nextTier(4, [0, 0.25], 2, 'normal').tier).toBe(3)
    expect(nextTier(BAND.normal.min, [0, 0], 5, 'normal').tier).toBe(BAND.normal.min)
    expect(nextTier(BAND.hard.max, [1, 1], 5, 'hard').tier).toBe(BAND.hard.max)
  })
  it('mixed results hold steady and never move more than one step', () => {
    expect(nextTier(5, [1, 0.5], 4, 'hard').tier).toBe(5)
    for (let t = 1; t <= 10; t++) for (const h of [[1, 1], [0, 0], [0.6, 0.9]]) expect(Math.abs(nextTier(t, h, 9, 'expert').tier - t)).toBeLessThanOrEqual(1)
  })
  it('plays out inside a session: a perfect player climbs, a failing player drops, one step at a time', () => {
    const play = (right: boolean) => {
      let s = NeuroQuestEngine.create({ mode: 'logic', level: 'normal', timed: false, seed: 11 }); const tiers = [s.round.tier]
      while (s.status === 'playing') { const r = s.round as Extract<Round, { mode: 'logic' }>; s = NeuroQuestEngine.submit(s, NeuroQuestEngine.evaluate(r, { mode: 'logic', value: right ? r.answer : r.options.find((o) => o !== r.answer)! }, 4000, false)); tiers.push(s.tiers.logic) }
      return tiers
    }
    const up = play(true), down = play(false)
    expect(up[up.length - 1]).toBeGreaterThan(up[0]); expect(down[down.length - 1]).toBeLessThan(down[0])
    for (const arr of [up, down]) for (let i = 1; i < arr.length; i++) expect(Math.abs(arr[i] - arr[i - 1])).toBeLessThanOrEqual(1)
    expect(Math.max(...up)).toBeLessThanOrEqual(BAND.normal.max); expect(Math.min(...down)).toBeGreaterThanOrEqual(BAND.normal.min)
  })
})

describe('scoring', () => {
  const base = { correct: 1, total: 1, rtMs: 3000, limitMs: 20000, timedOut: false }
  it('correct beats wrong; wrong costs points', () => {
    const good = scoreRound(base, 'logic', 3, 'normal', false, 0), bad = scoreRound({ ...base, correct: 0 }, 'logic', 3, 'normal', false, 0)
    expect(good.score).toBeGreaterThan(0); expect(bad.score).toBeLessThan(0); expect(bad.score).toBeLessThanOrEqual(-PENALTY)
  })
  it('blind guessing has a non-positive expected score on a four-way choice, at every level and tier', () => {
    for (const lv of ['easy', 'normal', 'hard', 'expert'] as Level[]) for (const mode of ['logic', 'pattern'] as Mode[]) for (const tier of TIERS) {
      const win = scoreRound({ ...base, rtMs: 1000 }, mode, tier, lv, true, 0).score, loss = scoreRound({ ...base, correct: 0, rtMs: 1000 }, mode, tier, lv, true, 0).score
      expect(0.25 * win + 0.75 * loss).toBeLessThanOrEqual(0)
    }
  })
  it('streaks multiply fully correct rounds only and reset on a mistake', () => {
    const s0 = scoreRound(base, 'logic', 3, 'normal', false, 0), s5 = scoreRound(base, 'logic', 3, 'normal', false, 5)
    expect(s5.score).toBeGreaterThan(s0.score); expect(s5.streakAfter).toBe(6)
    expect(scoreRound({ ...base, correct: 0 }, 'logic', 3, 'normal', false, 5).streakAfter).toBe(0)
  })
  it('an answer too fast to have been read earns no speed bonus and does not extend the streak', () => {
    const fast = scoreRound({ ...base, rtMs: 100 }, 'logic', 3, 'normal', true, 4), normal = scoreRound({ ...base, rtMs: 100 + 3000 }, 'logic', 3, 'normal', true, 4)
    expect(fast.rapid).toBe(true); expect(fast.streakAfter).toBe(4); expect(normal.streakAfter).toBe(5)
    expect(fast.score).toBeLessThan(normal.score)
  })
  it('speed only counts in timed mode', () => {
    const t = scoreRound({ ...base, rtMs: 1000 }, 'logic', 3, 'normal', true, 0).score, u = scoreRound({ ...base, rtMs: 1000 }, 'logic', 3, 'normal', false, 0).score
    expect(t).toBeGreaterThan(u); expect(scoreRound({ ...base, rtMs: 19000 }, 'logic', 3, 'normal', true, 0).score).toBeLessThan(t)
  })
  it('a timeout scores zero and breaks the streak but is not penalised like a wrong guess', () => {
    const r = scoreRound({ ...base, correct: 0, timedOut: true }, 'focus', 3, 'normal', true, 3); expect(r.score).toBe(0); expect(r.streakAfter).toBe(0)
  })
  it('memory gives partial credit; harder levels score more', () => {
    const half = scoreRound({ correct: 2, total: 4, rtMs: 5000, limitMs: 10000, timedOut: false }, 'memory', 3, 'normal', false, 0).score
    expect(half).toBeGreaterThan(0); expect(half).toBeLessThan(scoreRound({ correct: 4, total: 4, rtMs: 5000, limitMs: 10000, timedOut: false }, 'memory', 3, 'normal', false, 0).score)
    expect(scoreRound(base, 'logic', 3, 'expert', false, 0).score).toBeGreaterThan(scoreRound(base, 'logic', 3, 'easy', false, 0).score)
  })
  it('consistency pays only when you are accurate', () => {
    const mk = (c: number) => ({ mode: 'logic' as Mode, tier: 3, correctness: c, correct: c, total: 1, right: c, wrong: 1 - c, rtMs: 1, limitMs: 1, timedOut: false, rapid: false, score: 0, streakAfter: 0 })
    expect(summarize([mk(0), mk(0), mk(0)], 'normal').bonus).toBe(0)
    expect(summarize([mk(1), mk(1), mk(1)], 'normal').bonus).toBeGreaterThan(summarize([mk(1), mk(0), mk(1)], 'normal').bonus)
    expect(summarize([mk(1), mk(0), mk(1)], 'normal').accuracy).toBeCloseTo(2 / 3)
  })
})

describe('engine', () => {
  const answerRight = (r: Round, taps?: number[]): Answer => r.mode === 'memory' ? { mode: 'memory', taps: taps ?? r.seq } : r.mode === 'logic' ? { mode: 'logic', value: r.answer } : r.mode === 'focus' ? { mode: 'focus', cell: r.target } : r.mode === 'pattern' ? { mode: 'pattern', option: r.answer } : { mode: 'dual', typed: r.digits, probes: r.probes.map(() => ({ hit: true, rtMs: 800 })) }
  it('every mode plays to the end with the right number of rounds and a sensible summary', () => {
    for (const mode of MODES) {
      let s = NeuroQuestEngine.create({ mode, level: 'normal', timed: true, seed: 5 }); expect(s.total).toBe(NeuroQuestEngine.totalRounds(mode))
      while (s.status === 'playing') s = NeuroQuestEngine.submit(s, NeuroQuestEngine.evaluate(s.round, answerRight(s.round), 2500, false))
      const sum = NeuroQuestEngine.summary(s); expect(s.results).toHaveLength(s.total); expect(sum.accuracy).toBe(1); expect(sum.score).toBeGreaterThan(0); expect(s.bestStreak).toBe(s.total)
    }
  })
  it('the daily challenge covers all five modes and is identical for the same seed', () => {
    const a = NeuroQuestEngine.create({ mode: 'daily', level: 'normal', timed: false, seed: 99, date: '2026-12-17' }), b = NeuroQuestEngine.create({ mode: 'daily', level: 'normal', timed: false, seed: 99, date: '2026-12-17' })
    expect(a.round).toEqual(b.round)
    const modes: Mode[] = []; let s = a
    while (s.status === 'playing') { modes.push(s.round.mode); s = NeuroQuestEngine.submit(s, NeuroQuestEngine.evaluate(s.round, answerRight(s.round), 2000, false)) }
    expect(new Set(modes).size).toBe(5); expect(modes).toHaveLength(10)
  })
  it('the daily avoids puzzles it was told about', () => {
    const a = NeuroQuestEngine.create({ mode: 'daily', level: 'normal', timed: false, seed: 4 }); const b = NeuroQuestEngine.create({ mode: 'daily', level: 'normal', timed: false, seed: 4, avoid: (sig) => sig === a.round.sig })
    expect(b.round.sig).not.toBe(a.round.sig)
  })
  it('resuming rebuilds the identical round from the seed', () => {
    let s = NeuroQuestEngine.create({ mode: 'pattern', level: 'hard', timed: false, seed: 21 }); s = NeuroQuestEngine.submit(s, NeuroQuestEngine.evaluate(s.round, answerRight(s.round), 3000, false))
    expect(NeuroQuestEngine.rebuild(JSON.parse(JSON.stringify(s))).round).toEqual(s.round)
  })
  it('levels start at their own band and respect it', () => {
    for (const lv of ['easy', 'normal', 'hard', 'expert'] as Level[]) { const s = NeuroQuestEngine.create({ mode: 'focus', level: lv, timed: false, seed: 1 }); expect(s.round.tier).toBe(BAND[lv].start) }
    expect(NeuroQuestEngine.create({ mode: 'focus', level: 'easy', timed: false, seed: 1, startTiers: { focus: 9 } }).round.tier).toBe(BAND.easy.max)
  })
  it('mismatched answers are refused', () => { const s = NeuroQuestEngine.create({ mode: 'memory', level: 'easy', timed: false, seed: 1 }); expect(() => NeuroQuestEngine.evaluate(s.round, { mode: 'logic', value: 1 }, 1, false)).toThrow() })
  it('restart gives the same settings with fresh puzzles', () => {
    const s = NeuroQuestEngine.create({ mode: 'logic', level: 'hard', timed: true, seed: 1 }); const r = NeuroQuestEngine.restart(s)
    expect(r).toMatchObject({ mode: 'logic', level: 'hard', timed: true, index: 0, results: [] }); expect(r.seed).not.toBe(s.seed)
  })
})
