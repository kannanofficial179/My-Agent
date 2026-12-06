import type { WorkflowTrigger } from '@/db/types'
import { fromZoned, toZoned } from '../nlp/tz'

/** Next time a time-based trigger fires strictly after `from` (local time zone). Undefined for manual/event triggers or a past one-off. */
export function nextRunAt(t: WorkflowTrigger, from: number): number | undefined {
  if (t.type === 'once') return t.at > from ? t.at : undefined
  if (t.type !== 'schedule') return undefined
  const [h, m] = t.time.split(':').map(Number)
  const tz = t.tz; const base = tz ? toZoned(new Date(from), tz) : new Date(from)      // with a zone, "19:00" means 19:00 there
  for (let i = 0; i < 8; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, h, m, 0, 0)
    const real = (tz ? fromZoned(d, tz) : d).getTime()
    if (real > from && (!t.days.length || t.days.includes(d.getDay()))) return real
  }
  return undefined
}

export function describeTrigger(t: WorkflowTrigger): string {
  const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  switch (t.type) {
    case 'manual': return 'Run manually'
    case 'event': return `When ${t.event.replace('.', ' ')}`
    case 'once': return `Once on ${new Date(t.at).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })}`
    case 'schedule': return `${!t.days.length || t.days.length === 7 ? 'Every day' : t.days.map((d) => DAY[d]).join(', ')} at ${new Date(2000, 0, 1, Number(t.time.split(':')[0]), Number(t.time.split(':')[1])).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })}${t.tz ? ` (${t.tz})` : ''}`
  }
}
