import { usePA } from '@/pa/store'
import { dateKey } from '@/pa/logic'

export interface Block { title: string; date: string; start: string; minutes: number; kind: 'task' | 'practice' }
export interface DayPlan { date: string; label: string; blocks: Block[]; reminder?: { title: string; at: number }; pending: number; overdue: number; events: { title: string; start?: string }[]; notes: string[] }

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }
/** 12-hour clock text for people ("9:00 AM"); fmtMin stays HH:MM for storage. */
export const show12 = (m: number) => { const h = Math.floor(m / 60) % 24; return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
export const fmtMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/**
 * Builds a day plan from the user's REAL data: pending tasks (overdue and high priority first), the events already on the calendar
 * (kept as busy time), optional chess practice and an optional evening reminder. Nothing is saved until the user confirms.
 */
export function buildPlan(text: string, now: Date): DayPlan {
  const t = text.toLowerCase(); const pa = usePA.getState()
  const tomorrow = /\btomorrow\b/.test(t); const day = new Date(now); if (tomorrow) day.setDate(day.getDate() + 1)
  const date = dateKey(day); const label = tomorrow ? 'tomorrow' : 'today'
  const events = pa.events.filter((e) => e.date === date).sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''))
  const busy = events.filter((e) => e.start).map((e) => ({ s: toMin(e.start!), e: e.end ? toMin(e.end) : toMin(e.start!) + 60 }))
  const pendingAll = pa.tasks.filter((t2) => !t2.done)
  const overdue = pendingAll.filter((t2) => t2.due && t2.due < date).length
  const rank = (x: (typeof pendingAll)[number]) => (x.due && x.due <= date ? 0 : 2) + (x.priority === 'high' ? 0 : x.priority === 'normal' ? 1 : 2) * 0.5
  const tasks = [...pendingAll].sort((a, b) => rank(a) - rank(b) || (a.due ?? '9999').localeCompare(b.due ?? '9999')).slice(0, 4)
  const wantsPractice = /\b(chess|practi[sc]e)\b/.test(t)

  const todayStart = tomorrow ? 540 : Math.max(540, Math.ceil((now.getHours() * 60 + now.getMinutes() + 15) / 15) * 15)
  const items: { title: string; minutes: number; kind: Block['kind'] }[] = [
    ...tasks.map((x) => ({ title: x.title, minutes: 45, kind: 'task' as const })),
    ...(wantsPractice ? [{ title: 'Chess practice', minutes: 30, kind: 'practice' as const }] : []),
  ]
  const blocks: Block[] = []; let cur = todayStart; const END = 20 * 60; const notes: string[] = []
  for (const it of items) {
    let placed = false
    while (cur + it.minutes <= END) {
      const clash = busy.find((b) => cur < b.e && cur + it.minutes > b.s)
      if (clash) { cur = Math.ceil((clash.e + 10) / 15) * 15; continue }
      blocks.push({ title: it.title, date, start: fmtMin(cur), minutes: it.minutes, kind: it.kind }); cur += it.minutes + 10; placed = true; break
    }
    if (!placed) notes.push(`There was no free time left for “${it.title}” ${label}.`)
  }
  let reminder: DayPlan['reminder']
  if (/\bremind\b.*\b(evening|tonight|night)\b|\b(evening|tonight)\b.*\bremind/.test(t)) {
    const at = new Date(day); at.setHours(18, 30, 0, 0)
    if (at.getTime() > now.getTime()) reminder = { title: 'Evening check-in: review your plan and practise', at: at.getTime() }
    else notes.push('It’s already past 6:30 PM, so I skipped the evening reminder.')
  }
  return { date, label, blocks, reminder, pending: pendingAll.length, overdue, events: events.map((e) => ({ title: e.title, start: e.start })), notes }
}

export function describePlan(p: DayPlan): string {
  const lines: string[] = []
  lines.push(`Here’s what I see for ${p.label}: ${p.pending} pending task${p.pending === 1 ? '' : 's'}${p.overdue ? ` (${p.overdue} overdue)` : ''} and ${p.events.length} calendar event${p.events.length === 1 ? '' : 's'}${p.events.length ? ` (${p.events.map((e) => `${e.start ? `${e.start} ` : ''}${e.title}`).join(', ')})` : ''}.`)
  if (p.blocks.length) { lines.push('', 'Suggested schedule:'); for (const b of p.blocks) lines.push(`• ${show12(toMin(b.start))}–${show12(toMin(b.start) + b.minutes)}  ${b.title}`) }
  else lines.push('', 'You have nothing pending to schedule — enjoy the free time, or tell me what you’d like to do.')
  if (p.reminder) lines.push(`• 06:30 PM  Reminder: ${p.reminder.title}`)
  for (const n of p.notes) lines.push('', n)
  return lines.join('\n')
}
