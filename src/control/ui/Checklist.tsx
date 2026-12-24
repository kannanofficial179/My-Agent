import { AlertTriangle, Check, Circle, Loader2, MinusCircle } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { itemPct, planPct, stepPct } from '../progress'
import { useControl } from '../store'
import { useSafety } from '@/browser/safety'
import type { PlanStep, StepStatus } from '../types'

const Mark = ({ s }: { s: StepStatus | 'active' | 'done' | 'failed' }) =>
  s === 'done' ? <Check size={15} className="text-emerald-500" /> : s === 'failed' ? <AlertTriangle size={15} className="text-red-500" /> :
  s === 'running' || s === 'verifying' || s === 'active' ? <Loader2 size={15} className="text-cyan-500 motion-safe:animate-spin" /> :
  s === 'skipped' || s === 'cancelled' ? <MinusCircle size={15} className="text-muted" /> : <Circle size={15} className="text-muted/60" />

/** What Bobo is doing, as a live checklist: each step and the small actions inside it are ticked as they really happen. */
export function Checklist() {
  const plan = useControl((s) => s.plan), todo = useSafety((s) => s.todo)
  const box = useRef<HTMLDivElement>(null), rows = plan?.steps.reduce((n, s) => n + (s.micro?.length ?? 0), 0)
  // keep the action under way in view
  useEffect(() => { const el = box.current, now = el?.querySelector<HTMLElement>('[data-now]'); if (el && now) el.scrollTop = now.offsetTop - el.clientHeight / 2 }, [rows])
  if (!plan) return null
  const pct = planPct(plan)
  const steps = plan.steps.filter((s) => s.kind !== 'chess.play')
  return (
    <div className="glass glass-strong pointer-events-auto flex max-h-[46dvh] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl p-3.5 text-[13px] shadow-lg" data-testid="control-checklist" aria-label="Checklist">
      <div className="mb-2 flex items-baseline justify-between gap-3 font-semibold"><span className="min-w-0">{plan.goal}</span>{pct !== null && <span className="shrink-0 tabular-nums" data-testid="control-percent">{pct}% <span className="font-normal text-muted">of 100%</span></span>}</div>
      {pct !== null && <div role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="mb-3 h-1.5 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} /></div>}
      <div ref={box} className="relative min-h-0 overflow-auto">
      <ul className="space-y-2">{steps.map((s) => <Item key={s.id} s={s} />)}</ul>
      {plan.outcome === 'running' && todo.length > 0 && steps.some((s) => s.kind === 'browser.task') && <div className="mt-3 text-muted"><div className="font-medium">Planned next (may change)</div><ul className="mt-1 space-y-1">{todo.map((t, i) => <li key={i} className="flex gap-2"><Circle size={15} className="mt-0.5 shrink-0 text-muted/60" aria-hidden />{t}</li>)}</ul></div>}
      {plan.error && plan.outcome !== 'completed' && <p className="mt-2 text-red-500" role="alert">{plan.error}</p>}
      </div>
    </div>
  )
}
const Pct = ({ n }: { n: number }) => <span className="ml-auto shrink-0 pl-2 tabular-nums text-muted">{n}%</span>
function Item({ s }: { s: PlanStep }) {
  return (
    <li data-status={s.status}>
      <div className="flex items-start gap-2"><span className="mt-0.5 shrink-0"><Mark s={s.status} /></span><span className={s.status === 'pending' ? 'text-muted' : 'font-medium'}>{s.label}</span><Pct n={stepPct(s)} /></div>
      {(s.micro?.length || s.verification || s.error) ? (
        <ul className="ml-6 mt-1 space-y-1 text-muted">
          {s.micro?.map((m, i) => <li key={i} data-now={m.state === 'active' ? '' : undefined} className="flex items-start gap-2"><span className="mt-0.5 shrink-0"><Mark s={m.state} /></span><span className={m.state === 'active' ? 'text-ink' : ''}>{m.label}</span><Pct n={itemPct(m)} /></li>)}
          {s.verification && <li className="flex items-start gap-2 text-emerald-600"><span className="mt-0.5 shrink-0"><Check size={15} /></span><span>{s.verification}</span></li>}
          {s.error && s.status !== 'done' && <li className="text-red-500">{s.error}</li>}
        </ul>
      ) : null}
    </li>
  )
}
