import { describe, it, expect } from 'vitest'
import type { Alarm, FocusSession, Note, Reminder, Task } from '@/db/types'
import {
  acknowledgeAlarm, acknowledgeReminder, addDays, alarmState, dateKey, dayAgenda, dayMarkers, daysUntil, focusElapsed, focusFinished, focusMinutesByDay, focusRemaining, fmtDays, importantDeadlines,
  isOverdue, monthGrid, nextAlarmAt, pauseFocus, productivitySummary, recentActivity, reminderDue, relativeDay, resumeFocus, snoozeAlarm, tasksCompletedByDay, tasksToday, undatedTasks, upcomingReminders,
} from './logic'

const task = (o: Partial<Task>): Task => ({ id: Math.random().toString(36).slice(2), title: 't', priority: 'normal', deadline: false, done: false, createdAt: 1, ...o })
const alarm = (o: Partial<Alarm>): Alarm => ({ id: 'a', label: 'Wake', time: '07:00', days: [], enabled: true, createdAt: 1, ...o })
const at = (y: number, m: number, d: number, h = 0, mi = 0, s = 0) => new Date(y, m - 1, d, h, mi, s)

describe('dates', () => {
  it('keys, arithmetic and relative labels (across month/year/leap boundaries)', () => {
    expect(dateKey(at(2026, 1, 5))).toBe('2026-01-05'); expect(addDays('2026-12-31', 1)).toBe('2027-01-01'); expect(addDays('2024-02-28', 1)).toBe('2024-02-29'); expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(daysUntil('2026-12-10', '2026-12-06')).toBe(4)
    expect(['2026-12-06', '2026-12-07', '2026-12-05', '2026-12-09', '2026-12-01'].map((k) => relativeDay(k, '2026-12-06'))).toEqual(['Today', 'Tomorrow', 'Yesterday', 'in 3 days', '5 days ago'])
  })
})

describe('tasks and deadlines', () => {
  const today = '2026-12-06'
  it("today's list contains due-today and overdue tasks, ordered by priority; completed ones are separate", () => {
    const ts = [task({ id: '1', due: today, priority: 'low' }), task({ id: '2', due: today, priority: 'high' }), task({ id: '3', due: '2026-12-01' }), task({ id: '4', due: today, done: true }), task({ id: '5', due: '2026-12-20' }), task({ id: '6' })]
    const r = tasksToday(ts, today)
    expect(r.open.map((t) => t.id)).toEqual(['2', '1']); expect(r.overdue.map((t) => t.id)).toEqual(['3']); expect(r.done.map((t) => t.id)).toEqual(['4'])
    expect(undatedTasks(ts).map((t) => t.id)).toEqual(['6']); expect(isOverdue(ts[2], today)).toBe(true); expect(isOverdue(ts[3], today)).toBe(false)
  })
  it('important deadlines: flagged or high priority, within the horizon, soonest first, overdue included', () => {
    const ts = [task({ id: 'a', due: '2026-12-10', deadline: true }), task({ id: 'b', due: '2026-12-08', priority: 'high' }), task({ id: 'c', due: '2026-12-09' }), task({ id: 'd', due: '2027-02-01', deadline: true }), task({ id: 'e', due: '2026-12-02', deadline: true }), task({ id: 'f', due: '2026-12-07', deadline: true, done: true })]
    expect(importantDeadlines(ts, today).map((t) => t.id)).toEqual(['e', 'b', 'a'])
  })
})

describe('calendar', () => {
  it('month grid is 6 full weeks starting on Monday and marks days outside the month', () => {
    const g = monthGrid(2026, 11)                               // December 2026 starts on a Tuesday
    expect(g).toHaveLength(42); expect(g[0].key).toBe('2026-11-30'); expect(g[0].inMonth).toBe(false); expect(g[1].key).toBe('2026-12-01'); expect(g[1].inMonth).toBe(true)
    expect(g.filter((c) => c.inMonth)).toHaveLength(31)
    expect(new Date(2026, 0, 1).getDay()).toBe(4); expect(monthGrid(2026, 0)[3].key).toBe('2026-01-01')   // Thursday is the 4th column
  })
  it('agenda merges events, tasks and reminders by time; markers count them per day', () => {
    const ev = [{ id: 'e', title: 'Dentist', date: '2026-12-06', start: '10:00', createdAt: 1 }]
    const ts = [task({ id: 't', title: 'Report', due: '2026-12-06', dueTime: '09:00' }), task({ id: 'u', due: '2026-12-06' })]
    const rs: Reminder[] = [{ id: 'r', title: 'Call', at: at(2026, 12, 6, 8, 30).getTime(), repeat: 'none', done: false, createdAt: 1 }]
    expect(dayAgenda('2026-12-06', ev, ts, rs).map((i) => i.id)).toEqual(['r', 't', 'e', 'u'])
    expect(dayMarkers(ev, ts, rs).get('2026-12-06')).toEqual({ events: 1, tasks: 2, reminders: 1 })
  })
})

describe('alarms', () => {
  it('rings within 10 minutes of its time, is missed after that, and is idle before', () => {
    const a = alarm({})
    expect(alarmState(a, at(2026, 12, 6, 6, 59, 59))).toBe('idle'); expect(alarmState(a, at(2026, 12, 6, 7, 0, 0))).toBe('due')
    expect(alarmState(a, at(2026, 12, 6, 7, 9, 59))).toBe('due'); expect(alarmState(a, at(2026, 12, 6, 7, 10, 1))).toBe('missed')
    expect(alarmState({ ...a, enabled: false }, at(2026, 12, 6, 7, 1))).toBe('idle')
  })
  it('respects weekdays and does not ring twice for the same occurrence; one-time alarms turn off', () => {
    const weekdays = alarm({ days: [1, 2, 3, 4, 5] })               // 2026-12-06 is a Sunday
    expect(alarmState(weekdays, at(2026, 12, 6, 7, 1))).toBe('idle'); expect(alarmState(weekdays, at(2026, 12, 7, 7, 1))).toBe('due')
    const done = acknowledgeAlarm(weekdays, at(2026, 12, 7, 7, 1)); expect(alarmState(done, at(2026, 12, 7, 7, 2))).toBe('idle'); expect(done.enabled).toBe(true)
    expect(alarmState(done, at(2026, 12, 8, 7, 0))).toBe('due')     // next day rings again
    expect(acknowledgeAlarm(alarm({}), at(2026, 12, 6, 7, 1)).enabled).toBe(false)
  })
  it('snooze delays the ring by the chosen minutes', () => {
    const s = snoozeAlarm(alarm({}), at(2026, 12, 6, 7, 1), 5)
    expect(alarmState(s, at(2026, 12, 6, 7, 5, 30))).toBe('idle'); expect(alarmState(s, at(2026, 12, 6, 7, 6, 1))).toBe('due')
    expect(acknowledgeAlarm(s, at(2026, 12, 6, 7, 6)).snoozeUntil).toBeUndefined()
  })
  it('next occurrence and formatting', () => {
    const now = at(2026, 12, 6, 8, 0)                                // Sunday 08:00
    expect(nextAlarmAt(alarm({ days: [1] }), now)).toEqual(at(2026, 12, 7, 7, 0)); expect(nextAlarmAt(alarm({}), now)).toEqual(at(2026, 12, 7, 7, 0))
    expect(nextAlarmAt(alarm({ time: '09:00' }), now)).toEqual(at(2026, 12, 6, 9, 0)); expect(nextAlarmAt(alarm({ enabled: false }), now)).toBeNull()
    expect(fmtDays([])).toBe('Once'); expect(fmtDays([1, 2, 3, 4, 5])).toBe('Weekdays'); expect(fmtDays([0, 1, 2, 3, 4, 5, 6])).toBe('Every day'); expect(fmtDays([6, 0])).toBe('Sat Sun')
  })
})

describe('reminders', () => {
  const r = (o: Partial<Reminder>): Reminder => ({ id: 'r', title: 'x', at: at(2026, 12, 6, 9, 0).getTime(), repeat: 'none', done: false, createdAt: 1, ...o })
  it('becomes due at its time; acknowledging completes it or rolls repeats forward', () => {
    expect(reminderDue(r({}), at(2026, 12, 6, 8, 59))).toBe(false); expect(reminderDue(r({}), at(2026, 12, 6, 9, 0))).toBe(true)
    expect(acknowledgeReminder(r({}), at(2026, 12, 6, 9, 1)).done).toBe(true)
    const daily = acknowledgeReminder(r({ repeat: 'daily' }), at(2026, 12, 8, 12, 0)); expect(new Date(daily.at)).toEqual(at(2026, 12, 9, 9, 0)); expect(daily.done).toBe(false)
    const weekly = acknowledgeReminder(r({ repeat: 'weekly' }), at(2026, 12, 6, 9, 1)); expect(new Date(weekly.at)).toEqual(at(2026, 12, 13, 9, 0))
  })
  it('upcoming list is chronological and ignores completed ones', () => {
    const list = [r({ id: 'b', at: 200 }), r({ id: 'a', at: 100 }), r({ id: 'c', at: 50, done: true })]
    expect(upcomingReminders(list).map((x) => x.id)).toEqual(['a', 'b'])
  })
})

describe('focus timer', () => {
  const f = { startedAt: 1000, plannedMs: 25 * 60000, pausedMs: 0 }
  it('counts down, pauses and resumes without losing time, and finishes', () => {
    expect(focusRemaining(f, 1000 + 5 * 60000)).toBe(20 * 60000)
    const p = pauseFocus(f, 1000 + 10 * 60000); expect(focusElapsed(p, 1000 + 99 * 60000)).toBe(10 * 60000)   // frozen while paused
    const r = resumeFocus(p, 1000 + 20 * 60000); expect(focusElapsed(r, 1000 + 25 * 60000)).toBe(15 * 60000)
    expect(focusFinished(f, 1000 + 25 * 60000)).toBe(true); expect(focusFinished(f, 1000 + 24 * 60000)).toBe(false); expect(focusFinished(pauseFocus(f, 1000 + 30 * 60000), 1000 + 60 * 60000)).toBe(false)
  })
})

describe('productivity statistics and activity', () => {
  const today = '2026-12-06'
  it('counts completions and focus minutes per day over the last week', () => {
    const ts = [task({ done: true, doneAt: at(2026, 12, 6, 10).getTime() }), task({ done: true, doneAt: at(2026, 12, 6, 11).getTime() }), task({ done: true, doneAt: at(2026, 12, 2, 9).getTime() }), task({ done: true, doneAt: at(2026, 11, 1).getTime() }), task({ due: '2026-12-01' }), task({ due: today })]
    const w = tasksCompletedByDay(ts, today); expect(w).toHaveLength(7); expect(w[6].count).toBe(2); expect(w.reduce((a, d) => a + d.count, 0)).toBe(3)
    const fs: FocusSession[] = [{ id: '1', startedAt: at(2026, 12, 6, 9).getTime(), plannedMs: 1500000, actualMs: 25 * 60000, completed: true }, { id: '2', startedAt: at(2026, 12, 5, 9).getTime(), plannedMs: 1, actualMs: 10 * 60000, completed: false }]
    expect(focusMinutesByDay(fs, today)[6].minutes).toBe(25)
    const notes: Note[] = [{ id: 'n', title: 'a', body: '', pinned: false, createdAt: 1, updatedAt: 1 }]
    expect(productivitySummary(ts, fs, notes, today)).toMatchObject({ completedToday: 2, completedWeek: 3, open: 2, overdue: 1, dueToday: 1, focusToday: 25, focusWeek: 35, sessionsWeek: 1, notes: 1, completionRate: 67 })
    expect(productivitySummary([], [], [], today).completionRate).toBeNull()
  })
  it('activity feed is newest-first across sources and capped', () => {
    const feed = recentActivity({ notes: [{ id: 'n', title: 'Plan', body: '', pinned: false, createdAt: 5, updatedAt: 9 }], tasks: [task({ title: 'Pay rent', done: true, doneAt: 20, createdAt: 3 })], focus: [{ id: 'f', startedAt: -25 * 60000, plannedMs: 1, actualMs: 25 * 60000, completed: true }], runs: [{ gameName: 'Sudoku', at: 15, won: true }], chess: [{ at: 12, text: 'Finished a chess game' }] }, 4)
    expect(feed).toHaveLength(4); expect(feed[0].text).toMatch(/Completed “Pay rent”/); expect(feed.some((a) => /Sudoku/.test(a.text))).toBe(true)
    expect(feed.map((a) => a.at)).toEqual([...feed.map((a) => a.at)].sort((a, b) => b - a))
  })
})

describe('upcoming activities', () => {
  it('merges the next 72 hours, excludes overdue/done/past items and sorts chronologically', async () => {
    const { upcomingActivities } = await import('./logic')
    const now = at(2026, 12, 6, 12, 0)
    const out = upcomingActivities({
      events: [{ id: 'e1', title: 'Dentist', date: '2026-12-07', start: '09:30', createdAt: 1 }, { id: 'e2', title: 'Old', date: '2026-12-05', start: '09:00', createdAt: 1 }, { id: 'e3', title: 'Far', date: '2026-12-20', createdAt: 1 }],
      tasks: [task({ id: 't1', title: 'Report', due: '2026-12-06', dueTime: '17:00' }), task({ id: 't2', title: 'Late', due: '2026-12-01' }), task({ id: 't3', title: 'Done', due: '2026-12-07', done: true })],
      reminders: [{ id: 'r1', title: 'Call mum', at: at(2026, 12, 6, 18, 0).getTime(), repeat: 'none', done: false, createdAt: 1 }, { id: 'r2', title: 'Past', at: at(2026, 12, 6, 9, 0).getTime(), repeat: 'none', done: false, createdAt: 1 }],
      alarms: [alarm({ id: 'a1', label: 'Wake', time: '07:00' })],
    }, now)
    expect(out.map((u) => u.title)).toEqual(['Report', 'Call mum', 'Wake', 'Dentist'])
  })
})

describe('new alarms', () => {
  it('an alarm set for a time already past today rings tomorrow instead of showing as missed', async () => {
    const { initialFiredKey } = await import('./logic')
    const now = at(2026, 12, 6, 11, 47)
    const a = alarm({ time: '07:30', lastFiredKey: initialFiredKey('07:30', now) })
    expect(alarmState(a, now)).toBe('idle'); expect(nextAlarmAt(a, now)).toEqual(at(2026, 12, 7, 7, 30))
    const later = alarm({ time: '18:00', lastFiredKey: initialFiredKey('18:00', now) })
    expect(later.lastFiredKey).toBeUndefined(); expect(nextAlarmAt(later, now)).toEqual(at(2026, 12, 6, 18, 0))
    expect(alarmState(alarm({ time: '07:30' }), now)).toBe('missed')            // without the helper it would have been flagged
  })
})
