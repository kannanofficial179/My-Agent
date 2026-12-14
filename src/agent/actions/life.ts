/** Bobo's capabilities for personal rules and daily routines. Every one reads and writes the same stored records the screens use. */
import { z } from 'zod'
import { addDays, dateKey, fmtClockTime } from '@/pa/logic'
import { adherence, bestStreak, dayProgress, dayRoutines, mostMissed, streak } from '@/life/logic'
import { useLife } from '@/life/store'
import type { PersonalRule, Routine } from '@/life/types'
import { pageContext } from '../page/context'
import { patchContext } from '../context'
import { outbox } from '../outbox'
import { defineAction, fail, ok, type ActionResult } from './types'
import { matchScore, once } from './util'

const L = () => useLife.getState()
const ensure = async () => { if (!L().loaded) await L().load() }
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time like 18:00.')
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const freq = z.enum(['daily', 'weekdays', 'weekly', 'custom'])
const prio = z.enum(['low', 'normal', 'high'])
const days = z.array(z.number().int().min(0).max(6)).max(7)
const msg = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.')

/** One record for an id, a name, or (failing both) the one open on screen. More than one match is never guessed. */
function pick<T extends { id: string }>(list: T[], name: (t: T) => string, p: { id?: string; query?: string }, page: 'rule' | 'routine', what: string): { row: T } | { error: ActionResult } {
  if (p.id) { const row = list.find((x) => x.id === p.id); return row ? { row } : { error: fail(`I couldn’t find that ${what}.`) } }
  if (p.query?.trim()) {
    const scored = list.map((row) => ({ row, s: matchScore(name(row), p.query!) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)
    const top = scored.filter((x) => x.s === scored[0]?.s)
    if (!top.length) return { error: fail(`I couldn’t find a ${what} called “${p.query}”.`) }
    if (top.length > 1) return { error: fail(`Which ${what} do you mean: ${top.slice(0, 5).map((x) => `“${name(x.row)}”`).join(', ')}?`, { data: { ambiguous: top.map((x) => x.row.id) } }) }
    return { row: top[0].row }
  }
  const on = pageContext().entity
  if (on?.type === page) { const row = list.find((x) => x.id === on.id); if (row) return { row } }
  return { error: fail(`Which ${what}? Tell me its name, or open it first.`) }
}
const findRule = (p: { id?: string; query?: string }) => pick(L().rules, (r) => r.title, p, 'rule', 'rule')
const findRoutine = (p: { id?: string; query?: string }) => pick(L().routines, (r) => r.name, p, 'routine', 'routine')
const ruleLine = (r: PersonalRule, today: string) => { const run = streak(r, L().ruleEntries, today); return `${r.title}${r.status !== 'active' ? ` (${r.status})` : ''}${run ? ` · ${run}-day streak` : ''}` }

// ---------------------------------------------------------------- rules
const ruleFields = { title: z.string().min(1).max(160), description: z.string().max(1000).optional(), category: z.string().max(40).optional(), frequency: freq.optional(), days: days.optional(), startDate: ymd.optional(), endDate: ymd.optional(), reminderTime: hhmm.optional(), priority: prio.optional(), targetCount: z.number().int().positive().max(100000).optional(), targetUnit: z.string().max(40).optional() }
export const createRule = defineAction({
  name: 'createRule', group: 'life', risk: 'normal', description: 'Create a personal rule or commitment (for example “no smoking”). It is saved on this device.',
  schema: z.object({ ...ruleFields, idempotencyKey: z.string().optional() }),
  async run(p) {
    await ensure()
    const same = L().rules.find((r) => r.status !== 'archived' && r.title.trim().toLowerCase() === p.title.trim().toLowerCase())
    if (same) return ok(`You already have a rule “${same.title}”.`, { duplicate: true, data: { id: same.id }, card: { kind: 'rule', title: same.title, link: '/progress?tab=rules' } })
    try {
      const { id, created } = await once(p.idempotencyKey, (i) => L().rules.some((r) => r.id === i), () => L().addRule({ title: p.title, description: p.description, category: p.category, frequency: p.frequency, days: p.days, startDate: p.startDate, endDate: p.endDate, reminderTime: p.reminderTime, reminderOn: !!p.reminderTime, priority: p.priority, target: p.targetCount ? { count: p.targetCount, unit: p.targetUnit ?? '' } : undefined }))
      const r = L().rules.find((x) => x.id === id)
      if (!r) return fail('The rule could not be saved.')
      return ok(created ? `Saved your rule “${r.title}”${r.reminderTime ? `, with a reminder at ${fmtClockTime(r.reminderTime)} (shown while Hobbay is open)` : ''}.` : `That rule already exists: “${r.title}”.`, { data: { id }, duplicate: !created, card: { kind: 'rule', title: r.title, lines: [r.category], link: '/progress?tab=rules', tone: 'ok' } })
    } catch (e) { return fail(msg(e)) }
  },
  verify: async (_p, r) => !!(await (await import('@/db/db')).getDb().then((d) => d.get('personalRules', (r.data as { id: string }).id))),
})
export const updateRule = defineAction({
  name: 'updateRule', group: 'life', risk: 'normal', description: 'Edit a rule: title, description, category, frequency, reminder, priority or target.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), ...Object.fromEntries(Object.entries(ruleFields).map(([k, v]) => [k, (v as z.ZodType).optional()])) } as Record<string, z.ZodType>),
  async run(p) {
    await ensure(); const t = findRule(p as { id?: string; query?: string }); if ('error' in t) return t.error
    const q = p as Record<string, unknown>; const patch: Partial<PersonalRule> = {}
    for (const k of ['title', 'description', 'category', 'frequency', 'days', 'startDate', 'endDate', 'priority'] as const) if (q[k] !== undefined) (patch as Record<string, unknown>)[k] = q[k]
    if (q.reminderTime !== undefined) { patch.reminderTime = q.reminderTime as string; patch.reminderOn = true }
    if (q.targetCount) patch.target = { count: q.targetCount as number, unit: (q.targetUnit as string) ?? t.row.target?.unit ?? '' }
    if (!Object.keys(patch).length) return fail('Tell me what to change.')
    try { const r = await L().updateRule(t.row.id, patch); return ok(`Updated “${r.title}”.`, { data: { id: r.id, patch }, card: { kind: 'rule', title: r.title, link: '/progress?tab=rules' } }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => { const d = r.data as { id: string; patch: Partial<PersonalRule> }; const row = L().rules.find((x) => x.id === d.id); return !!row && Object.entries(d.patch).every(([k, v]) => JSON.stringify((row as unknown as Record<string, unknown>)[k]) === JSON.stringify(v)) },
})
export const deleteRule = defineAction({
  name: 'deleteRule', group: 'life', risk: 'high', description: 'Delete a rule (asks first). Its history of followed and missed days is kept.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional() }),
  confirmText: (p) => { const t = findRule(p); return 'row' in t ? `Delete the rule “${t.row.title}”? Its history stays in your records.` : 'Delete this rule?' },
  async run(p) { await ensure(); const t = findRule(p); if ('error' in t) return t.error; try { await L().deleteRule(t.row.id); return ok(`Deleted “${t.row.title}”. Its history is kept.`, { data: { id: t.row.id } }) } catch (e) { return fail(msg(e)) } },
  verify: (_p, r) => !L().rules.some((x) => x.id === (r.data as { id: string }).id),
})
export const getRules = defineAction({
  name: 'getRules', group: 'life', risk: 'low', description: 'List the personal rules, with this week’s consistency and the ones missed most often.',
  schema: z.object({ status: z.enum(['active', 'paused', 'completed', 'archived']).default('active'), missed: z.boolean().optional() }),
  async run(p) {
    await ensure(); const today = dateKey(new Date()); const list = L().rules.filter((r) => r.status === p.status)
    if (!list.length) return ok(p.status === 'active' ? 'You don’t have any active rules yet. Want to create one?' : `You have no ${p.status} rules.`, { data: { rules: [] } })
    if (p.missed) {
      const m = mostMissed(list, L().ruleEntries, today)
      return ok(m.length ? `These were marked missed most often in the last 30 days: ${m.slice(0, 3).map((x) => `${x.rule.title} (${x.missed} of ${x.of} marked days)`).join('; ')}. A miss is just information. Would you like to make any of them smaller or move them to a better time?` : 'No rule was marked missed in the last 30 days.', { data: { rules: m.map((x) => x.rule.id) } })
    }
    let f = 0, mi = 0; for (const r of list) { const a = adherence(r, L().ruleEntries, addDays(today, -6), today, today); f += a.followed; mi += a.missed }
    return ok(`${list.length} ${p.status} rule${list.length === 1 ? '' : 's'}${f + mi ? `; you followed ${f} of ${f + mi} marked days this week` : ''}.`, { data: { rules: list.map((r) => r.id) }, card: { kind: 'rule', title: `${list.length} ${p.status} rule${list.length === 1 ? '' : 's'}`, lines: list.slice(0, 8).map((r) => ruleLine(r, today)), link: '/progress?tab=rules' } })
  },
})
export const completeRule = defineAction({
  name: 'completeRule', group: 'life', risk: 'normal', description: 'Record a rule as followed, missed or skipped for a day (today by default).',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), status: z.enum(['followed', 'missed', 'skipped']).default('followed'), date: ymd.optional(), reason: z.string().max(200).optional() }),
  async run(p) {
    await ensure(); const t = findRule(p); if ('error' in t) return t.error
    const date = p.date ?? dateKey(new Date())
    try {
      await L().markRule(t.row.id, date, p.status, p.reason)
      const run = streak(t.row, L().ruleEntries, dateKey(new Date()))
      const text = p.status === 'followed' ? `Marked “${t.row.title}” as followed${run > 1 ? ` — ${run} days in a row` : ''}.` : p.status === 'missed' ? `Noted: “${t.row.title}” wasn’t followed. That happens; tomorrow is a fresh start.` : `Skipped “${t.row.title}” for ${date === dateKey(new Date()) ? 'today' : date}${p.reason ? ` (${p.reason})` : ''}. Skipping doesn’t break your streak.`
      return ok(text, { data: { id: t.row.id, date, status: p.status }, card: { kind: 'rule', title: t.row.title, lines: [p.status], link: '/progress?tab=rules', tone: p.status === 'followed' ? 'ok' : 'info' } })
    } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => { const d = r.data as { id: string; date: string; status: string }; return L().ruleEntries.some((e) => e.ruleId === d.id && e.date === d.date && e.status === d.status) },
})
export const pauseRule = defineAction({
  name: 'pauseRule', group: 'life', risk: 'normal', description: 'Pause a rule for some days (or until resumed), or resume it.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), days: z.number().int().min(1).max(365).optional(), resume: z.boolean().optional() }),
  async run(p) {
    await ensure(); const t = findRule(p); if ('error' in t) return t.error
    try {
      if (p.resume) { await L().setRuleStatus(t.row.id, 'active'); return ok(`“${t.row.title}” is active again.`, { data: { id: t.row.id, status: 'active' } }) }
      const until = p.days ? addDays(dateKey(new Date()), p.days) : undefined
      await L().setRuleStatus(t.row.id, 'paused', until)
      return ok(`Paused “${t.row.title}”${until ? ` for ${p.days} day${p.days === 1 ? '' : 's'}. It resumes by itself on ${until}` : ''}.`, { data: { id: t.row.id, status: 'paused', until } })
    } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => { const d = r.data as { id: string; status: string }; return L().rules.find((x) => x.id === d.id)?.status === d.status },
})
export const getRuleHistory = defineAction({
  name: 'getRuleHistory', group: 'life', risk: 'low', description: 'Show one rule’s recent history, streak and consistency.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), days: z.number().int().min(1).max(365).default(30) }),
  async run(p) {
    await ensure(); const t = findRule(p); if ('error' in t) return t.error; const today = dateKey(new Date())
    const a = adherence(t.row, L().ruleEntries, addDays(today, -(p.days - 1)), today, today)
    const rows = L().ruleEntries.filter((e) => e.ruleId === t.row.id && e.date >= addDays(today, -(p.days - 1))).sort((x, y) => y.date.localeCompare(x.date))
    return ok(`“${t.row.title}”, last ${p.days} days: followed ${a.followed}, missed ${a.missed}, skipped ${a.skipped}${a.rate !== null ? ` (${Math.round(a.rate * 100)}% of marked days)` : ''}. Current streak ${streak(t.row, L().ruleEntries, today)}, best ${bestStreak(t.row, L().ruleEntries, today)}.`,
      { data: { id: t.row.id, entries: rows.map((e) => ({ date: e.date, status: e.status })) }, card: { kind: 'rule', title: t.row.title, lines: rows.slice(0, 7).map((e) => `${e.date} · ${e.status}`), link: '/progress?tab=rules' } })
  },
})

// ---------------------------------------------------------------- routines
const routineFields = { name: z.string().min(1).max(160), description: z.string().max(1000).optional(), category: z.string().max(40).optional(), start: hhmm, end: hhmm.optional(), durationMin: z.number().int().positive().max(1440).optional(), repeat: freq.optional(), days: days.optional(), reminder: z.boolean().optional(), priority: prio.optional(), ruleId: z.string().optional() }
const routineLine = (r: Routine) => `${fmtClockTime(r.start)} ${r.name}`
export const createRoutine = defineAction({
  name: 'createRoutine', group: 'life', risk: 'normal', description: 'Add a daily routine at a time of day, repeating on chosen days.',
  schema: z.object({ ...routineFields, idempotencyKey: z.string().optional() }),
  async run(p) {
    await ensure()
    const same = L().routines.find((r) => r.name.trim().toLowerCase() === p.name.trim().toLowerCase() && r.start === p.start)
    if (same) return ok(`“${same.name}” is already at ${fmtClockTime(same.start)}.`, { duplicate: true, data: { id: same.id }, card: { kind: 'routine', title: same.name, link: '/?tab=routines' } })
    try {
      const { id, created } = await once(p.idempotencyKey, (i) => L().routines.some((r) => r.id === i), () => L().addRoutine({ name: p.name, description: p.description, category: p.category, start: p.start, end: p.end, durationMin: p.durationMin, repeat: p.repeat, days: p.days, reminderOn: p.reminder, priority: p.priority, ruleId: p.ruleId }))
      const r = L().routines.find((x) => x.id === id); if (!r) return fail('The routine could not be saved.')
      return ok(created ? `Added “${r.name}” at ${fmtClockTime(r.start)}.` : `That routine already exists.`, { data: { id }, duplicate: !created, card: { kind: 'routine', title: r.name, lines: [`${fmtClockTime(r.start)} · ${r.category}`], link: '/?tab=routines', tone: 'ok' } })
    } catch (e) { return fail(msg(e)) }
  },
  verify: async (_p, r) => !!(await (await import('@/db/db')).getDb().then((d) => d.get('dailyRoutines', (r.data as { id: string }).id))),
})
export const updateRoutine = defineAction({
  name: 'updateRoutine', group: 'life', risk: 'normal', description: 'Edit a routine: name, time, days, category, reminder or priority; pause or resume it.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), name: z.string().min(1).max(160).optional(), description: z.string().max(1000).optional(), category: z.string().max(40).optional(), start: hhmm.optional(), end: hhmm.optional(), repeat: freq.optional(), days: days.optional(), reminder: z.boolean().optional(), priority: prio.optional(), paused: z.boolean().optional() }),
  async run(p) {
    await ensure(); const t = findRoutine(p); if ('error' in t) return t.error
    const patch: Partial<Routine> = {}
    for (const k of ['name', 'description', 'category', 'start', 'end', 'repeat', 'days', 'priority'] as const) if (p[k] !== undefined) (patch as Record<string, unknown>)[k] = p[k]
    if (p.reminder !== undefined) patch.reminderOn = p.reminder
    if (p.paused !== undefined) patch.status = p.paused ? 'paused' : 'active'
    if (patch.start && patch.end === undefined && t.row.end) patch.end = undefined   // an old end time no longer fits a new start
    if (!Object.keys(patch).length) return fail('Tell me what to change.')
    try { const r = await L().updateRoutine(t.row.id, patch); return ok(`Updated “${r.name}”${patch.start ? `: now at ${fmtClockTime(r.start)}` : ''}.`, { data: { id: r.id, patch }, card: { kind: 'routine', title: r.name, lines: [routineLine(r)], link: '/?tab=routines' } }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => { const d = r.data as { id: string; patch: Partial<Routine> }; const row = L().routines.find((x) => x.id === d.id); return !!row && Object.entries(d.patch).every(([k, v]) => v === undefined || JSON.stringify((row as unknown as Record<string, unknown>)[k]) === JSON.stringify(v)) },
})
export const deleteRoutine = defineAction({
  name: 'deleteRoutine', group: 'life', risk: 'high', description: 'Delete a routine (asks first). Past completions are kept.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional() }),
  confirmText: (p) => { const t = findRoutine(p); return 'row' in t ? `Delete the routine “${t.row.name}”? Its completion history stays.` : 'Delete this routine?' },
  async run(p) { await ensure(); const t = findRoutine(p); if ('error' in t) return t.error; try { await L().deleteRoutine(t.row.id); return ok(`Deleted “${t.row.name}”. Its history is kept.`, { data: { id: t.row.id } }) } catch (e) { return fail(msg(e)) } },
  verify: (_p, r) => !L().routines.some((x) => x.id === (r.data as { id: string }).id),
})
export const getDailyRoutines = defineAction({
  name: 'getDailyRoutines', group: 'life', risk: 'low', description: 'Show a day’s routines (today by default) with what is done and what is left.',
  schema: z.object({ date: ymd.optional() }),
  async run(p) {
    await ensure(); const now = new Date(); const key = p.date ?? dateKey(now); const when = key === dateKey(now) ? 'today' : key < dateKey(now) ? 'past' : 'future'
    const items = dayRoutines(L().routines, L().completions, key, now.getHours() * 60 + now.getMinutes(), when)
    const label = when === 'today' ? 'today' : key
    if (!items.length) return ok(`No routines planned ${label}. Want me to create one?`, { data: { items: [] } })
    const done = items.filter((i) => i.state === 'done').length
    return ok(`${done} of ${items.length} routines done ${label} (${dayProgress(items)}%).`, { data: { items: items.map((i) => ({ id: i.routine.id, name: i.routine.name, state: i.state })) }, card: { kind: 'routine', title: `Routines ${label}`, lines: items.map((i) => `${i.state === 'done' ? '✓' : i.state === 'skipped' ? '–' : i.state === 'missed' ? '·' : '○'} ${routineLine(i.routine)}`), link: '/?tab=routines' } })
  },
})
export const completeRoutine = defineAction({
  name: 'completeRoutine', group: 'life', risk: 'normal', description: 'Mark a routine done for a day (today by default), or undo it.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), date: ymd.optional(), undo: z.boolean().optional() }),
  async run(p) {
    await ensure(); const t = findRoutine(p); if ('error' in t) return t.error; const date = p.date ?? dateKey(new Date())
    try {
      if (p.undo) { await L().undoRoutine(t.row.id, date); return ok(`Undid “${t.row.name}” for ${date === dateKey(new Date()) ? 'today' : date}.`, { data: { id: t.row.id, date, status: 'none' } }) }
      await L().markRoutine(t.row.id, date, 'done'); return ok(`Marked “${t.row.name}” complete.`, { data: { id: t.row.id, date, status: 'done' }, card: { kind: 'routine', title: t.row.name, lines: ['Done'], link: '/?tab=routines', tone: 'ok' } })
    } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => { const d = r.data as { id: string; date: string; status: string }; const c = L().completions.find((x) => x.routineId === d.id && x.date === d.date); return d.status === 'none' ? !c : c?.status === d.status },
})
export const skipRoutine = defineAction({
  name: 'skipRoutine', group: 'life', risk: 'normal', description: 'Skip a routine for a day, with an optional reason.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), date: ymd.optional(), reason: z.string().max(200).optional() }),
  async run(p) {
    await ensure(); const t = findRoutine(p); if ('error' in t) return t.error; const date = p.date ?? dateKey(new Date())
    try { await L().markRoutine(t.row.id, date, 'skipped', { reason: p.reason }); return ok(`Skipped “${t.row.name}” for ${date === dateKey(new Date()) ? 'today' : date}. No problem.`, { data: { id: t.row.id, date, status: 'skipped' } }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => { const d = r.data as { id: string; date: string }; return L().completions.some((x) => x.routineId === d.id && x.date === d.date && x.status === 'skipped') },
})
export const rescheduleRoutine = defineAction({
  name: 'rescheduleRoutine', group: 'life', risk: 'normal', description: 'Move a routine to another time of day. Only used when the person asked for the move.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), start: hhmm }),
  async run(p) {
    await ensure(); const t = findRoutine(p); if ('error' in t) return t.error
    try { const r = await L().updateRoutine(t.row.id, { start: p.start, end: undefined }); return ok(`Moved “${r.name}” from ${fmtClockTime(t.row.start)} to ${fmtClockTime(r.start)}.`, { data: { id: r.id, start: r.start }, card: { kind: 'routine', title: r.name, lines: [routineLine(r)], link: '/?tab=routines' } }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => { const d = r.data as { id: string; start: string }; return L().routines.find((x) => x.id === d.id)?.start === d.start },
})
export const askToReschedule = defineAction({
  name: 'askToReschedule', group: 'life', risk: 'low', description: 'Ask in the chat whether a missed routine should move to a later time. Nothing changes until the answer.',
  schema: z.object({ id: z.string().optional() }),
  async run(p) {
    await ensure(); const now = new Date(); const today = dateKey(now)
    const missed = dayRoutines(L().routines, L().completions, today, now.getHours() * 60 + now.getMinutes()).filter((i) => i.state === 'missed')
    const r = p.id ? L().routines.find((x) => x.id === p.id) : missed[0]?.routine
    if (!r) return ok('No routine has been missed today, so there was nothing to ask.')
    const later = Math.ceil((now.getHours() * 60 + now.getMinutes() + 120) / 15) * 15
    const start = later <= 21 * 60 ? `${String(Math.floor(later / 60)).padStart(2, '0')}:${String(later % 60).padStart(2, '0')}` : undefined
    const text = start
      ? `“${r.name}” wasn’t completed. Shall I move it to ${fmtClockTime(start)}? That changes its daily time. Reply yes or no.`
      : `“${r.name}” wasn’t completed today. If you want a new time for it, tell me, like “move ${r.name} to 7 am”.`
    if (start) await patchContext({ offer: { action: 'rescheduleRoutine', params: { id: r.id, start }, text: `Move ${r.name}` } })
    outbox.post({ text })
    return ok(text, { data: { id: r.id } })
  },
})
export const getRoutineHistory = defineAction({
  name: 'getRoutineHistory', group: 'life', risk: 'low', description: 'Which routines were completed, skipped or missed over the last days.',
  schema: z.object({ days: z.number().int().min(1).max(60).default(7) }),
  async run(p) {
    await ensure(); const now = new Date(); const today = dateKey(now); const nowMin = now.getHours() * 60 + now.getMinutes()
    const miss: string[] = []; let done = 0, planned = 0
    for (let i = p.days - 1; i >= 0; i--) { const k = addDays(today, -i); for (const it of dayRoutines(L().routines, L().completions, k, nowMin, k === today ? 'today' : 'past')) { if (it.state === 'skipped') continue; planned++; if (it.state === 'done') done++; else if (it.state === 'missed') miss.push(`${it.routine.name} (${k})`) } }
    if (!planned) return ok(`No routines were planned in the last ${p.days} days.`, { data: { missed: [] } })
    return ok(`Last ${p.days} days: ${done} of ${planned} routines done. ${miss.length ? `Not completed: ${miss.slice(0, 8).join(', ')}. Would you like to move any of them to a time that suits you better?` : 'Nothing was missed.'}`, { data: { done, planned, missed: miss } })
  },
})

export const LIFE_ACTIONS = [askToReschedule, createRule, updateRule, deleteRule, getRules, completeRule, pauseRule, getRuleHistory, createRoutine, updateRoutine, deleteRoutine, getDailyRoutines, completeRoutine, skipRoutine, rescheduleRoutine, getRoutineHistory]
