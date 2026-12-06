import { z } from 'zod'
import { usePA } from '@/pa/store'
import { defineAction, fail, ok } from './types'
import { fmtMin } from '../planner'

const hhmm = z.string().regex(/^\d{2}:\d{2}$/)
export const applyDayPlan = defineAction({
  name: 'applyDayPlan', group: 'personal', risk: 'normal', description: 'Save an approved day plan: add its time blocks to the calendar and its reminder.',
  schema: z.object({
    blocks: z.array(z.object({ title: z.string().min(1).max(200), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), start: hhmm, minutes: z.number().int().min(5).max(480) })).max(12),
    reminder: z.object({ title: z.string().min(1).max(300), at: z.number() }).optional(),
  }),
  async run(p) {
    const pa = usePA.getState(); let added = 0, skipped = 0
    for (const b of p.blocks) {
      if (pa.events.some((e) => e.title === b.title && e.date === b.date && e.start === b.start)) { skipped++; continue }
      const [h, m] = b.start.split(':').map(Number)
      await pa.addEvent({ title: b.title, date: b.date, start: b.start, end: fmtMin(Math.min(23 * 60 + 59, h * 60 + m + b.minutes)) }); added++
    }
    let reminder = false
    if (p.reminder && p.reminder.at > Date.now()) {
      const have = usePA.getState().reminders.some((r) => r.title === p.reminder!.title && r.at === p.reminder!.at)
      if (!have) { await usePA.getState().addReminder({ title: p.reminder.title, at: p.reminder.at }); reminder = true }
    }
    if (!added && !reminder && !skipped) return fail('There was nothing to save.')
    return ok(`Saved your plan: ${added} calendar block${added === 1 ? '' : 's'}${reminder ? ' and an evening reminder' : ''}${skipped ? ` (${skipped} already existed)` : ''}.`, { data: { blocks: p.blocks, reminder: p.reminder }, card: { kind: 'event', title: 'Day plan saved', lines: p.blocks.map((b) => `${b.start} ${b.title}`), link: '/calendar', tone: 'ok' } })
  },
  verify: (_p, r) => {
    const d = r.data as { blocks: { title: string; date: string; start: string }[] }; const evs = usePA.getState().events
    return d.blocks.every((b) => evs.some((e) => e.title === b.title && e.date === b.date && e.start === b.start))
  },
})
export const PLANNING_ACTIONS = [applyDayPlan]
