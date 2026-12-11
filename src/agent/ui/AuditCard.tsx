/** The interactive checklist of one audit, inside the chat. It reads the live record, so progress shows as it happens. */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronDown, CircleAlert, Loader2, Undo2 } from 'lucide-react'
import { Badge, Button, cx, Progress } from '@/components/ui'
import { ALL_GOOD, approve, cancel, execute, latest, loadAudits, runnable, selectAll, skip, toggle, undoLast, useAudit } from '@/audit/engine'
import { AREA_STATE_NAME, PRIORITIES, PRIORITY_NAME, STATUS_NAME, type Audit, type Priority, type Task } from '@/audit/types'
import { useChat } from './chatStore'

const TONE: Record<Priority, 'bad' | 'warn' | 'accent' | 'muted' | 'good'> = { critical: 'bad', high: 'bad', medium: 'warn', low: 'muted', optional: 'muted' }
const WHO = { auto: 'Bobo can do this', approval: 'Needs your approval', user: 'Needs you', dev: 'Needs a development environment' }
const COMPLEXITY = { small: 'Small', medium: 'Medium', large: 'Large' }

function Row({ audit, t, live }: { audit: Audit; t: Task; live: boolean }) {
  const [more, setMore] = useState(false)
  const pickable = live && runnable(t) && ['detected', 'selected', 'failed', 'blocked', 'skipped'].includes(t.status)
  const after = [...(t.dependsOn ?? []), ...(t.after ?? [])].flatMap((id) => audit.tasks.find((x) => x.id === id)?.title ?? [])
  return (
    <li className="rounded-2xl border border-line bg-surface-1 p-2.5">
      <div className="flex items-start gap-2.5">
        {t.status === 'running' ? <Loader2 size={17} className="mt-0.5 shrink-0 animate-spin text-accent" aria-hidden />
          : t.status === 'completed' ? <Check size={17} className="mt-0.5 shrink-0 text-good" aria-hidden />
          : runnable(t) ? <input type="checkbox" className="mt-0.5 h-[17px] w-[17px] shrink-0 accent-[var(--accent)]" aria-label={`Select ${t.title}`} disabled={!pickable} checked={['selected', 'ready', 'waiting_approval'].includes(t.status)} onChange={(e) => void toggle(audit.id, t.id, e.target.checked)} />
          : <CircleAlert size={17} className="mt-0.5 shrink-0 text-muted" aria-hidden />}
        <button type="button" onClick={() => setMore(!more)} aria-expanded={more} className="min-w-0 flex-1 text-left">
          <span className="block text-[13px] font-medium leading-snug">{t.title}</span>
          <span className="mt-1 flex flex-wrap items-center gap-1">
            <Badge tone={TONE[t.priority]} className="!text-[10.5px]">{PRIORITY_NAME[t.priority]}</Badge>
            <span className="text-[11px] text-muted">{t.module} · {t.kind === 'bug' ? 'Bug' : 'Suggestion'}{t.status !== 'detected' ? ` · ${STATUS_NAME[t.status]}` : runnable(t) ? '' : ` · ${WHO[t.execution]}`}</span>
          </span>
        </button>
        <ChevronDown size={15} className={cx('mt-1 shrink-0 text-muted transition-transform', more && 'rotate-180')} aria-hidden />
      </div>
      {t.message && <p className={cx('mt-1.5 text-[12px]', t.status === 'failed' || t.status === 'blocked' ? 'text-bad' : 'text-muted')}>{t.message}</p>}
      {t.status === 'waiting_approval' && (
        <div className="mt-2 rounded-xl bg-surface-2 p-2.5" role="group" aria-label={`Approve ${t.title}`}>
          <p className="text-[12px] font-medium">This will change:</p>
          <ul className="mt-0.5 list-disc pl-4 text-[12px] text-muted">{t.changes.map((c) => <li key={c}>{c}</li>)}</ul>
          <div className="mt-2 flex gap-2"><Button size="sm" variant="primary" onClick={() => void approve(audit.id, t.id, true)}>Approve</Button><Button size="sm" onClick={() => void approve(audit.id, t.id, false)}>Don’t</Button></div>
        </div>
      )}
      {more && (
        <div className="mt-2 space-y-1 border-t border-line pt-2 text-[12px] text-muted">
          <p className="text-ink">{t.explanation}</p>
          <p>Expected: {t.improvement}</p>
          <p>Complexity: {COMPLEXITY[t.complexity]} · {WHO[t.execution]}{runnable(t) && t.reversible ? ' · Can be undone' : ''}</p>
          {after.length > 0 && <p>Runs after: {after.join(', ')}</p>}
          <ul className="list-disc pl-4">{t.changes.map((c) => <li key={c}>{c}</li>)}</ul>
          <div className="flex gap-3 pt-0.5">
            {t.link && <Link to={t.link} onClick={() => useChat.getState().setView('closed')} className="font-medium text-accent">Open screen</Link>}
            {live && t.status !== 'completed' && t.status !== 'skipped' && t.status !== 'running' && <button type="button" onClick={() => void skip(audit.id, t.id)} className="font-medium text-accent">Skip</button>}
          </div>
        </div>
      )}
    </li>
  )
}

export function AuditCard({ id }: { id: string }) {
  const { audits, loaded, running } = useAudit()
  const [areas, setAreas] = useState(false)
  const [undone, setUndone] = useState('')
  useEffect(() => { void loadAudits() }, [])
  const audit = audits.find((a) => a.id === id)
  if (!audit) return loaded ? <p className="text-[12px] text-muted">That audit is no longer saved.</p> : null
  const live = latest()?.id === id                              // an older checklist is history: only the newest can be run
  const busy = running === id
  const count = (...s: Task['status'][]) => audit.tasks.filter((t) => s.includes(t.status)).length
  const queued = count('completed', 'failed', 'blocked', 'running', 'ready')
  const done = count('completed'); const failed = count('failed'); const left = count('ready', 'running', 'waiting_approval')
  const current = audit.tasks.find((t) => t.status === 'running')
  const selectable = audit.tasks.filter((t) => runnable(t) && ['detected', 'selected', 'failed', 'blocked'].includes(t.status))
  const selected = count('selected')
  return (
    <section className="card w-full space-y-2 !rounded-2xl p-3" aria-label="App audit checklist">
      <header className="flex items-center gap-2 text-[13px] font-semibold"><span aria-hidden>🩺</span><span className="flex-1">App optimization</span><span className="text-[11px] font-normal text-muted">{new Date(audit.at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}</span></header>
      {!audit.tasks.length && <p className="flex items-start gap-2 rounded-xl bg-good/12 p-3 text-[13px]"><Check size={16} className="mt-0.5 shrink-0 text-good" aria-hidden />{ALL_GOOD}</p>}
      {(busy || done + failed > 0) && (
        <div role="status" aria-live="polite">
          <Progress value={queued ? ((done + failed + count('blocked')) / queued) * 100 : 0} />
          <p className="mt-1 text-[11.5px] text-muted">{current ? `Running: ${current.title}. ` : ''}{done} completed · {left} remaining · {failed} failed</p>
          {done + failed > 0 && <p className="text-[11.5px] text-muted">Re-checks: {done} passed, {failed} failed</p>}
        </div>
      )}
      {PRIORITIES.map((p) => {
        const list = audit.tasks.filter((t) => t.priority === p)
        return list.length ? <ul key={p} className="space-y-1.5" aria-label={PRIORITY_NAME[p]}>{list.map((t) => <Row key={t.id} audit={audit} t={t} live={live} />)}</ul> : null
      })}
      {live && (selectable.length > 0 || busy) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {selectable.length > 0 && <Button size="sm" onClick={() => void selectAll(id, selected < selectable.length)}>{selected && selected >= selectable.length ? 'Deselect all' : 'Select all'}</Button>}
          <Button size="sm" variant="primary" disabled={!selected} onClick={() => void execute(id)}>Execute selected{selected ? ` (${selected})` : ''}</Button>
          {(busy || count('waiting_approval') > 0) && <Button size="sm" variant="ghost" onClick={() => void cancel(id)}>Cancel</Button>}
        </div>
      )}
      {!live && <p className="text-[11.5px] text-muted">An older audit, kept for reference.</p>}
      {live && audit.changed.length > 0 && !busy && <button type="button" onClick={() => void undoLast().then((r) => setUndone(r.message))} className="flex items-center gap-1 text-[12px] font-medium text-accent"><Undo2 size={13} aria-hidden />Undo last safe change</button>}
      {undone && <p className="text-[12px] text-muted" role="status">{undone}</p>}
      <button type="button" onClick={() => setAreas(!areas)} aria-expanded={areas} className="flex items-center gap-1 text-[12px] text-muted">What was checked<ChevronDown size={13} className={cx('transition-transform', areas && 'rotate-180')} aria-hidden /></button>
      {areas && <ul className="space-y-1 text-[11.5px]">{audit.areas.map((a) => <li key={a.name}><span className="font-medium">{a.name}</span> — <span className={a.state === 'healthy' ? 'text-good' : a.state === 'issues' ? 'text-bad' : 'text-muted'}>{AREA_STATE_NAME[a.state]}</span><span className="block text-muted">{a.note}</span></li>)}</ul>}
    </section>
  )
}
