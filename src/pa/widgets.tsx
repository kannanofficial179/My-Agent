import { useLocked } from '@/privacy/store'
import { forwardRef, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlarmClock, BellRing, CalendarDays, Check, ChevronLeft, ChevronRight, Flag, ListTodo, Plus, StickyNote, Timer, Trash2, Swords, Pencil, SendHorizontal, Pin, Music2 } from 'lucide-react'
import { Badge, Button, Card, Modal, cx } from '@/components/ui'
import { usePA } from './store'
import { useNow } from './hooks'
import { AlarmForm, EventForm } from './forms'
import {
  addDays, alarmState, dateKey, dayAgenda, dayMarkers, fmtClockTime, fmtCountdown, fmtDays, importantDeadlines, initialFiredKey, monthGrid, nextAlarmAt, parseKey, productivitySummary, relativeDay, tasksToday, upcomingReminders,
} from './logic'
import { useApp } from '@/store/app'

export type Tone = 'note' | 'task' | 'remind' | 'cal' | 'focus' | 'games' | 'alarm'

/** Compact widget title with a tinted icon chip (each area has its own colour). */
export function WidgetHeader({ icon: Icon, title, tone, meta, action }: { icon: typeof ListTodo; title: string; tone: Tone; meta?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h3 className="flex min-w-0 items-center gap-2 text-[14px] font-semibold tracking-tight">
        <span className={cx('tint grid h-7 w-7 shrink-0 place-items-center rounded-lg', `t-${tone}`)}><Icon size={15} strokeWidth={1.9} /></span>
        <span className="truncate">{title}</span>{meta}
      </h3>
      {action}
    </div>
  )
}
const iconBtn = 'grid h-8 w-8 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-ink'
const linkCls = 'text-[12.5px] font-medium text-accent hover:underline'
const AddBtn = ({ label, onClick, tone }: { label: string; onClick: () => void; tone: Tone }) => <button className={cx('tint grid h-8 w-8 place-items-center rounded-full transition active:scale-95', `t-${tone}`)} aria-label={label} onClick={onClick}><Plus size={16} /></button>
const Slim = ({ children }: { children: ReactNode }) => <p className="rounded-xl bg-surface-2/60 px-3 py-2.5 text-[13px] text-muted">{children}</p>

// ---------- greeting + clock + quick actions ----------
const ACTIONS = [
  { id: 'note', label: 'Note', icon: StickyNote, tone: 'note' }, { id: 'task', label: 'Task', icon: ListTodo, tone: 'task' }, { id: 'reminder', label: 'Reminder', icon: BellRing, tone: 'remind' },
  { id: 'alarm', label: 'Alarm', icon: AlarmClock, tone: 'alarm' }, { id: 'event', label: 'Event', icon: CalendarDays, tone: 'cal' }, { id: 'focus', label: 'Focus', icon: Timer, tone: 'focus' }, { id: 'chess', label: 'Play chess', icon: Swords, tone: 'chess' },
] as const

export function Greeting({ onAction }: { onAction: (a: (typeof ACTIONS)[number]['id']) => void }) {
  const profile = useApp((s) => s.profile)!
  const hideCounts = useLocked(['tasks'])
  const now = useNow(1000)
  const tasks = usePA((s) => s.tasks), reminders = usePA((s) => s.reminders), alarms = usePA((s) => s.alarms)
  const today = dateKey(now); const t = tasksToday(tasks, today)
  const todo = t.open.length + t.overdue.length
  const dueRem = reminders.filter((r) => !r.done && r.at <= now.getTime()).length
  const nextAlarm = alarms.map((a) => nextAlarmAt(a, now)).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0]
  const h = now.getHours()
  const msg = [todo ? `${todo} task${todo === 1 ? '' : 's'} to do` : 'No tasks pending', dueRem ? `${dueRem} reminder${dueRem === 1 ? '' : 's'} due` : '', nextAlarm ? `alarm in ${fmtCountdown(nextAlarm.getTime() - now.getTime())}` : ''].filter(Boolean).join(' · ')
  return (
    <Card className="glass p-4 sm:p-5" data-testid="greeting">
      <h1 className="text-[21px] font-semibold leading-tight tracking-tight sm:text-[30px]">{h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}, {profile.name}</h1>
      <div className="mt-1 flex items-baseline justify-between gap-3">
        <p className="text-[13px] text-muted">{now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <div className="shrink-0 text-[24px] font-light leading-none tracking-tight tabular-nums sm:text-[34px]" aria-label="Current time">{now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })}</div>
      </div>
      {!hideCounts && <p className="mt-2 text-[13px] text-muted">{msg}</p>}
      <div className="hide-scrollbar -mx-1 mt-3 overflow-x-auto px-1 pb-0.5">
        <div className="flex w-max gap-1.5 sm:w-auto sm:flex-wrap" role="group" aria-label="Quick actions">
          {ACTIONS.map((a) => (
            <button key={a.id} onClick={() => onAction(a.id)} className={cx('tint flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition active:scale-95', `t-${a.tone}`, a.id === 'focus' && 'tint-solid')}>
              <a.icon size={15} strokeWidth={1.9} />{a.label}
            </button>
          ))}
          <Link to="/music" className="tint t-games flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition active:scale-95"><Music2 size={15} strokeWidth={1.9} />Music</Link>
        </div>
      </div>
    </Card>
  )
}

// ---------- quick notes ----------
export const QuickNotes = forwardRef<HTMLTextAreaElement>(function QuickNotes(_p, ref) {
  const notes = usePA((s) => s.notes); const [text, setText] = useState(''); const [focused, setFocused] = useState(false)
  const recent = useMemo(() => [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt).slice(0, 4), [notes])
  const save = async (e?: FormEvent) => {
    e?.preventDefault(); const v = text.trim(); if (!v) return
    const [first, ...rest] = v.split('\n'); await usePA.getState().addNote(rest.length ? { title: first.slice(0, 60), body: rest.join('\n').trim() } : { title: v.slice(0, 40), body: v.length > 40 ? v : '' }); setText(''); setFocused(false)
  }
  return (
    <Card className="p-4" data-testid="quick-notes">
      <WidgetHeader icon={StickyNote} tone="note" title="Quick notes" action={<Link to="/notes" className={linkCls}>View all</Link>} />
      <form onSubmit={save} className="flex items-end gap-2">
        <textarea ref={ref} value={text} onChange={(e) => setText(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => !text && setFocused(false)} onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void save() }}
          rows={focused || text.includes('\n') ? 3 : 1} placeholder="Jot something down…" aria-label="Quick note" className="min-h-10 flex-1 resize-none rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-sm outline-none transition focus:border-[var(--c-note)]" />
        <button type="submit" aria-label="Save note" disabled={!text.trim()} className="tint t-note grid h-10 w-10 shrink-0 place-items-center rounded-full transition active:scale-95 disabled:opacity-40"><SendHorizontal size={16} /></button>
      </form>
      {recent.length > 0 && (
        <div className="hide-scrollbar -mx-1 mt-3 overflow-x-auto px-1">
          <ul className="flex w-max gap-2 sm:w-auto sm:flex-wrap">{recent.map((n) => (
            <li key={n.id} className="w-[150px] sm:w-[calc(50%-4px)]"><Link to={`/notes?id=${n.id}`} className="block h-full rounded-xl bg-surface-2/70 px-3 py-2 transition hover:bg-surface-2">
              <div className="flex items-center gap-1 text-[13px] font-medium">{n.pinned && <Pin size={11} className="shrink-0 text-[var(--c-note)]" />}<span className="truncate">{n.title || 'Untitled'}</span></div>
              <div className="mt-0.5 line-clamp-1 text-[11.5px] text-muted">{n.body || 'No additional text'}</div>
            </Link></li>))}</ul>
        </div>
      )}
    </Card>
  )
})

// ---------- today's tasks (max 3 visible) ----------
export function TodayTasks({ onAdd }: { onAdd: () => void }) {
  const tasks = usePA((s) => s.tasks); const [text, setText] = useState('')
  const today = dateKey(useNow(30000)); const t = tasksToday(tasks, today)
  const add = async (e: FormEvent) => { e.preventDefault(); if (!text.trim()) return; await usePA.getState().addTask({ title: text, due: today }); setText('') }
  const pending = t.open.length + t.overdue.length
  const all = [...t.overdue.map((x) => ({ x, overdue: true, done: false })), ...t.open.map((x) => ({ x, overdue: false, done: false })), ...t.done.map((x) => ({ x, overdue: false, done: true }))]
  const shown = all.slice(0, 3)
  const totalOpen = tasks.filter((x) => !x.done).length
  return (
    <Card className="p-4" data-testid="today-tasks">
      <WidgetHeader icon={ListTodo} tone="task" title="Today’s tasks" meta={pending > 0 ? <Badge className="tint t-task">{pending} pending</Badge> : undefined}
        action={<AddBtn tone="task" label="New task with details" onClick={onAdd} />} />
      <form onSubmit={add} className="mb-2"><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a task for today" aria-label="Add a task for today" className="h-10 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm outline-none transition focus:border-[var(--c-task)]" /></form>
      {all.length === 0 ? <p className="px-1 py-1 text-[13px] text-muted">All clear — nothing due today.</p> : (
        <ul className="space-y-0.5">
          {shown.map(({ x, overdue, done }) => (
            <li key={x.id} className="flex items-center gap-3 rounded-xl px-1 py-1.5">
              <button role="checkbox" aria-checked={done} aria-label={`${done ? 'Mark not done' : 'Complete'}: ${x.title}`} onClick={() => void usePA.getState().toggleTask(x.id)} className={cx('grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border-[1.5px] transition', done ? 'border-[var(--c-task)] bg-[var(--c-task)] text-white' : 'border-[var(--c-task)]/60 hover:bg-[var(--c-task)]/10')}>{done && <Check size={13} strokeWidth={3} />}</button>
              <span className={cx('min-w-0 flex-1 truncate text-[14px]', done && 'text-muted line-through')}>{x.title}</span>
              {overdue && <Badge tone="bad">overdue</Badge>}{x.dueTime && !done && <span className="text-xs text-muted">{fmtClockTime(x.dueTime)}</span>}
              {x.priority === 'high' && !done && <span className="h-1.5 w-1.5 rounded-full bg-bad" title="High priority" />}
            </li>
          ))}
        </ul>
      )}
      {(all.length > 3 || totalOpen > 0) && <div className="mt-1.5 flex justify-end"><Link to="/tasks" className={linkCls}>{all.length > 3 ? `View all (${totalOpen})` : 'View all tasks'}</Link></div>}
    </Card>
  )
}

// ---------- reminders ----------
export function UpcomingReminders({ onAdd }: { onAdd: () => void }) {
  const reminders = usePA((s) => s.reminders); const now = useNow(30000)
  const list = upcomingReminders(reminders, 3)
  return (
    <Card className="p-4" data-testid="reminders">
      <WidgetHeader icon={BellRing} tone="remind" title="Reminders" action={<AddBtn tone="remind" label="New reminder" onClick={onAdd} />} />
      {list.length === 0 ? <Slim>No reminders. Tap + to add one.</Slim> : (
        <ul className="space-y-0.5">
          {list.map((r) => { const d = new Date(r.at); const overdue = r.at <= now.getTime(); return (
            <li key={r.id} className="flex items-center gap-1 rounded-xl px-1 py-1.5">
              <div className="min-w-0 flex-1"><div className="truncate text-[14px]">{r.title}</div><div className={cx('text-xs', overdue ? 'text-bad' : 'text-muted')}>{overdue ? 'Due now · ' : ''}{relativeDay(dateKey(d), dateKey(now))}, {d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })}{r.repeat !== 'none' ? ` · ${r.repeat}` : ''}</div></div>
              <button className={iconBtn} aria-label={`Complete reminder: ${r.title}`} onClick={() => void usePA.getState().completeReminder(r.id)}><Check size={15} /></button>
              <button className={iconBtn} aria-label={`Delete reminder: ${r.title}`} onClick={() => void usePA.getState().deleteReminder(r.id)}><Trash2 size={14} /></button>
            </li>) })}
        </ul>
      )}
    </Card>
  )
}

// ---------- alarms ----------
export function AlarmsWidget({ onAdd }: { onAdd: () => void }) {
  const alarms = usePA((s) => s.alarms); const now = useNow(1000)
  const [edit, setEdit] = useState<string | null>(null)
  const sorted = [...alarms].sort((a, b) => a.time.localeCompare(b.time))
  const next = alarms.map((a) => ({ a, at: nextAlarmAt(a, now) })).filter((x): x is { a: typeof alarms[number]; at: Date } => !!x.at).sort((x, y) => x.at.getTime() - y.at.getTime())[0]
  return (
    <Card className="p-4" data-testid="alarms">
      <WidgetHeader icon={AlarmClock} tone="alarm" title="Alarms" action={<AddBtn tone="alarm" label="New alarm" onClick={onAdd} />} />
      {next && <div className="tint t-alarm mb-2 flex items-baseline justify-between gap-2 rounded-xl px-3 py-2"><div className="shrink-0 whitespace-nowrap text-[22px] font-semibold tabular-nums">{fmtClockTime(next.a.time)}</div><div className="min-w-0 truncate text-xs">rings in {fmtCountdown(next.at.getTime() - now.getTime())}{next.a.label ? ` · ${next.a.label}` : ''}</div></div>}
      {sorted.length === 0 ? <Slim>No alarms. Tap + to set one.</Slim> : (
        <ul className="space-y-0.5">
          {sorted.slice(0, 3).map((a) => { const missed = alarmState(a, now) === 'missed'; return (
            <li key={a.id} className="flex items-center gap-2 rounded-xl px-1 py-1.5">
              <div className="min-w-0 flex-1"><div className={cx('whitespace-nowrap text-[16px] font-medium tabular-nums', !a.enabled && 'text-muted')}>{fmtClockTime(a.time)}</div><div className="truncate text-xs text-muted">{a.label ? `${a.label} · ` : ''}{fmtDays(a.days)}{missed && <span className="ml-1 text-warn">· missed</span>}</div></div>
              {missed && <Button size="sm" onClick={() => void usePA.getState().stopAlarm(a.id)}>Dismiss</Button>}
              <button className={iconBtn} aria-label={`Edit alarm ${a.time}`} onClick={() => setEdit(a.id)}><Pencil size={14} /></button>
              <button className={iconBtn} aria-label={`Delete alarm ${a.time}`} onClick={() => void usePA.getState().deleteAlarm(a.id)}><Trash2 size={14} /></button>
              <label className="relative inline-flex cursor-pointer items-center"><input type="checkbox" role="switch" aria-label={`Alarm ${a.time} ${a.enabled ? 'on' : 'off'}`} checked={a.enabled} onChange={(e) => void usePA.getState().updateAlarm(a.id, { enabled: e.target.checked, lastFiredKey: initialFiredKey(a.time, new Date()), snoozeUntil: undefined })} className="peer sr-only" /><span className="h-6 w-11 rounded-full bg-surface-3 transition peer-checked:bg-[var(--c-alarm)] after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-sm after:transition peer-checked:after:translate-x-5" aria-hidden /></label>
            </li>) })}
          {sorted.length > 3 && <li className="px-1 pt-1 text-xs text-muted">+{sorted.length - 3} more</li>}
        </ul>
      )}
      <Modal open={edit !== null} onClose={() => setEdit(null)} title="Edit alarm">{edit && <AlarmForm initial={alarms.find((a) => a.id === edit)} onDone={() => setEdit(null)} />}</Modal>
    </Card>
  )
}

// ---------- calendar overview: week strip by default, month on demand ----------
const mondayOf = (key: string) => { const d = parseKey(key); return addDays(key, -((d.getDay() + 6) % 7)) }
export function CalendarOverview() {
  const events = usePA((s) => s.events), tasks = usePA((s) => s.tasks), reminders = usePA((s) => s.reminders)
  const todayKey = dateKey(useNow(60000)); const base = parseKey(todayKey)
  const [sel, setSel] = useState(todayKey); const [month, setMonth] = useState(false); const [adding, setAdding] = useState(false)
  const [cursor, setCursor] = useState({ y: base.getFullYear(), m: base.getMonth() })
  const marks = useMemo(() => dayMarkers(events, tasks, reminders), [events, tasks, reminders])
  const agenda = dayAgenda(sel, events, tasks, reminders)
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(mondayOf(sel), i)), [sel])
  const grid = useMemo(() => monthGrid(cursor.y, cursor.m), [cursor])
  const moveMonth = (d: number) => setCursor((c) => { const x = new Date(c.y, c.m + d, 1); return { y: x.getFullYear(), m: x.getMonth() } })
  const Day = ({ k, dim }: { k: string; dim?: boolean }) => {
    const mk = marks.get(k); const isToday = k === todayKey, isSel = k === sel
    return (
      <button role="gridcell" onClick={() => setSel(k)} aria-label={`${k}${isToday ? ', today' : ''}${mk ? `, ${mk.events + mk.tasks + mk.reminders} items` : ''}`} aria-selected={isSel}
        className={cx('relative mx-auto grid h-9 w-9 place-items-center rounded-full text-[13px] tabular-nums transition', dim && 'text-muted/40', isSel ? 'tint-solid t-cal' : isToday ? 'tint t-cal font-semibold' : 'hover:bg-surface-2')}>
        {parseKey(k).getDate()}{mk && <span className={cx('absolute bottom-0.5 h-1 w-1 rounded-full', isSel ? 'bg-white' : 'bg-[var(--c-cal)]')} />}
      </button>
    )
  }
  return (
    <Card className="p-4" data-testid="calendar">
      <WidgetHeader icon={CalendarDays} tone="cal" title={month ? new Date(cursor.y, cursor.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : parseKey(sel).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        action={<div className="flex items-center"><button className={iconBtn} aria-label={month ? 'Previous month' : 'Previous week'} onClick={() => (month ? moveMonth(-1) : setSel(addDays(sel, -7)))}><ChevronLeft size={16} /></button><button className={iconBtn} aria-label={month ? 'Next month' : 'Next week'} onClick={() => (month ? moveMonth(1) : setSel(addDays(sel, 7)))}><ChevronRight size={16} /></button></div>} />
      <div className="grid grid-cols-7 text-center text-[10.5px] text-muted">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <div key={i} className="pb-0.5">{d}</div>)}</div>
      <div className="grid grid-cols-7 gap-y-0.5" role="grid" aria-label={month ? 'Month' : 'Week'}>
        {month ? grid.map((c) => <Day key={c.key} k={c.key} dim={!c.inMonth} />) : week.map((k) => <Day key={k} k={k} />)}
      </div>
      <div className="mt-2 flex items-center justify-between"><button className={linkCls} onClick={() => { setMonth((m) => !m); setCursor({ y: parseKey(sel).getFullYear(), m: parseKey(sel).getMonth() }) }}>{month ? 'Show week' : 'Show month'}</button><Link to="/calendar" className={linkCls}>Open calendar</Link></div>
      <div className="mt-2 border-t border-line pt-2.5">
        <div className="mb-1.5 flex items-center justify-between"><div className="text-[13px] font-medium">{relativeDay(sel, todayKey) === 'Today' ? 'Today' : parseKey(sel).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}</div><button className={iconBtn} aria-label="Add event on this day" onClick={() => setAdding(true)}><Plus size={15} /></button></div>
        {agenda.length === 0 ? <p className="text-xs text-muted">Nothing scheduled.</p> : <ul className="space-y-1">{agenda.slice(0, 3).map((i) => <li key={`${i.kind}${i.id}`} className="flex items-center gap-2 text-[13px]"><span className="w-14 shrink-0 text-xs tabular-nums text-muted">{i.time ? fmtClockTime(i.time) : 'all day'}</span><span className={cx('truncate', i.done && 'text-muted line-through')}>{i.title}</span><Badge className="ml-auto">{i.kind}</Badge></li>)}{agenda.length > 3 && <li className="text-xs text-muted">+{agenda.length - 3} more</li>}</ul>}
      </div>
      <Modal open={adding} onClose={() => setAdding(false)} title="New event"><EventForm date={sel} onDone={() => setAdding(false)} /></Modal>
    </Card>
  )
}

// ---------- important deadlines ----------
export function DeadlinesWidget() {
  const tasks = usePA((s) => s.tasks); const today = dateKey(useNow(60000))
  const list = importantDeadlines(tasks, today).slice(0, 3)
  return (
    <Card className="p-4" data-testid="deadlines">
      <WidgetHeader icon={Flag} tone="remind" title="Important deadlines" action={<Link to="/tasks" className={linkCls}>Manage</Link>} />
      {list.length === 0 ? <Slim>No deadlines in the next two weeks.</Slim> : (
        <ul className="space-y-1">{list.map((t) => { const rel = relativeDay(t.due!, today); const over = t.due! < today, soon = !over && t.due! <= addDays(today, 2); return (
          <li key={t.id} className="flex items-center gap-3 rounded-xl bg-surface-2/60 px-3 py-2"><span className={cx('h-2 w-2 shrink-0 rounded-full', over ? 'bg-bad' : soon ? 'bg-warn' : 'bg-good')} /><span className="min-w-0 flex-1 truncate text-[14px]">{t.title}</span><span className={cx('shrink-0 text-xs', over ? 'text-bad' : soon ? 'text-warn' : 'text-muted')}>{rel}</span></li>) })}</ul>
      )}
    </Card>
  )
}

// ---------- productivity overview (compact 4-up) ----------
export function ProductivityTiles() {
  const tasks = usePA((s) => s.tasks), focus = usePA((s) => s.focus), notes = usePA((s) => s.notes)
  const p = productivitySummary(tasks, focus, notes, dateKey(useNow(60000)))
  const tiles = [
    { l: 'Done today', v: p.completedToday, s: `${p.completedWeek} this week`, tone: 'task' }, { l: 'Open tasks', v: p.open, s: p.overdue ? `${p.overdue} overdue` : 'none overdue', tone: 'note' },
    { l: 'Focus today', v: `${p.focusToday}m`, s: `${p.focusWeek}m this week`, tone: 'focus' }, { l: 'Completion', v: p.completionRate === null ? '—' : `${p.completionRate}%`, s: `${p.notes} note${p.notes === 1 ? '' : 's'}`, tone: 'cal' },
  ]
  return (
    <Card className="grid grid-cols-4 gap-1 p-3" data-testid="productivity">
      {tiles.map((t) => <div key={t.l} className={cx(`t-${t.tone}`, 'rounded-2xl px-1.5 py-1.5 text-center')}><div className="text-[10.5px] text-muted">{t.l}</div><div className="mt-0.5 text-[20px] font-semibold leading-none tracking-tight tabular-nums" style={{ color: 'color-mix(in srgb, var(--c) 80%, var(--ink))' }}>{t.v}</div><div className="mt-1 text-[10px] leading-tight text-muted">{t.s}</div></div>)}
    </Card>
  )
}
