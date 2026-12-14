/** What is true in the app right now: used by workflow conditions and by the triggers that have no single "it happened" moment. */
import type { Workflow } from '@/db/types'
import { dayRoutines, dayProgress } from '@/life/logic'
import { useLife } from '@/life/store'
import { dateKey } from '@/pa/logic'
import { usePA } from '@/pa/store'

export const STATE_REFS = {
  'routines.remaining': 'Routines still to do today',
  'routines.percent': 'Today’s routine completion (%)',
  'tasks.overdue': 'Overdue tasks',
  'tasks.pending': 'Open tasks',
  'tasks.completedToday': 'Tasks completed today',
  'tasks.completedWeek': 'Tasks completed in the last 7 days',
  'reminders.pending': 'Reminders still to come',
  'rules.missedToday': 'Rules reported missed today',
} as const
export type StateRef = keyof typeof STATE_REFS
export type StateValues = Record<StateRef, number>

async function ensure() {
  if (!usePA.getState().loaded) await usePA.getState().load()
  if (!useLife.getState().loaded) await useLife.getState().load()
}
const minutes = (d: Date) => d.getHours() * 60 + d.getMinutes()
const dueAt = (t: { due?: string; dueTime?: string }) => (t.due ? new Date(`${t.due}T${t.dueTime ?? '23:59'}:00`).getTime() : undefined)

export async function readState(now: number): Promise<StateValues> {
  await ensure()
  const d = new Date(now); const today = dateKey(d); const pa = usePA.getState(); const life = useLife.getState()
  const items = dayRoutines(life.routines, life.completions, today, minutes(d))
  const open = pa.tasks.filter((t) => !t.done)
  return {
    'routines.remaining': items.filter((i) => i.state === 'pending' || i.state === 'missed').length,
    'routines.percent': dayProgress(items),
    'tasks.overdue': open.filter((t) => { const at = dueAt(t); return at !== undefined && at < now }).length,
    'tasks.pending': open.length,
    'tasks.completedToday': pa.tasks.filter((t) => t.done && t.doneAt && dateKey(new Date(t.doneAt)) === today).length,
    'tasks.completedWeek': pa.tasks.filter((t) => t.done && t.doneAt && t.doneAt > now - 7 * 86400000).length,
    'reminders.pending': pa.reminders.filter((r) => !r.done && r.at > now).length,
    'rules.missedToday': life.ruleEntries.filter((e) => e.date === today && e.status === 'missed').length,
  }
}

/** Triggers worked out from stored records rather than announced by a button press. */
export const DERIVED = new Set(['task.overdue', 'task.due_soon', 'routine.missed'])

export interface Subject { key: string; payload: { id: string; title: string } }

/** The records that newly satisfy this workflow's trigger. The key makes each one fire once. Anything from before activation is ignored. */
export async function derivedSubjects(w: Workflow, now: number): Promise<Subject[]> {
  if (w.trigger.type !== 'event' || !DERIVED.has(w.trigger.event)) return []
  await ensure()
  const since = w.activatedAt ?? w.createdAt
  const filter = w.trigger.filter ?? {}
  if (w.trigger.event === 'routine.missed') {
    const d = new Date(now); const today = dateKey(d); const life = useLife.getState(); const start = new Date(today + 'T00:00:00').getTime()
    return dayRoutines(life.routines, life.completions, today, minutes(d)).filter((i) => i.state === 'missed')
      .filter((i) => { const [h, m] = (i.routine.end ?? i.routine.start).split(':').map(Number); return start + (h * 60 + m + (i.routine.end ? 0 : i.routine.durationMin ?? 0)) * 60000 >= since })
      .map((i) => ({ key: `${i.routine.id}:${today}`, payload: { id: i.routine.id, title: i.routine.name } }))
  }
  const lead = w.trigger.event === 'task.due_soon' ? (Number(filter.leadMinutes) || 60) * 60000 : 0
  return usePA.getState().tasks.filter((t) => !t.done && (!filter.priority || t.priority === filter.priority)).flatMap((t) => {
    const at = dueAt(t); if (at === undefined) return []
    const moment = at - lead
    // overdue: only tasks that crossed their deadline after activation; due soon: the deadline must still be ahead
    const hit = lead ? moment <= now && at > now : moment < now && moment >= since
    return hit ? [{ key: `${t.id}:${at}`, payload: { id: t.id, title: t.title } }] : []
  })
}
