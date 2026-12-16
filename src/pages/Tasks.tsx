import { useEffect, useMemo, useState } from 'react'

import { fromTasks } from '@/share/serialize'
import { ShareIcon } from '@/share/ui/ShareButton'
import { useSearchParams } from 'react-router-dom'
import { Check, Flag, ListTodo, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { Badge, Button, Card, Empty, Modal, PageHeader, Segmented, cx } from '@/components/ui'
import { TaskForm } from '@/pa/forms'
import { askConfirm } from '@/components/Dialogs'
import { usePA } from '@/pa/store'
import { usePagePublish } from '@/agent/page/context'
import { useNow } from '@/pa/hooks'
import { addDays, dateKey, fmtClockTime, isOverdue, relativeDay } from '@/pa/logic'
import type { Task } from '@/db/types'

type Filter = 'today' | 'upcoming' | 'open' | 'done'
const PRIO = { high: 0, normal: 1, low: 2 }
const TAB_NAME: Record<Filter, string> = { today: 'Today & overdue', upcoming: 'Upcoming', open: 'All open', done: 'Completed' }
const inFilter = (t: { done?: boolean; due?: string }, filter: Filter, today: string) => filter === 'done' ? !!t.done : !t.done && (filter === 'open' || (filter === 'today' ? !!t.due && t.due <= today : !!t.due && t.due > today))

export default function Tasks() {
  const tasks = usePA((s) => s.tasks); const today = dateKey(useNow(60000))
  const [params] = useSearchParams()
  const [filter, setFilter] = useState<Filter>('open'); const [q, setQ] = useState('')
  const wanted = params.get('f')
  useEffect(() => { setFilter(wanted === 'done' || wanted === 'today' || wanted === 'upcoming' ? wanted : 'open') }, [wanted])
  const [editing, setEditing] = useState<Task | 'new' | null>(null)
  const [pickedId, setPickedId] = useState<string | null>(null)                // tap a task to make it "this task" for the assistant
  const picked = tasks.find((t) => t.id === (editing && editing !== 'new' ? editing.id : pickedId))
  usePagePublish('task', picked ? { selected: { type: 'task', id: picked.id, name: picked.title } } : null)

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    const matches = (t: Task) => !term || `${t.title} ${t.details ?? ''}`.toLowerCase().includes(term)
    const f = tasks.filter(matches).filter((t) => inFilter(t, filter, today))
    if (filter === 'done') return f.sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))   // what was just finished comes first
    return f.sort((a, b) => (a.due ?? '9999') .localeCompare(b.due ?? '9999') || PRIO[a.priority] - PRIO[b.priority] || (a.dueTime ?? '').localeCompare(b.dueTime ?? ''))
  }, [tasks, filter, q, today])
  // a search that finds nothing here may well have found something on another tab
  const elsewhere = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (!term || rows.length) return null
    const hits = tasks.filter((t) => `${t.title} ${t.details ?? ''}`.toLowerCase().includes(term))
    const open = hits.filter((t) => !t.done).length
    return open ? { to: 'open' as Filter, n: open } : hits.length ? { to: 'done' as Filter, n: hits.length } : { to: null, n: 0 }
  }, [tasks, q, rows])
  const remove = async (t: Task) => { if (await askConfirm(`Delete “${t.title}”?`, { body: 'This can’t be undone.', yes: 'Delete', danger: true })) await usePA.getState().deleteTask(t.id) }
  const counts = { today: tasks.filter((t) => !t.done && t.due && t.due <= today).length, upcoming: tasks.filter((t) => !t.done && t.due && t.due > today).length, open: tasks.filter((t) => !t.done).length, done: tasks.filter((t) => t.done).length }

  return (
    <div>
      <PageHeader title="Tasks" actions={<Button variant="primary" onClick={() => setEditing('new')} icon={<Plus size={16} />}>New task</Button>} />
      <Card className="mb-5 flex flex-wrap items-center gap-3 p-4">
        <div className="relative min-w-48 flex-1"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" className="h-10 w-full rounded-xl border border-line bg-surface-2 pl-9 pr-3 text-sm outline-none focus:border-accent" /></div>
        <div className="overflow-x-auto"><Segmented value={filter} onChange={setFilter} label="Task filter" options={[{ value: 'today', label: `Today & overdue ${counts.today}` }, { value: 'upcoming', label: `Upcoming ${counts.upcoming}` }, { value: 'open', label: `All open ${counts.open}` }, { value: 'done', label: `Completed ${counts.done}` }]} /></div>
      </Card>
      {elsewhere ? <Empty icon={<Search size={26} />} title={`Nothing for “${q.trim()}” ${elsewhere.to ? 'on this tab' : 'in your tasks'}`}>{elsewhere.to ? <Button className="mt-1" onClick={() => setFilter(elsewhere.to!)}>Show {elsewhere.n} in {TAB_NAME[elsewhere.to]}</Button> : 'Try a shorter word.'}</Empty> : rows.length === 0 ? <Empty icon={<ListTodo size={26} />} title={filter === 'done' ? 'Nothing completed yet' : 'No tasks here'}>{filter === 'done' ? 'Completed tasks will be listed here.' : 'Add a task with the button above, or from the Home screen.'}</Empty> : (
        <ul className="space-y-2" aria-label="Tasks">
          {rows.map((t) => (
            <li key={t.id} className="card flex items-center gap-3 p-4" data-testid="task-row" data-share-host>
              <button role="checkbox" aria-checked={t.done} aria-label={`${t.done ? 'Mark not done' : 'Complete'}: ${t.title}`} onClick={() => void usePA.getState().toggleTask(t.id)} className={cx('relative grid h-6 w-6 shrink-0 place-items-center rounded-full border transition after:absolute after:-inset-2.5', t.done ? 'border-good bg-good text-white' : 'border-muted/50 hover:border-accent')}>{t.done && <Check size={14} strokeWidth={3} />}</button>
              <div className="min-w-0 flex-1 cursor-pointer" onClick={() => setPickedId(pickedId === t.id ? null : t.id)} data-selected={pickedId === t.id || undefined}>
                <div className={cx('line-clamp-3 break-words text-[15px]', pickedId === t.id && 'font-semibold text-accent', t.done && 'text-muted line-through')}>{t.title}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                  {t.done ? t.doneAt && <span>Done {relativeDay(dateKey(new Date(t.doneAt)), today).replace(/^(Today|Yesterday)$/, (w) => w.toLowerCase())}</span> : t.due && <span className={cx(isOverdue(t, today) && 'text-bad')}>{relativeDay(t.due, today)}{t.dueTime ? `, ${fmtClockTime(t.dueTime)}` : ''}</span>}
                  {t.priority === 'high' && <Badge tone="bad">high</Badge>}{t.priority === 'low' && <Badge>low</Badge>}
                  {t.deadline && <span className="inline-flex items-center gap-1 text-accent"><Flag size={11} />deadline</span>}{t.details && <span className="line-clamp-2 min-w-0 basis-full break-words">{t.details}</span>}
                </div>
              </div>
              <button className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink" aria-label={`Edit ${t.title}`} onClick={() => setEditing(t)}><Pencil size={15} /></button>
              <ShareIcon build={() => fromTasks([t])} label={`Share ${t.title}`} />
              <button className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-bad" aria-label={`Delete ${t.title}`} onClick={() => void remove(t)}><Trash2 size={15} /></button>
            </li>
          ))}
        </ul>
      )}
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'New task' : 'Edit task'}>
        {editing !== null && <TaskForm initial={editing === 'new' ? undefined : editing} defaultDue={filter === 'upcoming' ? addDays(today, 1) : undefined} onDone={() => setEditing(null)} onSaved={editing === 'new' ? (t) => { setQ(''); if (!inFilter(t, filter, today)) setFilter('open') } : undefined} />}
      </Modal>
    </div>
  )
}
