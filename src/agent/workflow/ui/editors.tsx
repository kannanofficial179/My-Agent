/** The settings forms for a trigger and a step, shared by the canvas panel and the list view. */
import type { WorkflowStep, WorkflowTrigger } from '@/db/types'
import { cx } from '@/components/ui'
import { dateKey } from '@/pa/logic'
import { CAPABILITIES, CONDITIONS, OPERATORS, TRIGGERS, capability, describeStep, needsApproval, stepLabel, triggerId, type Field } from '../capabilities'
import { Label, inputClass } from './shared'

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const GROUPS = [...new Set(CAPABILITIES.map((c) => c.category))]
const local = (at: number) => { const d = new Date(at); return `${dateKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

export function TriggerEditor({ t, onChange }: { t: WorkflowTrigger; onChange: (t: WorkflowTrigger) => void }) {
  const known = TRIGGERS.some((o) => o.id === triggerId(t))
  return (
    <div className="space-y-3">
      <Label text="Start when"><select className={inputClass} value={triggerId(t)} onChange={(e) => onChange(TRIGGERS.find((o) => o.id === e.target.value)!.make())}>{!known && <option value={triggerId(t)}>{triggerId(t)}</option>}{TRIGGERS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></Label>
      {(t.type === 'schedule' || t.type === 'monthly') && <Label text="Time"><input type="time" className={inputClass} value={t.time} onChange={(e) => onChange({ ...t, time: e.target.value })} /></Label>}
      {t.type === 'schedule' && (
        <div><div className="mb-1 text-[12.5px] font-medium text-muted">Days (none selected means every day)</div>
          <div className="flex flex-wrap gap-1.5">{DAY_NAMES.map((d, i) => <button key={d} type="button" aria-label={d} aria-pressed={t.days.includes(i)} onClick={() => onChange({ ...t, days: t.days.includes(i) ? t.days.filter((n) => n !== i) : [...t.days, i].sort() })} className={cx('h-8 w-8 rounded-full text-[12.5px] font-medium', t.days.includes(i) ? 'bg-ink text-bg' : 'bg-surface-2')}>{d[0]}</button>)}</div></div>
      )}
      {t.type === 'monthly' && <Label text="Day of the month (short months use their last day)"><input type="number" min={1} max={31} className={inputClass} value={t.day} onChange={(e) => onChange({ ...t, day: Number(e.target.value) })} /></Label>}
      {t.type === 'once' && <Label text="Date and time"><input type="datetime-local" className={inputClass} value={local(t.at)} onChange={(e) => { const at = new Date(e.target.value).getTime(); if (Number.isFinite(at)) onChange({ ...t, at }) }} /></Label>}
      {t.type === 'event' && t.event === 'task.created' && <Label text="Only tasks with priority"><select className={inputClass} value={String(t.filter?.priority ?? '')} onChange={(e) => onChange({ ...t, filter: e.target.value ? { priority: e.target.value } : undefined })}><option value="">Any</option><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></Label>}
      {t.type === 'event' && t.event === 'task.due_soon' && <Label text="Minutes before the deadline"><input type="number" min={1} className={inputClass} value={Number(t.filter?.leadMinutes ?? 60)} onChange={(e) => onChange({ ...t, filter: { ...t.filter, leadMinutes: Number(e.target.value) } })} /></Label>}
      {t.type === 'event' && t.event === 'chess.finished' && <Label text="Only when the result is"><select className={inputClass} value={String(t.filter?.result ?? '')} onChange={(e) => onChange({ ...t, filter: e.target.value ? { result: e.target.value } : undefined })}><option value="">Any</option><option value="win">A win</option><option value="loss">A loss</option><option value="draw">A draw</option></select></Label>}
    </div>
  )
}

function WhenField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const m = /^\{\{clock\.(today|tomorrow)\}\}T(\d{2}:\d{2})/.exec(value)
  const mode = value === '{{clock.iso}}' ? 'now' : m ? m[1] : 'fixed'
  return (
    <div className="grid grid-cols-2 gap-2">
      <Label text={label}><select className={inputClass} value={mode} onChange={(e) => onChange(e.target.value === 'now' ? '{{clock.iso}}' : `{{clock.${e.target.value}}}T${m?.[2] ?? '09:00'}:00`)}><option value="now">When it runs</option><option value="today">Later that day</option><option value="tomorrow">The next day</option>{mode === 'fixed' && <option value="fixed">{value}</option>}</select></Label>
      {m && <Label text="At"><input type="time" className={inputClass} value={m[2]} onChange={(e) => e.target.value && onChange(`{{clock.${m[1]}}}T${e.target.value}:00`)} /></Label>}
    </div>
  )
}

function ParamField({ f, value, onChange }: { f: Field; value: unknown; onChange: (v: string) => void }) {
  const v = value === undefined ? '' : Array.isArray(value) ? value.join('\n') : String(value)
  if (f.type === 'when') return <WhenField label={f.label} value={v} onChange={onChange} />
  return (
    <Label text={f.label}>
      {f.type === 'select' ? <select className={inputClass} value={v} onChange={(e) => onChange(e.target.value)}>{f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        : f.type === 'long' ? <textarea rows={2} className={inputClass} value={v} onChange={(e) => onChange(e.target.value)} />
          : <input type={f.type === 'number' ? 'number' : f.type === 'time' ? 'time' : 'text'} className={inputClass} value={v} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />}
    </Label>
  )
}

/** Action, its inputs, the wait and the condition. `steps` is needed to offer "the AI answered …". */
export function StepFields({ s, steps, onChange }: { s: WorkflowStep; steps: WorkflowStep[]; onChange: (s: WorkflowStep) => void }) {
  const cap = capability(s.action)
  const setParam = (k: string, v: string) => { const params = { ...s.params, [k]: v }; onChange({ ...s, params, label: describeStep(s.action, params) }) }
  const deciders = steps.filter((x) => x.action === 'aiAssist' && x.params.task === 'decide' && s.dependsOn.includes(x.id))
  const ref = !s.when ? '' : s.when.source === 'state' ? s.when.ref : s.when.path === 'data.answer' ? `answer:${s.when.ref}` : 'other'
  const setRef = (v: string) => {
    if (v === 'other') return
    const prev = s.when?.source === 'state' ? s.when : undefined
    onChange({ ...s, when: !v ? undefined : v.startsWith('answer:') ? { source: 'step', ref: v.slice(7), path: 'data.answer', op: 'eq', value: 'yes' } : { source: 'state', ref: v, op: prev?.op ?? 'gt', value: prev?.value ?? 0 } })
  }
  return (
    <div className="space-y-3">
      {s.unresolved && <div className="rounded-xl border border-warn/40 p-2.5 text-[12.5px]"><p>You asked for “{s.unresolved}”. The app has no action picked for it yet: choose one below, or keep it as a message to yourself.</p><button type="button" className="mt-1 font-medium underline" onClick={() => onChange({ ...s, unresolved: undefined, label: describeStep(s.action, s.params) })}>Keep as a message</button></div>}
      <Label text="Action"><select className={inputClass} value={s.action} onChange={(e) => { const c = capability(e.target.value)!; onChange({ ...s, action: c.action, params: { ...c.defaults }, label: c.label, unresolved: undefined }) }}>
        {!cap && <option value={s.action}>{stepLabel(s)}</option>}
        {GROUPS.map((g) => <optgroup key={g} label={g}>{CAPABILITIES.filter((c) => c.category === g).map((c) => <option key={c.action} value={c.action}>{c.label}</option>)}</optgroup>)}
      </select></Label>
      {cap?.fields.map((f) => <ParamField key={f.key} f={f} value={s.params[f.key]} onChange={(v) => setParam(f.key, v)} />)}
      {needsApproval(s.action) && <p className="text-[12px] text-warn">This step stops and asks for your approval every time it runs.</p>}
      {s.action === 'aiAssist' && <p className="text-[12px] text-muted">Uses the AI provider set in Settings → Assistant. Without one this step fails and says so.</p>}
      {s.awaitEvent && <p className="text-[12px] text-muted">Waits until {s.awaitEvent.event.replace('.', ' ')}.</p>}
      <Label text="Wait first (minutes)"><input type="number" min={0} max={10080} className={inputClass} value={s.delayMin ?? ''} onChange={(e) => onChange({ ...s, delayMin: Number(e.target.value) > 0 ? Number(e.target.value) : undefined })} /></Label>
      <Label text="Only if"><select className={inputClass} value={ref} onChange={(e) => setRef(e.target.value)}>
        <option value="">Always run</option>
        {ref === 'other' && <option value="other">Earlier result matches</option>}
        {CONDITIONS.map((c) => <option key={c.ref} value={c.ref}>{c.label}</option>)}
        {deciders.map((d) => <option key={d.id} value={`answer:${d.id}`}>AI answered ({stepLabel(d)})</option>)}
      </select></Label>
      {s.when?.source === 'state' && (
        <div className="grid grid-cols-2 gap-2">
          <Label text="Comparison"><select className={inputClass} value={s.when.op} onChange={(e) => onChange({ ...s, when: { ...s.when!, op: e.target.value as 'gt' } })}>{OPERATORS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Label>
          <Label text="Number"><input type="number" className={inputClass} value={Number(s.when.value)} onChange={(e) => onChange({ ...s, when: { ...s.when!, value: Number(e.target.value) } })} /></Label>
        </div>
      )}
      {ref.startsWith('answer:') && <Label text="Answer is"><select className={inputClass} value={String(s.when!.value)} onChange={(e) => onChange({ ...s, when: { ...s.when!, value: e.target.value } })}><option value="yes">Yes</option><option value="no">No</option></select></Label>}
    </div>
  )
}
