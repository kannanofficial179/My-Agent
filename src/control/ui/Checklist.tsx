import { AlertTriangle, Check, Circle, Loader2, MinusCircle } from 'lucide-react'
import { useControl } from '../store'
import type { PlanStep, StepStatus } from '../types'

const Mark = ({ s }: { s: StepStatus | 'active' | 'done' | 'failed' }) =>
  s === 'done' ? <Check size={15} className="text-emerald-500" /> : s === 'failed' ? <AlertTriangle size={15} className="text-red-500" /> :
  s === 'running' || s === 'verifying' || s === 'active' ? <Loader2 size={15} className="text-cyan-500 motion-safe:animate-spin" /> :
  s === 'skipped' || s === 'cancelled' ? <MinusCircle size={15} className="text-muted" /> : <Circle size={15} className="text-muted/60" />

/** What Bobo is doing, as a live checklist: each step and the small actions inside it are ticked as they really happen. */
export function Checklist() {
  const plan = useControl((s) => s.plan)
  if (!plan) return null
  const steps = plan.steps.filter((s) => s.kind !== 'chess.play')
  return (
    <div className="glass glass-strong pointer-events-auto max-h-[46dvh] w-full max-w-[560px] overflow-auto rounded-2xl p-3.5 text-[13px] shadow-lg" data-testid="control-checklist" aria-label="Checklist">
      <div className="mb-2 font-semibold">{plan.goal}</div>
      <ul className="space-y-2">{steps.map((s) => <Item key={s.id} s={s} />)}</ul>
      {plan.error && plan.outcome !== 'completed' && <p className="mt-2 text-red-500" role="alert">{plan.error}</p>}
    </div>
  )
}
function Item({ s }: { s: PlanStep }) {
  return (
    <li data-status={s.status}>
      <div className="flex items-start gap-2"><span className="mt-0.5 shrink-0"><Mark s={s.status} /></span><span className={s.status === 'pending' ? 'text-muted' : 'font-medium'}>{s.label}</span></div>
      {(s.micro?.length || s.verification || s.error) ? (
        <ul className="ml-6 mt-1 space-y-1 text-muted">
          {s.micro?.map((m, i) => <li key={i} className="flex items-start gap-2"><span className="mt-0.5 shrink-0"><Mark s={m.state} /></span><span className={m.state === 'active' ? 'text-ink' : ''}>{m.label}</span></li>)}
          {s.verification && <li className="flex items-start gap-2 text-emerald-600"><span className="mt-0.5 shrink-0"><Check size={15} /></span><span>{s.verification}</span></li>}
          {s.error && s.status !== 'done' && <li className="text-red-500">{s.error}</li>}
        </ul>
      ) : null}
    </li>
  )
}
