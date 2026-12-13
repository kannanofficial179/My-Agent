import { useState, type FormEvent } from 'react'
import { Button, cx } from '@/components/ui'
import { Field, inputCls } from '@/pa/forms'
import { useLife } from '../store'
import { ROUTINE_CATEGORIES, type Frequency, type Priority, type Routine } from '../types'
import { FREQUENCY_LABEL, WeekdayPicker, errorText } from './common'

export function RoutineForm({ initial, preset, onDone }: { initial?: Routine; preset?: Partial<Routine>; onDone: (saved?: Routine) => void }) {
  const rules = useLife((s) => s.rules).filter((r) => r.status === 'active')
  const i = initial ?? preset
  const [name, setName] = useState(i?.name ?? ''); const [description, setDescription] = useState(i?.description ?? '')
  const [category, setCategory] = useState(i?.category ?? 'Morning Routine')
  const [start, setStart] = useState(i?.start ?? '07:00'); const [end, setEnd] = useState(i?.end ?? ''); const [duration, setDuration] = useState(i?.durationMin ? String(i.durationMin) : '')
  const [repeat, setRepeat] = useState<Frequency>(i?.repeat ?? 'daily'); const [days, setDays] = useState<number[]>(i?.days ?? [])
  const [reminderOn, setRem] = useState(i?.reminderOn ?? false); const [lead, setLead] = useState(String(i?.reminderLeadMin ?? 0))
  const [priority, setPriority] = useState<Priority>(i?.priority ?? 'normal'); const [ruleId, setRule] = useState(i?.ruleId ?? '')
  const [tCount, setTCount] = useState(i?.target ? String(i.target.count) : ''); const [tUnit, setTUnit] = useState(i?.target?.unit ?? '')
  const [err, setErr] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('')
    const draft = { name, description, category, start, end: end || undefined, durationMin: Number(duration) || undefined, repeat, days: repeat === 'daily' || repeat === 'weekdays' ? [] : days, reminderOn, reminderLeadMin: Number(lead) || 0, priority, ruleId: ruleId || undefined, target: Number(tCount) > 0 ? { count: Number(tCount), unit: tUnit } : undefined }
    try { onDone(initial ? await useLife.getState().updateRoutine(initial.id, draft) : await useLife.getState().addRoutine(draft)) } catch (x) { setErr(errorText(x)) }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Routine"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Stretch and drink water" aria-label="Routine name" /></Field>
      <Field label="Notes (optional)"><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={cx(inputCls, 'h-auto py-2')} aria-label="Description" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Category"><select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls} aria-label="Category">{[...new Set([...ROUTINE_CATEGORIES, category])].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Priority"><select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} className={inputCls} aria-label="Priority"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Starts"><input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} aria-label="Start time" /></Field>
        <Field label="Ends (optional)"><input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={inputCls} aria-label="End time" /></Field>
        <Field label="Minutes"><input inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value.replace(/\D/g, ''))} className={inputCls} placeholder="30" aria-label="Duration in minutes" /></Field>
      </div>
      <Field label="Repeats"><select value={repeat} onChange={(e) => setRepeat(e.target.value as Frequency)} className={inputCls} aria-label="Repeat">{(Object.keys(FREQUENCY_LABEL) as Frequency[]).map((f) => <option key={f} value={f}>{FREQUENCY_LABEL[f]}</option>)}</select></Field>
      {(repeat === 'custom' || repeat === 'weekly') && <Field label={repeat === 'weekly' ? 'Which day' : 'Which days'}><WeekdayPicker value={days} onChange={setDays} single={repeat === 'weekly'} /></Field>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Linked personal rule (optional)"><select value={ruleId} onChange={(e) => setRule(e.target.value)} className={inputCls} aria-label="Linked rule"><option value="">None</option>{rules.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}</select></Field>
        <Field label="Target (optional)"><div className="flex gap-2"><input inputMode="numeric" value={tCount} onChange={(e) => setTCount(e.target.value.replace(/\D/g, ''))} className={cx(inputCls, 'w-20')} placeholder="20" aria-label="Target amount" /><input value={tUnit} onChange={(e) => setTUnit(e.target.value)} className={inputCls} placeholder="pages" aria-label="Target unit" /></div></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={reminderOn} onChange={(e) => setRem(e.target.checked)} className="accent-[var(--accent)]" />Remind me<select value={lead} onChange={(e) => setLead(e.target.value)} disabled={!reminderOn} aria-label="Reminder lead time" className="h-8 rounded-lg border border-line bg-surface-2 px-2 text-sm disabled:opacity-40"><option value="0">at start time</option><option value="5">5 min before</option><option value="15">15 min before</option><option value="30">30 min before</option></select></label>
      {reminderOn && <p className="text-xs text-muted">This reminder is shown on the Daily Routines tab while Hobbay is open. It is a scheduled in-app prompt, not a guaranteed phone notification.</p>}
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}
      <div className="flex justify-end gap-2"><Button type="button" onClick={() => onDone()}>Cancel</Button><Button type="submit" variant="primary" disabled={!name.trim()}>{initial ? 'Save changes' : 'Add routine'}</Button></div>
    </form>
  )
}
