/** Repair history and automatic-repair permissions, folded inside the audit card. */
import { askConfirm } from '../../components/Dialogs'
import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { cx } from '@/components/ui'
import { clearDiagnostics, repairHistory, useAudit } from '@/audit/engine'
import type { Repair } from '@/audit/ledger'
import { setPolicy, useHealth } from '@/audit/monitor'
import { PRIORITIES, PRIORITY_NAME, STATUS_NAME, type Audit } from '@/audit/types'

const when = (at: number) => new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
const select = 'min-w-0 flex-1 rounded-lg border border-line bg-surface-1 px-1.5 py-1 text-[11.5px]'

function Fold({ title, children }: { title: string; children: () => React.ReactNode }) {
  const [on, setOn] = useState(false)
  return (
    <div>
      <button type="button" onClick={() => setOn(!on)} aria-expanded={on} className="flex items-center gap-1 text-[12px] text-muted">{title}<ChevronDown size={13} className={cx('transition-transform', on && 'rotate-180')} aria-hidden /></button>
      {on && <div className="mt-1.5">{children()}</div>}
    </div>
  )
}

function History() {
  const [all, setAll] = useState<Repair[] | null>(null)
  const [module, setModule] = useState(''); const [status, setStatus] = useState(''); const [severity, setSeverity] = useState(''); const [days, setDays] = useState('0')
  const running = useAudit((s) => s.running)
  useEffect(() => { void repairHistory().then(setAll) }, [running])
  if (!all) return null
  if (!all.length) return <p className="text-[11.5px] text-muted">No repair has been attempted yet.</p>
  const shown = all.filter((r) => (!module || r.module === module) && (!status || r.outcome === status) && (!severity || r.priority === severity) && (days === '0' || Date.now() - r.at < Number(days) * 86400_000))
  const unique = <K extends 'module' | 'outcome'>(k: K) => [...new Set(all.map((r) => r[k]))]
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1">
        <select aria-label="Module" className={select} value={module} onChange={(e) => setModule(e.target.value)}><option value="">All modules</option>{unique('module').map((m) => <option key={m}>{m}</option>)}</select>
        <select aria-label="Severity" className={select} value={severity} onChange={(e) => setSeverity(e.target.value)}><option value="">Any severity</option>{PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_NAME[p]}</option>)}</select>
        <select aria-label="Status" className={select} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any result</option>{unique('outcome').map((s) => <option key={s} value={s}>{STATUS_NAME[s]}</option>)}</select>
        <select aria-label="Date" className={select} value={days} onChange={(e) => setDays(e.target.value)}><option value="0">All time</option><option value="1">Last 24 hours</option><option value="7">Last 7 days</option></select>
      </div>
      <ul className="space-y-1 text-[11.5px]">
        {shown.slice(0, 15).map((r) => (
          <li key={r.id}><span className="font-medium">{r.title}</span> — <span className={r.outcome === 'completed' ? 'text-good' : 'text-bad'}>{STATUS_NAME[r.outcome]}</span>
            <span className="block text-muted">{when(r.at)} · {r.module} · {r.findingId}{r.trigger === 'automatic' ? ' · automatic' : ''}{r.undoneAt ? ' · undone' : ''}{r.recurredAt ? ` · came back ${when(r.recurredAt)}` : ''}</span>
            <span className="block text-muted">{r.result}</span></li>
        ))}
      </ul>
      {!shown.length && <p className="text-[11.5px] text-muted">Nothing matches.</p>}
      <button type="button" onClick={() => { void askConfirm('Clear the repair history and recorded errors?', { body: 'Your own data is not touched.', yes: 'Clear', danger: true }).then((ok) => { if (ok) void clearDiagnostics().then(() => setAll([])) }) }} className="text-[11.5px] font-medium text-bad">Clear diagnostic history</button>
    </div>
  )
}

function Automatic({ audit }: { audit: Audit }) {
  const policy = useHealth((s) => s.policy)
  const offered = audit.tasks.filter((t) => t.execution === 'auto' && t.risk === 'medium').map((t) => ({ id: t.id, title: t.title }))
  const ops = [...policy.ops, ...offered.filter((o) => !policy.ops.some((x) => x.id === o.id))]
  return (
    <div className="space-y-1.5 text-[12px]">
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 accent-[var(--accent)]" checked={policy.low} onChange={(e) => setPolicy({ ...policy, low: e.target.checked })} />Fix low-risk problems by itself</label>
      {ops.map((o) => <label key={o.id} className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 accent-[var(--accent)]" checked={policy.ops.some((x) => x.id === o.id)} onChange={(e) => setPolicy({ ...policy, ops: e.target.checked ? [...policy.ops, o] : policy.ops.filter((x) => x.id !== o.id) })} />Also allow (medium risk): {o.title}</label>)}
      <p className="text-[11.5px] text-muted">Checks run while the app is open. High and critical repairs always ask you.</p>
    </div>
  )
}

export function HealPanels({ audit, live }: { audit: Audit; live: boolean }) {
  return (
    <>
      <Fold title="Repair history">{() => <History />}</Fold>
      {live && <Fold title="Automatic repairs">{() => <Automatic audit={audit} />}</Fold>}
    </>
  )
}
