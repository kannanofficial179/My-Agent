import { useState, type FormEvent } from 'react'
import { Button, cx } from '@/components/ui'
import { Field, inputCls } from '@/pa/forms'
import { dateKey } from '@/pa/logic'
import { useLife } from '../store'
import { RULE_CATEGORIES, type Frequency, type PersonalRule, type Priority } from '../types'
import { FREQUENCY_LABEL, WeekdayPicker, errorText } from './common'

const CUSTOM = '__custom'
export function RuleForm({ initial, onDone }: { initial?: PersonalRule; onDone: (saved?: PersonalRule) => void }) {
  const rules = useLife((s) => s.rules)
  const known = [...RULE_CATEGORIES, ...new Set(rules.map((r) => r.category).filter((c) => !(RULE_CATEGORIES as readonly string[]).includes(c) && c !== 'Custom'))]
  const startCat = initial?.category ?? RULE_CATEGORIES[0]
  const [title, setTitle] = useState(initial?.title ?? ''); const [description, setDescription] = useState(initial?.description ?? '')
  const [cat, setCat] = useState(known.includes(startCat) ? startCat : CUSTOM); const [custom, setCustom] = useState(known.includes(startCat) ? '' : startCat === 'Custom' ? '' : startCat)
  const [frequency, setFrequency] = useState<Frequency>(initial?.frequency ?? 'daily'); const [days, setDays] = useState<number[]>(initial?.days ?? [])
  const [startDate, setStart] = useState(initial?.startDate ?? dateKey(new Date())); const [endDate, setEnd] = useState(initial?.endDate ?? '')
  const [reminderTime, setTime] = useState(initial?.reminderTime ?? ''); const [reminderOn, setRem] = useState(initial?.reminderOn ?? false)
  const [priority, setPriority] = useState<Priority>(initial?.priority ?? 'normal')
  const [tCount, setTCount] = useState(initial?.target ? String(initial.target.count) : ''); const [tUnit, setTUnit] = useState(initial?.target?.unit ?? '')
  const [err, setErr] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('')
    const draft = {
      title, description, category: cat === CUSTOM ? custom || 'Custom' : cat, frequency, days: frequency === 'daily' || frequency === 'weekdays' ? [] : days, startDate, endDate: endDate || undefined,
      reminderOn: reminderOn && !!reminderTime, reminderTime: reminderTime || undefined, priority, target: Number(tCount) > 0 ? { count: Number(tCount), unit: tUnit } : undefined,
    }
    try { const saved = initial ? await useLife.getState().updateRule(initial.id, { ...draft, target: draft.target }) : await useLife.getState().addRule(draft); onDone(saved) } catch (x) { setErr(errorText(x)) }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Rule"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="e.g. No social media after 10 PM" aria-label="Rule title" /></Field>
      <Field label="Why it matters to you (optional)"><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={cx(inputCls, 'h-auto py-2')} aria-label="Description" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Category"><select value={cat} onChange={(e) => setCat(e.target.value)} className={inputCls} aria-label="Category">{known.map((c) => <option key={c}>{c}</option>)}<option value={CUSTOM}>Create my own…</option></select></Field>
        {cat === CUSTOM && <Field label="Category name"><input value={custom} onChange={(e) => setCustom(e.target.value)} className={inputCls} maxLength={40} aria-label="Custom category" /></Field>}
        <Field label="How often"><select value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)} className={inputCls} aria-label="Frequency">{(Object.keys(FREQUENCY_LABEL) as Frequency[]).map((f) => <option key={f} value={f}>{FREQUENCY_LABEL[f]}</option>)}</select></Field>
      </div>
      {(frequency === 'custom' || frequency === 'weekly') && <Field label={frequency === 'weekly' ? 'Which day' : 'Which days'}><WeekdayPicker value={days} onChange={setDays} single={frequency === 'weekly'} /></Field>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts"><input type="date" value={startDate} onChange={(e) => setStart(e.target.value)} className={inputCls} aria-label="Start date" /></Field>
        <Field label="Ends (optional)"><input type="date" value={endDate} min={startDate} onChange={(e) => setEnd(e.target.value)} className={inputCls} aria-label="End date" /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Priority"><select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} className={inputCls} aria-label="Priority"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></Field>
        <Field label="Target (optional)"><div className="flex gap-2"><input inputMode="numeric" value={tCount} onChange={(e) => setTCount(e.target.value.replace(/\D/g, ''))} className={cx(inputCls, 'w-20')} placeholder="30" aria-label="Target amount" /><input value={tUnit} onChange={(e) => setTUnit(e.target.value)} className={inputCls} placeholder="minutes of reading" aria-label="Target unit" /></div></Field>
      </div>
      <Field label="Reminder time (optional)"><div className="flex items-center gap-3"><input type="time" value={reminderTime} onChange={(e) => { setTime(e.target.value); setRem(!!e.target.value) }} className={cx(inputCls, 'w-36')} aria-label="Reminder time" />{reminderTime && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={reminderOn} onChange={(e) => setRem(e.target.checked)} className="accent-[var(--accent)]" />Remind me</label>}</div></Field>
      {reminderOn && <p className="text-xs text-muted">Reminders show while Hobbay is open. Hobbay can’t promise a notification when the app is closed.</p>}
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}
      <div className="flex justify-end gap-2"><Button type="button" onClick={() => onDone()}>Cancel</Button><Button type="submit" variant="primary" disabled={!title.trim()}>{initial ? 'Save changes' : 'Add rule'}</Button></div>
    </form>
  )
}
