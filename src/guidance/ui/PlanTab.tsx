import { useEffect, useMemo, useState } from 'react'
import { Check, Compass, Trash2 } from 'lucide-react'
import { Badge, Button, Card, Empty } from '@/components/ui'
import { askConfirm } from '@/components/Dialogs'
import { useLife } from '@/life/store'
import { useNow } from '@/pa/hooks'
import { areaLabel, review } from '../logic'
import { usePlans } from '../store'

/** The plan Bobo drafted. Nothing here is created until you approve it, and "Create" only adds what you see. */
export function PlanTab() {
  const plans = usePlans((s) => s.plans); const loaded = usePlans((s) => s.loaded); const P = usePlans.getState()
  const L = useLife(); const now = useNow(60000)
  const [err, setErr] = useState(''); const [msg, setMsg] = useState(''); const [week, setWeek] = useState(1)
  useEffect(() => { void P.load(); void useLife.getState().load() }, [P])
  const plan = plans.find((p) => p.status !== 'draft') ?? plans[0]
  const rv = useMemo(() => plan ? review(L.routines, L.completions, L.rules, L.ruleEntries, new Date(now), 7) : null, [plan, L.routines, L.completions, L.rules, L.ruleEntries, now])
  const run = async (f: () => Promise<unknown>, ok: string) => { setErr(''); setMsg(''); try { await f(); setMsg(ok) } catch (e) { setErr(e instanceof Error ? e.message : 'That did not work.') } }
  if (!loaded) return <Card className="p-6 text-sm text-muted">Loading…</Card>
  if (!plan) return <Empty icon={<Compass size={28} />} title="No life plan yet">Tell Bobo “guide me” or “help me become more disciplined”. It will ask two questions and draft a small plan here. Nothing is created until you approve it.</Empty>
  const maxWeek = Math.max(...plan.routines.map((r) => r.week), 1)
  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 basis-56"><h3 className="break-words text-[17px] font-semibold">{areaLabel(plan.area)} plan</h3><p className="mt-0.5 break-words text-sm text-muted">{plan.summary}</p></div>
          <Badge tone={plan.status === 'applied' ? 'good' : plan.status === 'approved' ? 'accent' : 'gold'}>{plan.status === 'draft' ? 'Draft: not saved' : plan.status === 'approved' ? 'Approved' : 'In use'}</Badge>
        </div>
        <p className="text-[13px] text-muted">Goal: {plan.goal} · {plan.minutesPerDay} min a day</p>
        {plan.shortTerm.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm">{plan.shortTerm.map((s) => <li key={s} className="break-words">{s}</li>)}</ul>}
      </Card>
      <Card className="space-y-2 p-5"><h3 className="font-medium">Routines, week by week</h3>
        <ul className="space-y-1.5 text-sm">{plan.routines.map((r) => <li key={r.name} className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="min-w-0 break-words">{r.name}</span><span className="text-muted">Week {r.week} · {r.start} · {r.minutes} min</span></li>)}</ul>
        <h3 className="pt-2 font-medium">Rules</h3>
        <ul className="space-y-1.5 text-sm">{plan.rules.map((r) => <li key={r.title} className="break-words">{r.title}</li>)}</ul>
      </Card>
      <Card className="space-y-2 p-5"><h3 className="font-medium">Milestones</h3>
        <ul className="space-y-1.5 text-sm">{plan.milestones.map((m) => (
          <li key={m.week} className="flex items-center gap-2"><button aria-label={`Week ${m.week} ${m.done ? 'not done' : 'done'}`} onClick={() => void run(() => P.update(plan.id, { milestones: plan.milestones.map((x) => x.week === m.week ? { ...x, done: !x.done } : x) }), 'Saved.')} className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${m.done ? 'border-good bg-good/15 text-good' : 'border-line'}`}>{m.done && <Check size={13} />}</button><span className="min-w-0 break-words"><b>Week {m.week}:</b> {m.text}</span></li>))}</ul>
      </Card>
      {rv && plan.status === 'applied' && <Card className="space-y-1.5 p-5"><h3 className="font-medium">Last 7 days</h3>{rv.summary.map((s) => <p key={s} className="text-sm">{s}</p>)}{rv.next.length > 0 && <p className="text-[13px] text-muted">{rv.next.join(' ')}</p>}</Card>}
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}{msg && <p role="status" className="text-sm text-good">{msg}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="danger" size="sm" icon={<Trash2 size={14} />} onClick={() => void askConfirm('Delete this plan?', { body: 'Rules and routines it already created stay.', yes: 'Delete', danger: true }).then((ok) => { if (ok) void run(() => P.remove(plan.id), 'Plan deleted.') })}>Delete plan</Button>
        {plan.status === 'draft' && <Button variant="primary" onClick={() => void run(() => P.approve(plan.id), 'Plan saved. Nothing has been created yet.')}>Approve plan</Button>}
        {plan.status !== 'draft' && <>
          {maxWeek > 1 && <label className="flex items-center gap-2 text-[13px] text-muted">Up to week<select value={week} onChange={(e) => setWeek(Number(e.target.value))} className="h-9 rounded-xl border border-line bg-surface-2 px-2 text-ink">{Array.from({ length: maxWeek }, (_, i) => i + 1).map((w) => <option key={w} value={w}>{w}</option>)}</select></label>}
          <Button variant="primary" onClick={() => void run(async () => { const r = await P.apply(plan.id, { week }); setMsg(`Created ${r.rules} rule(s) and ${r.routines} routine(s); ${r.skipped} already existed.`) }, '')}>Create routines and rules</Button>
        </>}
      </div>
    </div>
  )
}
