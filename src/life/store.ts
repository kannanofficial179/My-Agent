/** Rules and routines: one store, persisted to IndexedDB on every change. Every write reads back what it saved before saying so. */
import { create } from 'zustand'
import { bus } from '@/agent/bus'
import { getDb } from '@/db/db'
import { newId } from '@/lib/game'
import { dateKey } from '@/pa/logic'
import { completionId, entryId, routineDueOn } from './logic'
import { LIFE_SCHEMA, type PersonalRule, type Routine, type RoutineCompletion, type RuleEntry } from './types'

type Stores = { personalRules: PersonalRule; ruleHistory: RuleEntry; dailyRoutines: Routine; routineCompletions: RoutineCompletion }
async function all<S extends keyof Stores>(s: S): Promise<Stores[S][]> { return (await (await getDb()).getAll(s)) as Stores[S][] }
async function put<S extends keyof Stores>(s: S, row: Stores[S]) { await (await getDb()).put(s, row as never); return row }
async function get<S extends keyof Stores>(s: S, id: string) { return (await (await getDb()).get(s, id)) as Stores[S] | undefined }
async function del<S extends keyof Stores>(s: S, id: string) { await (await getDb()).delete(s, id) }

const upsert = <T extends { id: string }>(list: T[], row: T) => (list.some((x) => x.id === row.id) ? list.map((x) => (x.id === row.id ? row : x)) : [...list, row])

export type RuleDraft = Partial<Omit<PersonalRule, 'id' | 'schema' | 'createdAt' | 'updatedAt'>> & { title: string }
export type RoutineDraft = Partial<Omit<Routine, 'id' | 'schema' | 'createdAt' | 'updatedAt'>> & { name: string; start: string }

export class LifeError extends Error {}
function need(cond: unknown, msg: string): asserts cond { if (!cond) throw new LifeError(msg) }
const time = (t?: string) => !t || /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
const day = (d?: string) => !d || /^\d{4}-\d{2}-\d{2}$/.test(d)

interface LifeState {
  loaded: boolean
  rules: PersonalRule[]; ruleEntries: RuleEntry[]; routines: Routine[]; completions: RoutineCompletion[]
  load: () => Promise<void>

  addRule: (d: RuleDraft) => Promise<PersonalRule>
  updateRule: (id: string, patch: Partial<PersonalRule>) => Promise<PersonalRule>
  setRuleStatus: (id: string, status: PersonalRule['status'], pausedUntil?: string) => Promise<PersonalRule>
  /** Removes the rule; its history stays (each line carries the rule's title). */
  deleteRule: (id: string) => Promise<void>
  markRule: (id: string, date: string, status: RuleEntry['status'], reason?: string) => Promise<RuleEntry>
  clearRuleMark: (id: string, date: string) => Promise<void>

  addRoutine: (d: RoutineDraft) => Promise<Routine>
  updateRoutine: (id: string, patch: Partial<Routine>) => Promise<Routine>
  deleteRoutine: (id: string) => Promise<void>
  moveRoutine: (id: string, dir: -1 | 1) => Promise<void>
  markRoutine: (id: string, date: string, status: RoutineCompletion['status'], extra?: { reason?: string; count?: number }) => Promise<RoutineCompletion>
  undoRoutine: (id: string, date: string) => Promise<void>
}

export const useLife = create<LifeState>((set, get_) => ({
  loaded: false, rules: [], ruleEntries: [], routines: [], completions: [],
  async load() {
    const [rules, ruleEntries, routines, completions] = await Promise.all([all('personalRules'), all('ruleHistory'), all('dailyRoutines'), all('routineCompletions')])
    set({ rules, ruleEntries, routines: routines.sort((a, b) => a.order - b.order), completions, loaded: true })
  },

  async addRule(d) {
    const title = d.title.trim(); need(title, 'A rule needs a title.')
    need(time(d.reminderTime), 'The reminder time must look like 06:30.'); need(day(d.startDate) && day(d.endDate), 'Dates must look like 2026-12-31.')
    const startDate = d.startDate ?? dateKey(new Date()); need(!d.endDate || d.endDate >= startDate, 'The end date is before the start date.')
    const now = Date.now()
    const frequency = d.frequency ?? 'daily'
    need(frequency !== 'custom' || (d.days?.length ?? 0) > 0, 'Pick at least one weekday.')
    const row: PersonalRule = {
      id: newId(), schema: LIFE_SCHEMA, title, description: d.description?.trim() ?? '', category: d.category?.trim() || 'Custom', frequency, days: [...new Set(d.days ?? [])].filter((x) => x >= 0 && x <= 6),
      startDate, endDate: d.endDate || undefined, reminderOn: !!d.reminderOn && !!d.reminderTime, reminderTime: d.reminderTime || undefined, priority: d.priority ?? 'normal',
      target: d.target && d.target.count > 0 ? { count: Math.round(d.target.count), unit: d.target.unit.trim() } : undefined, status: d.status ?? 'active', pausedUntil: d.pausedUntil, createdAt: now, updatedAt: now,
    }
    await put('personalRules', row)
    need(await get('personalRules', row.id), 'The rule could not be saved.')
    set({ rules: upsert(get_().rules, row) }); return row
  },
  async updateRule(id, patch) {
    const cur = get_().rules.find((r) => r.id === id); need(cur, 'That rule no longer exists.')
    const next = { ...cur, ...patch, id, schema: cur.schema, createdAt: cur.createdAt, updatedAt: Date.now() }
    need(next.title.trim(), 'A rule needs a title.'); need(time(next.reminderTime), 'The reminder time must look like 06:30.'); need(!next.endDate || next.endDate >= next.startDate, 'The end date is before the start date.')
    next.title = next.title.trim(); if (!next.reminderTime) next.reminderOn = false
    await put('personalRules', next); need((await get('personalRules', id))?.updatedAt === next.updatedAt, 'The change could not be saved.')
    set({ rules: upsert(get_().rules, next) }); return next
  },
  async setRuleStatus(id, status, pausedUntil) { return get_().updateRule(id, { status, pausedUntil: status === 'paused' ? pausedUntil : undefined }) },
  async deleteRule(id) {
    await del('personalRules', id); need(!(await get('personalRules', id)), 'The rule could not be deleted.')
    set({ rules: get_().rules.filter((r) => r.id !== id), routines: get_().routines })
    // routines pointing at it just lose the link
    for (const r of get_().routines.filter((x) => x.ruleId === id)) await get_().updateRoutine(r.id, { ruleId: undefined })
  },
  async markRule(id, date, status, reason) {
    const rule = get_().rules.find((r) => r.id === id); need(rule, 'That rule no longer exists.'); need(day(date), 'Bad date.')
    need(date <= dateKey(new Date()), 'A day that has not happened yet cannot be marked.')
    const row: RuleEntry = { id: entryId(id, date), ruleId: id, ruleTitle: rule.title, date, status, reason: status === 'skipped' ? reason?.trim() || undefined : undefined, at: Date.now() }
    const before = get_().ruleEntries.find((e) => e.id === row.id)?.status
    await put('ruleHistory', row); need(await get('ruleHistory', row.id), 'That could not be saved.')
    set({ ruleEntries: upsert(get_().ruleEntries, row) })
    if (status === 'missed' && before !== 'missed') bus.emit('rule.missed', { id, title: rule.title })
    return row
  },
  async clearRuleMark(id, date) { await del('ruleHistory', entryId(id, date)); set({ ruleEntries: get_().ruleEntries.filter((e) => e.id !== entryId(id, date)) }) },

  async addRoutine(d) {
    const name = d.name.trim(); need(name, 'A routine needs a name.'); need(time(d.start) && time(d.end), 'Times must look like 06:30.')
    need(!d.end || d.end > d.start, 'The end time must be after the start time.')
    const repeat = d.repeat ?? 'daily'; need(repeat !== 'custom' || (d.days?.length ?? 0) > 0, 'Pick at least one weekday.')
    const now = Date.now()
    const row: Routine = {
      id: newId(), schema: LIFE_SCHEMA, name, description: d.description?.trim() ?? '', category: d.category?.trim() || 'Custom', start: d.start, end: d.end || undefined, durationMin: d.durationMin && d.durationMin > 0 ? Math.round(d.durationMin) : undefined,
      repeat, days: [...new Set(d.days ?? [])].filter((x) => x >= 0 && x <= 6), reminderOn: !!d.reminderOn, reminderLeadMin: d.reminderLeadMin ?? 0, priority: d.priority ?? 'normal', ruleId: d.ruleId,
      target: d.target && d.target.count > 0 ? { count: Math.round(d.target.count), unit: d.target.unit.trim() } : undefined, status: d.status ?? 'active',
      order: Math.max(-1, ...get_().routines.map((r) => r.order)) + 1, createdAt: now, updatedAt: now,
    }
    await put('dailyRoutines', row); need(await get('dailyRoutines', row.id), 'The routine could not be saved.')
    set({ routines: upsert(get_().routines, row) }); return row
  },
  async updateRoutine(id, patch) {
    const cur = get_().routines.find((r) => r.id === id); need(cur, 'That routine no longer exists.')
    const next = { ...cur, ...patch, id, schema: cur.schema, createdAt: cur.createdAt, updatedAt: Date.now() }
    need(next.name.trim(), 'A routine needs a name.'); need(time(next.start) && time(next.end), 'Times must look like 06:30.'); need(!next.end || next.end > next.start, 'The end time must be after the start time.')
    next.name = next.name.trim()
    await put('dailyRoutines', next); need((await get('dailyRoutines', id))?.updatedAt === next.updatedAt, 'The change could not be saved.')
    set({ routines: upsert(get_().routines, next).sort((a, b) => a.order - b.order) }); return next
  },
  async deleteRoutine(id) {
    await del('dailyRoutines', id); need(!(await get('dailyRoutines', id)), 'The routine could not be deleted.')
    set({ routines: get_().routines.filter((r) => r.id !== id) })   // completions stay: each carries the routine's name
  },
  async moveRoutine(id, dir) {
    const list = [...get_().routines].sort((a, b) => a.order - b.order); const i = list.findIndex((r) => r.id === id); const j = i + dir
    if (i < 0 || j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    const next = list.map((r, order) => ({ ...r, order }))
    for (const r of next) await put('dailyRoutines', r)
    set({ routines: next })
  },
  async markRoutine(id, date, status, extra = {}) {
    const r = get_().routines.find((x) => x.id === id); need(r, 'That routine no longer exists.'); need(day(date), 'Bad date.')
    const row: RoutineCompletion = { id: completionId(id, date), routineId: id, routineName: r.name, date, status, reason: status === 'skipped' ? extra.reason?.trim() || undefined : undefined, count: extra.count, at: Date.now() }
    const before = get_().completions.find((c) => c.id === row.id)?.status
    await put('routineCompletions', row); need(await get('routineCompletions', row.id), 'That could not be saved.')
    set({ completions: upsert(get_().completions, row) })
    if (status === 'done' && before !== 'done') {
      bus.emit('routine.completed', { id, title: r.name })
      if (date === dateKey(new Date())) {
        const due = get_().routines.filter((x) => routineDueOn(x, date))
        if (due.length && due.every((x) => get_().completions.some((c) => c.routineId === x.id && c.date === date && c.status === 'done'))) bus.emit('routine.all_completed', { date, count: due.length })
      }
    }
    // a routine linked to a rule counts as that rule being followed for the day
    if (r.ruleId && status === 'done' && get_().rules.some((x) => x.id === r.ruleId) && date <= dateKey(new Date())) await get_().markRule(r.ruleId, date, 'followed')
    return row
  },
  async undoRoutine(id, date) {
    await del('routineCompletions', completionId(id, date))
    set({ completions: get_().completions.filter((c) => c.id !== completionId(id, date)) })
  },
}))
