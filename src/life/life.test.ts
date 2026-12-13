import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb, wipeAll } from '@/db/db'
import { adherence, bestStreak, dayProgress, dayRoutines, mostMissed, partOf, routineDayStreak, ruleDueOn, scheduledOn, streak } from './logic'
import { useLife } from './store'
import type { PersonalRule, Routine, RoutineCompletion, RuleEntry } from './types'

const rule = (o: Partial<PersonalRule> = {}): PersonalRule => ({ id: 'r1', schema: 1, title: 'No sugar', description: '', category: 'Health & Lifestyle', frequency: 'daily', days: [], startDate: '2026-12-01', reminderOn: false, priority: 'normal', status: 'active', createdAt: 1, updatedAt: 1, ...o })
const ent = (date: string, status: RuleEntry['status'], ruleId = 'r1'): RuleEntry => ({ id: `${ruleId}:${date}`, ruleId, ruleTitle: 'x', date, status, at: 1 })

describe('schedules', () => {
  // 2026-12-14 is a Monday, 2026-12-13 a Sunday
  it('weekdays skip the weekend, custom uses the chosen days, weekly uses one', () => {
    expect(scheduledOn({ frequency: 'weekdays', days: [], startDate: '2026-12-01' }, '2026-12-13')).toBe(false)
    expect(scheduledOn({ frequency: 'weekdays', days: [], startDate: '2026-12-01' }, '2026-12-14')).toBe(true)
    expect(scheduledOn({ frequency: 'custom', days: [0, 3], startDate: '2026-12-01' }, '2026-12-13')).toBe(true)
    expect(scheduledOn({ frequency: 'custom', days: [0, 3], startDate: '2026-12-01' }, '2026-12-14')).toBe(false)
    expect(scheduledOn({ frequency: 'weekly', days: [], startDate: '2026-12-02' }, '2026-12-09')).toBe(true)   // start was a Wednesday
    expect(scheduledOn({ frequency: 'weekly', days: [], startDate: '2026-12-02' }, '2026-12-10')).toBe(false)
  })
  it('is not due before the start, after the end, while paused, or when not active', () => {
    expect(ruleDueOn(rule(), '2026-11-30')).toBe(false)
    expect(ruleDueOn(rule({ endDate: '2026-12-05' }), '2026-12-06')).toBe(false)
    expect(ruleDueOn(rule({ pausedUntil: '2026-12-08' }), '2026-12-07')).toBe(false)
    expect(ruleDueOn(rule({ pausedUntil: '2026-12-08' }), '2026-12-08')).toBe(true)
    expect(ruleDueOn(rule({ status: 'archived' }), '2026-12-07')).toBe(false)
  })
})

describe('adherence and streaks', () => {
  const entries = [ent('2026-12-08', 'followed'), ent('2026-12-09', 'followed'), ent('2026-12-10', 'skipped'), ent('2026-12-11', 'followed'), ent('2026-12-12', 'missed')]
  it('counts followed against missed; skipped and unmarked are not failures', () => {
    const a = adherence(rule(), entries, '2026-12-07', '2026-12-13', '2026-12-13')
    expect(a).toMatchObject({ followed: 3, missed: 1, skipped: 1, unmarked: 1 })   // 12-07 was never marked
    expect(a.rate).toBeCloseTo(0.75)
  })
  it('has no rate when nothing was marked', () => { expect(adherence(rule(), [], '2026-12-07', '2026-12-13', '2026-12-13').rate).toBeNull() })
  it('bridges a skipped day and ends on a miss', () => {
    expect(streak(rule(), entries, '2026-12-11')).toBe(3)                           // 11, (10 skipped), 9, 8
    expect(streak(rule(), entries, '2026-12-12')).toBe(0)                           // 12 missed
  })
  it('keeps a streak alive while today is still unmarked', () => {
    expect(streak(rule(), [ent('2026-12-11', 'followed'), ent('2026-12-12', 'followed')], '2026-12-13')).toBe(2)
  })
  it('an unmarked past day breaks the streak', () => { expect(streak(rule(), [ent('2026-12-12', 'followed')], '2026-12-13')).toBe(1) })
  it('best streak', () => { expect(bestStreak(rule(), entries, '2026-12-13')).toBe(3) })
  it('lists the most missed rules first', () => {
    const r2 = rule({ id: 'r2', title: 'Water' })
    const list = mostMissed([rule(), r2], [...entries, ent('2026-12-11', 'missed', 'r2'), ent('2026-12-12', 'missed', 'r2')], '2026-12-13')
    expect(list.map((x) => x.rule.id)).toEqual(['r2', 'r1'])
  })
})

const routine = (o: Partial<Routine> = {}): Routine => ({ id: 'a', schema: 1, name: 'Workout', description: '', category: 'Fitness', start: '06:00', durationMin: 30, repeat: 'daily', days: [], reminderOn: false, reminderLeadMin: 0, priority: 'normal', status: 'active', order: 0, createdAt: new Date(2026, 11, 1).getTime(), updatedAt: 1, ...o })
const comp = (routineId: string, date: string, status: RoutineCompletion['status'] = 'done'): RoutineCompletion => ({ id: `${routineId}:${date}`, routineId, routineName: 'x', date, status, at: 1 })

describe('routines', () => {
  it('sorts by time, groups by part of day and flags missed ones only after their time', () => {
    const rs = [routine({ id: 'b', name: 'Read', start: '20:00', order: 1 }), routine()]
    const items = dayRoutines(rs, [comp('a', '2026-12-13')], '2026-12-13', 12 * 60)
    expect(items.map((i) => [i.routine.id, i.state])).toEqual([['a', 'done'], ['b', 'pending']])
    expect(dayRoutines(rs, [], '2026-12-13', 12 * 60).map((i) => i.state)).toEqual(['missed', 'pending'])
    expect(dayRoutines(rs, [], '2026-12-12', 0, 'past').map((i) => i.state)).toEqual(['missed', 'missed'])
    expect([partOf('06:00'), partOf('13:00'), partOf('19:00')]).toEqual(['morning', 'afternoon', 'evening'])
  })
  it('progress ignores skipped ones', () => {
    const items = dayRoutines([routine(), routine({ id: 'b', start: '07:00' }), routine({ id: 'c', start: '08:00' })], [comp('a', '2026-12-13'), comp('b', '2026-12-13', 'skipped')], '2026-12-13', 600)
    expect(dayProgress(items)).toBe(50)
  })
  it('day streak counts days with everything done or skipped', () => {
    const rs = [routine()]
    expect(routineDayStreak(rs, [comp('a', '2026-12-11'), comp('a', '2026-12-12', 'skipped')], '2026-12-13')).toBe(2)
    expect(routineDayStreak(rs, [comp('a', '2026-12-11')], '2026-12-13')).toBe(0)
  })
})

describe('stored rules and routines', () => {
  beforeEach(async () => { await closeDb(); await getDb(); await wipeAll(); useLife.setState({ loaded: false, rules: [], ruleEntries: [], routines: [], completions: [] }) })
  it('a rule survives a reload, with its edits', async () => {
    const r = await useLife.getState().addRule({ title: ' No smoking ', category: 'Health & Lifestyle' })
    await useLife.getState().updateRule(r.id, { description: 'Not even one', priority: 'high' })
    useLife.setState({ rules: [] }); await closeDb(); await useLife.getState().load()
    expect(useLife.getState().rules).toMatchObject([{ title: 'No smoking', description: 'Not even one', priority: 'high' }])
  })
  it('rejects bad input instead of saving it', async () => {
    await expect(useLife.getState().addRule({ title: '  ' })).rejects.toThrow(/title/)
    await expect(useLife.getState().addRule({ title: 'x', reminderTime: '25:00' })).rejects.toThrow(/reminder/)
    await expect(useLife.getState().addRule({ title: 'x', startDate: '2026-12-10', endDate: '2026-12-01' })).rejects.toThrow(/end date/)
    await expect(useLife.getState().addRule({ title: 'x', frequency: 'custom' })).rejects.toThrow(/weekday/)
    expect(useLife.getState().rules).toEqual([])
  })
  it('marking a day twice keeps one line, and the future cannot be marked', async () => {
    const r = await useLife.getState().addRule({ title: 'Read' })
    await useLife.getState().markRule(r.id, '2026-12-01', 'missed'); await useLife.getState().markRule(r.id, '2026-12-01', 'followed')
    expect(useLife.getState().ruleEntries.filter((e) => e.ruleId === r.id)).toHaveLength(1)
    await expect(useLife.getState().markRule(r.id, '2999-01-01', 'followed')).rejects.toThrow(/not happened/)
  })
  it('deleting a rule keeps its history', async () => {
    const r = await useLife.getState().addRule({ title: 'No alcohol', startDate: '2026-12-01' })
    await useLife.getState().markRule(r.id, '2026-12-02', 'followed'); await useLife.getState().deleteRule(r.id)
    await useLife.getState().load()
    expect(useLife.getState().rules).toEqual([]); expect(useLife.getState().ruleEntries).toMatchObject([{ ruleTitle: 'No alcohol', status: 'followed' }])
  })
  it('a routine linked to a rule marks the rule followed when completed, and delete keeps completions', async () => {
    const rule = await useLife.getState().addRule({ title: 'Exercise daily', startDate: '2026-12-01' })
    const rt = await useLife.getState().addRoutine({ name: 'Workout', start: '06:00', ruleId: rule.id })
    await useLife.getState().markRoutine(rt.id, '2026-12-02', 'done')
    expect(useLife.getState().ruleEntries).toMatchObject([{ ruleId: rule.id, date: '2026-12-02', status: 'followed' }])
    await useLife.getState().deleteRoutine(rt.id); await useLife.getState().load()
    expect(useLife.getState().completions).toMatchObject([{ routineName: 'Workout' }])
  })
  it('reorders and rejects an end before the start', async () => {
    const a = await useLife.getState().addRoutine({ name: 'A', start: '06:00' }); const b = await useLife.getState().addRoutine({ name: 'B', start: '07:00' })
    await useLife.getState().moveRoutine(b.id, -1)
    expect(useLife.getState().routines.map((r) => r.name)).toEqual(['B', 'A'])
    await expect(useLife.getState().addRoutine({ name: 'C', start: '08:00', end: '07:00' })).rejects.toThrow(/end time/)
    void a
  })
})
