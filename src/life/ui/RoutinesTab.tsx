import { askConfirm, askText } from '../../components/Dialogs'

import { fromRoutines } from '@/share/serialize'
import { ShareIcon } from '@/share/ui/ShareButton'
import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Clock, Flame, Pause, Pencil, Play, Plus, SkipForward, Sparkles, Sunrise, Sun, Moon, Trash2, Undo2 } from 'lucide-react'
import { Badge, Button, Card, Empty, Modal, Segmented, cx } from '@/components/ui'
import { usePagePublish } from '@/agent/page/context'
import { addDays, dateKey, fmtClockTime, monthGrid, parseKey } from '@/pa/logic'
import { useNow } from '@/pa/hooks'
import { dayProgress, dayRoutines, minutesOf, partOf, routineDayStreak, routineDueOn, type DayItem, type Part } from '../logic'
import { useLife } from '../store'
import type { Routine } from '../types'
import { Ring, describeSchedule, errorText } from './common'
import { RoutineForm } from './RoutineForm'

const PARTS: { id: Part; label: string; icon: typeof Sun }[] = [{ id: 'morning', label: 'Morning', icon: Sunrise }, { id: 'afternoon', label: 'Afternoon', icon: Sun }, { id: 'evening', label: 'Evening & night', icon: Moon }]
const timeText = (r: Routine) => `${fmtClockTime(r.start)}${r.end ? ` – ${fmtClockTime(r.end)}` : r.durationMin ? ` · ${r.durationMin} min` : ''}`

function Row({ item, date, canAct, onEdit }: { item: DayItem; date: string; canAct: boolean; onEdit: () => void }) {
  const { routine: r, state } = item; const [err, setErr] = useState(''); const L = useLife.getState()
  const run = (p: Promise<unknown>) => p.then(() => setErr('')).catch((e) => setErr(errorText(e)))
  return (
    <li className={cx('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line bg-[var(--glass)] p-3 sm:flex-nowrap', state === 'done' && 'opacity-80')}>
      <button disabled={!canAct} onClick={() => run(state === 'done' ? L.undoRoutine(r.id, date) : L.markRoutine(r.id, date, 'done'))} aria-label={state === 'done' ? `Undo ${r.name}` : `Mark ${r.name} complete`} aria-pressed={state === 'done'}
        className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-full border transition disabled:opacity-40', state === 'done' ? 'border-accent bg-accent text-white' : 'border-line hover:border-accent')}>{state === 'done' && <Check size={16} />}</button>
      <button onClick={onEdit} className="min-w-0 flex-1 basis-40 text-left" aria-label={`Edit ${r.name}`}>
        <div className={cx('truncate text-[15px] font-medium', state === 'done' && 'line-through decoration-muted/60')}>{r.name}</div>
        <div className="flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted"><span className="flex items-center gap-1"><Clock size={12} />{timeText(r)}</span><span>{r.category}</span>{r.target && <span>{r.target.count} {r.target.unit}</span>}{r.reminderOn && <span>Reminder set</span>}</div>
        {err && <div role="alert" className="text-xs text-bad">{err}</div>}
      </button>
      {state === 'skipped' && <Badge className="max-w-full truncate">Skipped{item.completion?.reason ? ` — ${item.completion.reason}` : ''}</Badge>}
      {state === 'missed' && <Badge tone="warn">Not done</Badge>}
      {canAct && state !== 'done' && (state === 'skipped'
        ? <Button size="sm" variant="ghost" icon={<Undo2 size={14} />} onClick={() => run(L.undoRoutine(r.id, date))}>Undo</Button>
        : <Button size="sm" variant="ghost" icon={<SkipForward size={14} />} aria-label={`Skip ${r.name}`} onClick={() => { void askText(`Skip “${r.name}” today?`, { body: 'Add a reason if you like.', yes: 'Skip', placeholder: 'Reason (optional)' }).then((reason) => { if (reason !== null) void run(L.markRoutine(r.id, date, 'skipped', { reason })) }) }}>Skip</Button>)}
    </li>
  )
}

function Today({ onEdit }: { onEdit: (r: Routine) => void }) {
  const routines = useLife((s) => s.routines), completions = useLife((s) => s.completions)
  const now = useNow(30000); const today = dateKey(now); const nowMin = now.getHours() * 60 + now.getMinutes()
  const items = useMemo(() => dayRoutines(routines, completions, today, nowMin), [routines, completions, today, nowMin])
  const pct = dayProgress(items); const done = items.filter((i) => i.state === 'done').length
  const next = items.find((i) => i.state === 'pending' && minutesOf(i.routine.start) >= nowMin) ?? items.find((i) => i.state === 'pending')
  const due = items.filter((i) => i.state === 'pending' && i.routine.reminderOn && minutesOf(i.routine.start) - i.routine.reminderLeadMin <= nowMin)
  const run = routineDayStreak(routines, completions, today)
  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center gap-5 p-5">
        <Ring pct={pct} size={84} />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] text-muted">{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <div className="text-xl font-semibold">{items.length ? `${done} of ${items.length} done` : 'Nothing planned today'}</div>
          <div className="mt-0.5 flex flex-wrap gap-x-4 text-[13px] text-muted"><span className="flex items-center gap-1"><Flame size={13} />{run}-day streak</span>{items.length > 0 && <span>{items.filter((i) => i.state === 'pending').length} remaining</span>}{next && <span>Next: {next.routine.name} at {fmtClockTime(next.routine.start)}</span>}</div>
        </div>
      </Card>
      {due.length > 0 && <div role="status" className="rounded-2xl border border-accent/30 bg-accent/10 p-3 text-sm"><b>Reminder</b> · {due.map((d) => `${d.routine.name} (${fmtClockTime(d.routine.start)})`).join(', ')}. <span className="text-muted">Shown here while Hobbay is open.</span></div>}
      {items.length === 0 ? <Empty icon={<Sparkles size={28} />} title="No routines for today">Add a routine such as a morning stretch or evening reading. You can also ask Bobo: “Create a morning routine.”</Empty>
        : PARTS.map((p) => { const list = items.filter((i) => partOf(i.routine.start) === p.id); return list.length ? (
          <section key={p.id} aria-label={p.label} className="space-y-2"><h3 className="flex items-center gap-2 px-1 text-[13px] font-semibold text-muted"><p.icon size={15} />{p.label}</h3>
            <ul className="space-y-2">{list.map((i) => <Row key={i.routine.id} item={i} date={today} canAct onEdit={() => onEdit(i.routine)} />)}</ul></section>) : null })}
    </div>
  )
}

function Week() {
  const routines = useLife((s) => s.routines), completions = useLife((s) => s.completions)
  const now = useNow(60000); const today = dateKey(now); const nowMin = now.getHours() * 60 + now.getMinutes()
  const [month, setMonth] = useState(() => ({ y: now.getFullYear(), m: now.getMonth() }))
  const day = (k: string) => { const its = dayRoutines(routines, completions, k, nowMin, k === today ? 'today' : k < today ? 'past' : 'future'); return { its, pct: k > today ? null : dayProgress(its), n: its.length } }
  const week = Array.from({ length: 7 }, (_, i) => { const k = addDays(today, i - 6); return { k, ...day(k) } })
  const prev = Array.from({ length: 7 }, (_, i) => day(addDays(today, i - 13)))
  const avg = (a: { pct: number | null; n: number }[]) => { const x = a.filter((d) => d.n && d.pct !== null); return x.length ? Math.round(x.reduce((s, d) => s + (d.pct ?? 0), 0) / x.length) : null }
  const missed = week.flatMap((d) => d.its.filter((i) => i.state === 'missed').map((i) => ({ d: d.k, i })))
  const grid = monthGrid(month.y, month.m)
  return (
    <div className="space-y-5">
      <Card className="space-y-3 p-5">
        <div className="flex items-baseline justify-between"><h3 className="font-medium">Last 7 days</h3><span className="text-[13px] text-muted">{avg(week) ?? '—'}% this week{avg(prev) !== null ? ` · ${avg(prev)}% the week before` : ''}</span></div>
        <div className="grid grid-cols-7 gap-1.5">{week.map((d) => <div key={d.k} className="text-center"><div className="mx-auto flex h-20 w-full max-w-10 items-end overflow-hidden rounded-xl bg-surface-2" title={`${d.k}: ${d.n ? `${d.pct}%` : 'nothing planned'}`}><div className="w-full bg-accent/70 transition-[height]" style={{ height: `${d.pct ?? 0}%` }} /></div><div className="mt-1 text-[11.5px] text-muted">{parseKey(d.k).toLocaleDateString([], { weekday: 'short' })}</div></div>)}</div>
      </Card>
      <Card className="space-y-3 p-5"><h3 className="font-medium">Not completed this week</h3>
        {missed.length ? <ul className="space-y-1 text-sm">{missed.map(({ d, i }) => <li key={d + i.routine.id} className="flex justify-between rounded-xl bg-surface-2 px-3 py-2"><span>{i.routine.name}</span><span className="text-muted">{parseKey(d).toLocaleDateString([], { weekday: 'short', day: 'numeric' })}</span></li>)}</ul> : <p className="text-sm text-muted">Nothing missed. {routines.length ? 'Nice and steady.' : 'Add a routine to start tracking.'}</p>}
        {missed.length > 0 && <p className="text-xs text-muted">Missing a day is normal. If one keeps slipping, a smaller version or a different time often helps. Ask Bobo to reschedule it.</p>}</Card>
      <Card className="space-y-3 p-5">
        <div className="flex items-center justify-between"><h3 className="font-medium">{new Date(month.y, month.m, 1).toLocaleDateString([], { month: 'long', year: 'numeric' })}</h3>
          <div className="flex gap-1"><Button size="sm" variant="ghost" aria-label="Previous month" onClick={() => setMonth(({ y, m }) => (m ? { y, m: m - 1 } : { y: y - 1, m: 11 }))}>‹</Button><Button size="sm" variant="ghost" aria-label="Next month" onClick={() => setMonth(({ y, m }) => (m < 11 ? { y, m: m + 1 } : { y: y + 1, m: 0 }))}>›</Button></div></div>
        <div className="grid grid-cols-7 gap-1 text-center text-[12px]">{grid.map((c) => { const d = day(c.key); const p = d.pct; return <div key={c.key} title={d.n ? `${c.key}: ${p ?? 'upcoming'}${p !== null ? '%' : ''}` : c.key} className={cx('grid aspect-square place-items-center rounded-lg', !c.inMonth && 'opacity-30', c.key === today && 'ring-1 ring-accent')} style={{ background: p !== null && d.n ? `color-mix(in srgb, var(--accent) ${Math.round(p * 0.6)}%, var(--surface-2))` : 'var(--surface-2)' }}>{Number(c.key.slice(8))}</div> })}</div>
        <p className="text-xs text-muted">Darker days had more of that day’s routines completed.</p>
      </Card>
    </div>
  )
}

function Manage({ onEdit }: { onEdit: (r: Routine) => void }) {
  const routines = useLife((s) => s.routines); const L = useLife.getState()
  if (!routines.length) return <Empty icon={<Sparkles size={28} />} title="No routines yet">Create your first routine to see it here.</Empty>
  return (
    <ul className="space-y-2">{routines.map((r, i) => (
      <li key={r.id} data-share-host className={cx('flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-line bg-[var(--glass)] p-3 sm:flex-nowrap', r.status === 'paused' && 'opacity-60')}>
        <div className="flex flex-col"><button aria-label={`Move ${r.name} up`} disabled={i === 0} onClick={() => void L.moveRoutine(r.id, -1)} className="text-muted hover:text-ink disabled:opacity-30"><ArrowUp size={14} /></button><button aria-label={`Move ${r.name} down`} disabled={i === routines.length - 1} onClick={() => void L.moveRoutine(r.id, 1)} className="text-muted hover:text-ink disabled:opacity-30"><ArrowDown size={14} /></button></div>
        <div className="min-w-0 flex-1 basis-40"><div className="truncate font-medium">{r.name}{r.status === 'paused' && <span className="ml-2 text-xs text-muted">Paused</span>}</div><div className="text-[12.5px] text-muted">{timeText(r)} · {describeSchedule(r.repeat, r.days)} · {r.category}</div></div>
        <Button size="sm" variant="ghost" aria-label={r.status === 'active' ? `Pause ${r.name}` : `Resume ${r.name}`} icon={r.status === 'active' ? <Pause size={14} /> : <Play size={14} />} onClick={() => void L.updateRoutine(r.id, { status: r.status === 'active' ? 'paused' : 'active' })} />
        <Button size="sm" variant="ghost" aria-label={`Edit ${r.name}`} icon={<Pencil size={14} />} onClick={() => onEdit(r)} />
        <ShareIcon build={() => fromRoutines([r])} label={`Share ${r.name}`} />
        <Button size="sm" variant="ghost" aria-label={`Delete ${r.name}`} icon={<Trash2 size={14} />} onClick={() => { const n = useLife.getState().completions.filter((c) => c.routineId === r.id).length; void askConfirm(`Delete “${r.name}”?`, { body: n ? `Its ${n} completion record${n === 1 ? '' : 's'} stay in your history.` : undefined, yes: 'Delete', danger: true }).then((ok) => { if (ok) void L.deleteRoutine(r.id) }) }} />
      </li>))}</ul>
  )
}

export function RoutinesTab() {
  const loaded = useLife((s) => s.loaded); const routines = useLife((s) => s.routines)
  const [view, setView] = useState<'today' | 'week' | 'manage'>('today'); const [editing, setEditing] = useState<Routine | 'new' | null>(null)
  useEffect(() => { if (!loaded) void useLife.getState().load() }, [loaded])
  const current = editing && editing !== 'new' ? routines.find((r) => r.id === editing.id) ?? null : null
  usePagePublish('routines', current ? { entity: { type: 'routine', id: current.id, name: current.name } } : null)
  const dueToday = routines.filter((r) => routineDueOn(r, dateKey(new Date()))).length
  return (
    <div className="space-y-5" data-testid="routines-tab">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Routine view" value={view} onChange={setView} options={[{ value: 'today', label: `Today${dueToday ? ` · ${dueToday}` : ''}` }, { value: 'week', label: 'Week & month' }, { value: 'manage', label: 'Manage' }]} />
        <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing('new')}>New routine</Button>
      </div>
      {view === 'today' ? <Today onEdit={setEditing} /> : view === 'week' ? <Week /> : <Manage onEdit={setEditing} />}
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'New routine' : 'Edit routine'} wide>{editing && <RoutineForm initial={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />}</Modal>
    </div>
  )
}
