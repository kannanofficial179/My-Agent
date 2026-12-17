import { z } from 'zod'
import { usePA } from '@/pa/store'
import { dateKey, fmtClockTime, parseKey } from '@/pa/logic'
import { fmtWhen } from '../nlp/dates'
import { defineAction, fail, ok } from './types'
import { cut, once, pickBest } from './util'

const pa = () => usePA.getState()
const noteLine = (n: { title: string; body: string }) => cut(n.title || n.body || 'Untitled', 50)

export const createNote = defineAction({
  name: 'createNote', group: 'personal', risk: 'normal', description: 'Save a new note on this device.',
  schema: z.object({ title: z.string().max(200).optional(), body: z.string().max(20000).optional(), idempotencyKey: z.string().optional() }).refine((v) => !!(v.title?.trim() || v.body?.trim()), 'A note needs a title or some text.'),
  async run(p) {
    const { row, created, id } = await once(p.idempotencyKey, (i) => pa().notes.some((n) => n.id === i), () => pa().addNote({ title: p.title?.trim() ?? '', body: p.body?.trim() ?? '' }))
    const n = pa().notes.find((x) => x.id === id)
    if (!n) return fail('The note could not be saved.')
    return ok(created ? `Saved a note “${noteLine(n)}”.` : `That note already exists: “${noteLine(n)}”.`, { data: { id }, duplicate: !created, card: { kind: 'note', title: n.title || 'Untitled', lines: [n.body ? cut(n.body, 80) : 'No additional text'], link: `/notes?id=${id}`, tone: 'ok' } })
    void row
  },
  verify: (_p, r) => !!pa().notes.find((n) => n.id === (r.data as { id: string }).id),
})

export const updateNote = defineAction({
  name: 'updateNote', group: 'personal', risk: 'normal', description: 'Edit a note (by id or by searching its text). Can append text.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), title: z.string().optional(), body: z.string().optional(), append: z.string().optional() }),
  async run(p) {
    const target = p.id ? pa().notes.find((n) => n.id === p.id) : pickBest(pa().notes, (n) => `${n.title} ${n.body}`, p.query ?? '').best
    if (!target) return fail('I could not find a single matching note.')
    await pa().updateNote(target.id, { ...(p.title !== undefined ? { title: p.title } : {}), ...(p.body !== undefined ? { body: p.body } : {}), ...(p.append ? { body: `${target.body}${target.body ? '\n' : ''}${p.append}` } : {}) })
    return ok(`Updated “${noteLine(target)}”.`, { data: { id: target.id }, card: { kind: 'note', title: target.title || 'Untitled', link: `/notes?id=${target.id}` } })
  },
})

export const searchNotes = defineAction({
  name: 'searchNotes', group: 'personal', risk: 'low', description: 'Search notes by text.',
  schema: z.object({ query: z.string().default('') }),
  async run(p) {
    const hits = pa().notes.map((n) => ({ n, s: pickBest([n], (x) => `${x.title} ${x.body}`, p.query).best ? 1 : 0 })).filter((x) => x.s).map((x) => x.n).slice(0, 6)
    return ok(hits.length ? `I found ${hits.length} note${hits.length === 1 ? '' : 's'}${p.query ? ` about “${p.query}”` : ''}.` : `I couldn't find any notes${p.query ? ` about “${p.query}”` : ''}.`, { data: { ids: hits.map((h) => h.id) }, card: hits.length ? { kind: 'list', title: 'Notes', lines: hits.map(noteLine), link: hits.length === 1 ? `/notes?id=${hits[0].id}` : '/notes' } : undefined })
  },
})

export const deleteNote = defineAction({
  name: 'deleteNote', group: 'personal', risk: 'high', description: 'Permanently delete one note (asks for confirmation).',
  schema: z.object({ id: z.string().optional(), query: z.string().optional() }),
  confirmText: (p) => { const n = p.id ? pa().notes.find((x) => x.id === p.id) : pickBest(pa().notes, (x) => `${x.title} ${x.body}`, p.query ?? '').best; return n ? `Delete the note “${noteLine(n)}” permanently?` : 'Delete this note permanently?' },
  async run(p) {
    const n = p.id ? pa().notes.find((x) => x.id === p.id) : pickBest(pa().notes, (x) => `${x.title} ${x.body}`, p.query ?? '').best
    if (!n) return fail('I could not find a single matching note to delete.')
    await pa().deleteNote(n.id)
    return ok(`Deleted “${noteLine(n)}”.`, { data: { id: n.id } })
  },
  verify: (_p, r) => !pa().notes.some((n) => n.id === (r.data as { id: string }).id),
})

export const deleteAllNotes = defineAction({
  name: 'deleteAllNotes', group: 'personal', risk: 'high', description: 'Permanently delete every note (asks for confirmation).',
  schema: z.object({}),
  confirmText: () => `Permanently delete all ${pa().notes.length} of your notes? This cannot be undone.`,
  async run() {
    const ids = pa().notes.map((n) => n.id)
    if (!ids.length) return ok('You have no notes to delete.', { data: { count: 0 } })
    for (const id of ids) await pa().deleteNote(id)
    return ok(`Deleted ${ids.length} note${ids.length === 1 ? '' : 's'}.`, { data: { count: ids.length } })
  },
  verify: () => pa().notes.length === 0,
})

/** "today", "tomorrow", otherwise "Fri 18 Dec": never the raw 2026-12-18. */
const niceDay = (k: string) => { const n = Math.round((parseKey(k).getTime() - parseKey(dateKey(new Date())).getTime()) / 86400000); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : parseKey(k).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) }

export const createTask = defineAction({
  name: 'createTask', group: 'personal', risk: 'normal', description: 'Add a task, optionally with a due date/time and priority.',
  schema: z.object({ title: z.string().min(1).max(300), due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), dueTime: z.string().regex(/^\d{2}:\d{2}$/).optional(), priority: z.enum(['low', 'normal', 'high']).optional(), deadline: z.boolean().optional(), idempotencyKey: z.string().optional() }),
  async run(p) {
    const { created, id } = await once(p.idempotencyKey, (i) => pa().tasks.some((t) => t.id === i), () => pa().addTask({ title: p.title, due: p.due, dueTime: p.dueTime, priority: p.priority ?? 'normal', deadline: p.deadline ?? false }))
    const t = pa().tasks.find((x) => x.id === id)
    if (!t) return fail('The task could not be saved.')
    return ok(created ? `Added the task “${cut(t.title)}”${t.due ? ` for ${niceDay(t.due)}` : ''}.` : `That task already exists: “${cut(t.title)}”.`, { data: { id }, duplicate: !created, card: { kind: 'task', title: t.title, lines: [t.due ? `Due ${niceDay(t.due)}${t.dueTime ? ` at ${fmtClockTime(t.dueTime)}` : ''}` : 'No due date'], link: '/tasks', tone: 'ok' } })
  },
  verify: (_p, r) => !!pa().tasks.find((t) => t.id === (r.data as { id: string }).id),
})

export const updateTask = defineAction({
  name: 'updateTask', group: 'personal', risk: 'normal', description: 'Change a task’s title, due date or priority.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), title: z.string().optional(), due: z.string().optional(), dueTime: z.string().optional(), priority: z.enum(['low', 'normal', 'high']).optional() }),
  async run(p) {
    const t = p.id ? pa().tasks.find((x) => x.id === p.id) : pickBest(pa().tasks.filter((x) => !x.done), (x) => x.title, p.query ?? '').best
    if (!t) return fail('I could not find a single matching task.')
    await pa().updateTask(t.id, { ...(p.title ? { title: p.title } : {}), ...(p.due ? { due: p.due } : {}), ...(p.dueTime ? { dueTime: p.dueTime } : {}), ...(p.priority ? { priority: p.priority } : {}) })
    return ok(`Updated the task “${cut(p.title || t.title)}”.`, { data: { id: t.id } })
  },
})

export const completeTask = defineAction({
  name: 'completeTask', group: 'personal', risk: 'normal', description: 'Mark a task as done (by id or by matching its title).',
  schema: z.object({ id: z.string().optional(), query: z.string().optional() }),
  async run(p) {
    const open = pa().tasks.filter((t) => !t.done)
    const t = p.id ? pa().tasks.find((x) => x.id === p.id) : pickBest(open, (x) => x.title, p.query ?? '')
    const target = t && 'id' in t ? t : (t as { best: typeof open[number] | null; ambiguous: typeof open }).best
    if (!target) { const amb = (t as { ambiguous?: typeof open })?.ambiguous ?? []; return fail(amb.length ? `Several tasks match: ${amb.slice(0, 4).map((x) => `“${cut(x.title, 30)}”`).join(', ')}. Which one?` : `I couldn't find an open task${p.query ? ` matching “${p.query}”` : ''}.`) }
    if (target.done) return ok(`“${cut(target.title)}” is already done.`, { data: { id: target.id }, duplicate: true })
    await pa().toggleTask(target.id)
    return ok(`Marked “${cut(target.title)}” as done. Nice work!`, { data: { id: target.id }, card: { kind: 'task', title: target.title, lines: ['Completed'], tone: 'ok', link: '/tasks' } })
  },
  verify: (_p, r) => !!pa().tasks.find((t) => t.id === (r.data as { id: string }).id)?.done,
})

export const deleteTask = defineAction({
  name: 'deleteTask', group: 'personal', risk: 'high', description: 'Permanently delete one task (asks for confirmation).',
  schema: z.object({ id: z.string().optional(), query: z.string().optional() }),
  confirmText: (p) => { const t = p.id ? pa().tasks.find((x) => x.id === p.id) : pickBest(pa().tasks, (x) => x.title, p.query ?? '').best; return t ? `Delete the task “${cut(t.title)}” permanently?` : 'Delete this task permanently?' },
  async run(p) {
    const t = p.id ? pa().tasks.find((x) => x.id === p.id) : pickBest(pa().tasks, (x) => x.title, p.query ?? '').best
    if (!t) return fail('I could not find a single matching task to delete.')
    await pa().deleteTask(t.id)
    return ok(`Deleted “${cut(t.title)}”.`, { data: { id: t.id } })
  },
  verify: (_p, r) => !pa().tasks.some((t) => t.id === (r.data as { id: string }).id),
})

export const remindBeforeTaskDue = defineAction({
  name: 'remindBeforeTaskDue', group: 'personal', risk: 'normal', description: 'Create a reminder some minutes before a task’s deadline.',
  schema: z.object({ taskId: z.string().min(1), leadMinutes: z.number().int().min(1).max(10080).default(60), idempotencyKey: z.string().optional() }),
  async run(p) {
    if (!pa().loaded) await pa().load()
    const t = pa().tasks.find((x) => x.id === p.taskId)
    if (!t) return fail('That task no longer exists.')
    if (!t.due) return ok(`“${cut(t.title)}” has no deadline, so no reminder was set.`, { data: { id: '' } })
    const deadline = new Date(`${t.due}T${t.dueTime ?? '18:00'}:00`).getTime()
    if (deadline <= Date.now()) return ok(`The deadline of “${cut(t.title)}” has already passed, so no reminder was set.`, { data: { id: '' } })
    const at = Math.max(Date.now() + 60000, deadline - p.leadMinutes * 60000)
    const { id } = await once(p.idempotencyKey, (i) => pa().reminders.some((r) => r.id === i), () => pa().addReminder({ title: `Due soon: ${t.title}`, at, repeat: 'none' }))
    return ok(`Reminder for “${cut(t.title)}” set for ${fmtWhen(new Date(at), new Date())}.`, { data: { id }, card: { kind: 'reminder', title: t.title, lines: [fmtWhen(new Date(at), new Date())], link: '/', tone: 'ok' } })
  },
  verify: (_p, r) => { const { id } = r.data as { id: string }; return !id || pa().reminders.some((x) => x.id === id) },
})

export const searchTasks = defineAction({
  name: 'searchTasks', group: 'personal', risk: 'low', description: 'List tasks: pending, today, done or all (optionally matching text).',
  schema: z.object({ filter: z.enum(['pending', 'today', 'done', 'all']).default('pending'), query: z.string().optional() }),
  async run(p) {
    const today = dateKey(new Date())
    let list = pa().tasks.filter((t) => (p.filter === 'all' ? true : p.filter === 'done' ? t.done : p.filter === 'today' ? !t.done && !!t.due && t.due <= today : !t.done))
    if (p.query) list = list.filter((t) => pickBest([t], (x) => x.title, p.query!).best)
    list = [...list].sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'))
    const label = p.filter === 'today' ? 'due today or overdue' : p.filter
    if (!list.length) return ok(`You have no ${label} tasks. 🎉`, { data: { ids: [] }, card: { kind: 'tasks', title: 'Tasks', lines: ['Nothing here'], link: '/tasks' } })
    return ok(`You have ${list.length} ${label} task${list.length === 1 ? '' : 's'}.`, { data: { ids: list.map((t) => t.id), titles: list.map((t) => t.title) }, card: { kind: 'tasks', title: `${list.length} ${label}`, lines: list.slice(0, 6).map((t) => `${t.done ? '✓' : '•'} ${cut(t.title, 44)}${t.due ? ` · ${t.due === today ? 'today' : t.due}` : ''}`), link: '/tasks' } })
  },
})

export const createReminder = defineAction({
  name: 'createReminder', group: 'personal', risk: 'normal', description: 'Create a reminder at an exact time. It is stored locally and rings while the app is open.',
  schema: z.object({ title: z.string().min(1).max(300), at: z.union([z.number(), z.string()]), repeat: z.enum(['none', 'daily', 'weekly']).optional(), idempotencyKey: z.string().optional() }),
  async run(p) {
    const at = typeof p.at === 'number' ? p.at : new Date(p.at).getTime()
    if (!Number.isFinite(at)) return fail('That time is not valid.')
    if (at <= Date.now() - 60000) return fail('That time is in the past, so I did not create the reminder.')
    const { created, id } = await once(p.idempotencyKey, (i) => pa().reminders.some((r) => r.id === i), () => pa().addReminder({ title: p.title, at, repeat: p.repeat ?? 'none' }))
    const r = pa().reminders.find((x) => x.id === id)
    if (!r) return fail('The reminder could not be saved.')
    const when = fmtWhen(new Date(r.at), new Date())
    return ok(created ? `Done! I've saved your reminder “${cut(r.title)}” for ${when}.` : `That reminder already exists (${when}).`, { data: { id, at: r.at }, duplicate: !created, card: { kind: 'reminder', title: r.title, lines: [when, r.repeat !== 'none' ? `Repeats ${r.repeat}` : 'Does not repeat'], link: '/', tone: 'ok' } })
  },
  verify: (_p, r) => { const x = pa().reminders.find((q) => q.id === (r.data as { id: string }).id); return !!x && !x.done },
})

export const snoozeReminder = defineAction({
  name: 'snoozeReminder', group: 'personal', risk: 'normal', description: 'Move a reminder later by N minutes.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), minutes: z.number().int().min(1).max(10080).default(10) }),
  async run(p) {
    const open = pa().reminders.filter((r) => !r.done)
    const r = p.id ? open.find((x) => x.id === p.id) : pickBest(open, (x) => x.title, p.query ?? '').best
    if (!r) return fail('I could not find a single matching reminder.')
    await pa().snoozeReminder(r.id, p.minutes)
    return ok(`Snoozed “${cut(r.title)}” for ${p.minutes} minutes.`, { data: { id: r.id } })
  },
})

export const scheduleAlarm = defineAction({
  name: 'scheduleAlarm', group: 'personal', risk: 'normal', description: 'Set an alarm at a time of day (optionally repeating on weekdays).',
  schema: z.object({ time: z.string().regex(/^\d{2}:\d{2}$/), label: z.string().optional(), days: z.array(z.number().int().min(0).max(6)).optional(), idempotencyKey: z.string().optional() }),
  async run(p) {
    const { created, id } = await once(p.idempotencyKey, (i) => pa().alarms.some((a) => a.id === i), () => pa().addAlarm({ time: p.time, label: p.label ?? '', days: p.days ?? [] }))
    const a = pa().alarms.find((x) => x.id === id)
    if (!a) return fail('The alarm could not be saved.')
    return ok(created ? `Alarm set for ${fmtClockTime(a.time)}${a.label ? ` (${a.label})` : ''}. It rings while the app is open.` : 'That alarm already exists.', { data: { id }, duplicate: !created, card: { kind: 'alarm', title: fmtClockTime(a.time), lines: [a.label || 'Alarm', a.days.length ? `Repeats ${a.days.length} days a week` : 'Rings once'], tone: 'ok' } })
  },
  verify: (_p, r) => !!pa().alarms.find((a) => a.id === (r.data as { id: string }).id)?.enabled,
})

export const createCalendarEvent = defineAction({
  name: 'createCalendarEvent', group: 'personal', risk: 'normal', description: 'Add an event to the calendar.',
  schema: z.object({ title: z.string().min(1).max(200), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), start: z.string().regex(/^\d{2}:\d{2}$/).optional(), details: z.string().optional(), idempotencyKey: z.string().optional() }),
  async run(p) {
    const { created, id } = await once(p.idempotencyKey, (i) => pa().events.some((e) => e.id === i), () => pa().addEvent({ title: p.title, date: p.date, start: p.start, details: p.details }))
    const e = pa().events.find((x) => x.id === id)
    if (!e) return fail('The event could not be saved.')
    const d = parseKey(e.date)
    return ok(created ? `Added “${cut(e.title)}” to your calendar on ${d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}${e.start ? ` at ${fmtClockTime(e.start)}` : ''}.` : 'That event is already on your calendar.', { data: { id }, duplicate: !created, card: { kind: 'event', title: e.title, lines: [e.date + (e.start ? ` · ${fmtClockTime(e.start)}` : '')], link: '/calendar', tone: 'ok' } })
  },
  verify: (_p, r) => !!pa().events.find((e) => e.id === (r.data as { id: string }).id),
})

export const startFocusSession = defineAction({
  name: 'startFocusSession', group: 'personal', risk: 'low', description: 'Start the focus timer for N minutes.',
  schema: z.object({ minutes: z.number().int().min(1).max(240).default(25), label: z.string().optional() }),
  async run(p) {
    if (pa().active) return fail('A focus session is already running. Say “stop my focus session” first if you want to restart it.')
    pa().startFocus(p.minutes, p.label)
    return ok(`Your ${p.minutes}-minute focus session has started. You've got this!`, { data: { minutes: p.minutes }, card: { kind: 'focus', title: `Focus · ${p.minutes} min`, lines: [p.label || 'Timer running'], link: '/', tone: 'ok' } })
  },
  verify: () => !!pa().active,
})

export const stopFocusSession = defineAction({
  name: 'stopFocusSession', group: 'personal', risk: 'low', description: 'End the running focus session.',
  schema: z.object({}),
  async run() {
    if (!pa().active) return fail('There is no focus session running.')
    await pa().endFocus(false)
    return ok('Focus session ended.')
  },
  verify: () => !pa().active,
})

export const listReminders = defineAction({
  name: 'listReminders', group: 'personal', risk: 'low', description: 'Show upcoming reminders.',
  schema: z.object({ limit: z.number().int().min(1).max(20).default(5) }),
  async run(p) {
    const now = new Date(); const list = pa().reminders.filter((r) => !r.done && r.at >= Date.now() - 60000).sort((a, b) => a.at - b.at).slice(0, p.limit)
    if (!list.length) return ok('You have no upcoming reminders.', { data: { ids: [] }, card: { kind: 'reminders', title: 'Reminders', lines: ['Nothing upcoming'], link: '/' } })
    return ok(`You have ${list.length} upcoming reminder${list.length === 1 ? '' : 's'}.`, { data: { ids: list.map((r) => r.id) }, card: { kind: 'reminders', title: 'Upcoming reminders', lines: list.map((r) => `${cut(r.title, 40)} · ${fmtWhen(new Date(r.at), now)}`), link: '/' } })
  },
})

export const PERSONAL_ACTIONS = [deleteTask, remindBeforeTaskDue, listReminders, createNote, updateNote, searchNotes, deleteNote, deleteAllNotes, createTask, updateTask, completeTask, searchTasks, createReminder, snoozeReminder, scheduleAlarm, createCalendarEvent, startFocusSession, stopFocusSession]
