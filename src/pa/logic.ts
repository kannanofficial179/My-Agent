import type { Alarm, CalEvent, FocusSession, Note, Reminder, Task } from '@/db/types'

// ---------- dates (all local time, keys are YYYY-MM-DD) ----------
const pad = (n: number) => String(n).padStart(2, '0')
export const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const parseKey = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d) }
export const addDays = (k: string, n: number) => { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d) }
export const daysUntil = (k: string, today: string) => Math.round((parseKey(k).getTime() - parseKey(today).getTime()) / 86400000)

export function relativeDay(k: string, today: string): string {
  const n = daysUntil(k, today)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  return n > 0 ? `in ${n} days` : `${-n} days ago`
}
export const fmtClockTime = (t: string) => { const [h, m] = t.split(':').map(Number); const d = new Date(2000, 0, 1, h, m); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }) }
export const timeKey = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`

// ---------- tasks ----------
const PRIO = { high: 0, normal: 1, low: 2 } as const
export const isOverdue = (t: Task, today: string) => !t.done && !!t.due && t.due < today
const byPriorityThenTime = (a: Task, b: Task) => PRIO[a.priority] - PRIO[b.priority] || (a.dueTime ?? '99:99').localeCompare(b.dueTime ?? '99:99') || a.createdAt - b.createdAt

/** Open tasks due today or overdue, then tasks completed today that were due today. */
export function tasksToday(tasks: Task[], today: string): { open: Task[]; overdue: Task[]; done: Task[] } {
  const open = tasks.filter((t) => !t.done && t.due === today).sort(byPriorityThenTime)
  const overdue = tasks.filter((t) => isOverdue(t, today)).sort((a, b) => (a.due! < b.due! ? -1 : 1))
  const done = tasks.filter((t) => t.done && t.due === today).sort(byPriorityThenTime)
  return { open, overdue, done }
}
export const undatedTasks = (tasks: Task[]) => tasks.filter((t) => !t.done && !t.due).sort(byPriorityThenTime)

/** Deadline-flagged or high-priority open tasks due within `horizon` days (overdue included), soonest first. */
export function importantDeadlines(tasks: Task[], today: string, horizon = 14): Task[] {
  const limit = addDays(today, horizon)
  return tasks.filter((t) => !t.done && t.due && (t.deadline || t.priority === 'high') && t.due <= limit).sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : byPriorityThenTime(a, b)))
}

// ---------- calendar ----------
export interface DayCell { key: string; inMonth: boolean }
/** 6×7 grid for a month, weeks start on Monday. */
export function monthGrid(year: number, month: number): DayCell[] {
  const first = new Date(year, month, 1)
  const offset = (first.getDay() + 6) % 7
  return Array.from({ length: 42 }, (_, i) => { const d = new Date(year, month, 1 - offset + i); return { key: dateKey(d), inMonth: d.getMonth() === month } })
}

export interface AgendaItem { kind: 'event' | 'task' | 'reminder'; id: string; title: string; time?: string; done?: boolean; priority?: Task['priority'] }
export function dayAgenda(key: string, events: CalEvent[], tasks: Task[], reminders: Reminder[]): AgendaItem[] {
  const out: AgendaItem[] = [
    ...events.filter((e) => e.date === key).map((e) => ({ kind: 'event' as const, id: e.id, title: e.title, time: e.start })),
    ...tasks.filter((t) => t.due === key).map((t) => ({ kind: 'task' as const, id: t.id, title: t.title, time: t.dueTime, done: t.done, priority: t.priority })),
    ...reminders.filter((r) => !r.done && dateKey(new Date(r.at)) === key).map((r) => ({ kind: 'reminder' as const, id: r.id, title: r.title, time: timeKey(new Date(r.at)) })),
  ]
  return out.sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'))
}
export function dayMarkers(events: CalEvent[], tasks: Task[], reminders: Reminder[]): Map<string, { events: number; tasks: number; reminders: number }> {
  const m = new Map<string, { events: number; tasks: number; reminders: number }>()
  const get = (k: string) => m.get(k) ?? m.set(k, { events: 0, tasks: 0, reminders: 0 }).get(k)!
  for (const e of events) get(e.date).events++
  for (const t of tasks) if (t.due && !t.done) get(t.due).tasks++
  for (const r of reminders) if (!r.done) get(dateKey(new Date(r.at))).reminders++
  return m
}

// ---------- alarms ----------
export const parseTime = (t: string): [number, number] => { const [h, m] = t.split(':').map(Number); return [h, m] }
const targetOn = (key: string, time: string) => { const [h, m] = parseTime(time); const d = parseKey(key); d.setHours(h, m, 0, 0); return d }
export const alarmFireKey = (key: string, time: string) => `${key}T${time}`
export const FIRE_WINDOW_MS = 10 * 60 * 1000

export type AlarmState = 'idle' | 'due' | 'missed'
/** Is this alarm ringing now (within 10 minutes of its time), or was it missed while the app was closed? */
export function alarmState(a: Alarm, now: Date): AlarmState {
  if (!a.enabled) return 'idle'
  if (a.snoozeUntil) return now.getTime() >= a.snoozeUntil ? 'due' : 'idle'
  const key = dateKey(now)
  if (a.days.length && !a.days.includes(now.getDay())) return 'idle'
  const target = targetOn(key, a.time)
  if (now < target || a.lastFiredKey === alarmFireKey(key, a.time)) return 'idle'
  return now.getTime() - target.getTime() <= FIRE_WINDOW_MS ? 'due' : 'missed'
}
/** After the user stops (or dismisses) an alarm. One-time alarms switch themselves off. */
export const acknowledgeAlarm = (a: Alarm, now: Date): Alarm => {
  // the ring being stopped is the most recent one: before today's time, that was yesterday's
  const today = dateKey(now), rang = now < targetOn(today, a.time) ? addDays(today, -1) : today
  return { ...a, lastFiredKey: alarmFireKey(rang, a.time), snoozeUntil: undefined, enabled: a.days.length ? a.enabled : false }
}
export const snoozeAlarm = (a: Alarm, now: Date, minutes = 5): Alarm => ({ ...a, snoozeUntil: now.getTime() + minutes * 60000 })

/** The next time this alarm will ring (null if disabled). */
export function nextAlarmAt(a: Alarm, now: Date): Date | null {
  if (!a.enabled) return null
  if (a.snoozeUntil && a.snoozeUntil > now.getTime()) return new Date(a.snoozeUntil)
  for (let i = 0; i < 8; i++) {
    const key = addDays(dateKey(now), i), day = parseKey(key).getDay()
    if (a.days.length && !a.days.includes(day)) continue
    const t = targetOn(key, a.time)
    if (t.getTime() <= now.getTime() - 1 && i === 0) continue
    if (i === 0 && a.lastFiredKey === alarmFireKey(key, a.time)) continue
    return t
  }
  return null
}
export function fmtCountdown(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000))
  if (m < 1) return 'less than a minute'
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60), r = m % 60
  if (h < 24) return r ? `${h} h ${r} min` : `${h} h`
  return `${Math.floor(h / 24)} d ${h % 24} h`
}
export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const fmtDays = (days: number[]) => (days.length === 0 ? 'Once' : days.length === 7 ? 'Every day' : [1, 2, 3, 4, 5].every((d) => days.includes(d)) && days.length === 5 ? 'Weekdays' : [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAY_LABELS[d]).join(' '))

// ---------- reminders ----------
export const reminderDue = (r: Reminder, now: Date) => !r.done && r.at <= now.getTime()
/** Mark a reminder handled; repeating ones roll forward to their next future occurrence. */
export function acknowledgeReminder(r: Reminder, now: Date): Reminder {
  if (r.repeat === 'none') return { ...r, done: true, firedAt: now.getTime() }
  const step = r.repeat === 'daily' ? 86400000 : 7 * 86400000
  let at = r.at; while (at <= now.getTime()) at += step
  return { ...r, at, firedAt: undefined, done: false }
}
export const upcomingReminders = (rs: Reminder[], limit = 5) => rs.filter((r) => !r.done).sort((a, b) => a.at - b.at).slice(0, limit)

// ---------- focus ----------
export interface ActiveFocus { startedAt: number; plannedMs: number; pausedMs: number; pausedAt?: number; label?: string }
export const focusElapsed = (f: ActiveFocus, nowMs: number) => Math.max(0, (f.pausedAt ?? nowMs) - f.startedAt - f.pausedMs)
export const focusRemaining = (f: ActiveFocus, nowMs: number) => Math.max(0, f.plannedMs - focusElapsed(f, nowMs))
export const focusFinished = (f: ActiveFocus, nowMs: number) => !f.pausedAt && focusElapsed(f, nowMs) >= f.plannedMs
export const pauseFocus = (f: ActiveFocus, nowMs: number): ActiveFocus => (f.pausedAt ? f : { ...f, pausedAt: nowMs })
export const resumeFocus = (f: ActiveFocus, nowMs: number): ActiveFocus => (f.pausedAt ? { ...f, pausedMs: f.pausedMs + (nowMs - f.pausedAt), pausedAt: undefined } : f)
export const fmtMMSS = (ms: number) => { const s = Math.ceil(ms / 1000); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}` }

// ---------- productivity ----------
export const lastDays = (today: string, n: number) => Array.from({ length: n }, (_, i) => addDays(today, i - (n - 1)))
export function tasksCompletedByDay(tasks: Task[], today: string, n = 7) {
  const days = lastDays(today, n); const m = new Map(days.map((d) => [d, 0]))
  for (const t of tasks) if (t.done && t.doneAt) { const k = dateKey(new Date(t.doneAt)); if (m.has(k)) m.set(k, m.get(k)! + 1) }
  return days.map((d) => ({ day: d, label: parseKey(d).toLocaleDateString(undefined, { weekday: 'short' }), count: m.get(d)! }))
}
export function focusMinutesByDay(sessions: FocusSession[], today: string, n = 7) {
  const days = lastDays(today, n); const m = new Map(days.map((d) => [d, 0]))
  for (const s of sessions) { const k = dateKey(new Date(s.startedAt)); if (m.has(k)) m.set(k, m.get(k)! + s.actualMs / 60000) }
  return days.map((d) => ({ day: d, label: parseKey(d).toLocaleDateString(undefined, { weekday: 'short' }), minutes: Math.round(m.get(d)!) }))
}
export interface ProductivitySummary { completedToday: number; completedWeek: number; open: number; overdue: number; dueToday: number; focusToday: number; focusWeek: number; sessionsWeek: number; notes: number; completionRate: number | null }
export function productivitySummary(tasks: Task[], sessions: FocusSession[], notes: Note[], today: string): ProductivitySummary {
  const comp = tasksCompletedByDay(tasks, today, 7), foc = focusMinutesByDay(sessions, today, 7)
  const done = tasks.filter((t) => t.done).length
  return {
    completedToday: comp[comp.length - 1].count, completedWeek: comp.reduce((a, d) => a + d.count, 0),
    open: tasks.filter((t) => !t.done).length, overdue: tasks.filter((t) => isOverdue(t, today)).length, dueToday: tasks.filter((t) => !t.done && t.due === today).length,
    focusToday: foc[foc.length - 1].minutes, focusWeek: foc.reduce((a, d) => a + d.minutes, 0), sessionsWeek: sessions.filter((s) => s.completed && dateKey(new Date(s.startedAt)) >= lastDays(today, 7)[0]).length,
    notes: notes.length, completionRate: tasks.length ? Math.round((done / tasks.length) * 100) : null,
  }
}

// ---------- activity feed ----------
export interface Activity { at: number; kind: 'note' | 'task' | 'focus' | 'game' | 'chess'; text: string }
export function recentActivity(input: { notes: Note[]; tasks: Task[]; focus: FocusSession[]; runs: { gameName: string; at: number; won: boolean }[]; chess: { at: number; text: string }[] }, limit = 8): Activity[] {
  const out: Activity[] = [
    ...input.notes.map((n) => ({ at: n.updatedAt, kind: 'note' as const, text: `${n.updatedAt === n.createdAt ? 'Created' : 'Edited'} note “${n.title || 'Untitled'}”` })),
    ...input.tasks.filter((t) => t.done && t.doneAt).map((t) => ({ at: t.doneAt!, kind: 'task' as const, text: `Completed “${t.title}”` })),
    ...input.tasks.map((t) => ({ at: t.createdAt, kind: 'task' as const, text: `Added task “${t.title}”` })),
    ...input.focus.filter((f) => f.actualMs > 60000).map((f) => ({ at: f.startedAt + f.actualMs, kind: 'focus' as const, text: `${Math.round(f.actualMs / 60000)}-minute focus session${f.label ? ` · ${f.label}` : ''}` })),
    ...input.runs.map((r) => ({ at: r.at, kind: 'game' as const, text: `${r.won ? 'Completed' : 'Played'} ${r.gameName}` })),
    ...input.chess.map((c) => ({ at: c.at, kind: 'chess' as const, text: c.text })),
  ]
  return out.sort((a, b) => b.at - a.at).slice(0, limit)
}
export function fmtAgo(at: number, now: number): string {
  const m = Math.round((now - at) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return `${Math.round(h / 24)} d ago`
}

// ---------- upcoming activities (merged timeline) ----------
export interface Upcoming { at: Date; kind: 'event' | 'task' | 'reminder' | 'alarm'; title: string; allDay?: boolean }
/** Events, open tasks, reminders and alarms in the next `hours`, soonest first. Overdue items are shown elsewhere. */
export function upcomingActivities(input: { events: CalEvent[]; tasks: Task[]; reminders: Reminder[]; alarms: Alarm[] }, now: Date, hours = 72, limit = 8): Upcoming[] {
  const end = now.getTime() + hours * 3600000, today = dateKey(now)
  const at = (key: string, time?: string) => { const d = parseKey(key); if (time) { const [h, m] = parseTime(time); d.setHours(h, m, 0, 0) } else d.setHours(23, 59, 0, 0); return d }
  const out: Upcoming[] = []
  for (const e of input.events) { const d = at(e.date, e.start); if (e.date >= today && d.getTime() <= end && (e.start ? d.getTime() >= now.getTime() : true)) out.push({ at: e.start ? d : parseKey(e.date), kind: 'event', title: e.title, allDay: !e.start }) }
  for (const t of input.tasks) if (!t.done && t.due && t.due >= today) { const d = at(t.due, t.dueTime); if (d.getTime() <= end) out.push({ at: t.dueTime ? d : parseKey(t.due), kind: 'task', title: t.title, allDay: !t.dueTime }) }
  for (const r of input.reminders) if (!r.done && r.at >= now.getTime() && r.at <= end) out.push({ at: new Date(r.at), kind: 'reminder', title: r.title })
  for (const a of input.alarms) { const n = nextAlarmAt(a, now); if (n && n.getTime() <= end) out.push({ at: n, kind: 'alarm', title: a.label || 'Alarm' }) }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, limit)
}

/** When an alarm is created or re-enabled for a time that has already passed today, that occurrence is treated as handled — it rings next time, not "missed". */
export function initialFiredKey(time: string, now: Date): string | undefined {
  const key = dateKey(now)
  return now.getTime() > targetOn(key, time).getTime() ? alarmFireKey(key, time) : undefined
}
