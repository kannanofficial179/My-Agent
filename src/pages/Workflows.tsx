import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { Bot, Check, CircleDashed, Clock, Copy, Loader2, Pause, Pencil, Play, RotateCcw, Square, Trash2, X, AlertTriangle, Hourglass, SkipForward, Zap } from 'lucide-react'
import type { StepStatus, Workflow, WorkflowRun } from '@/db/types'
import { Badge, Button, Card, Empty, Modal, PageHeader, cx } from '@/components/ui'
import { engine } from '@/agent/workflow/engine'
import { describeTrigger } from '@/agent/workflow/schedule'
import { ACTIONS } from '@/agent/actions/registry'

const STEP_ICON: Record<StepStatus, ReactElement> = {
  pending: <CircleDashed size={15} className="text-muted" />, running: <Loader2 size={15} className="animate-spin text-accent" />, waiting: <Hourglass size={15} className="text-[#b8913f]" />,
  completed: <Check size={15} className="text-[#4f8a6a]" />, failed: <AlertTriangle size={15} className="text-[#b4506a]" />, paused: <Pause size={15} className="text-muted" />, cancelled: <X size={15} className="text-muted" />, skipped: <SkipForward size={15} className="text-muted" />,
}
const RUN_TONE: Record<WorkflowRun['status'], 'good' | 'bad' | 'warn' | 'muted' | 'accent'> = { completed: 'good', failed: 'bad', cancelled: 'muted', paused: 'warn', waiting: 'warn', running: 'accent' }
const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const label = (w: Workflow, id: string) => w.steps.find((s) => s.id === id)?.label ?? ACTIONS[w.steps.find((s) => s.id === id)?.action ?? '']?.description ?? id

function useEngine() {
  const [workflows, setWorkflows] = useState<Workflow[]>([]); const [runs, setRuns] = useState<WorkflowRun[]>([]); const [loaded, setLoaded] = useState(false)
  const load = useCallback(async () => { const [w, r] = await Promise.all([engine.list(), engine.runs()]); setWorkflows(w); setRuns(r); setLoaded(true) }, [])
  useEffect(() => { void load(); return engine.subscribe(() => void load()) }, [load])
  return { workflows, runs, loaded, load }
}

function RunCard({ r }: { r: WorkflowRun }) {
  const def = r.def; const active = ['running', 'waiting', 'paused'].includes(r.status)
  return (
    <Card className="p-4" data-testid="run-card">
      <div className="flex flex-wrap items-center gap-2"><div className="min-w-0 flex-1"><div className="truncate font-semibold">{r.workflowName}</div><div className="text-[12px] text-muted">{new Date(r.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · {r.trigger}</div></div><Badge tone={RUN_TONE[r.status]}>{r.status}</Badge></div>
      <ol className="mt-3 space-y-1.5" aria-label="Step timeline">
        {r.steps.map((s) => (
          <li key={s.stepId} className="flex items-start gap-2 text-[13px]"><span className="mt-0.5">{STEP_ICON[s.status]}</span>
            <span className="min-w-0 flex-1"><span className="block truncate">{def ? label(def, s.stepId) : s.stepId}</span>{(s.message || s.error) && <span className={cx('block truncate text-[12px]', s.status === 'failed' ? 'text-[#b4506a]' : 'text-muted')}>{s.error ?? s.message}</span>}</span>
            <span className="shrink-0 text-[11px] text-muted">{s.status}{s.attempts > 1 ? ` · ${s.attempts} tries` : ''}</span>
            {s.approval && s.status === 'waiting' && <span className="flex gap-1"><Button size="sm" variant="primary" onClick={() => void engine.approve(r.id, s.stepId)}>Approve</Button><Button size="sm" onClick={() => void engine.reject(r.id, s.stepId)}>Reject</Button></span>}
          </li>
        ))}
      </ol>
      {r.summary && <p className="mt-2 text-[12.5px] text-muted">{r.summary}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {r.status === 'running' && <Button size="sm" onClick={() => void engine.pause(r.id)} icon={<Pause size={14} />}>Pause</Button>}
        {r.status === 'paused' && <Button size="sm" variant="primary" onClick={() => void engine.resume(r.id)} icon={<Play size={14} />}>Resume</Button>}
        {active && <Button size="sm" variant="danger" onClick={() => void engine.cancel(r.id)} icon={<Square size={14} />}>Cancel</Button>}
        {r.status === 'failed' && <Button size="sm" onClick={() => void engine.retryFailed(r.id)} icon={<RotateCcw size={14} />}>Retry failed steps</Button>}
      </div>
    </Card>
  )
}

function EditModal({ w, onClose }: { w: Workflow | null; onClose: () => void }) {
  const [name, setName] = useState(''); const [time, setTime] = useState('08:00'); const [days, setDays] = useState<number[]>([]); const [err, setErr] = useState('')
  useEffect(() => { if (w) { setName(w.name); setErr(''); if (w.trigger.type === 'schedule') { setTime(w.trigger.time); setDays(w.trigger.days) } } }, [w])
  if (!w) return null
  const save = async () => {
    const trigger = w.trigger.type === 'schedule' ? { ...w.trigger, time, days } : w.trigger
    const r = await engine.save({ ...w, name: name.trim() || w.name, trigger }); if (!r.ok) { setErr(r.errors.join(' ')); return }; onClose()
  }
  return (
    <Modal open onClose={onClose} title="Edit workflow">
      <div className="space-y-3">
        <label className="block text-[13px] font-medium">Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[15px] outline-none focus:border-accent" /></label>
        {w.trigger.type === 'schedule' && <>
          <label className="block text-[13px] font-medium">Time<input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[15px] outline-none focus:border-accent" /></label>
          <div><div className="mb-1 text-[13px] font-medium">Days <span className="font-normal text-muted">(none selected = every day)</span></div><div className="flex gap-1.5">{DAYS.map((d, i) => <button key={i} type="button" aria-label={['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][i]} aria-pressed={days.includes(i)} onClick={() => setDays((x) => (x.includes(i) ? x.filter((n) => n !== i) : [...x, i]))} className={cx('h-9 w-9 rounded-full text-[13px] font-medium', days.includes(i) ? 'bg-ink text-bg' : 'bg-surface-2')}>{d}</button>)}</div></div>
        </>}
        <div><div className="mb-1 text-[13px] font-medium">Steps</div><ol className="list-decimal space-y-0.5 pl-5 text-[13px] text-muted">{w.steps.map((s) => <li key={s.id}>{s.label ?? s.action}{s.when ? ' (conditional)' : ''}{s.awaitEvent ? ' (waits for an event)' : ''}</li>)}</ol><p className="mt-1 text-[12px] text-muted">To change the steps, ask the assistant to create a new automation.</p></div>
        {err && <p role="alert" className="text-[13px] text-[#b4506a]">{err}</p>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => void save()}>Save</Button></div>
      </div>
    </Modal>
  )
}

function WorkflowCard({ w, onEdit }: { w: Workflow; onEdit: (w: Workflow) => void }) {
  const [confirm, setConfirm] = useState(false); const [busy, setBusy] = useState(false)
  return (
    <Card className="p-4" data-testid="workflow-card">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1"><div className="truncate text-[16px] font-semibold">{w.name}</div><div className="text-[12.5px] text-muted">{describeTrigger(w.trigger)}</div>
          <div className="mt-1 text-[12px] text-muted">{w.steps.length} step{w.steps.length === 1 ? '' : 's'}{w.nextRunAt && w.enabled ? ` · next ${new Date(w.nextRunAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}{w.lastRunAt ? ` · last ${w.lastStatus ?? 'ran'}` : ''}</div></div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-[12px] text-muted"><input type="checkbox" role="switch" aria-label={`${w.enabled ? 'Disable' : 'Enable'} ${w.name}`} checked={w.enabled} onChange={(e) => void engine.setEnabled(w.id, e.target.checked)} className="peer sr-only" />
          <span className="relative h-6 w-11 rounded-full bg-surface-3 transition peer-checked:bg-accent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-accent after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-5" /></label></div>
      <ol className="mt-2.5 space-y-0.5 text-[13px] text-muted">{w.steps.map((s, i) => <li key={s.id} className="truncate">{i + 1}. {s.label ?? s.action}</li>)}</ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={busy} onClick={async () => { setBusy(true); await engine.runNow(w.id); setBusy(false) }} icon={<Zap size={14} />}>Run now</Button>
        <Button size="sm" onClick={() => onEdit(w)} icon={<Pencil size={14} />}>Edit</Button>
        <Button size="sm" onClick={() => void engine.duplicate(w.id)} icon={<Copy size={14} />}>Duplicate</Button>
        <Button size="sm" variant="danger" onClick={() => setConfirm(true)} icon={<Trash2 size={14} />}>Delete</Button>
      </div>
      {confirm && <div className="mt-3 rounded-2xl bg-[#c4808f]/10 p-3 text-sm"><p className="mb-2">Delete “{w.name}” and its history?</p><div className="flex justify-end gap-2"><Button onClick={() => setConfirm(false)}>Keep</Button><Button variant="danger" onClick={() => void engine.remove(w.id)}>Delete</Button></div></div>}
    </Card>
  )
}

export default function Workflows() {
  const { workflows, runs, loaded } = useEngine(); const [edit, setEdit] = useState<Workflow | null>(null)
  const active = runs.filter((r) => ['running', 'waiting', 'paused'].includes(r.status)); const done = runs.filter((r) => r.status === 'completed' || r.status === 'cancelled'); const failed = runs.filter((r) => r.status === 'failed')
  const scheduled = workflows.filter((w) => w.trigger.type === 'schedule' || w.trigger.type === 'once'); const other = workflows.filter((w) => !scheduled.includes(w))
  const Group = ({ title, n, children }: { title: string; n?: number; children: React.ReactNode }) => <section className="mb-8"><h2 className="mb-3 text-[17px] font-semibold tracking-tight">{title}{n !== undefined && <span className="ml-2 text-[13px] font-normal text-muted">{n}</span>}</h2>{children}</section>
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Automations" subtitle="Workflows run on this device while the app is open. Scheduled ones catch up when you open the app (within a few hours)." actions={<Button variant="primary" icon={<Bot size={15} />} onClick={() => window.dispatchEvent(new Event('open-assistant'))}>Create with assistant</Button>} />
      {!loaded ? null : !workflows.length && !runs.length ? (
        <Empty icon={<Zap size={28} />} title="No automations yet">Open the assistant and say something like “Every morning at 8 show my tasks”, “If I win, increase the AI difficulty” or “When I finish a chess game, analyse it and create a training task”.</Empty>
      ) : (
        <>
          {active.length > 0 && <Group title="Active now" n={active.length}><div className="space-y-3">{active.map((r) => <RunCard key={r.id} r={r} />)}</div></Group>}
          <Group title="Scheduled" n={scheduled.length}>{scheduled.length ? <div className="space-y-3">{scheduled.map((w) => <WorkflowCard key={w.id} w={w} onEdit={setEdit} />)}</div> : <p className="text-[13px] text-muted"><Clock size={13} className="mr-1 inline" />Nothing scheduled.</p>}</Group>
          {other.length > 0 && <Group title="Triggered by events & manual" n={other.length}><div className="space-y-3">{other.map((w) => <WorkflowCard key={w.id} w={w} onEdit={setEdit} />)}</div></Group>}
          {failed.length > 0 && <Group title="Failed" n={failed.length}><div className="space-y-3">{failed.slice(0, 5).map((r) => <RunCard key={r.id} r={r} />)}</div></Group>}
          {done.length > 0 && <Group title="Completed" n={done.length}><div className="space-y-3">{done.slice(0, 6).map((r) => <RunCard key={r.id} r={r} />)}</div></Group>}
        </>
      )}
      <EditModal w={edit} onClose={() => setEdit(null)} />
    </div>
  )
}
