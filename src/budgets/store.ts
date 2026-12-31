import { create } from 'zustand'
import { getDb } from '@/db/db'
import { newId } from '@/lib/game'
import { allocate, finalTotal, lineTotal } from './ledger'
import { activeMembers, dayOf, fmt, norm, realDate, sameName, splitEvenly, timeNow, summarize, validateShares, type BudgetData, type BudgetSummary } from './logic'
import { PERSONAL_CATEGORIES, PERSONAL_ID, type Budget, type BudgetCategory, type BudgetEvent, type BudgetExpense, type BudgetMember, type BudgetPayment, type BudgetReceipt, type BudgetSettlement, type EntryKind, type ExpenseAllocation, type ExpenseItem, type ExpenseSnapshot, type MoneyEntry, type MoneyPlan, type Payer, type SplitSpec } from './types'

export class BudgetError extends Error {}
function need(c: unknown, m: string): asserts c { if (!c) throw new BudgetError(m) }
const upsert = <T extends { id: string }>(l: T[], r: T) => (l.some((x) => x.id === r.id) ? l.map((x) => (x.id === r.id ? r : x)) : [...l, r])
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const OWNED = ['budgetMembers', 'budgetPayments', 'budgetExpenses', 'budgetCategories', 'budgetItems', 'budgetAllocations', 'budgetSettlements', 'budgetReceipts', 'budgetEvents', 'budgetEntries', 'budgetPlans'] as const
const money = (v: number, what: string) => need(Number.isSafeInteger(v) && v > 0 && v <= 1e12, `${what} must be a number above zero.`)
/** The same member, same amount, twice within this window is treated as a double tap, not two payments. */
export const DUPLICATE_WINDOW_MS = 3000

export interface NewBudget { title: string; purpose?: string; /** Leave out when there is no amount to stay within. */ total?: number; currency?: string; date?: string; description?: string; members: string[]; split?: 'equal' | 'custom'; shares?: number[]; allowUnallocated?: boolean; endDate?: string
  /** Category names to start with. Omit for none. */ categories?: string[]; /** The participant who is the person using the app. */ selfIndex?: number }
export interface PayInput { budgetId: string; memberId: string; amount: number; note?: string; at?: number; /** Reusing an id makes the call idempotent: the form makes one per open, so a double tap cannot pay twice. */ id?: string; now?: number; force?: boolean }
export interface ItemInput { name: string; quantity: number; unit?: string; unitPrice: number; /** Quantity split: units each participant had. */ shares?: Record<string, number> }
/** Everything about one purchase. Saved as one unit: the expense, its items, who owes what and the receipt. */
export interface ExpenseSave {
  /** Reusing an id makes a create idempotent: a double tap saves once. */
  id?: string; budgetId: string
  /** A category name. An unknown name creates the category. */
  category: string; name: string; date?: string
  items?: ItemInput[]; /** Used when there are no items. */ subtotal?: number
  discount?: number; charges?: number
  /** Omitted or empty: paid from the shared fund. */
  payers?: Payer[]
  /** Omitted: shared equally by every current participant. */
  split?: SplitSpec
  method?: string; description?: string; time?: string; /** The sum the amount came from, as typed. */ calc?: string; /** Not a duplicate, the person says. */ keep?: true; via?: 'bobo'
  /** A picture (data URL) to attach; null removes the current one; undefined leaves it. */
  receipt?: string | null
  /** When editing: the updatedAt the form was opened on, so a change made elsewhere is noticed instead of overwritten. */
  baseUpdatedAt?: number; now?: number; force?: boolean
}
export interface SettleInput { budgetId: string; fromId: string; toId: string; amount: number; date?: string; note?: string; reference?: string; id?: string; now?: number; force?: boolean; /** Let the debt go instead: a reason is needed and no money moves. */ waived?: true; via?: 'bobo' }
export interface EntryInput { kind: EntryKind; amount: number; name?: string; date?: string; time?: string; person?: string; loanId?: string; goalId?: string; planId?: string; from?: string; to?: string; due?: string; note?: string; id?: string; now?: number; force?: boolean; via?: 'bobo' }
export type PlanInput = Pick<MoneyPlan, 'kind' | 'name' | 'amount'> & Partial<Pick<MoneyPlan, 'flow' | 'category' | 'subscription' | 'every' | 'next' | 'by'>> & { id?: string }
/** What an edit in words may change. Everything else about the expense stays. */
export interface ExpensePatch { amount?: number; name?: string; category?: string; date?: string; payer?: string }
/** A quick expense: one total, optionally one payer, shared equally. */
export interface ExpenseInput { budgetId: string; name: string; amount: number; date?: string; paidBy?: string | null; category?: string; method?: string; description?: string }

interface S {
  loaded: boolean; budgets: Budget[]; members: BudgetMember[]; payments: BudgetPayment[]; expenses: BudgetExpense[]
  categories: BudgetCategory[]; items: ExpenseItem[]; allocations: ExpenseAllocation[]; settlements: BudgetSettlement[]; receipts: BudgetReceipt[]
  /** What was changed or removed, with the original. */ events: BudgetEvent[]; /** The person's own income, loans, transfers and savings. */ entries: MoneyEntry[]; plans: MoneyPlan[]
  load: () => Promise<void>
  createBudget: (d: NewBudget) => Promise<Budget>
  updateBudget: (id: string, patch: Partial<Pick<Budget, 'title' | 'purpose' | 'currency' | 'date' | 'endDate' | 'description'>> & { /** null takes the amount away. */ total?: number | null }) => Promise<Budget>
  setSplit: (id: string, split: 'equal' | 'custom', shares?: Record<string, number>, allowUnallocated?: boolean) => Promise<Budget>
  archive: (id: string, on?: boolean) => Promise<Budget>
  deleteBudget: (id: string) => Promise<void>
  addMember: (budgetId: string, name: string, share?: number) => Promise<BudgetMember>
  renameMember: (id: string, name: string) => Promise<BudgetMember>
  removeMember: (id: string) => Promise<BudgetMember>
  recordPayment: (p: PayInput) => Promise<BudgetPayment>
  voidPayment: (id: string, reason?: string) => Promise<BudgetPayment>
  setSelf: (budgetId: string, memberId: string | null) => Promise<Budget>
  addCategory: (budgetId: string, name: string, allocated?: number) => Promise<BudgetCategory>
  updateCategory: (id: string, patch: { name?: string; allocated?: number }) => Promise<BudgetCategory>
  moveCategory: (id: string, dir: -1 | 1) => Promise<void>
  /** A category with expenses needs somewhere to send them. */
  deleteCategory: (id: string, moveTo?: string) => Promise<void>
  saveExpense: (e: ExpenseSave) => Promise<BudgetExpense>
  addExpense: (e: ExpenseInput) => Promise<BudgetExpense>
  addExpenseItems: (expenseId: string, items: ItemInput[]) => Promise<BudgetExpense>
  /** Takes it out of every total. The original stays in the history and can be brought back. */
  deleteExpense: (id: string, by?: 'you' | 'bobo') => Promise<BudgetEvent>
  restoreExpense: (eventId: string) => Promise<BudgetExpense>
  patchExpense: (id: string, p: ExpensePatch, by?: 'you' | 'bobo') => Promise<BudgetExpense>
  /** To another budget, matching people by name. */
  moveExpense: (id: string, toBudgetId: string, by?: 'you' | 'bobo') => Promise<BudgetExpense>
  /** Two that look alike are both real. */
  keepBoth: (id: string) => Promise<void>
  setAliases: (memberId: string, aliases: string[]) => Promise<BudgetMember>
  /** The built-in place for the person's own money, made the first time it is needed. */
  personal: () => Promise<Budget>
  addEntry: (e: EntryInput) => Promise<MoneyEntry>
  voidEntry: (id: string, reason?: string) => Promise<MoneyEntry>
  closeLoan: (id: string, reason: string) => Promise<MoneyEntry>
  savePlan: (p: PlanInput) => Promise<MoneyPlan>
  endPlan: (id: string) => Promise<MoneyPlan>
  /** Records one repeat as paid (or received) and moves the plan to its next date. */
  payPlan: (id: string, date?: string) => Promise<MoneyPlan>
  recordSettlement: (s: SettleInput) => Promise<BudgetSettlement>
  voidSettlement: (id: string, reason?: string) => Promise<BudgetSettlement>
  categoryOf: (budgetId: string, name: string) => BudgetCategory | undefined
  summary: (budgetId: string) => BudgetSummary | null
  find: (q: string, includeArchived?: boolean) => Budget[]
}

/** Planned category amounts may not add up to more than the budget. */
function checkPlannedWith(total: number, currency: string, others: number, extra: number) { need(!total || others + extra <= total, `The categories would be planned at ${fmt(others + extra, currency)}, more than the ${fmt(total, currency)} budget.`) }

/** Rows saved before categories existed (a category name and one optional payer) become categories, payers and equal allocations. Runs once; harmless afterwards. */
async function migrateLegacy(db: Awaited<ReturnType<typeof getDb>>) {
  const old = (await db.getAll('budgetExpenses')).filter((e) => !e.categoryId); if (!old.length) return
  const tx = db.transaction(['budgetExpenses', 'budgetCategories', 'budgetMembers', 'budgetAllocations'], 'readwrite')
  const cats = await tx.objectStore('budgetCategories').getAll(), members = await tx.objectStore('budgetMembers').getAll(); const now = Date.now()
  for (const e of old) {
    const name = norm(e.category ?? '') || 'Other'; let cat = cats.find((c) => c.budgetId === e.budgetId && sameName(c.name, name))
    if (!cat) { cat = { id: newId(), budgetId: e.budgetId, name, allocated: 0, order: cats.filter((c) => c.budgetId === e.budgetId).length, createdAt: now, updatedAt: now }; cats.push(cat); tx.objectStore('budgetCategories').put(cat) }
    const act = members.filter((m) => m.budgetId === e.budgetId && !m.removedAt).sort((a, b) => a.order - b.order), parts = splitEvenly(e.amount, act.length)
    act.forEach((m, i) => tx.objectStore('budgetAllocations').put({ id: newId(), expenseId: e.id, budgetId: e.budgetId, memberId: m.id, amount: parts[i] }))
    const { category: _c, paidBy, ...rest } = e
    tx.objectStore('budgetExpenses').put({ ...rest, categoryId: cat.id, subtotal: e.amount, discount: 0, charges: 0, payers: [{ memberId: paidBy ?? null, amount: e.amount }], split: { method: 'equal', participants: act.map((m) => m.id) } })
  }
  await tx.done
}

/** The next date of a repeating plan, keeping to the day of the month it started on. */
export function nextDate(date: string, every: 'week' | 'month' | 'year', anchor?: number): string {
  const [y, m, d] = date.split('-').map(Number); if (every === 'week') return dayOf(new Date(y, m - 1, d + 7, 12))
  const ny = every === 'year' ? y + 1 : m === 12 ? y + 1 : y, nm = every === 'year' ? m : (m % 12) + 1
  return dayOf(new Date(ny, nm - 1, Math.min(anchor ?? d, new Date(ny, nm, 0).getDate()), 12))
}

export const useBudgets = create<S>((set, get) => {
  const budget = (id: string) => { const t = get().budgets.find((x) => x.id === id); need(t, 'That budget no longer exists.'); return t }
  const mine = (id: string) => get().members.filter((m) => m.budgetId === id)
  const expense = (id: string) => { const e = get().expenses.find((x) => x.id === id); need(e, 'That expense no longer exists.'); return e }
  const snapshot = (e: BudgetExpense, withReceipt: boolean): ExpenseSnapshot => ({ expense: e, category: get().categories.find((c) => c.id === e.categoryId)?.name ?? 'Other', items: get().items.filter((i) => i.expenseId === e.id), allocations: get().allocations.filter((a) => a.expenseId === e.id), receipt: withReceipt ? get().receipts.find((x) => x.expenseId === e.id) : undefined })
  const putBudget = async (t: Budget) => { const db = await getDb(); await db.put('budgets', t); need((await db.get('budgets', t.id))?.updatedAt === t.updatedAt, 'The change could not be saved.'); set({ budgets: upsert(get().budgets, t) }) }
  /** Checks every row is really in the database before the screen is told it worked. */
  const put = async <K extends 'budgetMembers' | 'budgetPayments' | 'budgetExpenses' | 'budgetCategories' | 'budgetSettlements' | 'budgetEntries' | 'budgetPlans'>(store: K, row: { id: string }) => {
    const db = await getDb(); await db.put(store, row as never); need(await db.get(store, row.id), 'The change could not be saved.')
  }
  const checkPlanned = (b: Budget, extra: number, excludeId?: string) => checkPlannedWith(b.total, b.currency, get().categories.filter((c) => c.budgetId === b.id && c.id !== excludeId).reduce((a, c) => a + c.allocated, 0), extra)
  const touch = (t: Budget, patch: Partial<Budget> = {}): Budget => ({ ...t, ...patch, id: t.id, schema: t.schema, createdAt: t.createdAt, updatedAt: Math.max(Date.now(), t.updatedAt + 1) })
  return {
    loaded: false, budgets: [], members: [], payments: [], expenses: [], categories: [], items: [], allocations: [], settlements: [], receipts: [], events: [], entries: [], plans: [],
    async load() {
      const db = await getDb()
      await migrateLegacy(db)
      const LISTS = ['budgets', 'members', 'payments', 'expenses', 'categories', 'items', 'allocations', 'settlements', 'receipts', 'events', 'entries', 'plans'] as const, before = get()
      const [budgets, members, payments, expenses, categories, items, allocations, settlements, receipts, events, entries, plans] = await Promise.all([db.getAll('budgets'), db.getAll('budgetMembers'), db.getAll('budgetPayments'), db.getAll('budgetExpenses'), db.getAll('budgetCategories'), db.getAll('budgetItems'), db.getAll('budgetAllocations'), db.getAll('budgetSettlements'), db.getAll('budgetReceipts'), db.getAll('budgetEvents'), db.getAll('budgetEntries'), db.getAll('budgetPlans')])
      // something was added or changed while this was being read: what was read is already old, and would take it off the screen again
      const now = get(); if (LISTS.some((k) => now[k] !== before[k])) return get().load()
      const ord = new Map(members.map((m) => [m.id, m.order]))
      const byTime = <T extends { createdAt: number; id: string }>(l: T[]) => [...l].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))   // a stable order, whatever order the database returns
      set({ budgets, members: byTime(members), payments: byTime(payments), expenses: byTime(expenses), categories: byTime(categories), items: [...items].sort((a, b) => a.order - b.order), allocations: [...allocations].sort((a, b) => ord.get(a.memberId)! - ord.get(b.memberId)! || (a.expenseId < b.expenseId ? -1 : 1)), settlements: byTime(settlements), receipts, events: [...events].sort((a, b) => a.at - b.at), entries: byTime(entries), plans: byTime(plans), loaded: true })
    },
    async createBudget(d) {
      const title = norm(d.title); need(title, 'A budget needs a title.'); if (d.total !== undefined) money(d.total, 'The total'); const total = d.total ?? 0
      const names = d.members.map(norm).filter(Boolean)   // participants are optional
      need(new Set(names.map((n) => n.toLowerCase())).size === names.length, 'Two participants have the same name. Make them different.')
      need(!d.date || realDate(d.date), 'That budget date is not valid.')
      const split = names.length ? d.split ?? 'equal' : 'equal', allow = !!d.allowUnallocated
      if (split === 'custom') { need(d.shares?.length === names.length, 'Give every participant a target.'); const e = validateShares(total, d.shares!, allow, d.currency); need(!e, e!) }
      const now = Date.now(), id = newId()
      const t: Budget = { id, schema: 1, title, purpose: norm(d.purpose ?? '') || 'Personal', total, currency: d.currency ?? 'INR', date: d.date || undefined, endDate: d.endDate || undefined, description: d.description?.trim() || undefined, split, allowUnallocated: allow, createdAt: now, updatedAt: now }
      const ms: BudgetMember[] = names.map((n, i) => ({ id: newId(), budgetId: id, name: n, order: i, share: split === 'custom' ? d.shares![i] : undefined, createdAt: now }))
      need(!d.endDate || realDate(d.endDate), 'That end date is not valid.'); need(!d.date || !d.endDate || d.endDate >= d.date, 'The end date is before the start date.')
      if (d.selfIndex !== undefined && ms[d.selfIndex]) t.selfId = ms[d.selfIndex].id
      const seen = new Set<string>(); const cs: BudgetCategory[] = (d.categories ?? []).map(norm).filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase())).map((n, i) => ({ id: newId(), budgetId: id, name: n, allocated: 0, order: i, createdAt: now, updatedAt: now }))
      const db = await getDb(); const tx = db.transaction(['budgets', 'budgetMembers', 'budgetCategories'], 'readwrite')
      tx.objectStore('budgets').put(t); for (const m of ms) tx.objectStore('budgetMembers').put(m); for (const c of cs) tx.objectStore('budgetCategories').put(c); await tx.done
      need(await db.get('budgets', id), 'The budget could not be saved.')
      set({ budgets: [...get().budgets, t], members: [...get().members, ...ms], categories: [...get().categories, ...cs] }); return t
    },
    async updateBudget(id, patch) {
      const cur = budget(id), next = touch(cur)
      if (patch.title !== undefined) { next.title = norm(patch.title); need(next.title, 'A budget needs a title.') }
      if (patch.purpose !== undefined) next.purpose = norm(patch.purpose) || 'Personal'
      if (patch.currency !== undefined) { need(patch.currency in (await import('./types')).CURRENCIES, 'That currency is not supported.'); next.currency = patch.currency }
      if (patch.date !== undefined) { need(!patch.date || realDate(patch.date), 'That budget date is not valid.'); next.date = patch.date || undefined }
      if (patch.endDate !== undefined) { need(!patch.endDate || realDate(patch.endDate), 'That end date is not valid.'); next.endDate = patch.endDate || undefined }
      if (patch.description !== undefined) next.description = patch.description.trim() || undefined
      if (patch.total !== undefined) {
        if (patch.total !== null) money(patch.total, 'The total'); const total = next.total = patch.total ?? 0
        const planned = get().categories.filter((c) => c.budgetId === id).reduce((a, c) => a + c.allocated, 0); need(!total || planned <= total, `The categories are planned at ${fmt(planned, next.currency)}, more than ${fmt(total, next.currency)}. Lower a category first.`)
        if (cur.split === 'custom') { const e = validateShares(total, activeMembers(mine(id)).map((m) => m.share ?? 0), cur.allowUnallocated, next.currency); need(!e, `${e} Edit the shares first, or switch to an equal split.`) }
      }
      await putBudget(next); return next   // payments are never touched: only what each person owes is recalculated, from the new total
    },
    async setSplit(id, split, shares, allowUnallocated) {
      const cur = budget(id), act = activeMembers(mine(id)); const allow = allowUnallocated ?? cur.allowUnallocated
      need(cur.total || split === 'equal', 'Set a budget amount first, then give each person a target.')
      if (split === 'custom') {
        const even = splitEvenly(cur.total, act.length), vals = act.map((m, i) => shares ? shares[m.id] ?? 0 : m.share ?? even[i])
        const e = validateShares(cur.total, vals, allow, cur.currency); need(!e, e!)
        for (let i = 0; i < act.length; i++) { const m = { ...act[i], share: vals[i] }; await put('budgetMembers', m); set({ members: upsert(get().members, m) }) }
      } else for (const m of act) { const x = { ...m, share: undefined }; await put('budgetMembers', x); set({ members: upsert(get().members, x) }) }
      const next = touch(cur, { split, allowUnallocated: split === 'custom' ? allow : false }); await putBudget(next); return next
    },
    async archive(id, on = true) { const next = touch(budget(id), { archivedAt: on ? Date.now() : undefined }); await putBudget(next); return next },
    async deleteBudget(id) {
      budget(id); const db = await getDb()
      const tx = db.transaction(['budgets', ...OWNED], 'readwrite')
      for (const s of OWNED) for (const k of await tx.objectStore(s).index('byBudget').getAllKeys(id)) await tx.objectStore(s).delete(k)
      await tx.objectStore('budgets').delete(id); await tx.done
      const keep = <T extends { budgetId: string }>(l: T[]) => l.filter((x) => x.budgetId !== id)
      set({ budgets: get().budgets.filter((t) => t.id !== id), members: keep(get().members), payments: keep(get().payments), expenses: keep(get().expenses), categories: keep(get().categories), items: keep(get().items), allocations: keep(get().allocations), settlements: keep(get().settlements), receipts: keep(get().receipts), events: keep(get().events), entries: keep(get().entries), plans: keep(get().plans) })
    },
    async addMember(budgetId, name, share) {
      const t = budget(budgetId), n = norm(name); need(n, 'A member needs a name.')
      const all = mine(budgetId); need(!activeMembers(all).some((m) => sameName(m.name, n)), `${n} is already on this budget.`)
      if (t.split === 'custom') { share ??= 0; need(Number.isSafeInteger(share) && share >= 0, 'The share must be zero or more.'); const e = validateShares(t.total, [...activeMembers(all).map((m) => m.share ?? 0), share], t.allowUnallocated, t.currency); need(!e, e!) }
      const m: BudgetMember = { id: newId(), budgetId, name: n, order: Math.max(-1, ...all.map((x) => x.order)) + 1, share: t.split === 'custom' ? share : undefined, createdAt: Date.now() }
      await put('budgetMembers', m); set({ members: [...get().members, m] }); await putBudget(touch(t)); return m
    },
    async renameMember(id, name) {
      const cur = get().members.find((m) => m.id === id); need(cur, 'That member no longer exists.'); const n = norm(name); need(n, 'A member needs a name.')
      need(!activeMembers(mine(cur.budgetId)).some((m) => m.id !== id && sameName(m.name, n)), `${n} is already on this budget.`)
      const m = { ...cur, name: n }; await put('budgetMembers', m); set({ members: upsert(get().members, m) })
      // payments keep the name they were made under as a label only; the member id is what links them
      for (const p of get().payments.filter((x) => x.memberId === id)) { const q = { ...p, memberName: n }; await put('budgetPayments', q); set({ payments: upsert(get().payments, q) }) }
      return m
    },
    async removeMember(id) {
      const cur = get().members.find((m) => m.id === id); need(cur, 'That member no longer exists.'); need(!cur.removedAt, 'They were already removed.')
      const t = budget(cur.budgetId); 
      if (t.split === 'custom' && activeMembers(mine(t.id)).length > 1) { const left = activeMembers(mine(t.id)).filter((m) => m.id !== id).map((m) => m.share ?? 0); const e = validateShares(t.total, left, t.allowUnallocated, t.currency); need(!e, `${e} Reassign their share first.`) }
      const m = { ...cur, removedAt: Date.now() }; await put('budgetMembers', m); set({ members: upsert(get().members, m) }); await putBudget(touch(t)); return m   // payments stay exactly as recorded
    },
    async recordPayment(p) {
      if (p.id) { const dup = get().payments.find((x) => x.id === p.id); if (dup) return dup }
      money(p.amount, 'The amount'); const t = budget(p.budgetId); const m = get().members.find((x) => x.id === p.memberId && x.budgetId === t.id); need(m, 'That person is not on this budget.')
      const now = p.now ?? Date.now()
      if (!p.force) { const twin = get().payments.find((x) => x.memberId === m.id && !x.voidedAt && x.amount === p.amount && Math.abs(now - x.createdAt) < DUPLICATE_WINDOW_MS); need(!twin, `That looks like a duplicate of the ${fmt(p.amount, t.currency)} just recorded for ${m.name}.`) }
      const row: BudgetPayment = { id: p.id ?? newId(), budgetId: t.id, memberId: m.id, memberName: m.name, amount: p.amount, at: p.at ?? now, note: p.note?.trim() || undefined, createdAt: now }
      await put('budgetPayments', row); set({ payments: [...get().payments, row] }); return row
    },
    async voidPayment(id, reason) {
      const cur = get().payments.find((x) => x.id === id); need(cur, 'That payment no longer exists.'); need(!cur.voidedAt, 'That payment was already voided.')
      const row = { ...cur, voidedAt: Date.now(), voidReason: reason?.trim() || undefined }; await put('budgetPayments', row); set({ payments: upsert(get().payments, row) }); return row
    },
    categoryOf(budgetId, name) { return get().categories.find((c) => c.budgetId === budgetId && sameName(c.name, name)) },
    async setSelf(budgetId, memberId) {
      if (memberId) need(mine(budgetId).some((m) => m.id === memberId && !m.removedAt), 'That person is not on this budget.')
      const next = touch(budget(budgetId), { selfId: memberId ?? undefined }); await putBudget(next); return next
    },
    async addCategory(budgetId, name, allocated = 0) {
      const b = budget(budgetId), n = norm(name); need(n, 'A category needs a name.')
      need(!get().categories.some((c) => c.budgetId === budgetId && sameName(c.name, n)), `You already have a category called ${n}.`)
      need(Number.isSafeInteger(allocated) && allocated >= 0, 'The planned amount must be zero or more.'); checkPlanned(b, allocated)
      const all = get().categories.filter((c) => c.budgetId === budgetId), now = Date.now()
      const row: BudgetCategory = { id: newId(), budgetId, name: n, allocated, order: Math.max(-1, ...all.map((c) => c.order)) + 1, createdAt: now, updatedAt: now }
      await put('budgetCategories', row); set({ categories: [...get().categories, row] }); return row
    },
    async updateCategory(id, patch) {
      const cur = get().categories.find((c) => c.id === id); need(cur, 'That category no longer exists.'); const b = budget(cur.budgetId); const next = { ...cur, updatedAt: Math.max(Date.now(), cur.updatedAt + 1) }
      if (patch.name !== undefined) { next.name = norm(patch.name); need(next.name, 'A category needs a name.'); need(!get().categories.some((c) => c.id !== id && c.budgetId === cur.budgetId && sameName(c.name, next.name)), `You already have a category called ${next.name}.`) }
      if (patch.allocated !== undefined) { need(Number.isSafeInteger(patch.allocated) && patch.allocated >= 0, 'The planned amount must be zero or more.'); checkPlanned(b, patch.allocated, id); next.allocated = patch.allocated }
      await put('budgetCategories', next); set({ categories: upsert(get().categories, next) }); return next
    },
    async moveCategory(id, dir) {
      const cur = get().categories.find((c) => c.id === id); need(cur, 'That category no longer exists.')
      const list = get().categories.filter((c) => c.budgetId === cur.budgetId).sort((a, b) => a.order - b.order), i = list.findIndex((c) => c.id === id), j = i + dir
      if (j < 0 || j >= list.length) return
      const a = { ...list[i], order: list[j].order }, b = { ...list[j], order: list[i].order }
      const db = await getDb(); const tx = db.transaction('budgetCategories', 'readwrite'); tx.store.put(a); tx.store.put(b); await tx.done
      set({ categories: upsert(upsert(get().categories, a), b) })
    },
    async deleteCategory(id, moveTo) {
      const cur = get().categories.find((c) => c.id === id); need(cur, 'That category no longer exists.')
      const used = get().expenses.filter((e) => e.categoryId === id)
      if (used.length) { need(moveTo && moveTo !== id && get().categories.some((c) => c.id === moveTo && c.budgetId === cur.budgetId), `${used.length} expense${used.length === 1 ? ' is' : 's are'} in “${cur.name}”. Choose a category to move ${used.length === 1 ? 'it' : 'them'} to first.`) }
      const db = await getDb(); const tx = db.transaction(['budgetCategories', 'budgetExpenses'], 'readwrite'); const moved = used.map((e) => ({ ...e, categoryId: moveTo!, updatedAt: Math.max(Date.now(), e.updatedAt + 1) }))
      for (const e of moved) tx.objectStore('budgetExpenses').put(e); tx.objectStore('budgetCategories').delete(id); await tx.done
      set({ categories: get().categories.filter((c) => c.id !== id), expenses: moved.reduce((l, e) => upsert(l, e), get().expenses) })
    },
    async saveExpense(e) {
      const b = budget(e.budgetId), now = e.now ?? Date.now(), edit = e.baseUpdatedAt !== undefined
      if (e.id && !edit) { const dup = get().expenses.find((x) => x.id === e.id); if (dup) return dup }
      const name = norm(e.name); need(name, 'The expense needs a name.'); const date = e.date ?? dayOf(now); need(realDate(date), 'That date is not valid.'); need(!e.time || TIME.test(e.time), 'That time is not valid.')
      const id = e.id ?? newId(), cur = (n: number) => fmt(n, b.currency)
      const rows: ExpenseItem[] = (e.items ?? []).map((it, i) => {
        const nm = norm(it.name); need(nm, `Item ${i + 1} needs a name.`); need(Number.isFinite(it.quantity) && it.quantity > 0, `${nm}: the quantity must be above zero.`); need(Number.isSafeInteger(it.unitPrice) && it.unitPrice >= 0, `${nm}: the price must be zero or more.`)
        const total = lineTotal(it.quantity, it.unitPrice); need(Number.isSafeInteger(total) && total <= 1e12, `${nm}: that is too large.`)
        const shares = it.shares && Object.values(it.shares).some((v) => v > 0) ? it.shares : undefined
        return { id: newId(), expenseId: id, budgetId: b.id, name: nm, quantity: it.quantity, unit: norm(it.unit ?? '') || undefined, unitPrice: it.unitPrice, total, order: i, shares }
      })
      const subtotal = rows.length ? rows.reduce((s, r) => s + r.total, 0) : e.subtotal ?? 0
      if (!rows.length) money(subtotal, 'The amount')
      const discount = e.discount ?? 0, charges = e.charges ?? 0
      need(Number.isSafeInteger(discount) && discount >= 0 && Number.isSafeInteger(charges) && charges >= 0, 'Discounts and extra charges must be zero or more.')
      const amount = finalTotal(subtotal, discount, charges); need(discount <= subtotal + charges, 'The discount is more than the bill.'); money(amount, 'The total')
      const mem = mine(b.id), ids = new Set(mem.map((m) => m.id))
      const split: SplitSpec = e.split ?? { method: 'equal', participants: activeMembers(mem).map((m) => m.id) }
      need(split.participants.every((p) => ids.has(p)), 'Someone sharing this expense is not on this budget.'); need(!mem.length || split.participants.length > 0, 'Choose at least one person to share this expense.')
      for (const r of rows) if (r.shares) r.shares = Object.fromEntries(Object.entries(r.shares).filter(([k, v]) => split.participants.includes(k) && v > 0))
      const al = allocate({ total: amount, subtotal, items: rows.map((r) => ({ total: r.total, shares: r.shares })), split }, cur); if ('error' in al) throw new BudgetError(al.error)
      const merged = new Map<string | null, number>(); for (const p of e.payers ?? []) { if (p.memberId) need(ids.has(p.memberId), 'That person is not on this budget.'); need(Number.isSafeInteger(p.amount) && p.amount > 0, 'Each payer’s amount must be above zero.'); merged.set(p.memberId, (merged.get(p.memberId) ?? 0) + p.amount) }
      const payers: Payer[] = merged.size ? [...merged].map(([memberId, amt]) => ({ memberId, amount: amt })) : [{ memberId: null, amount: amount }]
      const paid = payers.reduce((s, p) => s + p.amount, 0); need(paid === amount, paid < amount ? `The payers add up to ${cur(paid)}, ${cur(amount - paid)} short of the ${cur(amount)} total.` : `The payers add up to ${cur(paid)}, ${cur(paid - amount)} over the ${cur(amount)} total.`)
      const catName = norm(e.category) || 'Other', found = get().categories.find((c) => c.budgetId === b.id && sameName(c.name, catName))
      const newCat: BudgetCategory | null = found ? null : { id: newId(), budgetId: b.id, name: catName, allocated: 0, order: Math.max(-1, ...get().categories.filter((c) => c.budgetId === b.id).map((c) => c.order)) + 1, createdAt: now, updatedAt: now }
      const categoryId = (found ?? newCat!).id
      if (!edit && !e.id && !e.force) { const twin = get().expenses.find((x) => x.budgetId === b.id && x.categoryId === categoryId && sameName(x.name, name) && x.amount === amount && Math.abs(now - x.createdAt) < DUPLICATE_WINDOW_MS); need(!twin, `That looks like a duplicate of “${name}” (${cur(amount)}) just added.`) }
      const db = await getDb(); const tx = db.transaction(['budgetExpenses', 'budgetItems', 'budgetAllocations', 'budgetReceipts', 'budgetCategories', 'budgetEvents'], 'readwrite')
      try {
        let prev: BudgetExpense | undefined
        if (edit) { prev = await tx.objectStore('budgetExpenses').get(id); need(prev, 'That expense no longer exists.'); need(prev.updatedAt === e.baseUpdatedAt, 'This expense was changed somewhere else. Close it and open it again to see the latest.') }
        // the original is put away before anything about it changes
        const event: BudgetEvent | null = prev ? { id: newId(), budgetId: b.id, refId: id, action: 'edited', at: now, by: e.via === 'bobo' ? 'bobo' : 'you', before: snapshot(prev, e.receipt !== undefined) } : null; if (event) tx.objectStore('budgetEvents').put(event)
        if (edit) for (const s of ['budgetItems', 'budgetAllocations'] as const) for (const k of await tx.objectStore(s).index('byExpense').getAllKeys(id)) await tx.objectStore(s).delete(k)
        let receiptId = prev?.receiptId, receipt: BudgetReceipt | null = null
        if (e.receipt === null || typeof e.receipt === 'string') { for (const k of await tx.objectStore('budgetReceipts').index('byExpense').getAllKeys(id)) await tx.objectStore('budgetReceipts').delete(k); receiptId = undefined }
        if (typeof e.receipt === 'string') { need(e.receipt.startsWith('data:image/'), 'The receipt must be a picture.'); receipt = { id: newId(), budgetId: b.id, expenseId: id, image: e.receipt, createdAt: now }; receiptId = receipt.id }
        const allocs: ExpenseAllocation[] = Object.entries(al.amounts).map(([memberId, amt]) => ({ id: newId(), expenseId: id, budgetId: b.id, memberId, amount: amt }))
        const row: BudgetExpense = { id, budgetId: b.id, categoryId, name, date, subtotal, discount, charges, amount, payers, split, method: norm(e.method ?? '') || undefined, description: e.description?.trim() || undefined, receiptId, time: edit ? e.time : e.time ?? (date === dayOf(now) ? timeNow(now) : undefined), calc: rows.length ? undefined : e.calc?.trim().slice(0, 120) || undefined, keep: e.keep ?? prev?.keep, via: prev ? prev.via : e.via, createdAt: prev?.createdAt ?? now, updatedAt: Math.max(now, (prev?.updatedAt ?? 0) + 1) }
        if (newCat) tx.objectStore('budgetCategories').put(newCat)
        tx.objectStore('budgetExpenses').put(row); for (const r of rows) tx.objectStore('budgetItems').put(r); for (const a of allocs) tx.objectStore('budgetAllocations').put(a); if (receipt) tx.objectStore('budgetReceipts').put(receipt)
        await tx.done
        const other = <T extends { expenseId: string }>(l: T[]) => l.filter((x) => x.expenseId !== id)
        set({ expenses: upsert(get().expenses, row), items: [...other(get().items), ...rows], allocations: [...other(get().allocations), ...allocs], receipts: receipt || e.receipt === null ? [...other(get().receipts), ...(receipt ? [receipt] : [])] : get().receipts, categories: newCat ? [...get().categories, newCat] : get().categories, events: event ? [...get().events, event] : get().events })
        return row
      } catch (err) { try { tx.abort() } catch { /* already finished */ } await tx.done.catch(() => undefined); throw err }
    },
    async addExpense(e) {
      return get().saveExpense({ budgetId: e.budgetId, name: e.name, category: e.category ?? 'Other', date: e.date, subtotal: e.amount, payers: e.paidBy ? [{ memberId: e.paidBy, amount: e.amount }] : undefined, method: e.method, description: e.description })
    },
    async addExpenseItems(expenseId, add) {
      const cur = get().expenses.find((x) => x.id === expenseId); need(cur, 'That expense no longer exists.'); need(add.length > 0, 'There are no items to add.')
      need(cur.split.method === 'equal' || cur.split.method === 'quantity', 'This expense is split by custom amounts or percentages. Edit it to change the split along with the items.')
      const old = get().items.filter((i) => i.expenseId === expenseId).sort((a, b) => a.order - b.order).map((i): ItemInput => ({ name: i.name, quantity: i.quantity, unit: i.unit, unitPrice: i.unitPrice, shares: i.shares }))
      need(old.length > 0 || cur.subtotal === 0, 'This expense has a single total, not items. Edit it to break it into items.')
      const items = [...old, ...add]
      const sub = items.reduce((s, i) => s + lineTotal(i.quantity, i.unitPrice), 0), newTotal = finalTotal(sub, cur.discount, cur.charges)
      need(cur.payers.length === 1, 'This expense has several payers. Edit it to change who paid what.')
      return get().saveExpense({ id: cur.id, baseUpdatedAt: cur.updatedAt, budgetId: cur.budgetId, category: get().categories.find((c) => c.id === cur.categoryId)?.name ?? 'Other', name: cur.name, date: cur.date, items, discount: cur.discount, charges: cur.charges, payers: [{ memberId: cur.payers[0].memberId, amount: newTotal }], split: cur.split, method: cur.method, description: cur.description })
    },
    async deleteExpense(id, by = 'you') {
      const cur = expense(id), event: BudgetEvent = { id: newId(), budgetId: cur.budgetId, refId: id, action: 'deleted', at: Date.now(), by, before: snapshot(cur, true) }
      const db = await getDb(); const tx = db.transaction(['budgetExpenses', 'budgetItems', 'budgetAllocations', 'budgetReceipts', 'budgetEvents'], 'readwrite')
      for (const s of ['budgetItems', 'budgetAllocations', 'budgetReceipts'] as const) for (const k of await tx.objectStore(s).index('byExpense').getAllKeys(id)) await tx.objectStore(s).delete(k)
      await tx.objectStore('budgetExpenses').delete(id); tx.objectStore('budgetEvents').put(event); await tx.done
      const other = <T extends { expenseId: string }>(l: T[]) => l.filter((x) => x.expenseId !== id)
      set({ expenses: get().expenses.filter((x) => x.id !== id), items: other(get().items), allocations: other(get().allocations), receipts: other(get().receipts), events: [...get().events, event] }); return event
    },
    async restoreExpense(eventId) {
      const ev = get().events.find((x) => x.id === eventId); need(ev?.action === 'deleted' && ev.before, 'There is nothing to bring back.'); need(!ev.undone && !get().expenses.some((x) => x.id === ev.refId), 'It was already brought back.')
      const s = ev.before, b = budget(ev.budgetId), now = Date.now()
      const found = get().categories.find((c) => c.id === s.expense.categoryId) ?? get().categories.find((c) => c.budgetId === b.id && sameName(c.name, s.category))
      const cat: BudgetCategory | null = found ? null : { id: newId(), budgetId: b.id, name: s.category, allocated: 0, order: Math.max(-1, ...get().categories.filter((c) => c.budgetId === b.id).map((c) => c.order)) + 1, createdAt: now, updatedAt: now }
      const row: BudgetExpense = { ...s.expense, categoryId: (found ?? cat!).id, updatedAt: Math.max(now, s.expense.updatedAt + 1) }, done: BudgetEvent = { ...ev, undone: true }, back: BudgetEvent = { id: newId(), budgetId: b.id, refId: row.id, action: 'restored', at: now, by: 'you' }
      const db = await getDb(); const tx = db.transaction(['budgetExpenses', 'budgetItems', 'budgetAllocations', 'budgetReceipts', 'budgetEvents', 'budgetCategories'], 'readwrite')
      if (cat) tx.objectStore('budgetCategories').put(cat); tx.objectStore('budgetExpenses').put(row); for (const i of s.items) tx.objectStore('budgetItems').put(i); for (const a of s.allocations) tx.objectStore('budgetAllocations').put(a); if (s.receipt) tx.objectStore('budgetReceipts').put(s.receipt); tx.objectStore('budgetEvents').put(done); tx.objectStore('budgetEvents').put(back); await tx.done
      set({ categories: cat ? [...get().categories, cat] : get().categories, expenses: [...get().expenses, row].sort((x, y) => x.createdAt - y.createdAt), items: [...get().items, ...s.items], allocations: [...get().allocations, ...s.allocations], receipts: s.receipt ? [...get().receipts, s.receipt] : get().receipts, events: [...upsert(get().events, done), back] }); return row
    },
    async patchExpense(id, p, by = 'you') {
      const cur = expense(id), cat = get().categories.find((c) => c.id === cur.categoryId)?.name ?? 'Other', change = p.amount !== undefined && p.amount !== cur.amount
      if (change) { need(cur.split.method !== 'custom', 'This expense is shared by fixed amounts. Open it to change the amount and the shares together.'); need(cur.payers.length === 1, 'This expense has several payers. Open it to change who paid what.') }
      const old = get().items.filter((i) => i.expenseId === id).sort((a, b) => a.order - b.order)
      need(!change || cur.split.method !== 'quantity', 'This expense is shared by quantity. Open it to change its items.')
      const total = p.amount ?? cur.amount, payers = p.payer ? [{ memberId: p.payer, amount: total }] : change ? [{ memberId: cur.payers[0].memberId, amount: total }] : cur.payers
      return get().saveExpense({ id, baseUpdatedAt: cur.updatedAt, budgetId: cur.budgetId, category: p.category ?? cat, name: p.name ?? cur.name, date: p.date ?? cur.date, time: cur.time, method: cur.method, description: cur.description, split: cur.split.participants.length ? cur.split : undefined, payers, via: by === 'bobo' ? 'bobo' : undefined,
        ...(change ? { subtotal: total } : { items: old.length ? old.map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit, unitPrice: i.unitPrice, shares: i.shares })) : undefined, subtotal: old.length ? undefined : cur.subtotal, discount: cur.discount, charges: cur.charges, calc: cur.calc }) })
    },
    async moveExpense(id, toBudgetId, by = 'you') {
      const cur = expense(id), from = budget(cur.budgetId), to = budget(toBudgetId); need(from.id !== to.id, `It is already in “${to.title}”.`); need(from.currency === to.currency, 'The two budgets use different currencies.')
      const there = activeMembers(mine(to.id)), title = (m: string) => get().members.find((x) => x.id === m)?.name ?? '?', map = new Map<string, string>()
      if (there.length) {
        const people = new Set([...cur.split.participants, ...cur.payers.flatMap((p) => p.memberId ?? [])]), missing: string[] = []
        for (const p of people) { const hit = there.find((m) => sameName(m.name, title(p))); if (hit) map.set(p, hit.id); else missing.push(title(p)) }
        need(!missing.length, `${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} not in “${to.title}”. Add ${missing.length === 1 ? 'them' : 'those people'} there first.`)
        need(people.size > 0 || to.selfId, `Say who paid and who shared it by adding it in “${to.title}” instead.`)
      } else need(cur.split.participants.every((p) => p === from.selfId), `“${to.title}” is only yours, and this expense is shared with other people.`)
      const solo = there.length && !cur.split.participants.length, id2 = (x: string) => map.get(x)!, now = Date.now(), before = snapshot(cur, false)
      const catName = before.category, found = get().categories.find((c) => c.budgetId === to.id && sameName(c.name, catName)), cat: BudgetCategory | null = found ? null : { id: newId(), budgetId: to.id, name: catName, allocated: 0, order: Math.max(-1, ...get().categories.filter((c) => c.budgetId === to.id).map((c) => c.order)) + 1, createdAt: now, updatedAt: now }
      const row: BudgetExpense = { ...cur, budgetId: to.id, categoryId: (found ?? cat!).id, updatedAt: Math.max(now, cur.updatedAt + 1),
        payers: !there.length ? [{ memberId: null, amount: cur.amount }] : solo ? [{ memberId: to.selfId!, amount: cur.amount }] : cur.payers.map((p) => ({ ...p, memberId: p.memberId && id2(p.memberId) })),
        split: !there.length ? { method: 'equal', participants: [] } : solo ? { method: 'equal', participants: [to.selfId!] } : { ...cur.split, participants: cur.split.participants.map(id2), values: cur.split.values && Object.fromEntries(Object.entries(cur.split.values).filter(([k]) => map.has(k)).map(([k, v]) => [id2(k), v])) } }
      const items = before.items.map((i) => ({ ...i, budgetId: to.id, shares: there.length && i.shares ? Object.fromEntries(Object.entries(i.shares).filter(([k]) => map.has(k)).map(([k, v]) => [id2(k), v])) : undefined }))
      const allocations: ExpenseAllocation[] = !there.length ? [] : solo ? [{ id: newId(), expenseId: id, budgetId: to.id, memberId: to.selfId!, amount: cur.amount }] : before.allocations.map((a) => ({ ...a, budgetId: to.id, memberId: id2(a.memberId) })), receipt = get().receipts.find((r) => r.expenseId === id)
      const events: BudgetEvent[] = [{ id: newId(), budgetId: from.id, refId: id, action: 'moved', at: now, by, before, note: `Moved to “${to.title}”` }, { id: newId(), budgetId: to.id, refId: id, action: 'moved', at: now + 1, by, note: `Moved here from “${from.title}”` }]
      const db = await getDb(); const tx = db.transaction(['budgetExpenses', 'budgetItems', 'budgetAllocations', 'budgetReceipts', 'budgetEvents', 'budgetCategories'], 'readwrite')
      for (const a of before.allocations) await tx.objectStore('budgetAllocations').delete(a.id)
      if (cat) tx.objectStore('budgetCategories').put(cat); tx.objectStore('budgetExpenses').put(row); for (const i of items) tx.objectStore('budgetItems').put(i); for (const a of allocations) tx.objectStore('budgetAllocations').put(a); if (receipt) tx.objectStore('budgetReceipts').put({ ...receipt, budgetId: to.id }); for (const x of events) tx.objectStore('budgetEvents').put(x); await tx.done
      const other = <T extends { expenseId: string }>(l: T[]) => l.filter((x) => x.expenseId !== id)
      set({ categories: cat ? [...get().categories, cat] : get().categories, expenses: upsert(get().expenses, row), items: [...other(get().items), ...items], allocations: [...other(get().allocations), ...allocations], receipts: receipt ? upsert(get().receipts, { ...receipt, budgetId: to.id }) : get().receipts, events: [...get().events, ...events] }); return row
    },
    async keepBoth(id) { const row = { ...expense(id), keep: true as const }; await put('budgetExpenses', row); set({ expenses: upsert(get().expenses, row) }) },
    async setAliases(memberId, aliases) {
      const cur = get().members.find((m) => m.id === memberId); need(cur, 'That member no longer exists.'); const list = [...new Map(aliases.map(norm).filter((a) => a && !sameName(a, cur.name)).map((a) => [a.toLowerCase(), a])).values()].slice(0, 8)
      const taken = activeMembers(mine(cur.budgetId)).find((m) => m.id !== memberId && list.some((a) => [m.name, ...(m.aliases ?? [])].some((x) => sameName(x, a)))); need(!taken, `${taken?.name} already uses that name.`)
      const m = { ...cur, aliases: list.length ? list : undefined }; await put('budgetMembers', m); set({ members: upsert(get().members, m) }); return m
    },
    async personal() {
      const have = get().budgets.find((b) => b.id === PERSONAL_ID); if (have) return have
      // a fixed id, so two taps or two devices never make two of them
      const now = Date.now(), b: Budget = { id: PERSONAL_ID, schema: 1, kind: 'personal', title: 'My money', purpose: 'Personal', total: 0, currency: 'INR', split: 'equal', allowUnallocated: false, createdAt: now, updatedAt: now }
      const cs: BudgetCategory[] = PERSONAL_CATEGORIES.map((name, order) => ({ id: `${PERSONAL_ID}:${name.toLowerCase()}`, budgetId: b.id, name, allocated: 0, order, createdAt: now, updatedAt: now }))
      const db = await getDb(); const tx = db.transaction(['budgets', 'budgetCategories'], 'readwrite'), old = await tx.objectStore('budgets').get(b.id)
      if (!old) { tx.objectStore('budgets').put(b); for (const c of cs) tx.objectStore('budgetCategories').put(c) }
      await tx.done; if (old) { await get().load(); return get().budgets.find((x) => x.id === PERSONAL_ID)! }
      set({ budgets: upsert(get().budgets, b), categories: cs.reduce((l, c) => upsert(l, c), get().categories) }); return b
    },
    async addEntry(e) {
      if (e.id) { const dup = get().entries.find((x) => x.id === e.id); if (dup) return dup }
      money(e.amount, 'The amount'); const b = await get().personal(), now = e.now ?? Date.now(), date = e.date ?? dayOf(now); need(realDate(date), 'That date is not valid.'); need(!e.due || realDate(e.due), 'That due date is not valid.'); need(!e.time || TIME.test(e.time), 'That time is not valid.')
      let person = norm(e.person ?? '') || undefined, name = norm(e.name ?? '')
      if (e.kind === 'lent' || e.kind === 'borrowed') { need(person, e.kind === 'lent' ? 'Who did you lend it to?' : 'Who did you borrow it from?'); name ||= e.kind === 'lent' ? `Lent to ${person}` : `Borrowed from ${person}` }
      if (e.kind === 'got-back' || e.kind === 'paid-back') {
        const loan = get().entries.find((x) => x.id === e.loanId && !x.voidedAt && x.kind === (e.kind === 'got-back' ? 'lent' : 'borrowed')); need(loan, 'Choose which loan this repays.')
        const back = get().entries.filter((x) => x.loanId === loan.id && !x.voidedAt).reduce((s, x) => s + x.amount, 0), left = loan.closedAt ? 0 : loan.amount - back
        need(e.amount <= left, left > 0 ? `Only ${fmt(left, b.currency)} of that loan is left.` : 'That loan is already settled.'); person = loan.person; name ||= e.kind === 'got-back' ? `${person} paid back` : `Paid back ${person}`
      }
      if (e.kind === 'saved' || e.kind === 'unsaved') {
        const goal = get().plans.find((x) => x.id === e.goalId && x.kind === 'goal' && !x.endedAt); need(goal, 'Choose a savings goal.'); name ||= goal.name
        if (e.kind === 'unsaved') { const has = get().entries.filter((x) => x.goalId === goal.id && !x.voidedAt).reduce((s, x) => s + (x.kind === 'saved' ? x.amount : -x.amount), 0); need(e.amount <= has, `Only ${fmt(has, b.currency)} is saved there.`) }
      }
      if (e.kind === 'transfer') { need(norm(e.from ?? '') && norm(e.to ?? ''), 'Say which account it left and which it went to.'); need(!sameName(e.from!, e.to!), 'The two accounts are the same.'); name ||= `${norm(e.from!)} to ${norm(e.to!)}` }
      if (e.kind === 'opening') name ||= 'Starting balance'; need(name, 'Say what the money was for.')
      if (!e.force) { const twin = get().entries.find((x) => !x.voidedAt && x.kind === e.kind && x.amount === e.amount && sameName(x.name, name) && Math.abs(now - x.createdAt) < DUPLICATE_WINDOW_MS); need(!twin, `That looks like a duplicate of “${name}” (${fmt(e.amount, b.currency)}) just added.`) }
      const row: MoneyEntry = { id: e.id ?? newId(), budgetId: b.id, kind: e.kind, amount: e.amount, name, date, time: e.time ?? (date === dayOf(now) ? timeNow(now) : undefined), person, loanId: e.loanId, goalId: e.goalId, planId: e.planId, from: norm(e.from ?? '') || undefined, to: norm(e.to ?? '') || undefined, due: e.due || undefined, note: e.note?.trim() || undefined, via: e.via, createdAt: now, updatedAt: now }
      await put('budgetEntries', row); set({ entries: [...get().entries, row] }); return row
    },
    async voidEntry(id, reason) {
      const cur = get().entries.find((x) => x.id === id); need(cur, 'That entry no longer exists.'); need(!cur.voidedAt, 'That was already cancelled.')
      need(!get().entries.some((x) => x.loanId === id && !x.voidedAt), 'Money was already paid back on this loan. Cancel those repayments first.')
      const now = Date.now(), row = { ...cur, voidedAt: now, voidReason: reason?.trim() || undefined, updatedAt: now }; await put('budgetEntries', row); set({ entries: upsert(get().entries, row) }); return row
    },
    async closeLoan(id, reason) {
      const cur = get().entries.find((x) => x.id === id); need(cur && (cur.kind === 'lent' || cur.kind === 'borrowed') && !cur.voidedAt, 'That loan no longer exists.'); need(!cur.closedAt, 'That loan was already closed.'); need(reason.trim(), 'Say why it is being let go.')
      const now = Date.now(), row = { ...cur, closedAt: now, closedReason: reason.trim(), updatedAt: now }; await put('budgetEntries', row); set({ entries: upsert(get().entries, row) }); return row
    },
    async savePlan(p) {
      const cur = p.id ? get().plans.find((x) => x.id === p.id) : undefined, name = norm(p.name), now = Date.now(); need(name, 'Give it a name.'); money(p.amount, 'The amount'); const b = await get().personal()
      if (p.kind === 'recurring') need(p.next && realDate(p.next), 'Choose the next date.'); need(!p.by || realDate(p.by), 'That date is not valid.')
      const row: MoneyPlan = { id: p.id ?? newId(), budgetId: b.id, kind: p.kind, name, amount: p.amount, ...(p.kind === 'recurring' ? { flow: p.flow ?? 'expense', category: norm(p.category ?? '') || 'Bills', subscription: p.subscription || undefined, every: p.every ?? 'month', next: p.next, anchor: cur?.next === p.next ? cur?.anchor : Number(p.next!.slice(8)) } : { by: p.by || undefined }), createdAt: cur?.createdAt ?? now, updatedAt: Math.max(now, (cur?.updatedAt ?? 0) + 1) }
      await put('budgetPlans', row); set({ plans: upsert(get().plans, row) }); return row
    },
    async endPlan(id) { const cur = get().plans.find((x) => x.id === id); need(cur, 'That plan no longer exists.'); const row = { ...cur, endedAt: Date.now(), updatedAt: Date.now() }; await put('budgetPlans', row); set({ plans: upsert(get().plans, row) }); return row },
    async payPlan(id, date) {
      const cur = get().plans.find((x) => x.id === id && x.kind === 'recurring' && !x.endedAt); need(cur?.next && cur.every, 'That plan no longer exists.')
      // the plan and its date name the record, so the same month cannot be recorded twice
      const key = `${cur.id}:${cur.next}`, day = date ?? dayOf()
      if (cur.flow === 'income') await get().addEntry({ id: key, kind: 'income', amount: cur.amount, name: cur.name, date: day, planId: cur.id, force: true })
      else await get().saveExpense({ id: key, budgetId: cur.budgetId, category: cur.category ?? 'Bills', name: cur.name, subtotal: cur.amount, date: day, force: true })
      const row = { ...cur, next: nextDate(cur.next, cur.every, cur.anchor), updatedAt: Math.max(Date.now(), cur.updatedAt + 1) }; await put('budgetPlans', row); set({ plans: upsert(get().plans, row) }); return row
    },
    async recordSettlement(p) {
      if (p.id) { const dup = get().settlements.find((x) => x.id === p.id); if (dup) return dup }
      const b = budget(p.budgetId); money(p.amount, 'The amount'); need(p.fromId !== p.toId, 'Someone cannot settle with themselves.')
      const ms = mine(b.id); need(!p.waived || p.note?.trim(), 'Say why it is being let go.'); const from = ms.find((m) => m.id === p.fromId), to = ms.find((m) => m.id === p.toId); need(from && to, 'Both people must be on this budget.')
      const date = p.date ?? dayOf(); need(realDate(date), 'That date is not valid.'); const now = p.now ?? Date.now()
      if (!p.force) { const twin = get().settlements.find((x) => !x.voidedAt && x.budgetId === b.id && x.fromId === from.id && x.toId === to.id && x.amount === p.amount && Math.abs(now - x.createdAt) < DUPLICATE_WINDOW_MS); need(!twin, `That looks like a duplicate of the ${fmt(p.amount, b.currency)} just recorded from ${from.name} to ${to.name}.`) }
      const row: BudgetSettlement = { id: p.id ?? newId(), budgetId: b.id, fromId: from.id, toId: to.id, amount: p.amount, date, at: new Date(`${date}T12:00:00`).getTime() || now, note: p.note?.trim() || undefined, reference: p.reference?.trim() || undefined, waived: p.waived, via: p.via, createdAt: now }
      await put('budgetSettlements', row); set({ settlements: [...get().settlements, row] }); return row
    },
    async voidSettlement(id, reason) {
      const cur = get().settlements.find((x) => x.id === id); need(cur, 'That settlement no longer exists.'); need(!cur.voidedAt, 'That settlement was already voided.')
      const row = { ...cur, voidedAt: Date.now(), voidReason: reason?.trim() || undefined }; await put('budgetSettlements', row); set({ settlements: upsert(get().settlements, row) }); return row
    },
    summary(budgetId) {
      const t = get().budgets.find((x) => x.id === budgetId); if (!t) return null
      const own = <T extends { budgetId: string }>(l: T[]) => l.filter((x) => x.budgetId === budgetId)
      const d: BudgetData = { members: mine(budgetId), payments: own(get().payments), expenses: own(get().expenses).filter((e) => t.kind !== 'personal' || e.date.slice(0, 7) === dayOf().slice(0, 7)), categories: own(get().categories), allocations: own(get().allocations), settlements: own(get().settlements) }
      return summarize(t, d)
    },
    find(q, includeArchived = false) {
      const n = q.trim().toLowerCase(); const ts = get().budgets.filter((t) => t.kind !== 'personal' && (includeArchived || !t.archivedAt)); if (!n) return []
      const exact = ts.filter((t) => t.title.toLowerCase() === n); if (exact.length) return exact
      return ts.filter((t) => t.title.toLowerCase().includes(n) || n.includes(t.title.toLowerCase().replace(/\s*budget$/, '')) && t.title.length > 2)
    },
  }
})
