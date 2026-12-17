import { beforeEach, describe, expect, it } from 'vitest'
import { getDb } from '@/db/db'
import { NeuroQuestEngine, type Answer } from './engine'
import { ACHIEVEMENTS, bestKey, clearSession, currentDailyStreak, dailyTrend, emptyProfile, loadProfile, loadSession, reactionScore, recentSignatures, recordSession, saveProfile, saveSession, skillLevel, skillsOf, weeklyTrend } from './profile'
import { recommend, startTiers } from './recommend'
import { parseNeuro } from './chat'
import { MODES, type Level, type Mode, type Round, type Session } from './types'

const right = (r: Round): Answer => r.mode === 'memory' ? { mode: 'memory', taps: r.seq } : r.mode === 'logic' ? { mode: 'logic', value: r.answer } : r.mode === 'focus' ? { mode: 'focus', cell: r.target } : r.mode === 'pattern' ? { mode: 'pattern', option: r.answer } : { mode: 'dual', typed: r.digits, probes: r.probes.map(() => ({ hit: true, rtMs: 900 })) }
const wrong = (r: Round): Answer => r.mode === 'memory' ? { mode: 'memory', taps: [(r.seq[0] + 1) % (r.size * r.size)].filter((x) => x !== r.seq[0]) } : r.mode === 'logic' ? { mode: 'logic', value: r.options.find((o) => o !== r.answer)! } : r.mode === 'focus' ? { mode: 'focus', cell: (r.target + 1) % r.cells.length } : r.mode === 'pattern' ? { mode: 'pattern', option: (r.answer + 1) % r.options.length } : { mode: 'dual', typed: [], probes: r.probes.map(() => ({ hit: false, rtMs: 3000 })) }
function play(mode: Mode | 'daily', level: Level, opts: { good?: boolean; seed?: number; date?: string; timed?: boolean } = {}): Session {
  let s = NeuroQuestEngine.create({ mode, level, timed: opts.timed ?? false, seed: opts.seed ?? 1, date: opts.date })
  while (s.status === 'playing') s = NeuroQuestEngine.submit(s, NeuroQuestEngine.evaluate(s.round, (opts.good ?? true) ? right(s.round) : wrong(s.round), 2500, false))
  return { ...s, activeMs: 61_000 }
}
const NOW = new Date(2026, 11, 17, 10).getTime()

beforeEach(async () => { const db = await getDb(); await db.clear('gameSaves') })

describe('persistence in the existing IndexedDB', () => {
  it('the profile survives a reload and is not listed as an unfinished game', async () => {
    const p = recordSession(emptyProfile(), play('logic', 'normal'), NOW).profile
    await saveProfile(p)
    expect(await loadProfile()).toEqual(p)
    const rows = await (await getDb()).getAll('gameSaves'); expect(rows.filter((r) => r.status === 'active')).toHaveLength(0)
  })
  it('an unfinished session is saved, resumes at the same round, and is cleared when finished', async () => {
    let s = NeuroQuestEngine.create({ mode: 'pattern', level: 'hard', timed: true, seed: 8 }); s = NeuroQuestEngine.submit(s, NeuroQuestEngine.evaluate(s.round, right(s.round), 3000, false))
    await saveSession(s)
    const back = await loadSession(); expect(back).toMatchObject({ mode: 'pattern', level: 'hard', index: 1 }); expect(NeuroQuestEngine.rebuild(back!).round).toEqual(s.round)
    await clearSession(); expect(await loadSession()).toBeNull()
  })
  it('a missing or broken profile gives a clean one instead of an error', async () => {
    expect(await loadProfile()).toEqual(emptyProfile())
    const { putSave } = await import('@/db/games'); await putSave({ key: 'neuroquest:profile', gameId: 'neuroquest', state: { v: 99 }, status: 'done', updatedAt: 1 }); expect(await loadProfile()).toEqual(emptyProfile())
  })
})

describe('recording a finished session', () => {
  it('stores score, accuracy and per-skill performance from the real answers', () => {
    const r = recordSession(emptyProfile(), play('memory', 'normal'), NOW)
    expect(r.record).toMatchObject({ mode: 'memory', level: 'normal', accuracy: 1, rounds: 8, date: '2026-12-17' }); expect(r.record.skills).toEqual({ memory: 100 })
    expect(r.profile.sessions).toHaveLength(1); expect(r.newBest).toBe(false); expect(r.previousBest).toBeNull()
    expect(r.profile.bests[bestKey('memory', 'normal', false)].score).toBe(r.record.score)
  })
  it('flags a personal best only when the old record is beaten, and keeps the higher one', () => {
    const good = recordSession(emptyProfile(), play('logic', 'normal'), NOW)
    const worse = recordSession(good.profile, play('logic', 'normal', { good: false }), NOW + 1)
    expect(worse.newBest).toBe(false); expect(worse.profile.bests[bestKey('logic', 'normal', false)].score).toBe(good.record.score)
    const better = recordSession(worse.profile, play('logic', 'normal', { seed: 1 }), NOW + 2); expect(better.newBest).toBe(false)   // equal, not beaten
    const lower = recordSession({ ...good.profile, bests: { [bestKey('logic', 'normal', false)]: { ...good.profile.bests[bestKey('logic', 'normal', false)], score: 5 } } }, play('logic', 'normal'), NOW + 3); expect(lower.newBest).toBe(true)
  })
  it('timed and untimed records are kept apart, and so are levels', () => {
    let p = recordSession(emptyProfile(), play('focus', 'normal', { timed: true }), NOW).profile; p = recordSession(p, play('focus', 'normal', { timed: false }), NOW).profile; p = recordSession(p, play('focus', 'hard'), NOW).profile
    expect(Object.keys(p.bests).sort()).toEqual(['focus:hard:u', 'focus:normal:t', 'focus:normal:u'])
  })
  it('remembers where each mode finished so the next session starts there', () => {
    const s = play('logic', 'normal'); const p = recordSession(emptyProfile(), s, NOW).profile
    expect(p.tiers['logic:normal']).toBe(s.tiers.logic); expect(startTiers(p, 'normal').logic).toBe(s.tiers.logic); expect(startTiers(p, 'hard')).toEqual({})
  })
  it('trims old sessions but never the personal bests', () => {
    let p = emptyProfile(); const s = play('focus', 'easy')
    for (let i = 0; i < 405; i++) p = recordSession(p, s, NOW + i).profile
    expect(p.sessions).toHaveLength(400); expect(Object.keys(p.bests)).toHaveLength(1)
  })
})

describe('daily quest', () => {
  const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`
  const dailySession = (d: string, good = true) => play('daily', 'normal', { seed: 5, date: d, good })
  it('builds a streak on consecutive days, resets after a gap, and ignores a second go the same day', () => {
    let p = emptyProfile()
    p = recordSession(p, dailySession(day(10)), new Date(2026, 11, 10, 9).getTime()).profile
    p = recordSession(p, dailySession(day(11)), new Date(2026, 11, 11, 9).getTime()).profile
    expect(p.daily.streak).toBe(2)
    const again = recordSession(p, dailySession(day(11), false), new Date(2026, 11, 11, 18).getTime()); expect(again.official).toBe(false); expect(again.profile.daily.streak).toBe(2); expect(again.profile.daily.done[day(11)].accuracy).toBe(1)
    p = recordSession(p, dailySession(day(14)), new Date(2026, 11, 14, 9).getTime()).profile
    expect(p.daily.streak).toBe(1); expect(p.daily.best).toBe(2)
  })
  it('the streak shown lapses if yesterday was missed', () => {
    const p = recordSession(emptyProfile(), dailySession(day(10)), new Date(2026, 11, 10, 9).getTime()).profile
    expect(currentDailyStreak(p, day(10))).toBe(1); expect(currentDailyStreak(p, day(11))).toBe(1); expect(currentDailyStreak(p, day(12))).toBe(0)
  })
  it('remembers every puzzle of earlier days so later dailies can avoid them, but not today’s', () => {
    const p = recordSession(emptyProfile(), dailySession(day(10)), new Date(2026, 11, 10, 9).getTime()).profile
    expect(recentSignatures(p, day(11)).size).toBe(10); expect(recentSignatures(p, day(10)).size).toBe(0)
  })
  it('two different days never serve the same puzzles when the earlier one is on record', () => {
    const d1 = NeuroQuestEngine.create({ mode: 'daily', level: 'normal', timed: false, seed: 77, date: day(10) })
    const p = recordSession(emptyProfile(), play('daily', 'normal', { seed: 77, date: day(10) }), new Date(2026, 11, 10, 9).getTime()).profile
    const seen = recentSignatures(p, day(11)), d2 = NeuroQuestEngine.create({ mode: 'daily', level: 'normal', timed: false, seed: 77, date: day(11), avoid: (s) => seen.has(s) })
    expect(seen.has(d1.round.sig)).toBe(true); expect(seen.has(d2.round.sig)).toBe(false)
  })
})

describe('skills, trends and achievements show only what was measured', () => {
  it('an empty profile has no skill values and empty charts', () => {
    const p = emptyProfile(); for (const s of ['memory', 'logic', 'focus', 'reaction', 'problem'] as const) expect(skillLevel(p, s)).toMatchObject({ value: null, samples: 0 })
    expect(dailyTrend(p).every((b) => b.sessions === 0 && b.accuracy === null)).toBe(true); expect(weeklyTrend(p).every((b) => b.accuracy === null)).toBe(true)
  })
  it('each mode feeds the right skills; focus also yields a reaction value and dual feeds two skills', () => {
    expect(Object.keys(skillsOf(play('logic', 'normal').results))).toEqual(['logic']); expect(Object.keys(skillsOf(play('pattern', 'normal').results))).toEqual(['problem'])
    expect(Object.keys(skillsOf(play('focus', 'normal').results)).sort()).toEqual(['focus', 'reaction']); expect(Object.keys(skillsOf(play('dual', 'normal').results)).sort()).toEqual(['focus', 'memory', 'reaction'])
    expect(skillsOf(play('logic', 'normal', { good: false }).results).logic).toBe(0)
  })
  it('reaction rewards finding the target with time to spare', () => { expect(reactionScore(1000, 4000)).toBe(75); expect(reactionScore(4000, 4000)).toBe(0); expect(reactionScore(9000, 4000)).toBe(0) })
  it('daily and weekly charts bucket sessions by their real dates', () => {
    const p = recordSession(emptyProfile(), play('logic', 'normal'), NOW).profile
    const week = dailyTrend(p, 7, new Date(2026, 11, 17)); expect(week[6]).toMatchObject({ key: '2026-12-17', sessions: 1, accuracy: 100 }); expect(week.slice(0, 6).every((b) => b.sessions === 0)).toBe(true)
    expect(weeklyTrend(p, 6, new Date(2026, 11, 17)).at(-1)).toMatchObject({ sessions: 1, accuracy: 100 })
  })
  it('achievements are earned from real results and only once', () => {
    const a = recordSession(emptyProfile(), play('logic', 'normal'), NOW); expect(a.unlocked.map((x) => x.id).sort()).toEqual(['first', 'flawless', 'streak8'].filter((id) => a.profile.achievements[id]).sort())
    expect(a.profile.achievements.first).toBe(NOW); const b = recordSession(a.profile, play('logic', 'normal'), NOW + 5); expect(b.unlocked.map((x) => x.id)).not.toContain('first'); expect(b.profile.achievements.first).toBe(NOW)
    expect(ACHIEVEMENTS.find((x) => x.id === 'all-modes')!.earned(emptyProfile())).toBe(false)
    let p = emptyProfile(); for (const m of MODES) p = recordSession(p, play(m, 'easy'), NOW).profile; expect(p.achievements['all-modes']).toBeTruthy()
  })
})

describe('recommended next challenge', () => {
  const today = '2026-12-17'
  it('eases off after a poor result, suggests the daily when it is open, and steps up after a great one', () => {
    const bad = recordSession(emptyProfile(), play('logic', 'hard', { good: false }), NOW); expect(recommend(bad.profile, bad.record, today)).toMatchObject({ mode: 'logic', level: 'normal' })
    const good = recordSession(emptyProfile(), play('logic', 'normal'), NOW); expect(recommend(good.profile, good.record, today).mode).toBe('daily')
    const done = recordSession(good.profile, play('daily', 'normal', { date: today }), NOW); expect(recommend({ ...done.profile }, good.record, today)).toMatchObject({ mode: 'logic', level: 'hard' })
  })
  it('otherwise points at a game not tried yet, then the weakest skill', () => {
    let p = recordSession(emptyProfile(), play('daily', 'normal', { date: today }), NOW).profile
    expect(MODES).toContain(recommend(p, undefined, today).mode)
    for (const m of MODES) p = recordSession(p, play(m, 'normal', { good: m !== 'focus' }), NOW).profile
    p = { ...p, sessions: p.sessions.filter((s) => s.mode !== 'daily') }
    expect(recommend(p, undefined, today)).toMatchObject({ mode: 'focus' })
  })
})

describe('Bobo commands', () => {
  const t = (s: string, saved = false) => parseNeuro(s, saved)
  it('understands the requested phrases', () => {
    expect(t('Bobo, start brain training')).toEqual({ kind: 'start', level: undefined, timed: undefined })
    expect(t('Play memory game')).toMatchObject({ kind: 'start', mode: 'memory' })
    expect(t('Give me a difficult logic puzzle')).toMatchObject({ kind: 'start', mode: 'logic', level: 'hard' })
    expect(t('Start today\'s brain challenge')).toMatchObject({ kind: 'start', daily: true })
    expect(t('Show my brain game progress')).toEqual({ kind: 'progress' })
    expect(t('Continue my last challenge', true)).toEqual({ kind: 'continue' })
  })
  it('does not hijack things it should leave alone', () => {
    expect(t('Continue my last challenge', false)).toBeNull(); expect(t('play memory match')).toBeNull(); expect(t('show my brain training progress')).toBeNull()
    expect(t('start a focus session')).toBeNull(); expect(t('play chess')).toBeNull(); expect(t('what is the weather')).toBeNull()
  })
  it('reads level and timing', () => {
    expect(t('start an untimed expert focus hunter')).toMatchObject({ mode: 'focus', level: 'expert', timed: false }); expect(t('play dual task easy')).toMatchObject({ mode: 'dual', level: 'easy' }); expect(t('start pattern master')).toMatchObject({ mode: 'pattern' })
  })
})
