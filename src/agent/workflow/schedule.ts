import type { WorkflowTrigger } from '@/db/types'
import { EVENT_LABELS, type EventName } from '../bus'
import { fromZoned, toZoned } from '../nlp/tz'

/** Next time a time-based trigger fires strictly after `from` (local time zone). Undefined for manual/event triggers or a past one-off. */
export function nextRunAt(t: WorkflowTrigger, from: number): number | undefined {
  if (t.type === 'once') return t.at > from ? t.at : undefined
  if (t.type === 'monthly') {
    const [hh, mm] = t.time.split(':').map(Number)
    const here = t.tz ? toZoned(new Date(from), t.tz) : new Date(from)
    for (let i = 0; i < 3; i++) {
      // a day the month does not have (31 in April) falls on its last day
      const last = new Date(here.getFullYear(), here.getMonth() + i + 1, 0).getDate()
      const d = new Date(here.getFullYear(), here.getMonth() + i, Math.min(t.day, last), hh, mm, 0, 0)
      const real = (t.tz ? fromZoned(d, t.tz) : d).getTime()
      if (real > from) return real
    }
    return undefined
  }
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

export const clock12 = (hm: string) => new Date(2000, 0, 1, Number(hm.split(':')[0]), Number(hm.split(':')[1])).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })

export function describeTrigger(t: WorkflowTrigger): string {
  const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  switch (t.type) {
    case 'manual': return 'Run manually'
    case 'monthly': return `Monthly on day ${t.day} at ${clock12(t.time)}`
    case 'event': return `When ${EVENT_LABELS[t.event as EventName] ?? t.event.replace('.', ' ')}${t.filter?.priority ? ` (${String(t.filter.priority)} priority)` : ''}${t.filter?.result ? ` (${String(t.filter.result)})` : ''}${t.filter?.leadMinutes ? ` (${String(t.filter.leadMinutes)} min before)` : ''}`
    case 'once': return `Once on ${new Date(t.at).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })}`
    case 'schedule': return `${!t.days.length || t.days.length === 7 ? 'Every day' : t.days.map((d) => DAY[d]).join(', ')} at ${clock12(t.time)}${t.tz ? ` (${t.tz})` : ''}`
  }
}
