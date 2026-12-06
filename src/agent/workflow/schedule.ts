import type { WorkflowTrigger } from '@/db/types'

/** Next time a time-based trigger fires strictly after `from` (local time zone). Undefined for manual/event triggers or a past one-off. */
export function nextRunAt(t: WorkflowTrigger, from: number): number | undefined {
  if (t.type === 'once') return t.at > from ? t.at : undefined
  if (t.type !== 'schedule') return undefined
  const [h, m] = t.time.split(':').map(Number)
  const base = new Date(from)
  for (let i = 0; i < 8; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, h, m, 0, 0)
    if (d.getTime() > from && (!t.days.length || t.days.includes(d.getDay()))) return d.getTime()
  }
  return undefined
}

export function describeTrigger(t: WorkflowTrigger): string {
  const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  switch (t.type) {
    case 'manual': return 'Run manually'
    case 'event': return `When ${t.event.replace('.', ' ')}`
    case 'once': return `Once on ${new Date(t.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`
    case 'schedule': return `${!t.days.length || t.days.length === 7 ? 'Every day' : t.days.map((d) => DAY[d]).join(', ')} at ${t.time}`
  }
}
