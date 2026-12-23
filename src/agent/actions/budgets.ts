/** Bobo's capabilities for budgets. Every answer is read from the stored records; nothing is estimated or remembered separately. */
import { z } from 'zod'
import { budgetFocus, setBudgetFocus } from '@/budgets/focus'
import { fmt, splitEvenly, sameName } from '@/budgets/logic'
import { useBudgets, type ItemInput } from '@/budgets/store'
import { DEFAULT_CATEGORIES, type Budget, type BudgetExpense, type BudgetMember } from '@/budgets/types'
import { pageContext } from '../page/context'
import { defineAction, fail, ok, type ActionResult } from './types'

const B = () => useBudgets.getState()
const ensure = async () => { if (!B().loaded) await B().load() }
const msg = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.')
const LINK = '/notes?tab=budget'
const link = (b: Budget, v?: string) => `${LINK}&b=${b.id}${v ? `&v=${v}` : ''}`
let recent: { id: string; at: number } | null = null
const remember = (id: string) => { recent = { id, at: Date.now() }; setBudgetFocus({ budgetId: id }) }

/** An expense Bobo started to record but is missing something essential for. The next message can supply it. */
export interface PendingExpense { budget?: string; name: string; amount?: number; items?: ItemInput[]; category?: string; paidBy?: string[] | 'fund'; split?: string[] | 'everyone'; method?: string; ask: 'amount' | 'payer'; at: number }
let pending: PendingExpense | null = null
export const getPendingExpense = () => (pending && Date.now() - pending.at < 5 * 60_000 ? pending : null)
export const clearPendingExpense = () => { pending = null }

/** name → the one open on screen → the one just discussed → the only active budget. Several candidates are asked about, never guessed. */
export function pickBudget(query?: string): { row: Budget } | { error: ActionResult } {
  const all = B().budgets.filter((b) => !b.archivedAt)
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
  const hit = ms.filter((m) => sameName(m.name, q)); const loose = hit.length ? hit : ms.filter((m) => m.name.toLowerCase().startsWith(n) || m.name.toLowerCase().includes(n))
  if (loose.length === 1) return { row: loose[0] }
  if (!loose.length) return { error: fail(ms.length ? `${q} isn’t on “${b.title}”. People on it: ${ms.map((m) => m.name).join(', ')}.` : `“${b.title}” has no participants yet.`) }
  return { error: fail(`Which ${q}: ${loose.map((m) => m.name).join(', ')}?`) }
}
const card = (b: Budget, lines: string[], tone: 'ok' | 'warn' | 'info' = 'ok', view?: string) => ({ kind: 'budget', title: b.title, lines, link: link(b, view), tone })
const nameOf = (id: string | null) => (id ? B().members.find((m) => m.id === id)?.name ?? '?' : 'the shared fund')

export const createBudget = defineAction({
  name: 'createBudget', group: 'personal', risk: 'normal', description: 'Create a budget with a total, optional participants (equal split) and a purpose. It starts with the common categories, which can be changed.',
  schema: z.object({ title: z.string().max(80).optional(), purpose: z.string().max(40).optional(), total: z.number().int().positive(), currency: z.string().optional(), members: z.array(z.string().max(60)).max(60).optional() }),
  async run(p) {
    await ensure()
    try {
      const b = await B().createBudget({ title: p.title || 'Budget', purpose: p.purpose, total: p.total, currency: p.currency ?? 'INR', members: p.members ?? [], categories: [...DEFAULT_CATEGORIES] }); remember(b.id)
      const s = B().summary(b.id)!, who = s.rows.length
      return ok(`Created “${b.title}” with a budget of ${fmt(b.total, b.currency)}${who ? `, split between ${who} (${fmt(s.perPerson!, b.currency)} each)` : ' (just you for now)'}. It starts with the usual categories; say “add a Gifts category” for your own.${who ? ' Tell me who you are, for example “I am Name”, so I can answer “who owes me”.' : ''}`, { data: { id: b.id }, card: card(b, [`Budget ${fmt(b.total, b.currency)}`]) })
    } catch (e) { return fail(msg(e)) }
  },
  verify: async (_p, r) => !!(await (await import('@/db/db')).getDb().then((d) => d.get('budgets', (r.data as { id: string }).id))),
})
export const setBudgetSelf = defineAction({
  name: 'setBudgetSelf', group: 'personal', risk: 'low', description: 'Record which participant of a budget is the user, so “who owes me” can be answered.',
  schema: z.object({ person: z.string().min(1), budget: z.string().optional() }),
  async run(p) {
    await ensure(); const t = pickBudget(p.budget); if ('error' in t) return t.error; const w = pickPerson(t.row, p.person); if ('error' in w) return w.error
    try { await B().setSelf(t.row.id, w.row.id); remember(t.row.id); return ok(`Got it: you are ${w.row.name} in “${t.row.title}”.`, { data: { id: w.row.id } }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => B().budgets.some((b) => b.selfId === (r.data as { id: string }).id),
})
export const addBudgetParticipant = defineAction({
  name: 'addBudgetParticipant', group: 'personal', risk: 'high', description: 'Add a participant to a budget. On an equal split this changes what everyone owes (asks first); recorded payments never change.',
  schema: z.object({ name: z.string().min(1).max(60), budget: z.string().optional() }),
  confirmText: (p) => { const t = pickBudget(p.budget); if ('error' in t) return `Add ${p.name}?`; const n = members(t.row).length, b = t.row; return t.row.split === 'equal' && n ? `Adding ${p.name} changes everyone’s share from ${fmt(splitEvenly(b.total, n)[0], b.currency)} to ${fmt(splitEvenly(b.total, n + 1)[0], b.currency)}. Payments already recorded stay as they are. Add them?` : `Add ${p.name} to “${b.title}”?` },
  async run(p) {
    await ensure(); const t = pickBudget(p.budget); if ('error' in t) return t.error
    try { const m = await B().addMember(t.row.id, p.name); remember(t.row.id); const s = B().summary(t.row.id)!; return ok(`Added ${m.name} to “${t.row.title}”.${s.perPerson !== null ? ` Each contribution target is now ${fmt(s.perPerson, t.row.currency)}.` : ''}`, { data: { id: m.id }, card: card(t.row, [`${s.rows.length} participants`]) }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => B().members.some((m) => m.id === (r.data as { id: string }).id),
})
export const addBudgetCategory = defineAction({
  name: 'addBudgetCategory', group: 'personal', risk: 'normal', description: 'Add a category to a budget, optionally with a planned amount.',
  schema: z.object({ name: z.string().min(1).max(40), planned: z.number().int().positive().optional(), budget: z.string().optional() }),
  async run(p) {
    await ensure(); const t = pickBudget(p.budget); if ('error' in t) return t.error
    try { const c = await B().addCategory(t.row.id, p.name, p.planned ?? 0); remember(t.row.id); setBudgetFocus({ categoryId: c.id }); return ok(`Added the ${c.name} category to “${t.row.title}”${c.allocated ? `, planned at ${fmt(c.allocated, t.row.currency)}` : ''}.`, { data: { id: c.id }, card: card(t.row, [c.name], 'ok', 'categories') }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => B().categories.some((c) => c.id === (r.data as { id: string }).id),
})
export const recordBudgetPayment = defineAction({
  name: 'recordBudgetPayment', group: 'personal', risk: 'normal', description: 'Record a contribution from a participant into the shared fund (not an expense). Without an amount it records their whole remaining target.',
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
export const addBudgetExpense = defineAction({
  name: 'addBudgetExpense', group: 'personal', risk: 'normal', description: 'Add an expense with optional items, who paid the merchant and who shares it. Asks for the amount, and for the payer when the budget has participants.',
  schema: z.object({ name: z.string().min(1).max(100), amount: z.number().int().positive().optional(), items: z.array(ItemSchema).max(60).optional(), category: z.string().max(40).optional(), method: z.string().max(40).optional(),
    paidBy: z.union([z.array(z.string()), z.literal('fund')]).optional(), split: z.union([z.array(z.string()), z.literal('everyone')]).optional(), budget: z.string().optional() }),
  async run(p) {
    await ensure(); const t = pickBudget(p.budget); if ('error' in t) return t.error; const b = t.row, ms = members(b), c = (n: number) => fmt(n, b.currency)
    const draft = (ask: PendingExpense['ask']): PendingExpense => ({ budget: b.title, name: p.name, amount: p.amount, items: p.items, category: p.category, paidBy: p.paidBy, split: p.split, method: p.method, ask, at: Date.now() })
    if (!p.amount && !p.items?.length) { pending = draft('amount'); return fail(`How much was the ${p.name.toLowerCase()} expense?`, { data: { asked: 'amount' } }) }
    if (ms.length && !p.paidBy) { pending = draft('payer'); return fail(`Who paid for ${p.name}? ${ms.map((m) => m.name).join(', ')}, or the shared fund.`, { data: { asked: 'payer' } }) }
    const find = (n: string) => pickPerson(b, n)
    const payNames = p.paidBy && p.paidBy !== 'fund' ? p.paidBy : []; const payers: BudgetMember[] = []
    for (const n of payNames) { const w = find(n); if ('error' in w) return w.error; payers.push(w.row) }
    let participants = ms.map((m) => m.id)
    if (Array.isArray(p.split)) { participants = []; for (const n of p.split) { const w = find(n); if ('error' in w) return w.error; participants.push(w.row.id) } }
    const total = p.items?.length ? undefined : p.amount
    const items = p.items?.map((i) => ({ ...i }))
    const sub = items ? items.reduce((s, i) => s + Math.round(i.quantity * i.unitPrice), 0) : total!
    const catName = p.category === '@focus' || !p.category ? (budgetFocus().categoryId ? B().categories.find((x) => x.id === budgetFocus().categoryId)?.name : undefined) ?? p.category ?? 'Other' : p.category
    try {
      const e = await B().saveExpense({ budgetId: b.id, name: p.name, category: catName === '@focus' ? 'Other' : catName, items, subtotal: items ? undefined : total, method: p.method,
        payers: payers.length ? payers.map((m, i) => ({ memberId: m.id, amount: splitEvenly(sub, payers.length)[i] })) : undefined, split: ms.length ? { method: 'equal', participants } : undefined })
      remember(b.id); setBudgetFocus({ expenseId: e.id, categoryId: e.categoryId }); pending = null
      const s = B().summary(b.id)!, cat = B().categories.find((x) => x.id === e.categoryId)?.name
      const who = e.payers.map((x) => nameOf(x.memberId)).join(' and '), share = ms.length ? `, shared ${participants.length === ms.length ? 'equally by everyone' : `equally by ${participants.map(nameOf).join(', ')}`}` : ''
      return ok(`Added ${e.name} (${cat}), ${c(e.amount)}, paid by ${who}${share}. Spent so far ${c(s.spent)} of ${c(b.total)}; ${s.overBudget ? `${c(-s.remainingBudget)} over budget` : `${c(s.remainingBudget)} left`}.${!p.category ? ' I put it under “' + cat + '”; say “move it to Food” style edits in the app if that is wrong.' : ''}`, { data: { id: e.id }, card: card(b, [`${e.name} ${c(e.amount)}`, `Paid by ${who}`, `Left ${c(s.remainingBudget)}`], s.overBudget ? 'warn' : 'ok', 'expenses') })
    } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => !(r.data as { id?: string } | undefined)?.id || B().expenses.some((x) => x.id === (r.data as { id: string }).id),
})
export const addBudgetExpenseItems = defineAction({
  name: 'addBudgetExpenseItems', group: 'personal', risk: 'normal', description: 'Add items (name, quantity, unit price) to an existing expense and recalculate its total and everyone’s share.',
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
  name: 'recordBudgetSettlement', group: 'personal', risk: 'normal', description: 'Record a reimbursement: money one participant actually paid to another to settle a balance.',
  schema: z.object({ from: z.string().min(1), to: z.string().min(1), amount: z.number().int().positive().optional(), budget: z.string().optional(), note: z.string().max(200).optional() }),
  async run(p0) {
    await ensure(); const t = pickBudget(p0.budget); if ('error' in t) return t.error; const f = pickPerson(t.row, p0.from); if ('error' in f) return f.error; const to = pickPerson(t.row, p0.to); if ('error' in to) return to.error
    if (!p0.amount) return fail(`How much did ${f.row.name} pay ${to.row.name}? I only record amounts you tell me.`)
    const p = { ...p0, amount: p0.amount }
    try { const x = await B().recordSettlement({ budgetId: t.row.id, fromId: f.row.id, toId: to.row.id, amount: p.amount, note: p.note }); remember(t.row.id); const c = (n: number) => fmt(n, t.row.currency)
      const left = B().summary(t.row.id)!.balances.find((r) => r.member.id === f.row.id)!
      return ok(`Recorded ${c(p.amount)} from ${f.row.name} to ${to.row.name}. ${left.net < 0 ? `${f.row.name} still owes ${c(-left.net)} in total.` : left.net === 0 ? `${f.row.name} is all settled.` : `${f.row.name} is now owed ${c(left.net)}.`}`, { data: { id: x.id }, card: card(t.row, [`${f.row.name} → ${to.row.name} ${c(p.amount)}`], 'ok', 'settle') }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => B().settlements.some((x) => x.id === (r.data as { id: string }).id),
})
export const getBudgetStatus = defineAction({
  name: 'getBudgetStatus', group: 'personal', risk: 'low', description: 'Answer from the stored records: pending contributions, who has not contributed, collected, expenses (all, by category, or paid by a person), who owes whom, or the budget summary.',
  schema: z.object({ what: z.enum(['pending', 'unpaid', 'collected', 'expenses', 'summary', 'paidBy', 'owedToMe', 'balances']), category: z.string().optional(), person: z.string().optional(), budget: z.string().optional() }),
  async run(p) {
    await ensure(); const t = pickBudget(p.budget); if ('error' in t) return t.error; remember(t.row.id)
    const b = t.row, s = B().summary(b.id)!, c = (n: number) => fmt(n, b.currency), has = s.rows.length > 0
    if (p.what === 'balances' || p.what === 'owedToMe') {
      if (s.balances.length < 2) return ok(`“${b.title}” has fewer than two participants, so nobody owes anybody.`)
      if (p.what === 'owedToMe') {
        const me = s.balances.find((r) => r.member.id === b.selfId); if (!me) return fail(`I don’t know which participant is you in “${b.title}”. Tell me who you are: ${s.balances.map((r) => r.member.name).join(', ')}.`)
        const owing = s.transfers.filter((x) => x.to === me.member.id)
        if (me.net <= 0) return ok(me.net < 0 ? `Nobody owes you anything; you owe ${c(-me.net)} in total.` : 'Nobody owes you anything in this budget.', { card: card(b, ['Nothing owed to you'], 'info', 'settle') })
        return ok(`You are owed ${c(me.net)} in “${b.title}”:\n${owing.map((x) => `• ${nameOf(x.from)}: ${c(x.amount)}`).join('\n')}`, { data: { owed: me.net }, card: card(b, owing.map((x) => `${nameOf(x.from)} ${c(x.amount)}`), 'ok', 'settle') })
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
    if (p.what !== 'expenses' && p.what !== 'summary' && !has) return ok(`“${b.title}” has no participants, so nothing is collected or outstanding. Spent ${c(s.spent)} of ${c(b.total)}.`, { card: card(b, [`Spent ${c(s.spent)}`], 'info') })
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
      return ok(`${c(s.spent)} spent in “${b.title}” across ${all.length} expense${all.length === 1 ? '' : 's'}. ${s.byCategory.map((x) => `${x.category} ${c(x.amount)}`).join(', ')}. ${s.overBudget ? `That is ${c(-s.remainingBudget)} over the budget.` : `${c(s.remainingBudget)} of the budget is left.`}`, { data: { total: s.spent }, card: card(b, s.byCategory.map((x) => `${x.category}: ${c(x.amount)}`), s.overBudget ? 'warn' : 'ok', 'expenses') })
    }
    return ok(`“${b.title}”: budget ${c(b.total)}, spent ${c(s.spent)}, ${s.overBudget ? `${c(-s.remainingBudget)} over` : `${c(s.remainingBudget)} left`}.${has ? ` Contributions: ${c(s.collected)} of ${c(s.expected)} collected, ${c(s.pending)} outstanding.` : ''}${s.reimbursed ? ` Reimbursed between people: ${c(s.reimbursed)}.` : ''}`, { card: card(b, [`Budget ${c(b.total)}`, `Spent ${c(s.spent)}`, ...(has ? [`Collected ${c(s.collected)}`, `Outstanding ${c(s.pending)}`] : [])], s.overBudget ? 'warn' : 'ok') })
  },
})
export const BUDGET_ACTIONS = [createBudget, setBudgetSelf, addBudgetParticipant, addBudgetCategory, recordBudgetPayment, addBudgetExpense, addBudgetExpenseItems, recordBudgetSettlement, getBudgetStatus]
