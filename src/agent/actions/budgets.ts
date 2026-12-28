/** Bobo's capabilities for budgets. Every answer is read from the stored records; nothing is estimated or remembered separately. */
import { z } from 'zod'
import { budgetFocus, setBudgetFocus } from '@/budgets/focus'
import { budgetFacts, byCategory, debts, duplicates, findPeople, home, ledger, loans, owing, personStats, rangeOf, shift, type RangeId } from '@/budgets/insight'
import { dayOf, fmt, sameName, splitEvenly } from '@/budgets/logic'
import { useBudgets, type ItemInput } from '@/budgets/store'
import { guessCategory, type Target } from '@/budgets/talk'
import { DEFAULT_CATEGORIES, PERSONAL_ID, type Budget, type BudgetExpense, type BudgetMember } from '@/budgets/types'
import { setPart } from '../activity'
import { pageContext } from '../page/context'
import { defineAction, fail, ok, type ActionResult } from './types'

const B = () => useBudgets.getState()
const ensure = async () => { if (!B().loaded) await B().load() }
const msg = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.')
const LINK = '/notes?tab=budget'
const link = (b: Budget, v?: string) => (b.kind === 'personal' ? `${LINK}&view=money` : `${LINK}&b=${b.id}${v ? `&v=${v}` : ''}`)
let recent: { id: string; at: number } | null = null
const remember = (id: string) => { recent = { id, at: Date.now() }; setBudgetFocus({ budgetId: id }) }

/** An expense Bobo started to record but is missing something essential for. The next message can supply it. */
export interface PendingExpense { budget?: string; name: string; amount?: number; items?: ItemInput[]; calc?: string; date?: 'yesterday'; mine?: boolean; category?: string; paidBy?: string[] | 'fund'; split?: string[] | 'everyone'; method?: string; ask: 'amount' | 'name' | 'payer' | 'share' | 'who'; at: number }
let pending: PendingExpense | null = null
export const getPendingExpense = () => (pending && Date.now() - pending.at < 5 * 60_000 ? pending : null)
export const clearPendingExpense = () => { pending = null }
/** The last thing Bobo recorded, so “that one”, “add another 200” and a message sent twice are understood. */
let last: { id: string; key: string; at: number } | null = null
export const lastExpense = (): BudgetExpense | undefined => { const f = budgetFocus().expenseId, id = f ?? (last && Date.now() - last.at < 30 * 60_000 ? last.id : undefined); return id ? B().expenses.find((e) => e.id === id) : undefined }
const personalBudget = () => B().budgets.find((b) => b.id === PERSONAL_ID)
const isPersonal = (q?: string) => /^(?:my money|personal(?: money| budget| expenses)?)$/i.test(q?.trim() ?? '')

/** name → the one open on screen → the one just discussed → the only active budget. Several candidates are asked about, never guessed. */
export function pickBudget(query?: string): { row: Budget } | { error: ActionResult } {
  if (isPersonal(query)) { const p = personalBudget(); if (p) return { row: p } }
  const all = B().budgets.filter((b) => !b.archivedAt && b.kind !== 'personal')
  if (!all.length) return { error: fail('You don’t have any budgets yet. Want me to create one?') }
  if (query?.trim()) {
    const hits = B().find(query); if (hits.length === 1) return { row: hits[0] }
    if (!hits.length) return { error: fail(`I couldn’t find a budget called “${query}”. Your budgets: ${all.slice(0, 6).map((b) => b.title).join(', ')}.`) }
    return { error: fail(`Which one: ${hits.slice(0, 5).map((b) => b.title).join(', ')}?`) }
  }
  const on = pageContext().entity
  if (on?.type === 'budget') { const row = all.find((b) => b.id === on.id); if (row) return { row } }
  const f = budgetFocus().budgetId; if (f) { const row = all.find((b) => b.id === f); if (row) return { row } }
  if (recent && Date.now() - recent.at < 30 * 60_000) { const row = all.find((b) => b.id === recent!.id); if (row) return { row } }
  if (all.length === 1) return { row: all[0] }
  return { error: fail(`Which budget do you mean? ${all.slice(0, 6).map((b) => b.title).join(', ')}`) }
}
const members = (b: Budget) => B().members.filter((m) => m.budgetId === b.id && !m.removedAt)
/** An exact name, then a unique first-name or partial match. “me” is the participant marked as you. */
function pickPerson(b: Budget, q: string): { row: BudgetMember } | { error: ActionResult } {
  const ms = members(b), n = q.trim().toLowerCase()
  if (/^(?:me|myself|i)$/.test(n)) { const me = ms.find((m) => m.id === b.selfId); return me ? { row: me } : { error: fail(`I don’t know which participant is you in “${b.title}”. ${ms.length ? `Tell me who you are: ${ms.map((m) => m.name).join(', ')}.` : ''}`) } }
  const loose = findPeople(ms, q)
  if (loose.length === 1) return { row: loose[0] }
  if (!loose.length) return { error: fail(ms.length ? `${q} isn’t on “${b.title}”. People on it: ${ms.map((m) => m.name).join(', ')}.` : `“${b.title}” has no participants yet.`) }
  return { error: fail(`Which ${q}: ${loose.map((m) => m.name).join(', ')}?`) }
}
const card = (b: Budget, lines: string[], tone: 'ok' | 'warn' | 'info' = 'ok', view?: string) => ({ kind: 'budget', title: b.title, lines, link: link(b, view), tone })
const nameOf = (id: string | null) => (id ? B().members.find((m) => m.id === id)?.name ?? '?' : 'the shared fund')

export const createBudget = defineAction({
  name: 'createBudget', group: 'personal', risk: 'normal', private: true, description: 'Create a budget, trip, event or group tracker with optional participants, an optional total and a purpose. It starts with the common categories, which can be changed.',
  schema: z.object({ title: z.string().max(80).optional(), purpose: z.string().max(40).optional(), total: z.number().int().positive().optional(), currency: z.string().optional(), members: z.array(z.string().max(60)).max(60).optional() }),
  async run(p) {
    await ensure()
    try {
      const b = await B().createBudget({ title: p.title || (p.members?.length ? p.members.slice(0, 3).join(', ') + (p.members.length > 3 ? ' and more' : '') : 'Budget'), purpose: p.purpose, total: p.total, currency: p.currency ?? 'INR', members: p.members ?? [], categories: [...DEFAULT_CATEGORIES] }); remember(b.id)
      const s = B().summary(b.id)!, who = s.rows.length
      const me = p.members?.findIndex((m) => /^me$/i.test(m)) ?? -1; if (me >= 0) await B().setSelf(b.id, B().members.filter((m) => m.budgetId === b.id)[me].id)
      if (!b.total) return ok(`Created “${b.title}”${who ? ` with ${s.rows.map((r) => r.member.name).join(', ')}` : ', just for you so far. Say “add Ravi to the ' + b.title + '” to bring people in'}. No amount is set, so it only tracks what is spent.${who && me < 0 ? ' Tell me who you are, for example “I am ' + s.rows[0].member.name + '”, so I can answer “who owes me”.' : ''}`, { data: { id: b.id }, card: card(b, who ? [`${who} people`, 'Nothing spent yet'] : ['Nothing spent yet']) })
      return ok(`Created “${b.title}” with a budget of ${fmt(b.total, b.currency)}${who ? `, split between ${who} (${fmt(s.perPerson!, b.currency)} each)` : ' (just you for now)'}. It starts with the usual categories; say “add a Gifts category” for your own.${who && me < 0 ? ' Tell me who you are, for example “I am Name”, so I can answer “who owes me”.' : ''}`, { data: { id: b.id }, card: card(b, [`Budget ${fmt(b.total, b.currency)}`]) })
    } catch (e) { return fail(msg(e)) }
  },
  verify: async (_p, r) => !!(await (await import('@/db/db')).getDb().then((d) => d.get('budgets', (r.data as { id: string }).id))),
})
export const setBudgetSelf = defineAction({
  name: 'setBudgetSelf', group: 'personal', risk: 'low', private: true, description: 'Record which participant of a budget is the user, so “who owes me” can be answered.',
  schema: z.object({ person: z.string().min(1), budget: z.string().optional() }),
  async run(p) {
    await ensure(); const t = pickBudget(p.budget); if ('error' in t) return t.error; const w = pickPerson(t.row, p.person); if ('error' in w) return w.error
    try { await B().setSelf(t.row.id, w.row.id); remember(t.row.id); return ok(`Got it: you are ${w.row.name} in “${t.row.title}”.`, { data: { id: w.row.id } }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => B().budgets.some((b) => b.selfId === (r.data as { id: string }).id),
})
export const addBudgetParticipant = defineAction({
  name: 'addBudgetParticipant', group: 'personal', risk: 'high', private: true, description: 'Add a participant to a budget. On an equal split this changes what everyone owes (asks first); recorded payments never change.',
  schema: z.object({ name: z.string().min(1).max(60), budget: z.string().optional() }),
  confirmText: (p) => { const t = pickBudget(p.budget); if ('error' in t) return `Add ${p.name}?`; const n = members(t.row).length, b = t.row; return t.row.split === 'equal' && n && b.total ? `Adding ${p.name} changes everyone’s share from ${fmt(splitEvenly(b.total, n)[0], b.currency)} to ${fmt(splitEvenly(b.total, n + 1)[0], b.currency)}. Payments already recorded stay as they are. Add them?` : `Add ${p.name} to “${b.title}”?` },
  async run(p) {
    await ensure(); const t = pickBudget(p.budget); if ('error' in t) return t.error
    try { const m = await B().addMember(t.row.id, p.name); remember(t.row.id); const s = B().summary(t.row.id)!; return ok(`Added ${m.name} to “${t.row.title}”.${s.perPerson !== null && t.row.total ? ` Each contribution target is now ${fmt(s.perPerson, t.row.currency)}.` : ''}`, { data: { id: m.id }, card: card(t.row, [`${s.rows.length} participants`]) }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => B().members.some((m) => m.id === (r.data as { id: string }).id),
})
export const addBudgetCategory = defineAction({
  name: 'addBudgetCategory', group: 'personal', risk: 'normal', private: true, description: 'Add a category to a budget, optionally with a planned amount.',
  schema: z.object({ name: z.string().min(1).max(40), planned: z.number().int().positive().optional(), budget: z.string().optional() }),
  async run(p) {
    await ensure(); const t = pickBudget(p.budget); if ('error' in t) return t.error
    try { const c = await B().addCategory(t.row.id, p.name, p.planned ?? 0); remember(t.row.id); setBudgetFocus({ categoryId: c.id }); return ok(`Added the ${c.name} category to “${t.row.title}”${c.allocated ? `, planned at ${fmt(c.allocated, t.row.currency)}` : ''}.`, { data: { id: c.id }, card: card(t.row, [c.name], 'ok', 'categories') }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => B().categories.some((c) => c.id === (r.data as { id: string }).id),
})
export const recordBudgetPayment = defineAction({
  name: 'recordBudgetPayment', group: 'personal', risk: 'normal', private: true, description: 'Record a contribution from a participant into the shared fund (not an expense). Without an amount it records their whole remaining target.',
  schema: z.object({ person: z.string().min(1), amount: z.number().int().positive().optional(), budget: z.string().optional(), note: z.string().max(200).optional() }),
  async run(p) {
    await ensure(); const t = pickBudget(p.budget); if ('error' in t) return t.error
    const w = pickPerson(t.row, p.person); if ('error' in w) return w.error
    const before = B().summary(t.row.id)!.rows.find((r) => r.member.id === w.row.id)!
    const amount = p.amount ?? before.remaining
    if (!amount) return ok(`${w.row.name} has already contributed everything on “${t.row.title}” (${fmt(before.paid, t.row.currency)}). Tell me an amount if you want to record more.`, { data: { id: null } })
    try {
      const pay = await B().recordPayment({ budgetId: t.row.id, memberId: w.row.id, amount, note: p.note }); remember(t.row.id); setBudgetFocus({ memberId: w.row.id })
      const r = B().summary(t.row.id)!.rows.find((x) => x.member.id === w.row.id)!, s = B().summary(t.row.id)!, c = t.row.currency
      return ok(`Recorded a ${fmt(amount, c)} contribution from ${w.row.name}. ${r.remaining ? `${w.row.name} has contributed ${fmt(r.paid, c)} of ${fmt(r.expected, c)}; ${fmt(r.remaining, c)} still to go.` : `${w.row.name} has contributed in full.`} Collected so far: ${fmt(s.collected, c)}; outstanding: ${fmt(s.pending, c)}.`, { data: { id: pay.id }, card: card(t.row, [`${w.row.name}: ${fmt(r.paid, c)} / ${fmt(r.expected, c)}`, `Outstanding ${fmt(s.pending, c)}`], 'ok', 'people') })
    } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => !r.data || !(r.data as { id: string | null }).id || B().payments.some((x) => x.id === (r.data as { id: string }).id),
})

const ItemSchema = z.object({ name: z.string().min(1).max(80), quantity: z.number().positive().max(1e6), unit: z.string().max(20).optional(), unitPrice: z.number().int().nonnegative() })
/** Where “I spent 200 on tea” belongs: the budget on screen or being talked about when they are in it, otherwise their own money. */
async function placeFor(p: { budget?: string; mine?: boolean }): Promise<{ row: Budget } | { error: ActionResult }> {
  if (isPersonal(p.budget)) return { row: await B().personal() }
  const on = pageContext().entity; if (!p.budget && on?.type === 'budget' && on.id === PERSONAL_ID) return { row: await B().personal() }
  if (p.budget) return pickBudget(p.budget)
  const any = B().budgets.some((b) => !b.archivedAt && b.kind !== 'personal')
  if (!any) return { row: await B().personal() }
  if (!p.mine) return pickBudget()
  const live = (id?: string) => B().budgets.find((b) => b.id === id && !b.archivedAt && b.kind !== 'personal'), open = on?.type === 'budget' ? live(on.id) : undefined, talk = live(budgetFocus().budgetId) ?? (recent && Date.now() - recent.at < 30 * 60_000 ? live(recent.id) : undefined)
  if (open) return { row: open }
  return { row: talk && (talk.selfId || !members(talk).length) ? talk : await B().personal() }
}
export const addBudgetExpense = defineAction({
  name: 'addBudgetExpense', group: 'personal', risk: 'normal', private: true, description: 'Add an expense with optional items (name, quantity, unit price), who paid the merchant and who shares it. Asks for the amount, the payer and who shared it when a group is involved and they were not said.',
  schema: z.object({ name: z.string().max(100), amount: z.number().int().positive().optional(), items: z.array(ItemSchema).max(60).optional(), calc: z.string().max(120).optional(), category: z.string().max(40).optional(), method: z.string().max(40).optional(), date: z.literal('yesterday').optional(), mine: z.boolean().optional(), /** The person said it really is another one. */ again: z.boolean().optional(),
    paidBy: z.union([z.array(z.string()), z.literal('fund')]).optional(), split: z.union([z.array(z.string()), z.literal('everyone')]).optional(), budget: z.string().optional() }),
  async run(p) {
    await ensure(); const t = await placeFor(p); if ('error' in t) return t.error; const b = t.row, ms = members(b), c = (n: number) => fmt(n, b.currency)
    const hold = (ask: PendingExpense['ask'], text: string): ActionResult => { const { again: _a, ...rest } = p; pending = { ...rest, budget: b.title, ask, at: Date.now() }; setBudgetFocus({ budgetId: b.id }); return fail(text, { data: { asked: ask } }) }
    if (!p.amount && !p.items?.length) return hold('amount', `How much was the ${p.name.toLowerCase()} expense?`)
    if (!p.name.trim()) return hold('name', `What was the ${c(p.amount ?? 0)} for?`)
    const many = ms.length > 1, people = ms.map((m) => m.name).join(', ')
    if (many && !p.paidBy && !p.split) return hold('who', `Who paid for ${p.name}, and who shared it? For example “${ms[0].name}, everyone”. People here: ${people}, or the shared fund.`)
    if (many && !p.paidBy) return hold('payer', `Who paid for ${p.name}? ${people}, or the shared fund.`)
    if (many && !p.split) return hold('share', `Who shared ${p.name}? Everyone, or only some of ${people}?`)
    const payNames = p.paidBy && p.paidBy !== 'fund' ? p.paidBy : [], payers: BudgetMember[] = []
    if (ms.length) for (const n of payNames) { const w = pickPerson(b, n); if ('error' in w) return w.error; payers.push(w.row) }
    if (ms.length === 1 && !p.paidBy) payers.push(ms[0])
    let participants = ms.map((m) => m.id)
    if (many && Array.isArray(p.split)) { participants = []; for (const n of p.split) { const w = pickPerson(b, n); if ('error' in w) return w.error; if (!participants.includes(w.row.id)) participants.push(w.row.id) } }
    const total = p.items?.length ? undefined : p.amount, items = p.items?.map((i) => ({ ...i })), sub = items ? items.reduce((s, i) => s + Math.round(i.quantity * i.unitPrice), 0) : total!
    const have = B().categories.filter((x) => x.budgetId === b.id).sort((x, y) => x.order - y.order).map((x) => x.name), open = budgetFocus().categoryId && B().categories.find((x) => x.id === budgetFocus().categoryId && x.budgetId === b.id)?.name
    const said = p.category && p.category !== '@focus' ? p.category : undefined, category = said ?? guessCategory(p.name, have) ?? (p.category === '@focus' || pageContext().entity?.id === b.id ? open : undefined) ?? 'Other'
    const date = p.date === 'yesterday' ? shift(dayOf(), -1) : dayOf(), key = [b.id, p.name.toLowerCase(), sub, items?.length ?? 0, date, payers.map((m) => m.id).sort(), [...participants].sort()].join('|')
    if (!p.again && last?.key === key && Date.now() - last.at < 5 * 60_000 && B().expenses.some((e) => e.id === last!.id)) { repeat = p; return fail(`${p.name} (${c(sub)}) was added a moment ago, so I didn’t add it twice. If this is another one, say “add it again”.`, { data: { duplicate: true }, card: card(b, [`${p.name} ${c(sub)}`], 'info', 'expenses') }) }
    setPart(0.4)
    try {
      const e = await B().saveExpense({ budgetId: b.id, name: p.name, category, items, subtotal: items ? undefined : total, calc: p.calc, method: p.method, date, via: 'bobo', force: p.again,
        payers: payers.length ? payers.map((m, i) => ({ memberId: m.id, amount: splitEvenly(sub, payers.length)[i] })) : undefined, split: ms.length ? { method: 'equal', participants } : undefined })
      setPart(0.9); if (b.kind !== 'personal') remember(b.id); setBudgetFocus({ budgetId: b.id, expenseId: e.id, categoryId: e.categoryId }); pending = null; repeat = null; last = { id: e.id, key, at: Date.now() }
      const s = B().summary(b.id)!, cat = B().categories.find((x) => x.id === e.categoryId)?.name, sum = items?.length === 1 ? `${items[0].quantity} × ${c(items[0].unitPrice)} = ${c(e.amount)}` : e.calc ? `${e.calc} = ${c(e.amount)}` : c(e.amount)
      const who = ms.length ? e.payers.map((x) => nameOf(x.memberId)).join(' and ') : '', each = participants.length > 1 ? B().allocations.filter((a) => a.expenseId === e.id).map((a) => a.amount) : [], even = each.length && each.every((x) => x === each[0]) ? `, ${c(each[0])} each` : ''
      const share = many ? participants.length === 1 ? `, only for ${nameOf(participants[0])}` : `, shared ${participants.length === ms.length ? 'equally by everyone' : `equally by ${participants.map(nameOf).join(', ')}`}${even}` : ''
      const left = b.total ? ` ${s.overBudget ? `${c(-s.remainingBudget)} over ${b.kind === 'personal' ? 'this month’s limit' : 'budget'}` : `${c(s.remainingBudget)} left of ${c(b.total)}`}.` : ''
      return ok(`Added ${e.name} (${cat}), ${sum}${who ? `, paid by ${who}` : ''}${share}. ${b.kind === 'personal' ? 'It is in My money.' : `“${b.title}” has spent ${c(s.spent)}.`}${left}${!said && cat === 'Other' ? ' It is under “Other”; say “put it under Food” to change that.' : ''}`, { data: { id: e.id }, card: card(b, [`${e.name}: ${sum}`, ...(who ? [`Paid by ${who}`] : []), ...(b.total ? [`Left ${c(s.remainingBudget)}`] : [])], s.overBudget ? 'warn' : 'ok', 'expenses') })
    } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => !(r.data as { id?: string } | undefined)?.id || B().expenses.some((x) => x.id === (r.data as { id: string }).id),
})
let repeat: Record<string, unknown> | null = null
/** An expense held back because it looked like one just added. */
export const heldRepeat = () => repeat
export const repeatBudgetExpense = defineAction({
  name: 'repeatBudgetExpense', group: 'personal', risk: 'normal', private: true, description: 'Add another expense like the last one: same payer and same people, with a new amount or name when given.',
  schema: z.object({ amount: z.number().int().positive().optional(), name: z.string().max(60).optional() }),
  async run(p) {
    await ensure(); const e = lastExpense(); if (!e) return fail('Another of which expense? Tell me what it was for.')
    const b = B().budgets.find((x) => x.id === e.budgetId)!, c = (n: number) => fmt(n, b.currency), amount = p.amount ?? e.amount
    if (e.payers.length > 1 || (e.split.method !== 'equal' && e.split.method !== 'percent')) return fail(`${e.name} was shared in its own way. Tell me the new one in full: what, how much, who paid and who shared it.`)
    const have = B().categories.filter((x) => x.budgetId === b.id).map((x) => x.name), name = p.name ?? e.name, category = (p.name && guessCategory(p.name, have)) || B().categories.find((x) => x.id === e.categoryId)?.name || 'Other'
    try {
      const n = await B().saveExpense({ budgetId: b.id, name, category, subtotal: amount, payers: [{ memberId: e.payers[0].memberId, amount }], split: e.split.participants.length ? e.split : undefined, via: 'bobo', force: true })
      if (b.kind !== 'personal') remember(b.id); setBudgetFocus({ budgetId: b.id, expenseId: n.id, categoryId: n.categoryId }); last = { id: n.id, key: '', at: Date.now() }
      return ok(`Added another ${c(amount)} for ${name}${members(b).length ? `, paid by ${nameOf(n.payers[0].memberId)} and shared the same way` : ''}. ${b.kind === 'personal' ? 'It is in My money.' : `“${b.title}” has spent ${c(B().summary(b.id)!.spent)}.`}`, { data: { id: n.id }, card: card(b, [`${name} ${c(amount)}`], 'ok', 'expenses') })
    } catch (x) { return fail(msg(x)) }
  },
  verify: (_p, r) => B().expenses.some((x) => x.id === (r.data as { id: string }).id),
})

// ---------------------------------------------------------------- corrections: always shown and agreed to first, and the original is kept
const say = (e: BudgetExpense) => { const b = B().budgets.find((x) => x.id === e.budgetId)!; return `${e.name}, ${fmt(e.amount, b.currency)}, ${e.date === dayOf() ? 'today' : new Date(`${e.date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, in “${b.title}”` }
/** One expense, or a question. Looks in the budget being talked about first. */
export function resolveExpense(t: Target, budget?: string): { row: BudgetExpense } | { error: ActionResult } {
  const at = pickBudget(budget), here = 'row' in at ? at.row.id : null, live = B().expenses.filter((e) => !B().budgets.find((b) => b.id === e.budgetId)?.archivedAt).sort((a, z) => z.createdAt - a.createdAt)
  if (t.last && !t.name) { const e = lastExpense() ?? live.find((x) => x.budgetId === here); return e ? { row: e } : { error: fail('Which expense do you mean?') } }
  const fits = (l: BudgetExpense[]) => { const n = t.name?.toLowerCase(), same = l.filter((e) => (!t.amount || e.amount === t.amount) && (!n || e.name.toLowerCase() === n)); return same.length ? same : l.filter((e) => (!t.amount || e.amount === t.amount) && (!n || e.name.toLowerCase().includes(n))) }
  const near = fits(live.filter((e) => e.budgetId === here)), hits = near.length ? near : fits(live)
  if (hits.length === 1) return { row: hits[0] }
  if (!hits.length) return { error: fail(`I couldn’t find ${t.name ? `an expense called “${t.name}”` : 'that expense'}${t.amount ? ` for ${fmt(t.amount)}` : ''}.`) }
  const f = hits.find((e) => e.id === lastExpense()?.id); if (f && !t.amount) return { row: f }
  return { error: fail(`Which one?\n${hits.slice(0, 5).map((e) => `• ${say(e)}`).join('\n')}\nSay the amount too, for example “the ${fmt(hits[0].amount, 'INR').replace('₹', '')} ${hits[0].name.toLowerCase()} expense”.`) }
}
const byId = (id: string) => B().expenses.find((e) => e.id === id) ?? (() => { const r = resolveExpense({ name: id }); return 'row' in r ? r.row : undefined })()
export const updateBudgetExpense = defineAction({
  name: 'updateBudgetExpense', group: 'personal', risk: 'high', private: true, description: 'Correct the amount, name or category of an expense (asks first). The original is kept in the history.',
  schema: z.object({ expense: z.string().min(1), amount: z.number().int().positive().optional(), category: z.string().max(40).optional(), name: z.string().max(100).optional() }),
  confirmText: (p) => { const e = byId(p.expense); if (!e) return 'I couldn’t find that expense. Look again?'; const b = B().budgets.find((x) => x.id === e.budgetId)!, n = B().items.filter((i) => i.expenseId === e.id), was = B().categories.find((x) => x.id === e.categoryId)?.name, parts = [p.amount ? `the amount from ${fmt(e.amount, b.currency)} to ${fmt(p.amount, b.currency)}` : '', p.name ? `the name to ${p.name}` : '', p.category ? `the category from ${was} to ${p.category}` : ''].filter(Boolean)
    return `Change ${parts.join(' and ')} for ${say(e)}?${p.amount && n.length ? ` Its ${n.length === 1 ? `${n[0].quantity} × ${fmt(n[0].unitPrice, b.currency)}` : `${n.length} items`} will become one amount.` : ''}${p.amount && e.split.participants.length > 1 ? ' Everyone’s share is worked out again.' : ''} The original stays in the history.` },
  async run(p) {
    await ensure(); const e = byId(p.expense); if (!e) return fail('I couldn’t find that expense.'); const b = B().budgets.find((x) => x.id === e.budgetId)!, c = (n: number) => fmt(n, b.currency)
    try { const n = await B().patchExpense(e.id, { amount: p.amount, name: p.name, category: p.category }, 'bobo'); setBudgetFocus({ budgetId: b.id, expenseId: n.id, categoryId: n.categoryId }); last = { id: n.id, key: '', at: Date.now() }
      return ok(`${n.name} is now ${c(n.amount)}${p.category ? ` under ${B().categories.find((x) => x.id === n.categoryId)?.name}` : ''}. “${b.title}” has spent ${c(B().summary(b.id)!.spent)}.`, { data: { id: n.id, amount: n.amount }, card: card(b, [`${n.name} ${c(n.amount)}`, `Was ${c(e.amount)}`], 'ok', 'expenses') }) } catch (x) { return fail(msg(x)) }
  },
  verify: (_p, r) => { const d = r.data as { id: string; amount: number }; return B().expenses.some((x) => x.id === d.id && x.amount === d.amount) },
})
export const deleteBudgetExpense = defineAction({
  name: 'deleteBudgetExpense', group: 'personal', risk: 'high', private: true, description: 'Take expenses out of a budget (asks first). They stay in the history and can be brought back.',
  schema: z.object({ expenses: z.array(z.string().min(1)).min(1).max(20) }),
  confirmText: (p) => { const l = p.expenses.map(byId).filter((e): e is BudgetExpense => !!e); return l.length ? `Remove ${l.length === 1 ? say(l[0]) : `these ${l.length}?\n${l.map((e) => `• ${say(e)}`).join('\n')}\nRemove them`}? You can bring ${l.length === 1 ? 'it' : 'them'} back from the history.` : 'I couldn’t find that expense. Look again?' },
  async run(p) {
    await ensure(); const l = p.expenses.map(byId).filter((e): e is BudgetExpense => !!e); if (!l.length) return fail('I couldn’t find that expense.'); const b = B().budgets.find((x) => x.id === l[0].budgetId)!
    try { for (const [i, e] of l.entries()) { await B().deleteExpense(e.id, 'bobo'); setPart((i + 1) / l.length) } setBudgetFocus({ expenseId: undefined }); last = null
      return ok(`Removed ${l.map((e) => `${e.name} (${fmt(e.amount, b.currency)})`).join(', ')}. “${b.title}” has now spent ${fmt(B().summary(b.id)!.spent, b.currency)}. The history can bring ${l.length === 1 ? 'it' : 'them'} back.`, { data: { ids: l.map((e) => e.id) }, card: card(b, l.map((e) => `Removed ${e.name} ${fmt(e.amount, b.currency)}`), 'ok', 'history') }) } catch (x) { return fail(msg(x)) }
  },
  verify: (_p, r) => (r.data as { ids: string[] }).ids.every((id) => !B().expenses.some((e) => e.id === id)),
})
export const moveBudgetExpense = defineAction({
  name: 'moveBudgetExpense', group: 'personal', risk: 'high', private: true, description: 'Move an expense to another budget, matching the people by name (asks first).',
  schema: z.object({ expense: z.string().min(1), to: z.string().min(1) }),
  confirmText: (p) => { const e = byId(p.expense); return e ? `Move ${say(e)} to “${p.to}”? Both totals change.` : 'I couldn’t find that expense. Look again?' },
  async run(p) {
    await ensure(); const e = byId(p.expense); if (!e) return fail('I couldn’t find that expense.'); const to = isPersonal(p.to) ? { row: await B().personal() } : pickBudget(p.to); if ('error' in to) return to.error; const from = B().budgets.find((x) => x.id === e.budgetId)!
    try { await B().moveExpense(e.id, to.row.id, 'bobo'); if (to.row.kind !== 'personal') remember(to.row.id); setBudgetFocus({ budgetId: to.row.id, expenseId: e.id }); const c = (b: Budget) => fmt(B().summary(b.id)!.spent, b.currency)
      return ok(`Moved ${e.name} (${fmt(e.amount, from.currency)}) to “${to.row.title}”. “${from.title}” has now spent ${c(from)}, and “${to.row.title}” ${c(to.row)}.`, { data: { id: e.id, to: to.row.id }, card: card(to.row, [`${e.name} ${fmt(e.amount, from.currency)}`], 'ok', 'expenses') }) } catch (x) { return fail(msg(x)) }
  },
  verify: (_p, r) => { const d = r.data as { id: string; to: string }; return B().expenses.some((e) => e.id === d.id && e.budgetId === d.to) },
})
/** The copies in the budget being talked about, or anywhere. */
export function duplicateIds(budget?: string): string[] { const d = duplicates(B()), at = pickBudget(budget), here = 'row' in at ? at.row.id : null, all = [...d.keys()], near = all.filter((id) => B().expenses.find((e) => e.id === id)?.budgetId === here); return near.length ? near : all }

// ---------------------------------------------------------------- the person's own money
export const addMoneyEntry = defineAction({
  name: 'addMoneyEntry', group: 'personal', risk: 'normal', private: true, description: 'Record the person’s own income, starting balance, money lent or borrowed, or money paid back on a loan. Never used for spending.',
  schema: z.object({ kind: z.enum(['income', 'opening', 'lent', 'borrowed', 'got-back', 'paid-back']), amount: z.number().int().positive().optional(), name: z.string().max(80).optional(), person: z.string().max(60).optional() }),
  async run(p) {
    await ensure(); if (!p.amount) return fail(`How much${p.person ? ` did ${p.kind === 'got-back' ? `${p.person} pay back` : `you pay ${p.person} back`}` : ''}? I only record amounts you tell me.`)
    let loanId: string | undefined
    if (p.kind === 'got-back' || p.kind === 'paid-back') { const open = loans(B()).filter((l) => l.left > 0 && l.entry.kind === (p.kind === 'got-back' ? 'lent' : 'borrowed') && sameName(l.entry.person!, p.person ?? '')); if (!open.length) return fail(p.kind === 'got-back' ? `${p.person} doesn’t owe you anything on a loan.` : `You don’t owe ${p.person} anything on a loan.`); loanId = (open.find((l) => l.left >= p.amount!) ?? open[0]).entry.id }
    try {
      const e = await B().addEntry({ kind: p.kind, amount: p.amount, name: p.name, person: p.person, loanId, via: 'bobo' }), me = personalBudget()!, c = (n: number) => fmt(n, me.currency), h = home(B(), me.currency, rangeOf('month')), left = loanId ? loans(B()).find((l) => l.entry.id === loanId)!.left : 0
      const text = { income: `Recorded ${c(e.amount)} of income: ${e.name}. That makes ${c(h.income)} this month.`, opening: `Your starting balance is ${c(e.amount)}.`, lent: `Recorded ${c(e.amount)} lent to ${e.person}.`, borrowed: `Recorded ${c(e.amount)} borrowed from ${e.person}.`, 'got-back': `Recorded ${c(e.amount)} back from ${e.person}. ${left ? `${c(left)} is still to come.` : 'That loan is settled.'}`, 'paid-back': `Recorded ${c(e.amount)} paid back to ${e.person}. ${left ? `You still owe ${c(left)}.` : 'That loan is settled.'}` }[p.kind]
      return ok(`${text}${p.kind === 'income' ? '' : ' It counts as neither income nor spending.'}`, { data: { id: e.id }, card: card(me, [`${e.name} ${c(e.amount)}`]) })
    } catch (x) { return fail(msg(x)) }
  },
  verify: (_p, r) => B().entries.some((e) => e.id === (r.data as { id: string }).id),
})
export const setSpendingLimit = defineAction({
  name: 'setSpendingLimit', group: 'personal', risk: 'normal', private: true, description: 'Set the person’s own spending limit for a month, overall or for one category.',
  schema: z.object({ amount: z.number().int().positive(), category: z.string().max(40).optional() }),
  async run(p) {
    await ensure(); const b = await B().personal(), c = (n: number) => fmt(n, b.currency)
    try {
      if (!p.category) { await B().updateBudget(b.id, { total: p.amount }); return ok(`Your limit is ${c(p.amount)} a month. This month you have spent ${c(B().summary(b.id)!.spent)}.`, { data: { amount: p.amount }, card: card(b, [`Limit ${c(p.amount)} a month`]) }) }
      const have = B().categories.filter((x) => x.budgetId === b.id), cat = have.find((x) => sameName(x.name, p.category!)); const row = cat ? await B().updateCategory(cat.id, { allocated: p.amount }) : await B().addCategory(b.id, p.category, p.amount)
      return ok(`Your ${row.name} limit is ${c(p.amount)} a month. This month: ${c(B().summary(b.id)!.categories.find((x) => x.category.id === row.id)!.spent)}.`, { data: { amount: p.amount, category: row.id }, card: card(b, [`${row.name}: ${c(p.amount)} a month`]) })
    } catch (x) { return fail(msg(x)) }
  },
  verify: (_p, r) => { const d = r.data as { amount: number; category?: string }; return d.category ? B().categories.some((x) => x.id === d.category && x.allocated === d.amount) : personalBudget()?.total === d.amount },
})
export const getMoneySummary = defineAction({
  name: 'getMoneySummary', group: 'personal', risk: 'low', private: true, description: 'The person’s own spending (their share of groups included), income, balance, or who owes them, from the stored records.',
  schema: z.object({ what: z.enum(['spent', 'balance', 'income', 'owed']), range: z.enum(['today', 'week', 'month', 'last', 'all']).optional(), category: z.string().max(40).optional() }),
  async run(p) {
    await ensure(); const me = await B().personal(), cur = me.currency, r = rangeOf(p.range ?? 'month'), h = home(B(), cur, r), c = (n: number) => fmt(n, cur), when = r.id === 'all' ? 'in total' : r.label.toLowerCase()
    if (p.what === 'owed') { const o = owing(B(), cur), up = o.filter((x) => x.amount > 0); return ok(up.length ? `You are owed ${c(h.owedToMe)}:\n${up.map((x) => `• ${x.name}: ${c(x.amount)} (${x.from})`).join('\n')}${h.iOwe ? `\nYou owe ${c(h.iOwe)}.` : ''}` : `Nobody owes you anything.${h.iOwe ? ` You owe ${c(h.iOwe)}.` : ''}`, { card: card(me, up.length ? up.map((x) => `${x.name} ${c(x.amount)}`) : ['Nothing owed to you'], 'info') }) }
    if (p.what === 'balance') return h.balance === null ? ok('I can’t work out a balance yet, because no income or starting balance is recorded. Say “I got salary 50000”, or add a starting balance in My money.', { card: card(me, ['No income recorded'], 'info') }) : ok(`You have ${c(h.balance)} available${h.saved ? `, with ${c(h.saved)} more put aside in savings` : ''}. That is everything recorded coming in minus everything recorded going out.`, { card: card(me, [`Available ${c(h.balance)}`]) })
    if (p.what === 'income') return ok(h.income ? `You received ${c(h.income)} ${when}.` : `No income is recorded ${when}.`, { card: card(me, [`Income ${c(h.income)}`]) })
    const q = p.category?.toLowerCase().replace(/^(?:the|my)\s+/, ''), rows = q ? h.mine.filter((m) => { const k = B().categories.find((x) => x.id === m.expense.categoryId)?.name.toLowerCase() ?? ''; return k.includes(q) || q.includes(k) || m.expense.name.toLowerCase().includes(q) }) : h.mine, sum = rows.reduce((n, m) => n + m.amount, 0)
    if (!rows.length) return ok(`Nothing is recorded${q ? ` for ${q}` : ''} ${when}.`, { card: card(me, ['Nothing recorded'], 'info') })
    const own = rows.filter((m) => m.own).reduce((n, m) => n + m.amount, 0)
    return ok(`You spent ${c(sum)}${q ? ` on ${q}` : ''} ${when}${own !== sum ? `: ${c(own)} of your own and ${c(sum - own)} as your share in groups` : ''}. ${q ? rows.slice(0, 6).map((m) => `${m.expense.name} ${c(m.amount)}`).join(', ') : byCategory(B(), rows).slice(0, 5).map((s) => `${s.name} ${c(s.amount)}`).join(', ')}.${h.unknown.length ? ` I left out “${h.unknown[0].title}” because I don’t know which participant is you.` : ''}`, { data: { total: sum }, card: card(me, [`Spent ${c(sum)}`]) })
  },
})
export const addBudgetExpenseItems = defineAction({
  name: 'addBudgetExpenseItems', group: 'personal', risk: 'normal', private: true, description: 'Add items (name, quantity, unit price) to an existing expense and recalculate its total and everyone’s share.',
  schema: z.object({ expense: z.string().optional(), items: z.array(ItemSchema).min(1).max(60), budget: z.string().optional() }),
  async run(p) {
    await ensure(); const t = pickBudget(p.budget); if ('error' in t) return t.error; const b = t.row
    const mine = B().expenses.filter((e) => e.budgetId === b.id); let e: BudgetExpense | undefined
    if (p.expense?.trim()) { const q = p.expense.toLowerCase().trim(), hits = mine.filter((x) => x.name.toLowerCase() === q); const loose = hits.length ? hits : mine.filter((x) => x.name.toLowerCase().includes(q) || q.includes(x.name.toLowerCase())); if (loose.length > 1) return fail(`Which expense: ${loose.slice(0, 5).map((x) => x.name).join(', ')}?`); e = loose[0]; if (!e) return fail(`I couldn’t find an expense called “${p.expense}” in “${b.title}”.`) }
    else { const f = budgetFocus().expenseId; e = mine.find((x) => x.id === f); if (!e) return fail('Which expense should I add the items to?') }
    try { const r = await B().addExpenseItems(e.id, p.items); remember(b.id); setBudgetFocus({ expenseId: r.id }); const c = (n: number) => fmt(n, b.currency)
      return ok(`Added ${p.items.length} item${p.items.length === 1 ? '' : 's'} to ${r.name}. It now totals ${c(r.amount)}${r.discount || r.charges ? ' (with the discount and charges kept)' : ''}, and everyone’s share was recalculated.`, { data: { id: r.id }, card: card(b, [`${r.name} ${c(r.amount)}`], 'ok', 'expenses') }) } catch (x) { return fail(msg(x)) }
  },
  verify: (_p, r) => B().expenses.some((x) => x.id === (r.data as { id: string }).id),
})
export const recordBudgetSettlement = defineAction({
  name: 'recordBudgetSettlement', group: 'personal', risk: 'normal', private: true, description: 'Record a reimbursement: money one participant actually paid to another to settle a balance.',
  schema: z.object({ from: z.string().min(1), to: z.string().min(1), amount: z.number().int().positive().optional(), budget: z.string().optional(), note: z.string().max(200).optional() }),
  async run(p0) {
    await ensure(); const t = pickBudget(p0.budget); if ('error' in t) return t.error; const f = pickPerson(t.row, p0.from); if ('error' in f) return f.error; const to = pickPerson(t.row, p0.to); if ('error' in to) return to.error
    if (!p0.amount) return fail(`How much did ${f.row.name} pay ${to.row.name}? I only record amounts you tell me.`)
    const p = { ...p0, amount: p0.amount }
    try { const x = await B().recordSettlement({ budgetId: t.row.id, fromId: f.row.id, toId: to.row.id, amount: p.amount, note: p.note, via: 'bobo' }); remember(t.row.id); const c = (n: number) => fmt(n, t.row.currency)
      const left = B().summary(t.row.id)!.balances.find((r) => r.member.id === f.row.id)!
      return ok(`Recorded ${c(p.amount)} from ${f.row.name} to ${to.row.name}. ${left.net < 0 ? `${f.row.name} still owes ${c(-left.net)} in total.` : left.net === 0 ? `${f.row.name} is all settled.` : `${f.row.name} is now owed ${c(left.net)}.`}`, { data: { id: x.id }, card: card(t.row, [`${f.row.name} → ${to.row.name} ${c(p.amount)}`], 'ok', 'settle') }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => B().settlements.some((x) => x.id === (r.data as { id: string }).id),
})
export const getBudgetStatus = defineAction({
  name: 'getBudgetStatus', group: 'personal', risk: 'low', private: true, description: 'Answer from the stored records: pending contributions, who has not contributed, collected, expenses (all, by category, or paid by a person), who owes whom, what one person spent or is owed, who spent most, the biggest category, pending repayments, or the budget summary.',
  schema: z.object({ what: z.enum(['pending', 'unpaid', 'collected', 'expenses', 'summary', 'paidBy', 'owedToMe', 'balances', 'personSpent', 'most', 'owedTo', 'owes', 'period', 'topCategory', 'left', 'repayments']), range: z.enum(['today', 'week', 'month', 'last', 'all']).optional(), category: z.string().optional(), person: z.string().optional(), budget: z.string().optional() }),
  async run(p) {
    await ensure(); const t = pickBudget(p.budget); if ('error' in t) return t.error; remember(t.row.id)
    const b = t.row, s = B().summary(b.id)!, c = (n: number) => fmt(n, b.currency), has = s.rows.length > 0
    const when = p.range && p.range !== 'all' ? ` ${rangeOf(p.range).label.toLowerCase()}` : '', r = rangeOf((p.range ?? 'all') as RangeId)
    if (p.what === 'personSpent' || p.what === 'owedTo' || p.what === 'owes') {
      if (!p.person) return fail('Who do you mean?'); const w = pickPerson(b, p.person); if ('error' in w) return w.error; setBudgetFocus({ memberId: w.row.id }); const who = w.row.name, x = personStats(B(), b.id, w.row.id)!, open = debts(B(), b.id).open
      if (p.what === 'personSpent') { const f = p.range ? budgetFacts(B(), b.id, r).people.find((y) => y.member.id === w.row.id) : undefined, paid = f?.paid ?? x.paid, share = f?.share ?? x.share
        return ok(`${who} paid ${c(paid)} in “${b.title}”${when}. ${who}’s own share of the spending is ${c(share)}${p.range ? '' : ` (${c(x.personal)} just for ${who}, ${c(x.shared)} shared)`}.${x.net ? x.net > 0 ? ` Others still owe ${who} ${c(x.net)}.` : ` ${who} still owes ${c(-x.net)}.` : ''}`, { data: { paid, share }, card: card(b, [`Paid ${c(paid)}`, `Own share ${c(share)}`], 'ok', 'people') }) }
      const list = open.filter((o) => (p.what === 'owedTo' ? o.to : o.from) === w.row.id)
      if (!list.length) return ok(p.what === 'owedTo' ? `Nobody owes ${who} anything in “${b.title}”.` : `${who} doesn’t owe anything in “${b.title}”.`, { card: card(b, ['All settled'], 'ok', 'settle') })
      const sum = list.reduce((n, o) => n + o.amount, 0); return ok(p.what === 'owedTo' ? `${who} is owed ${c(sum)} in “${b.title}”:\n${list.map((o) => `• ${nameOf(o.from)}: ${c(o.amount)}`).join('\n')}` : `${who} owes ${c(sum)} in “${b.title}”:\n${list.map((o) => `• ${nameOf(o.to)}: ${c(o.amount)}`).join('\n')}`, { data: { sum }, card: card(b, list.map((o) => `${nameOf(o.from)} → ${nameOf(o.to)} ${c(o.amount)}`), 'info', 'settle') })
    }
    if (p.what === 'most') {
      const l = budgetFacts(B(), b.id, r).people.filter((x) => x.paid).sort((x, y) => y.paid - x.paid); if (!l.length) return ok(`Nobody has paid for anything in “${b.title}”${when}.`, { card: card(b, ['No payments yet'], 'info') })
      const top = l.filter((x) => x.paid === l[0].paid); return ok(`${top.map((x) => x.member.name).join(' and ')} paid the most in “${b.title}”${when}: ${c(l[0].paid)}.${l.length > top.length ? ` Then ${l.slice(top.length).map((x) => `${x.member.name} ${c(x.paid)}`).join(', ')}.` : ''}`, { data: { top: top.map((x) => x.member.name) }, card: card(b, l.map((x) => `${x.member.name} ${c(x.paid)}`), 'ok', 'people') })
    }
    if (p.what === 'topCategory') { const l = budgetFacts(B(), b.id, r).categories; if (!l.length) return ok(`Nothing is spent in “${b.title}”${when}.`, { card: card(b, ['Nothing spent'], 'info') }); const all = l.reduce((n, x) => n + x.amount, 0); return ok(`${l[0].name} takes the most in “${b.title}”${when}: ${c(l[0].amount)}, ${Math.round((l[0].amount / all) * 100)}% of the ${c(all)} spent.${l.length > 1 ? ` Then ${l.slice(1, 4).map((x) => `${x.name} ${c(x.amount)}`).join(', ')}.` : ''}`, { card: card(b, l.slice(0, 4).map((x) => `${x.name} ${c(x.amount)}`), 'ok', 'categories') }) }
    if (p.what === 'left') return ok(!b.total ? `“${b.title}” has no amount set, so there is nothing to compare with. ${c(s.spent)} is spent so far.` : s.overBudget ? `“${b.title}” is ${c(-s.remainingBudget)} over its ${c(b.total)}. ${c(s.spent)} is spent.` : `${c(s.remainingBudget)} is left of the ${c(b.total)} in “${b.title}”. ${c(s.spent)} is spent.`, { card: card(b, [`Spent ${c(s.spent)}`, ...(b.total ? [`Left ${c(s.remainingBudget)}`] : [])], s.overBudget ? 'warn' : 'ok') })
    if (p.what === 'period') { const l = ledger(B(), b.id, fmt).filter((x) => x.kind === 'expense' && x.date >= r.from && x.date <= r.to), sum = l.reduce((n, x) => n + x.amount, 0); return l.length ? ok(`${c(sum)} spent in “${b.title}”${when}:\n${l.slice(0, 12).map((x) => `• ${x.name} ${c(x.amount)}${has ? `, ${x.by}` : ''}${x.time ? `, ${x.time}` : ''}`).join('\n')}${l.length > 12 ? `\nand ${l.length - 12} more.` : ''}`, { data: { total: sum }, card: card(b, l.slice(0, 4).map((x) => `${x.name} ${c(x.amount)}`), 'ok', 'expenses') }) : ok(`No expenses in “${b.title}”${when}.`, { card: card(b, ['Nothing spent'], 'info', 'expenses') }) }
    if (p.what === 'repayments') { const d = debts(B(), b.id); if (!d.open.length) return ok(`Nothing is pending in “${b.title}”. Everyone is settled.`, { card: card(b, ['All settled'], 'ok', 'settle') }); return ok(`${c(d.open.reduce((n, o) => n + o.amount, 0))} is still to be repaid in “${b.title}”:\n${d.open.map((o) => { const part = d.direct && d.pairs.find((y) => y.from === o.from && y.to === o.to)?.repaid; return `• ${nameOf(o.from)} owes ${nameOf(o.to)} ${c(o.amount)}${part ? ` (${c(part)} already repaid)` : ''}` }).join('\n')}`, { data: { people: [...new Set(d.open.map((o) => nameOf(o.from)))] }, card: card(b, d.open.map((o) => `${nameOf(o.from)} → ${nameOf(o.to)} ${c(o.amount)}`), 'warn', 'settle') }) }
    if (p.what === 'balances' || p.what === 'owedToMe') {
      const lent = p.what === 'owedToMe' && !p.budget ? owing(B(), b.currency).filter((o) => o.amount > 0 && o.budgetId !== b.id) : [], also = lent.length ? `\nElsewhere: ${lent.map((o) => `${o.name} ${c(o.amount)} (${o.from})`).join(', ')}.` : ''
      if (s.balances.length < 2) return ok(`“${b.title}” has fewer than two participants, so nobody owes anybody.`)
      if (p.what === 'owedToMe') {
        const me = s.balances.find((r) => r.member.id === b.selfId); if (!me) return fail(`I don’t know which participant is you in “${b.title}”. Tell me who you are: ${s.balances.map((r) => r.member.name).join(', ')}.`)
        const owing = s.transfers.filter((x) => x.to === me.member.id)
        if (me.net <= 0) return ok(me.net < 0 ? `Nobody owes you anything; you owe ${c(-me.net)} in total.${also}` : `Nobody owes you anything in this budget.${also}`, { card: card(b, ['Nothing owed to you'], 'info', 'settle') })
        return ok(`You are owed ${c(me.net)} in “${b.title}”:\n${owing.map((x) => `• ${nameOf(x.from)}: ${c(x.amount)}`).join('\n')}${also}`, { data: { owed: me.net }, card: card(b, owing.map((x) => `${nameOf(x.from)} ${c(x.amount)}`), 'ok', 'settle') })
      }
      const lines = s.balances.filter((r) => r.net !== 0).map((r) => `${r.member.name}: ${r.net < 0 ? `owes ${c(-r.net)}` : `is owed ${c(r.net)}`}`)
      if (!lines.length) return ok(`Everyone is square in “${b.title}”.`, { card: card(b, ['All settled'], 'ok', 'settle') })
      return ok(`Balances in “${b.title}”:\n${lines.map((l) => `• ${l}`).join('\n')}${s.transfers.length ? `\nTo settle: ${s.transfers.map((x) => `${nameOf(x.from)} pays ${nameOf(x.to)} ${c(x.amount)}`).join('; ')}.` : ''}`, { data: { lines }, card: card(b, lines, 'info', 'settle') })
    }
    if (p.what === 'paidBy') {
      if (!p.person) return fail('Whose payments should I show?'); const w = pickPerson(b, p.person); if ('error' in w) return w.error; setBudgetFocus({ memberId: w.row.id })
      const mine = B().expenses.filter((e) => e.budgetId === b.id && e.payers.some((x) => x.memberId === w.row.id)); if (!mine.length) return ok(`${w.row.name} hasn’t paid for any expenses in “${b.title}”.`)
      const total = mine.reduce((a, e) => a + (e.payers.find((x) => x.memberId === w.row.id)?.amount ?? 0), 0)
      return ok(`${w.row.name} paid ${c(total)} across ${mine.length} expense${mine.length === 1 ? '' : 's'} in “${b.title}”: ${mine.map((e) => `${e.name} ${c(e.payers.find((x) => x.memberId === w.row.id)!.amount)}`).join(', ')}.`, { data: { total }, card: card(b, mine.map((e) => `${e.name} ${c(e.amount)}`), 'ok', 'expenses') })
    }
    if (p.what !== 'expenses' && p.what !== 'summary' && !has) return ok(`“${b.title}” has no participants, so nothing is collected or outstanding. Spent ${c(s.spent)}${b.total ? ` of ${c(b.total)}` : ''}.`, { card: card(b, [`Spent ${c(s.spent)}`], 'info') })
    if (p.what === 'pending') return ok(`${c(s.pending)} in contributions is outstanding on “${b.title}”: ${c(s.collected)} collected of ${c(s.expected)} expected${s.pending ? `, ${s.pendingCount + s.partialCount} still to contribute` : ''}.`, { card: card(b, [`Collected ${c(s.collected)}`, `Outstanding ${c(s.pending)}`], s.pending ? 'warn' : 'ok', 'people') })
    if (p.what === 'collected') return ok(`${c(s.collected)} collected on “${b.title}” of ${c(s.expected)} expected. The fund paid ${c(s.fundSpent)}, so ${c(s.cashOnHand)} is in hand.`, { card: card(b, [`Collected ${c(s.collected)}`, `In hand ${c(s.cashOnHand)}`], 'ok', 'people') })
    if (p.what === 'unpaid') {
      const owing = s.rows.filter((r) => r.remaining > 0); if (!owing.length) return ok(`Everyone on “${b.title}” has contributed in full.`, { card: card(b, ['All contributed'], 'ok', 'people') })
      const lines = owing.map((r) => `${r.member.name}: ${c(r.remaining)}${r.status === 'partial' ? ` (paid ${c(r.paid)})` : ''}`)
      return ok(`${owing.length} of ${s.rows.length} still owe a contribution on “${b.title}”:\n${lines.map((l) => `• ${l}`).join('\n')}`, { data: { people: owing.map((r) => r.member.name) }, card: card(b, lines, 'warn', 'people') })
    }
    if (p.what === 'expenses') {
      const all = B().expenses.filter((e) => e.budgetId === b.id)
      if (p.category) {
        const fc = budgetFocus().categoryId, q = p.category === '@focus' ? (B().categories.find((x) => x.id === fc)?.name ?? '') : p.category.toLowerCase().trim()
        if (!q) return fail('Which category do you mean?')
        const cats = B().categories.filter((x) => x.budgetId === b.id), want = cats.filter((x) => x.name.toLowerCase().includes(q.toLowerCase()) || q.toLowerCase().includes(x.name.toLowerCase())).map((x) => x.id)
        const hit = all.filter((e) => want.includes(e.categoryId) || e.name.toLowerCase().includes(q.toLowerCase()))
        if (!hit.length) return ok(`I don’t see any expenses for “${q}” in “${b.title}”.${s.byCategory.length ? ` Categories with spending: ${s.byCategory.map((x) => x.category).join(', ')}.` : ''}`)
        const sum = hit.reduce((a, e) => a + e.amount, 0); const cat = cats.find((x) => want.includes(x.id)); if (cat) setBudgetFocus({ categoryId: cat.id })
        return ok(`${c(sum)} on ${cat?.name ?? q} in “${b.title}” (${hit.length} expense${hit.length === 1 ? '' : 's'}): ${hit.map((e) => `${e.name} ${c(e.amount)}`).join(', ')}.${cat?.allocated ? ` That is ${c(cat.allocated - sum >= 0 ? cat.allocated - sum : sum - cat.allocated)} ${cat.allocated - sum >= 0 ? 'left of' : 'over'} its ${c(cat.allocated)} plan.` : ''}`, { data: { total: sum }, card: card(b, [`${cat?.name ?? q}: ${c(sum)}`], 'ok', 'categories') })
      }
      if (!all.length) return ok(`No expenses in “${b.title}” yet.`)
      return ok(`${c(s.spent)} spent in “${b.title}” across ${all.length} expense${all.length === 1 ? '' : 's'}. ${s.byCategory.map((x) => `${x.category} ${c(x.amount)}`).join(', ')}. ${!b.total ? '' : s.overBudget ? `That is ${c(-s.remainingBudget)} over the budget.` : `${c(s.remainingBudget)} of the budget is left.`}`, { data: { total: s.spent }, card: card(b, s.byCategory.map((x) => `${x.category}: ${c(x.amount)}`), s.overBudget ? 'warn' : 'ok', 'expenses') })
    }
    return ok(!b.total ? `“${b.title}” has spent ${c(s.spent)}. No amount is set for it.` : `“${b.title}”: budget ${c(b.total)}, spent ${c(s.spent)}, ${s.overBudget ? `${c(-s.remainingBudget)} over` : `${c(s.remainingBudget)} left`}.${has ? ` Contributions: ${c(s.collected)} of ${c(s.expected)} collected, ${c(s.pending)} outstanding.` : ''}${s.reimbursed ? ` Reimbursed between people: ${c(s.reimbursed)}.` : ''}`, { card: card(b, [`Budget ${c(b.total)}`, `Spent ${c(s.spent)}`, ...(has ? [`Collected ${c(s.collected)}`, `Outstanding ${c(s.pending)}`] : [])], s.overBudget ? 'warn' : 'ok') })
  },
})
export const BUDGET_ACTIONS = [repeatBudgetExpense, updateBudgetExpense, deleteBudgetExpense, moveBudgetExpense, addMoneyEntry, setSpendingLimit, getMoneySummary, createBudget, setBudgetSelf, addBudgetParticipant, addBudgetCategory, recordBudgetPayment, addBudgetExpense, addBudgetExpenseItems, recordBudgetSettlement, getBudgetStatus]
