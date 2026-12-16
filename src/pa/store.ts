import { create } from 'zustand'
import { paDelete, paList, paPut } from '@/db/pa'
import type { Alarm, CalEvent, FocusSession, Note, Reminder, Task } from '@/db/types'
import { newId } from '@/lib/game'
import { useApp } from '@/store/app'
import { bus } from '@/agent/bus'
import { bumpDaily } from '@/db/db'
import { initialFiredKey, acknowledgeAlarm, acknowledgeReminder, alarmState, fmtClockTime, focusElapsed, focusFinished, pauseFocus, resumeFocus, snoozeAlarm, reminderDue, type ActiveFocus } from './logic'

export interface Ring { key: string; kind: 'alarm' | 'reminder' | 'focus'; id: string; title: string; subtitle: string }
const LS_FOCUS = 'gm-focus'

interface PAState {
  loaded: boolean
  notes: Note[]; tasks: Task[]; reminders: Reminder[]; alarms: Alarm[]; events: CalEvent[]; focus: FocusSession[]
  active: ActiveFocus | null
  rings: Ring[]
  load: () => Promise<void>

  addNote: (n: Partial<Note>) => Promise<Note>
  updateNote: (id: string, patch: Partial<Note>) => Promise<void>
  deleteNote: (id: string) => Promise<void>

  addTask: (t: Partial<Task> & { title: string }) => Promise<Task>
  updateTask: (id: string, patch: Partial<Task>) => Promise<void>
  toggleTask: (id: string) => Promise<void>
  deleteTask: (id: string) => Promise<void>

  addReminder: (r: Pick<Reminder, 'title' | 'at'> & Partial<Reminder>) => Promise<Reminder>
  deleteReminder: (id: string) => Promise<void>
  completeReminder: (id: string) => Promise<void>
  snoozeReminder: (id: string, minutes: number) => Promise<void>

  addAlarm: (a: Pick<Alarm, 'time'> & Partial<Alarm>) => Promise<Alarm>
  updateAlarm: (id: string, patch: Partial<Alarm>) => Promise<void>
  deleteAlarm: (id: string) => Promise<void>
  stopAlarm: (id: string) => Promise<void>
  snoozeAlarm: (id: string, minutes?: number) => Promise<void>

  addEvent: (e: Pick<CalEvent, 'title' | 'date'> & Partial<CalEvent>) => Promise<CalEvent>
  updateEvent: (id: string, patch: Partial<CalEvent>) => Promise<void>
  deleteEvent: (id: string) => Promise<void>

  startFocus: (minutes: number, label?: string) => void
  togglePauseFocus: () => void
  endFocus: (completed: boolean) => Promise<void>

  dismissRing: (key: string) => void
  /** Called once a second by the shell. */
  tick: (now?: Date) => void
}

const upsert = <T extends { id: string }>(list: T[], row: T) => (list.some((x) => x.id === row.id) ? list.map((x) => (x.id === row.id ? row : x)) : [...list, row])
const saveFocus = (a: ActiveFocus | null) => { try { a ? localStorage.setItem(LS_FOCUS, JSON.stringify(a)) : localStorage.removeItem(LS_FOCUS) } catch { /* storage unavailable */ } }

export const usePA = create<PAState>((set, get) => {
  const put = async <S extends 'notes' | 'tasks' | 'reminders' | 'alarms' | 'events'>(store: S, key: S, row: PAState[S][number]) => {
    await paPut(store, row as never)
    set({ [key]: upsert(get()[key] as { id: string }[], row as { id: string }) } as never)
  }
  const del = async (store: 'notes' | 'tasks' | 'reminders' | 'alarms' | 'events', id: string) => {
    await paDelete(store, id)
    set({ [store]: (get()[store] as { id: string }[]).filter((x) => x.id !== id) } as never)
  }
  const ring = (r: Omit<Ring, 'key'>) => {
    const key = `${r.kind}:${r.id}`
    if (get().rings.some((x) => x.key === key)) return
    set((s) => ({ rings: [...s.rings, { ...r, key }] }))
    if (r.kind === 'reminder') bus.emit('reminder.fired', { id: r.id, title: r.title })
    try { useApp.getState().notify({ title: r.kind === 'alarm' ? `⏰ ${r.title}` : r.title, body: r.subtitle, kind: 'warn', to: '/', focus: r.kind === 'alarm' ? 'alarms' : r.kind === 'reminder' ? 'reminders' : 'focus-section' }) } catch { /* store unavailable */ }
  }

  return {
    loaded: false, notes: [], tasks: [], reminders: [], alarms: [], events: [], focus: [], active: null, rings: [],

    async load() {
      const [notes, tasks, reminders, alarms, events, focus] = await Promise.all([paList('notes'), paList('tasks'), paList('reminders'), paList('alarms'), paList('events'), paList('focusSessions')])
      let active: ActiveFocus | null = null
      try { const raw = localStorage.getItem(LS_FOCUS); if (raw) active = JSON.parse(raw) } catch { /* ignore */ }
      set({ notes, tasks, reminders, alarms, events, focus, active, loaded: true })
    },

    async addNote(n) { const t = Date.now(); const row: Note = { id: newId(), title: '', body: '', pinned: false, createdAt: t, updatedAt: t, ...n }; await put('notes', 'notes', row); bus.emit('note.created', { id: row.id, title: row.title }); return row },
    async updateNote(id, patch) { const cur = get().notes.find((x) => x.id === id); if (cur) await put('notes', 'notes', { ...cur, ...patch, updatedAt: Date.now() }) },
    deleteNote: (id) => del('notes', id),

    async addTask(t) { const row: Task = { id: newId(), priority: 'normal', deadline: false, done: false, createdAt: Date.now(), ...t, title: t.title.trim() }; await put('tasks', 'tasks', row); bus.emit('task.created', { id: row.id, title: row.title, priority: row.priority }); return row },
    async updateTask(id, patch) { const cur = get().tasks.find((x) => x.id === id); if (cur) await put('tasks', 'tasks', { ...cur, ...patch }) },
    async toggleTask(id) {
      const cur = get().tasks.find((x) => x.id === id); if (!cur) return
      const done = !cur.done
      await put('tasks', 'tasks', { ...cur, done, doneAt: done ? Date.now() : undefined, rewarded: cur.rewarded || cur.done || done })
      if (done) { if (!cur.rewarded) void useApp.getState().award(5, undefined, 0); bus.emit('task.completed', { id, title: cur.title }) }
    },
    deleteTask: (id) => del('tasks', id),

    async addReminder(r) { const row: Reminder = { id: newId(), repeat: 'none', done: false, createdAt: Date.now(), ...r, title: r.title.trim() }; await put('reminders', 'reminders', row); return row },
    async deleteReminder(id) { await del('reminders', id); get().dismissRing(`reminder:${id}`) },
    async completeReminder(id) {
      const cur = get().reminders.find((x) => x.id === id); if (!cur) return
      await put('reminders', 'reminders', acknowledgeReminder(cur, new Date()))
      set((s) => ({ rings: s.rings.filter((x) => x.key !== `reminder:${id}`) }))
      bus.emit('reminder.dismissed', { id, title: cur.title })
    },
    async snoozeReminder(id, minutes) {
      const cur = get().reminders.find((x) => x.id === id); if (!cur) return
      await put('reminders', 'reminders', { ...cur, at: Date.now() + minutes * 60000, firedAt: undefined })
      set((s) => ({ rings: s.rings.filter((x) => x.key !== `reminder:${id}`) }))
    },

    async addAlarm(a) { const row: Alarm = { id: newId(), label: '', days: [], enabled: true, createdAt: Date.now(), lastFiredKey: initialFiredKey(a.time, new Date()), ...a }; await put('alarms', 'alarms', row); return row },
    async updateAlarm(id, patch) { const cur = get().alarms.find((x) => x.id === id); if (cur) await put('alarms', 'alarms', { ...cur, ...patch }) },
    async deleteAlarm(id) { await del('alarms', id); get().dismissRing(`alarm:${id}`) },
    async stopAlarm(id) {
      const cur = get().alarms.find((x) => x.id === id); if (!cur) return
      await put('alarms', 'alarms', acknowledgeAlarm(cur, new Date()))
      set((s) => ({ rings: s.rings.filter((x) => x.key !== `alarm:${id}`) }))
    },
    async snoozeAlarm(id, minutes = 5) {
      const cur = get().alarms.find((x) => x.id === id); if (!cur) return
      await put('alarms', 'alarms', snoozeAlarm(cur, new Date(), minutes))
      set((s) => ({ rings: s.rings.filter((x) => x.key !== `alarm:${id}`) }))
    },

    async addEvent(e) { const row: CalEvent = { id: newId(), createdAt: Date.now(), ...e, title: e.title.trim() }; await put('events', 'events', row); return row },
    async updateEvent(id, patch) { const cur = get().events.find((x) => x.id === id); if (cur) await put('events', 'events', { ...cur, ...patch }) },
    deleteEvent: (id) => del('events', id),

    startFocus(minutes, label) { if (get().active) return; const a: ActiveFocus = { startedAt: Date.now(), plannedMs: minutes * 60000, pausedMs: 0, label }; saveFocus(a); set({ active: a }) },
    togglePauseFocus() { const a = get().active; if (!a) return; const n = a.pausedAt ? resumeFocus(a, Date.now()) : pauseFocus(a, Date.now()); saveFocus(n); set({ active: n }) },
    async endFocus(completed) {
      const a = get().active; if (!a) return
      const actualMs = Math.min(focusElapsed(a, Date.now()), a.plannedMs)     // it may only be noticed hours later, when the app is opened again
      set({ active: null }); saveFocus(null)
      if (actualMs < 30000 && !completed) return                         // ignore accidental starts
      const s: FocusSession = { id: newId(), startedAt: a.startedAt, plannedMs: a.plannedMs, actualMs, label: a.label, completed }
      await paPut('focusSessions', s); set((st) => ({ focus: [...st.focus, s] }))
      await bumpDaily({ practiceMs: 0 })
      if (completed) { void useApp.getState().award(Math.max(5, Math.round(actualMs / 60000 / 2)), undefined, 0); bus.emit('focus.completed', { minutes: Math.round(actualMs / 60000), label: a.label }) }
    },

    dismissRing: (key) => set((s) => ({ rings: s.rings.filter((r) => r.key !== key) })),

    tick(nowDate = new Date()) {
      const { alarms, reminders, active } = get()
      for (const a of alarms) if (alarmState(a, nowDate) === 'due') ring({ kind: 'alarm', id: a.id, title: a.label || 'Alarm', subtitle: `It’s ${fmtClockTime(a.time)}` })
      for (const r of reminders) if (reminderDue(r, nowDate)) ring({ kind: 'reminder', id: r.id, title: r.title, subtitle: 'Reminder' })
      if (active && focusFinished(active, nowDate.getTime())) { void get().endFocus(true); ring({ kind: 'focus', id: String(active.startedAt), title: 'Focus session complete', subtitle: `${Math.round(active.plannedMs / 60000)} minutes — time for a break.` }) }
    },
  }
})
