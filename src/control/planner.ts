/**
 * UNDERSTAND → PLAN. Turns what was said into a typed plan, reusing Bobo's own language understanding
 * (recognize / parseBudget) rather than a second parser. It never executes anything.
 */
import { recognize } from '@/agent/nlp/intents'
import { resolveWhen } from '@/agent/nlp/dates'
import { parseBudget } from '@/budgets/chat'
import { toMajor } from '@/budgets/logic'
import { forbiddenRequest } from './allowlist'
import { newPlan } from './engine'
import type { Plan } from './types'

export type Planned = { plan: Plan } | { reply: string }

type S = { kind: string; params: Record<string, unknown> }
const nav = (path: string, name: string): S => ({ kind: 'navigate', params: { path, name } })

/** Split "create a note x and then add a task y" into clauses; plain "and" only when both halves are requests. */
export function clauses(text: string): string[] {
  const hard = text.split(/\s*(?:,\s*)?(?:\band then\b|\bthen\b|\bafter that\b|;)\s*/i).map((s) => s.trim()).filter(Boolean)
  const out: string[] = []
  for (const part of hard) {
    const halves = part.split(/\s+and\s+(?=(?:create|add|make|new|open|go|start|set|complete|finish|delete|remind)\b)/i).map((s) => s.trim()).filter(Boolean)
    out.push(...halves)
  }
  return out.length ? out : [text.trim()]
}

const CAN = 'I can create notes, tasks, reminders and budgets, start a focus session, complete a task, delete a note, open pages, and play chess on the board.'

/** Bobo's language pass lowercases what it extracts; put back what the person actually typed. */
const orig = (clause: string, got?: string) => { if (!got) return ''; const i = clause.toLowerCase().indexOf(got.toLowerCase()); return i >= 0 ? clause.slice(i, i + got.length) : got }

function planClause(clause: string, now: Date, strict: boolean): { steps: S[] } | { reply: string } | null {
  // “note need some snacks in evening”, “note down …”, “jot down …”: the shortest way to say it
  const quick = /^(?:please\s+)?(?:note(?:\s+down)?|jot(?:\s+down)?|write\s+down)\s*[:,-]?\s+(\S.*)$/i.exec(clause.trim())
  if (quick && !/^(?:that|this|it|about)\b/i.test(quick[1])) {
    const text = quick[1].trim().replace(/^[a-z]/, (c) => c.toUpperCase())
    return { steps: [nav('/notes', 'Notes'), { kind: 'notes.create', params: { title: text.slice(0, 80), body: text.length > 80 ? text : '' } }] }
  }
  const rec = recognize(clause, now, {})
  const e = rec.entities
  switch (rec.intent) {
    case 'create_note': {
      const title = orig(clause, (e.title ?? '').trim()), body = orig(clause, (e.body ?? '').trim())
      if (!title && !body) return { reply: 'What should the note say?' }
      return { steps: [nav('/notes', 'Notes'), { kind: 'notes.create', params: { title: title.slice(0, 80), body: body || (title.length > 80 ? title : '') } }] }
    }
    case 'create_task': {
      if (!e.title?.trim()) return { reply: 'What is the task?' }
      return { steps: [nav('/tasks', 'Tasks'), { kind: 'tasks.create', params: { title: orig(clause, e.title.trim()) } }] }
    }
    case 'create_reminder': {
      if (!e.title?.trim()) return { reply: 'What should I remind you about?' }
      const r = e.when ? resolveWhen(e.when, now) : null
      if (!r?.at) return { reply: 'What time should the reminder be? For example “tomorrow at 9 am”.' }
      return { steps: [nav('/', 'Home'), { kind: 'reminders.create', params: { title: orig(clause, e.title.trim()), at: r.at.getTime() } }] }
    }
    case 'complete_task': return e.query ? { steps: [nav('/tasks', 'Tasks'), { kind: 'tasks.complete', params: { title: orig(clause, e.query.trim()) } }] } : { reply: 'Which task should I complete?' }
    case 'delete_note': return e.query ? { steps: [nav('/notes', 'Notes'), { kind: 'notes.delete', params: { title: orig(clause, e.query.trim()) } }] } : { reply: 'Which note should I delete?' }
    case 'start_focus': return { steps: [nav('/', 'Home'), { kind: 'focus.start', params: { minutes: e.minutes ?? 25 } }] }
    case 'open_page': return e.page ? { steps: [nav(e.page, e.page === '/' ? 'Home' : e.page.slice(1))] } : { reply: 'Which page should I open?' }
    case 'start_game': return e.game && e.game !== 'chess' ? { steps: [nav(`/g/${e.game}`, e.game)] } : { steps: [nav('/play', 'Chess')] }
    default: break
  }
  const b = parseBudget(clause, { budgets: [] })
  if (b?.kind === 'create') {
    const title = orig(clause, (b.title ?? '').trim())
    if (!title) return { reply: 'What is the budget for? Give it a title.' }
    return { steps: [nav('/notes?tab=budget', 'Budget'), { kind: 'budgets.create', params: { title, ...(b.total ? { total: String(toMajor(b.total, b.currency ?? 'INR')) } : {}) } }] }
  }
  return strict ? null : { reply: `I can't do “${clause.slice(0, 80)}” with Chromium Control. ${CAN}` }
}

export function planFromText(text: string, now: Date, strict: true): Planned | null
export function planFromText(text: string, now?: Date, strict?: boolean): Planned
export function planFromText(text: string, now = new Date(), strict = false): Planned | null {
  const bad = forbiddenRequest(text)
  if (bad) return { reply: bad }
  const steps: S[] = []
  for (const c of clauses(text)) {
    const r = planClause(c, now, strict)
    if (!r) return null
    if ('reply' in r) return r
    steps.push(...r.steps)
  }
  // consecutive navigations to the same place are redundant
  const out = steps.filter((s, i) => !(s.kind === 'navigate' && steps[i - 1]?.kind === 'navigate' && steps[i - 1].params.path === s.params.path))
  const goal = text.replace(/\s+/g, ' ').trim().slice(0, 140)
  return { plan: newPlan(goal, out.map((s, i) => ({ ...s, dependsOn: i ? [`s${i}`] : [] }))) }
}
