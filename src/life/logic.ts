/** Pure rules/routines maths: which days something is due, adherence, streaks. No storage, no clock except what is passed in. */
import { addDays, dateKey, parseKey } from '@/pa/logic'
import type { Frequency, PersonalRule, Routine, RoutineCompletion, RuleEntry } from './types'

export const dow = (key: string) => parseKey(key).getDay()
export const todayKey = (now = new Date()) => dateKey(now)

interface Schedule { frequency: Frequency; days: number[]; startDate: string }
/** Is something with this schedule due on `key`? `startDate` is the first day it can be due; `weekly` falls on the weekday of `days[0]` (or of the start date). */
export function scheduledOn(s: Schedule, key: string): boolean {
  if (key < s.startDate) return false
  const d = dow(key)
  switch (s.frequency) {
    case 'daily': return true
    case 'weekdays': return d >= 1 && d <= 5
    case 'weekly': return d === (s.days[0] ?? dow(s.startDate))
    case 'custom': return s.days.includes(d)
  }
}

export function ruleDueOn(r: PersonalRule, key: string): boolean {
  if (r.status !== 'active') return false
  if (r.endDate && key > r.endDate) return false
  if (r.pausedUntil && key < r.pausedUntil) return false
  return scheduledOn({ frequency: r.frequency, days: r.days, startDate: r.startDate }, key)
}
export function routineDueOn(r: Routine, key: string, startDate = dateKey(new Date(r.createdAt))): boolean {
  return r.status === 'active' && scheduledOn({ frequency: r.repeat, days: r.days, startDate }, key)
}

export const entryId = (ruleId: string, date: string) => `${ruleId}:${date}`

export interface Adherence { followed: number; missed: number; skipped: number; unmarked: number; due: number; /** followed ÷ (followed + missed); null when nothing was marked. */ rate: number | null }
/** Over [from, to] inclusive. Days still ahead of `today`, and today itself when not yet marked, are not counted as unmarked. */
export function adherence(rule: PersonalRule, entries: RuleEntry[], from: string, to: string, today: string): Adherence {
  const byDate = new Map(entries.filter((e) => e.ruleId === rule.id).map((e) => [e.date, e.status]))
  const a: Adherence = { followed: 0, missed: 0, skipped: 0, unmarked: 0, due: 0, rate: null }
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const st = byDate.get(k)
    if (!ruleDueOn(rule, k) && !st) continue
    a.due++
    if (st === 'followed') a.followed++
    else if (st === 'missed') a.missed++
    else if (st === 'skipped') a.skipped++
    else if (k < today) a.unmarked++
  }
  a.rate = a.followed + a.missed ? a.followed / (a.followed + a.missed) : null
  return a
}

/**
 * Current streak of followed days, counting back from today (or yesterday when today is not marked yet, so a streak is not lost
 * before the day is over). A skipped day is bridged: it neither adds nor breaks. A missed or unmarked due day ends it.
 */
export function streak(rule: PersonalRule, entries: RuleEntry[], today: string): number {
  const byDate = new Map(entries.filter((e) => e.ruleId === rule.id).map((e) => [e.date, e.status]))
  let k = byDate.has(today) || !ruleDueOn(rule, today) ? today : addDays(today, -1)
  let n = 0
  for (let i = 0; i < 800 && k >= rule.startDate; i++, k = addDays(k, -1)) {
    const st = byDate.get(k)
    if (st === 'followed') n++
    else if (st === 'skipped') continue
    else if (st === 'missed' || ruleDueOn(rule, k)) break
  }
  return n
}
export function bestStreak(rule: PersonalRule, entries: RuleEntry[], today: string): number {
  const byDate = new Map(entries.filter((e) => e.ruleId === rule.id).map((e) => [e.date, e.status]))
  let best = 0, run = 0
  for (let k = rule.startDate; k <= today; k = addDays(k, 1)) {
    const st = byDate.get(k)
    if (st === 'followed') { run++; best = Math.max(best, run) }
    else if (st === 'skipped') continue
    else if (st === 'missed' || (ruleDueOn(rule, k) && k < today)) run = 0
  }
  return best
}

/** Rules ordered by how often they were marked missed over the last `days` days (only those with at least one miss). */
export function mostMissed(rules: PersonalRule[], entries: RuleEntry[], today: string, days = 30): { rule: PersonalRule; missed: number; of: number }[] {
  const from = addDays(today, -(days - 1))
  return rules.map((rule) => { const a = adherence(rule, entries, from, today, today); return { rule, missed: a.missed, of: a.followed + a.missed } })
    .filter((x) => x.missed > 0).sort((a, b) => b.missed / b.of - a.missed / a.of || b.missed - a.missed)
}

/** The seven days ending today: one cell per day with what was recorded. */
export function weekCells(rule: PersonalRule, entries: RuleEntry[], today: string) {
  const byDate = new Map(entries.filter((e) => e.ruleId === rule.id).map((e) => [e.date, e.status]))
  return Array.from({ length: 7 }, (_, i) => { const date = addDays(today, i - 6); return { date, due: ruleDueOn(rule, date), status: byDate.get(date) } })
}

// ---------------------------------------------------------------- routines
export const completionId = (routineId: string, date: string) => `${routineId}:${date}`
export const minutesOf = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
export const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
export type Part = 'morning' | 'afternoon' | 'evening'
/** Which part of the day a routine sits in, by its start time. */
export const partOf = (start: string): Part => { const m = minutesOf(start); return m < 12 * 60 ? 'morning' : m < 17 * 60 ? 'afternoon' : 'evening' }

export interface DayItem { routine: Routine; state: 'done' | 'skipped' | 'pending' | 'missed'; completion?: RoutineCompletion }
/** Today's routines in time order. `missed` = still pending although its start time (plus its length) has passed. */
export function dayRoutines(routines: Routine[], completions: RoutineCompletion[], key: string, nowMin: number, when: 'today' | 'past' | 'future' = 'today'): DayItem[] {
  const by = new Map(completions.filter((c) => c.date === key).map((c) => [c.routineId, c]))
  return routines.filter((r) => routineDueOn(r, key)).sort((a, b) => minutesOf(a.start) - minutesOf(b.start) || a.order - b.order).map((routine) => {
    const c = by.get(routine.id)
    const over = (routine.end ? minutesOf(routine.end) : minutesOf(routine.start) + (routine.durationMin ?? 0)) < nowMin
    const state: DayItem['state'] = c ? (c.status === 'done' ? 'done' : 'skipped') : when === 'past' || (when === 'today' && over) ? 'missed' : 'pending'
    return { routine, state, completion: c }
  })
}
export const dayProgress = (items: DayItem[]) => { const counted = items.filter((i) => i.state !== 'skipped'); return counted.length ? Math.round(counted.filter((i) => i.state === 'done').length / counted.length * 100) : 0 }

/** Days in a row, ending today (or yesterday when today is unfinished), on which every due routine was done or skipped. */
export function routineDayStreak(routines: Routine[], completions: RoutineCompletion[], today: string): number {
  const dayOk = (k: string) => { const due = routines.filter((r) => routineDueOn(r, k)); if (!due.length) return null; const by = new Set(completions.filter((c) => c.date === k).map((c) => c.routineId)); return due.every((r) => by.has(r.id)) }
  let k = today; let n = 0
  if (dayOk(k) !== true) k = addDays(k, -1)
  for (let i = 0; i < 400; i++, k = addDays(k, -1)) {
    const ok = dayOk(k)
    if (ok === null) continue
    if (!ok) break
    n++
  }
  return n
}
