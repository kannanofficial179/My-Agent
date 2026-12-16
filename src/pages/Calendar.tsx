import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { Badge, Button, Card, Modal, PageHeader, cx } from '@/components/ui'
import { EventForm } from '@/pa/forms'
import { usePA } from '@/pa/store'
import { useNow } from '@/pa/hooks'
import { dateKey, dayAgenda, dayMarkers, fmtClockTime, monthGrid, parseKey } from '@/pa/logic'
import type { CalEvent } from '@/db/types'

export default function Calendar() {
  const events = usePA((s) => s.events), tasks = usePA((s) => s.tasks), reminders = usePA((s) => s.reminders)
  const todayKey = dateKey(useNow(60000)); const base = parseKey(todayKey)
  const [cursor, setCursor] = useState({ y: base.getFullYear(), m: base.getMonth() }); const [sel, setSel] = useState(todayKey)
  const [edit, setEdit] = useState<CalEvent | 'new' | null>(null)
  const grid = useMemo(() => monthGrid(cursor.y, cursor.m), [cursor])
  const marks = useMemo(() => dayMarkers(events, tasks, reminders), [events, tasks, reminders])
  const agenda = dayAgenda(sel, events, tasks, reminders)
  const move = (d: number) => setCursor((c) => { const x = new Date(c.y, c.m + d, 1); return { y: x.getFullYear(), m: x.getMonth() } })
  return (
    <div>
      <PageHeader title="Calendar" actions={<Button variant="primary" onClick={() => setEdit('new')} icon={<Plus size={16} />}>New event</Button>} />
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card className="p-3 sm:p-6">
          <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">{new Date(cursor.y, cursor.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
            <div className="flex items-center gap-1"><Button size="sm" variant="ghost" onClick={() => { setCursor({ y: base.getFullYear(), m: base.getMonth() }); setSel(todayKey) }}>Today</Button><button className="grid h-9 w-9 place-items-center rounded-full hover:bg-surface-2" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft size={17} /></button><button className="grid h-9 w-9 place-items-center rounded-full hover:bg-surface-2" aria-label="Next month" onClick={() => move(1)}><ChevronRight size={17} /></button></div></div>
          <div className="grid grid-cols-7 text-center text-xs text-muted">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="py-2">{d}</div>)}</div>
          <div className="grid grid-cols-7 gap-0.5 sm:gap-1" role="grid" aria-label="Month">
            {grid.map((c) => { const mk = marks.get(c.key); const isSel = c.key === sel, isToday = c.key === todayKey; return (
              <button key={c.key} role="gridcell" aria-selected={isSel} aria-label={`${c.key}${isToday ? ', today' : ''}`} onClick={() => setSel(c.key)} className={cx('flex min-h-[52px] min-w-0 flex-col items-center rounded-xl border p-1 transition sm:min-h-[64px] sm:items-start sm:rounded-2xl sm:p-2 sm:text-left', isSel ? 'border-accent/50 bg-surface-2' : 'border-transparent hover:bg-surface-2/60', !c.inMonth && 'opacity-40')}>
                <span className={cx('grid h-6 w-6 place-items-center rounded-full text-[13px] tabular-nums', isToday && 'bg-ink text-bg')}>{parseKey(c.key).getDate()}</span>
                {mk && <span className="mt-1 flex gap-0.5">{mk.events > 0 && <i className="h-1.5 w-1.5 rounded-full bg-accent" />}{mk.tasks > 0 && <i className="h-1.5 w-1.5 rounded-full bg-good" />}{mk.reminders > 0 && <i className="h-1.5 w-1.5 rounded-full bg-warn" />}</span>}
              </button>) })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted"><span className="flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-accent" />events</span><span className="flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-good" />tasks</span><span className="flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-warn" />reminders</span></div>
        </Card>
        <Card className="p-4 sm:p-6" data-testid="day-agenda">
          <div className="mb-4 flex items-center justify-between gap-2"><h2 className="min-w-0 text-lg font-semibold">{parseKey(sel).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</h2><Button size="sm" onClick={() => setEdit('new')} icon={<Plus size={14} />}>Add</Button></div>
          {agenda.length === 0 ? <p className="text-sm text-muted">Nothing scheduled for this day.</p> : (
            <ul className="space-y-2">{agenda.map((i) => { const ev = i.kind === 'event' ? events.find((e) => e.id === i.id) : undefined; return (
              <li key={`${i.kind}${i.id}`} className="flex items-center gap-2 rounded-2xl bg-surface-2/70 px-3 py-3 sm:gap-3 sm:px-4"><span className="w-14 sm:w-16 shrink-0 text-xs tabular-nums text-muted">{i.time ? fmtClockTime(i.time) : 'all day'}</span><span className={cx('min-w-0 flex-1 truncate text-sm', i.done && 'text-muted line-through')}>{i.title}</span><Badge className="max-sm:hidden">{i.kind}</Badge>
                {ev && <><button className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-surface-3" aria-label={`Edit ${ev.title}`} onClick={() => setEdit(ev)}><Pencil size={14} /></button><button className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-surface-3 hover:text-bad" aria-label={`Delete ${ev.title}`} onClick={() => void usePA.getState().deleteEvent(ev.id)}><Trash2 size={14} /></button></>}</li>) })}</ul>
          )}
        </Card>
      </div>
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit === 'new' ? 'New event' : 'Edit event'}>{edit !== null && <EventForm date={sel} initial={edit === 'new' ? undefined : edit} onDone={() => setEdit(null)} />}</Modal>
    </div>
  )
}
