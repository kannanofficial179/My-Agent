import { useState, type FormEvent, type ReactNode } from 'react'
import { Button, Modal, cx } from '@/components/ui'
import type { Alarm, CalEvent, Reminder, Task } from '@/db/types'
import { usePA } from './store'
import { DAY_LABELS, dateKey, initialFiredKey } from './logic'

export const inputCls = 'h-10 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm outline-none transition focus:border-accent'
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-[13px] text-muted">{label}<div className="mt-1.5 text-ink">{children}</div></label>
}
const pad = (n: number) => String(n).padStart(2, '0')
const localInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
const defaultReminderTime = () => { const d = new Date(Date.now() + 60 * 60000); d.setMinutes(0, 0, 0); return localInput(d) }

function Actions({ onCancel, label, disabled }: { onCancel: () => void; label: string; disabled?: boolean }) {
  return <div className="mt-5 flex justify-end gap-2"><Button type="button" onClick={onCancel}>Cancel</Button><Button type="submit" variant="primary" disabled={disabled}>{label}</Button></div>
}

export function TaskForm({ initial, defaultDue, onDone, onSaved }: { initial?: Task; defaultDue?: string; onDone: () => void; onSaved?: (t: { due?: string }) => void }) {
  const { addTask, updateTask } = usePA.getState()
  const [title, setTitle] = useState(initial?.title ?? '')
  const [details, setDetails] = useState(initial?.details ?? '')
  const [due, setDue] = useState(initial ? initial.due ?? '' : defaultDue ?? dateKey(new Date()))   // a task saved without a date stays without one
  const [time, setTime] = useState(initial?.dueTime ?? '')
  const [priority, setPriority] = useState<Task['priority']>(initial?.priority ?? 'normal')
  const [deadline, setDeadline] = useState(initial?.deadline ?? false)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!title.trim()) return
    const patch = { title: title.trim(), details: details.trim() || undefined, due: due || undefined, dueTime: time || undefined, priority, deadline }
    if (initial) await updateTask(initial.id, patch); else await addTask(patch)
    onSaved?.(patch); onDone()
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Task"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="What needs doing?" aria-label="Task title" /></Field>
      <Field label="Details (optional)"><textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={2} className={cx(inputCls, 'h-auto py-2')} /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Due date"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputCls} aria-label="Due date" /></Field><Field label="Time (optional)"><input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputCls} aria-label="Due time" /></Field></div>
      <Field label="Priority"><select value={priority} onChange={(e) => setPriority(e.target.value as Task['priority'])} className={inputCls} aria-label="Priority"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></Field>
      <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={deadline} onChange={(e) => setDeadline(e.target.checked)} className="accent-[var(--accent)]" />Important deadline <span className="text-xs text-muted">(shown in Important deadlines)</span></label>
      <Actions onCancel={onDone} label={initial ? 'Save' : 'Add task'} disabled={!title.trim()} />
    </form>
  )
}

export function ReminderForm({ onDone }: { onDone: () => void }) {
  const [title, setTitle] = useState(''); const [at, setAt] = useState(defaultReminderTime()); const [repeat, setRepeat] = useState<Reminder['repeat']>('none')
  const submit = async (e: FormEvent) => { e.preventDefault(); if (!title.trim() || !at) return; await usePA.getState().addReminder({ title, at: new Date(at).getTime(), repeat }); onDone() }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Remind me to…"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} aria-label="Reminder title" /></Field>
      <Field label="When"><input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={inputCls} aria-label="Reminder time" /></Field>
      <Field label="Repeat"><select value={repeat} onChange={(e) => setRepeat(e.target.value as Reminder['repeat'])} className={inputCls} aria-label="Repeat"><option value="none">Does not repeat</option><option value="daily">Every day</option><option value="weekly">Every week</option></select></Field>
      <p className="text-xs text-muted">Reminders appear while Hobbay is open. If the app was closed, they show up the next time you open it.</p>
      <Actions onCancel={onDone} label="Add reminder" disabled={!title.trim()} />
    </form>
  )
}

export function AlarmForm({ initial, onDone }: { initial?: Alarm; onDone: () => void }) {
  const [time, setTime] = useState(initial?.time ?? '07:00'); const [label, setLabel] = useState(initial?.label ?? ''); const [days, setDays] = useState<number[]>(initial?.days ?? [])
  const toggle = (d: number) => setDays((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d]))
  const submit = async (e: FormEvent) => { e.preventDefault(); if (initial) await usePA.getState().updateAlarm(initial.id, { time, label: label.trim(), days, enabled: true, lastFiredKey: initialFiredKey(time, new Date()), snoozeUntil: undefined }); else await usePA.getState().addAlarm({ time, label: label.trim(), days }); onDone() }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Time"><input type="time" required value={time} onChange={(e) => setTime(e.target.value)} className={cx(inputCls, 'text-lg')} aria-label="Alarm time" /></Field>
      <Field label="Label (optional)"><input value={label} onChange={(e) => setLabel(e.target.value)} className={inputCls} placeholder="Wake up" aria-label="Alarm label" /></Field>
      <div><div className="mb-1.5 text-[13px] text-muted">Repeat <span className="text-xs">(none selected = rings once)</span></div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Repeat days">{[1, 2, 3, 4, 5, 6, 0].map((d) => <button type="button" key={d} aria-pressed={days.includes(d)} onClick={() => toggle(d)} className={cx('h-9 rounded-full px-3 text-[13px] font-medium transition', days.includes(d) ? 'bg-ink text-bg' : 'bg-surface-2 text-muted hover:text-ink')}>{DAY_LABELS[d]}</button>)}</div></div>
      <p className="text-xs text-muted">Alarms ring while Hobbay is open in a tab or installed window. Browsers cannot wake a closed web app, so a missed alarm is shown the next time you open it.</p>
      <Actions onCancel={onDone} label={initial ? 'Save alarm' : 'Add alarm'} />
    </form>
  )
}

export function EventForm({ date, initial, onDone }: { date?: string; initial?: CalEvent; onDone: () => void }) {
  const [title, setTitle] = useState(initial?.title ?? ''); const [d, setD] = useState(initial?.date ?? date ?? dateKey(new Date())); const [start, setStart] = useState(initial?.start ?? ''); const [details, setDetails] = useState(initial?.details ?? '')
  const submit = async (e: FormEvent) => { e.preventDefault(); if (!title.trim()) return; const patch = { title, date: d, start: start || undefined, details: details.trim() || undefined }; if (initial) await usePA.getState().updateEvent(initial.id, patch); else await usePA.getState().addEvent(patch); onDone() }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Event"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} aria-label="Event title" /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Date"><input type="date" value={d} onChange={(e) => setD(e.target.value)} className={inputCls} aria-label="Event date" /></Field><Field label="Start (optional)"><input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} aria-label="Event start" /></Field></div>
      <Field label="Notes (optional)"><textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={2} className={cx(inputCls, 'h-auto py-2')} /></Field>
      <Actions onCancel={onDone} label={initial ? 'Save' : 'Add event'} disabled={!title.trim()} />
    </form>
  )
}

export type QuickKind = 'task' | 'reminder' | 'alarm' | 'event' | null
export function QuickAddModal({ kind, date, onClose }: { kind: QuickKind; date?: string; onClose: () => void }) {
  const title = { task: 'New task', reminder: 'New reminder', alarm: 'New alarm', event: 'New event' }[kind ?? 'task']
  return (
    <Modal open={kind !== null} onClose={onClose} title={title}>
      {kind === 'task' && <TaskForm onDone={onClose} />}
      {kind === 'reminder' && <ReminderForm onDone={onClose} />}
      {kind === 'alarm' && <AlarmForm onDone={onClose} />}
      {kind === 'event' && <EventForm date={date} onDone={onClose} />}
    </Modal>
  )
}
