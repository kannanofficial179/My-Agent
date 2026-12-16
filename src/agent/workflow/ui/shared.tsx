import { useCallback, useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { AlertTriangle, Check, ChevronDown, CircleDashed, Hourglass, Loader2, Pause, Play, RotateCcw, SkipForward, Square, X } from 'lucide-react'
import type { StepStatus, Workflow, WorkflowRun } from '@/db/types'
import { Badge, Button, cx } from '@/components/ui'
import { engine } from '../engine'
import { stepLabel } from '../capabilities'

export const inputClass = 'w-full min-w-0 rounded-xl border border-line bg-bg px-3 py-2.5 text-[14px] text-ink outline-none focus:border-accent'
export function Label({ text, children, className }: { text: string; children: ReactNode; className?: string }) {
  return <label className={cx('block min-w-0 text-[12.5px] font-medium text-muted', className)}>{text}<div className="mt-1 font-normal">{children}</div></label>
}

/** A number box that can be empty while it is being retyped. Binding it straight to the number turns a cleared "15" into 0, then "020". */
export function NumberInput({ value, onChange, ...rest }: { value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  const [text, setText] = useState(String(value))
  useEffect(() => { setText((t) => (t !== '' && Number(t) === value ? t : String(value))) }, [value])
  return <input {...rest} type="number" inputMode="numeric" className={inputClass} value={text} onChange={(e) => { setText(e.target.value); if (e.target.value !== '') onChange(Number(e.target.value)) }} onBlur={() => setText(String(value))} />
}

export const when = (at: number) => new Date(at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })

export function useEngine() {
  const [workflows, setWorkflows] = useState<Workflow[]>([]); const [runs, setRuns] = useState<WorkflowRun[]>([]); const [loaded, setLoaded] = useState(false)
  const load = useCallback(async () => { const [w, r] = await Promise.all([engine.list(), engine.runs()]); setWorkflows(w); setRuns(r); setLoaded(true) }, [])
  useEffect(() => { void load(); return engine.subscribe(() => void load()) }, [load])
  return { workflows, runs, loaded }
}

const STEP_ICON: Record<StepStatus, ReactElement> = {
  pending: <CircleDashed size={15} className="text-muted" />, running: <Loader2 size={15} className="animate-spin text-accent" />, waiting: <Hourglass size={15} className="text-warn" />,
  completed: <Check size={15} className="text-good" />, failed: <AlertTriangle size={15} className="text-bad" />, paused: <Pause size={15} className="text-muted" />, cancelled: <X size={15} className="text-muted" />, skipped: <SkipForward size={15} className="text-muted" />,
}
export const RUN_TONE: Record<WorkflowRun['status'], 'good' | 'bad' | 'warn' | 'muted' | 'accent'> = { completed: 'good', failed: 'bad', cancelled: 'muted', paused: 'warn', waiting: 'warn', blocked: 'warn', running: 'accent' }
export const needsMe = (r: WorkflowRun) => r.status === 'blocked' || r.steps.some((s) => s.approval && s.status === 'waiting')
const seconds = (ms: number) => (ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 60000)} min`)

/** One execution: a line that opens into its steps and controls. Open by itself while it needs you. */
export function RunRow({ r }: { r: WorkflowRun }) {
  const [open, setOpen] = useState(needsMe(r))
  const active = ['running', 'waiting', 'blocked', 'paused'].includes(r.status)
  const name = (id: string) => { const s = r.def?.steps.find((x) => x.id === id); return s ? stepLabel(s) : id }
  return (
    <div className="border-b border-line last:border-0" data-testid="run-card">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <span className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3"><span className="block min-w-0 sm:flex-1"><span className="line-clamp-2 break-words text-[14px] font-medium">{r.workflowName}</span><span className="line-clamp-2 break-words text-[12px] text-muted">{when(r.startedAt)}{r.summary ? ` · ${r.summary}` : ''}</span></span>
        <span className="mt-1 inline-flex shrink-0 sm:mt-0"><Badge tone={RUN_TONE[r.status]}>{needsMe(r) && r.status !== 'blocked' ? 'needs approval' : r.status}</Badge></span></span>
        <ChevronDown size={15} className={cx('shrink-0 text-muted transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="px-4 pb-4">
          <ol className="space-y-2" aria-label="Step timeline">
            {r.steps.map((s) => (
              <li key={s.stepId} className="flex flex-wrap items-start gap-2 text-[13px]">
                <span className="mt-0.5">{STEP_ICON[s.status]}</span>
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block break-words">{name(s.stepId)}</span>
                  {(s.error || s.message) && <span className={cx('block break-words text-[12px]', s.status === 'failed' ? 'text-bad' : 'text-muted')}>{s.error ?? s.message}</span>}
                  {s.input && s.input !== '{}' && <span className="block break-all text-[11.5px] text-muted/80">Input {s.input}</span>}
                </span>
                <span className="shrink-0 text-[11px] text-muted">{s.status}{s.attempts > 1 ? ` · ${s.attempts} tries` : ''}{s.status === 'completed' ? (s.verified ? ' · confirmed' : ' · not separately checked') : ''}{s.startedAt && s.finishedAt ? ` · ${seconds(s.finishedAt - s.startedAt)}` : ''}</span>
                {s.approval && s.status === 'waiting' && <span className="flex gap-1.5"><Button size="sm" variant="primary" onClick={() => void engine.approve(r.id, s.stepId)}>Approve</Button><Button size="sm" onClick={() => void engine.reject(r.id, s.stepId)}>Reject</Button></span>}
              </li>
            ))}
          </ol>
          <p className="mt-3 break-words text-[11.5px] text-muted">Execution {r.id} · started by {r.trigger.replace('event:', '').replace('.', ' ')}{r.finishedAt ? ` · finished ${when(r.finishedAt)} (${seconds(r.finishedAt - r.startedAt)})` : ''}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {r.status === 'blocked' && <Button size="sm" variant="primary" onClick={() => void engine.unblock(r.id)} icon={<Play size={14} />}>Continue</Button>}
            {(r.status === 'running' || r.status === 'waiting') && <Button size="sm" onClick={() => void engine.pause(r.id)} icon={<Pause size={14} />}>Pause</Button>}
            {r.status === 'paused' && <Button size="sm" variant="primary" onClick={() => void engine.resume(r.id)} icon={<Play size={14} />}>Resume</Button>}
            {active && <Button size="sm" variant="danger" onClick={() => void engine.cancel(r.id)} icon={<Square size={14} />}>Cancel</Button>}
            {r.status === 'failed' && <Button size="sm" onClick={() => void engine.retryFailed(r.id)} icon={<RotateCcw size={14} />}>Retry failed steps</Button>}
          </div>
        </div>
      )}
    </div>
  )
}
