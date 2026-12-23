import { create } from 'zustand'
import { getDb } from '@/db/db'
import { newId } from '@/lib/game'
import { allocate, finalTotal, lineTotal } from './ledger'
import { activeMembers, fmt, norm, sameName, splitEvenly, summarize, validateShares, type BudgetData, type BudgetSummary } from './logic'
import type { Budget, BudgetCategory, BudgetExpense, BudgetMember, BudgetPayment, BudgetReceipt, BudgetSettlement, ExpenseAllocation, ExpenseItem, Payer, SplitSpec } from './types'

export class BudgetError extends Error {}
function need(c: unknown, m: string): asserts c { if (!c) throw new BudgetError(m) }
const upsert = <T extends { id: string }>(l: T[], r: T) => (l.some((x) => x.id === r.id) ? l.map((x) => (x.id === r.id ? r : x)) : [...l, r])
const DATE = /^\d{4}-\d{2}-\d{2}$/
const money = (v: number, what: string) => need(Number.isSafeInteger(v) && v > 0 && v <= 1e12, `${what} must be a number above zero.`)
/** The same member, same amount, twice within this window is treated as a double tap, not two payments. */
export const DUPLICATE_WINDOW_MS = 3000

export interface NewBudget { title: string; purpose?: string; total: number; currency?: string; date?: string; description?: string; members: string[]; split?: 'equal' | 'custom'; shares?: number[]; allowUnallocated?: boolean; endDate?: string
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
  method?: string; description?: string
  /** A picture (data URL) to attach; null removes the current one; undefined leaves it. */
  receipt?: string | null
  /** When editing: the updatedAt the form was opened on, so a change made elsewhere is noticed instead of overwritten. */
  baseUpdatedAt?: number; now?: number; force?: boolean
}
export interface SettleInput { budgetId: string; fromId: string; toId: string; amount: number; date?: string; note?: string; reference?: string; id?: string; now?: number; force?: boolean }
/** A quick expense: one total, optionally one payer, shared equally. */
export interface ExpenseInput { budgetId: string; name: string; amount: number; date?: string; paidBy?: string | null; category?: string; method?: string; description?: string }

interface S {
  loaded: boolean; budgets: Budget[]; members: BudgetMember[]; payments: BudgetPayment[]; expenses: BudgetExpense[]
  categories: BudgetCategory[]; items: ExpenseItem[]; allocations: ExpenseAllocation[]; settlements: BudgetSettlement[]; receipts: BudgetReceipt[]
  load: () => Promise<void>
  createBudget: (d: NewBudget) => Promise<Budget>
  updateBudget: (id: string, patch: Partial<Pick<Budget, 'title' | 'purpose' | 'total' | 'currency' | 'date' | 'endDate' | 'description'>>) => Promise<Budget>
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
  deleteExpense: (id: string) => Promise<void>
  recordSettlement: (s: SettleInput) => Promise<BudgetSettlement>
  voidSettlement: (id: string, reason?: string) => Promise<BudgetSettlement>
  categoryOf: (budgetId: string, name: string) => BudgetCategory | undefined
  summary: (budgetId: string) => BudgetSummary | null
  find: (q: string, includeArchived?: boolean) => Budget[]
}

/** Planned category amounts may not add up to more than the budget. */
function checkPlannedWith(total: number, currency: string, others: number, extra: number) { need(others + extra <= total, `The categories would be planned at ${fmt(others + extra, currency)}, more than the ${fmt(total, currency)} budget.`) }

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

export const useBudgets = create<S>((set, get) => {
  const budget = (id: string) => { const t = get().budgets.find((x) => x.id === id); need(t, 'That budget no longer exists.'); return t }
  const mine = (id: string) => get().members.filter((m) => m.budgetId === id)
  const putBudget = async (t: Budget) => { const db = await getDb(); await db.put('budgets', t); need((await db.get('budgets', t.id))?.updatedAt === t.updatedAt, 'The change could not be saved.'); set({ budgets: upsert(get().budgets, t) }) }
  /** Checks every row is really in the database before the screen is told it worked. */
  const put = async <K extends 'budgetMembers' | 'budgetPayments' | 'budgetExpenses' | 'budgetCategories' | 'budgetSettlements'>(store: K, row: { id: string }) => {
    const db = await getDb(); await db.put(store, row as never); need(await db.get(store, row.id), 'The change could not be saved.')
  }
  const checkPlanned = (b: Budget, extra: number, excludeId?: string) => checkPlannedWith(b.total, b.currency, get().categories.filter((c) => c.budgetId === b.id && c.id !== excludeId).reduce((a, c) => a + c.allocated, 0), extra)
  const touch = (t: Budget, patch: Partial<Budget> = {}): Budget => ({ ...t, ...patch, id: t.id, schema: t.schema, createdAt: t.createdAt, updatedAt: Math.max(Date.now(), t.updatedAt + 1) })
  return {
    loaded: false, budgets: [], members: [], payments: [], expenses: [], categories: [], items: [], allocations: [], settlements: [], receipts: [],
    async load() {
      const db = await getDb()
      await migrateLegacy(db)
      const [budgets, members, payments, expenses, categories, items, allocations, settlements, receipts] = await Promise.all([db.getAll('budgets'), db.getAll('budgetMembers'), db.getAll('budgetPayments'), db.getAll('budgetExpenses'), db.getAll('budgetCategories'), db.getAll('budgetItems'), db.getAll('budgetAllocations'), db.getAll('budgetSettlements'), db.getAll('budgetReceipts')])
      const ord = new Map(members.map((m) => [m.id, m.order]))
      const byTime = <T extends { createdAt: number; id: string }>(l: T[]) => [...l].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))   // a stable order, whatever order the database returns
      set({ budgets, members: byTime(members), payments: byTime(payments), expenses: byTime(expenses), categories: byTime(categories), items: [...items].sort((a, b) => a.order - b.order), allocations: [...allocations].sort((a, b) => ord.get(a.memberId)! - ord.get(b.memberId)! || (a.expenseId < b.expenseId ? -1 : 1)), settlements: byTime(settlements), receipts, loaded: true })
    },
    async createBudget(d) {
      const title = norm(d.title); need(title, 'A budget needs a title.'); money(d.total, 'The total')
      const names = d.members.map(norm).filter(Boolean)   // participants are optional
      need(new Set(names.map((n) => n.toLowerCase())).size === names.length, 'Two participants have the same name. Make them different.')
      need(!d.date || DATE.test(d.date), 'That budget date is not valid.')
      const split = names.length ? d.split ?? 'equal' : 'equal', allow = !!d.allowUnallocated
      if (split === 'custom') { need(d.shares?.length === names.length, 'Give every participant a target.'); const e = validateShares(d.total, d.shares!, allow, d.currency); need(!e, e!) }
      const now = Date.now(), id = newId()
      const t: Budget = { id, schema: 1, title, purpose: norm(d.purpose ?? '') || 'Personal', total: d.total, currency: d.currency ?? 'INR', date: d.date || undefined, endDate: d.endDate || undefined, description: d.description?.trim() || undefined, split, allowUnallocated: allow, createdAt: now, updatedAt: now }
      const ms: BudgetMember[] = names.map((n, i) => ({ id: newId(), budgetId: id, name: n, order: i, share: split === 'custom' ? d.shares![i] : undefined, createdAt: now }))
      need(!d.endDate || DATE.test(d.endDate), 'That end date is not valid.'); need(!d.date || !d.endDate || d.endDate >= d.date, 'The end date is before the start date.')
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
      if (patch.date !== undefined) { need(!patch.date || DATE.test(patch.date), 'That budget date is not valid.'); next.date = patch.date || undefined }
      if (patch.endDate !== undefined) { need(!patch.endDate || DATE.test(patch.endDate), 'That end date is not valid.'); next.endDate = patch.endDate || undefined }
      if (patch.description !== undefined) next.description = patch.description.trim() || undefined
      if (patch.total !== undefined) {
        money(patch.total, 'The total'); next.total = patch.total
        const planned = get().categories.filter((c) => c.budgetId === id).reduce((a, c) => a + c.allocated, 0); need(planned <= patch.total, `The categories are planned at ${fmt(planned, next.currency)}, more than ${fmt(patch.total, next.currency)}. Lower a category first.`)
        if (cur.split === 'custom') { const e = validateShares(patch.total, activeMembers(mine(id)).map((m) => m.share ?? 0), cur.allowUnallocated, next.currency); need(!e, `${e} Edit the shares first, or switch to an equal split.`) }
      }
      await putBudget(next); return next   // payments are never touched: only what each person owes is recalculated, from the new total
    },
    async setSplit(id, split, shares, allowUnallocated) {
      const cur = budget(id), act = activeMembers(mine(id)); const allow = allowUnallocated ?? cur.allowUnallocated
      if (split === 'custom') {
        const even = splitEvenly(cur.total, act.length), vals = act.map((m, i) => shares ? shares[m.id] ?? 0 : m.share ?? even[i])
        const e = validateShares(cur.total, vals, allow, cur.currency); need(!e, e!)
        for (let i = 0; i < act.length; i++) { const m = { ...act[i], share: vals[i] }; await put('budgetMembers', m); set({ members: upsert(get().members, m) }) }
      } else for (const m of act) { const x = { ...m, share: undefined }; await put('budgetMembers', x); set({ members: upsert(get().members, x) }) }
      const next = touch(cur, { split, allowUnallocated: split === 'custom' ? allow : false }); await putBudget(next); return next
    },
    async archive(id, on = true) { const next = touch(budget(id), { archivedAt: on ? Date.now() : undefined }); await putBudget(next); return next },
    async deleteBudget(id) {
      budget(id); const db = await getDb(); const OWNED = ['budgetMembers', 'budgetPayments', 'budgetExpenses', 'budgetCategories', 'budgetItems', 'budgetAllocations', 'budgetSettlements', 'budgetReceipts'] as const
      const tx = db.transaction(['budgets', ...OWNED], 'readwrite')
      for (const s of OWNED) for (const k of await tx.objectStore(s).index('byBudget').getAllKeys(id)) await tx.objectStore(s).delete(k)
      await tx.objectStore('budgets').delete(id); await tx.done
      const keep = <T extends { budgetId: string }>(l: T[]) => l.filter((x) => x.budgetId !== id)
      set({ budgets: get().budgets.filter((t) => t.id !== id), members: keep(get().members), payments: keep(get().payments), expenses: keep(get().expenses), categories: keep(get().categories), items: keep(get().items), allocations: keep(get().allocations), settlements: keep(get().settlements), receipts: keep(get().receipts) })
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
      const name = norm(e.name); need(name, 'The expense needs a name.'); const date = e.date ?? new Date().toISOString().slice(0, 10); need(DATE.test(date), 'That date is not valid.')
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
      const db = await getDb(); const tx = db.transaction(['budgetExpenses', 'budgetItems', 'budgetAllocations', 'budgetReceipts', 'budgetCategories'], 'readwrite')
      try {
        let prev: BudgetExpense | undefined
        if (edit) { prev = await tx.objectStore('budgetExpenses').get(id); need(prev, 'That expense no longer exists.'); need(prev.updatedAt === e.baseUpdatedAt, 'This expense was changed somewhere else. Close it and open it again to see the latest.') }
        if (edit) for (const s of ['budgetItems', 'budgetAllocations'] as const) for (const k of await tx.objectStore(s).index('byExpense').getAllKeys(id)) await tx.objectStore(s).delete(k)
        let receiptId = prev?.receiptId, receipt: BudgetReceipt | null = null
        if (e.receipt === null || typeof e.receipt === 'string') { for (const k of await tx.objectStore('budgetReceipts').index('byExpense').getAllKeys(id)) await tx.objectStore('budgetReceipts').delete(k); receiptId = undefined }
        if (typeof e.receipt === 'string') { need(e.receipt.startsWith('data:image/'), 'The receipt must be a picture.'); receipt = { id: newId(), budgetId: b.id, expenseId: id, image: e.receipt, createdAt: now }; receiptId = receipt.id }
        const allocs: ExpenseAllocation[] = Object.entries(al.amounts).map(([memberId, amt]) => ({ id: newId(), expenseId: id, budgetId: b.id, memberId, amount: amt }))
        const row: BudgetExpense = { id, budgetId: b.id, categoryId, name, date, subtotal, discount, charges, amount, payers, split, method: norm(e.method ?? '') || undefined, description: e.description?.trim() || undefined, receiptId, createdAt: prev?.createdAt ?? now, updatedAt: Math.max(now, (prev?.updatedAt ?? 0) + 1) }
        if (newCat) tx.objectStore('budgetCategories').put(newCat)
        tx.objectStore('budgetExpenses').put(row); for (const r of rows) tx.objectStore('budgetItems').put(r); for (const a of allocs) tx.objectStore('budgetAllocations').put(a); if (receipt) tx.objectStore('budgetReceipts').put(receipt)
        await tx.done
        const other = <T extends { expenseId: string }>(l: T[]) => l.filter((x) => x.expenseId !== id)
        set({ expenses: upsert(get().expenses, row), items: [...other(get().items), ...rows], allocations: [...other(get().allocations), ...allocs], receipts: receipt || e.receipt === null ? [...other(get().receipts), ...(receipt ? [receipt] : [])] : get().receipts, categories: newCat ? [...get().categories, newCat] : get().categories })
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
    async deleteExpense(id) {
      const db = await getDb(); const tx = db.transaction(['budgetExpenses', 'budgetItems', 'budgetAllocations', 'budgetReceipts'], 'readwrite')
      for (const s of ['budgetItems', 'budgetAllocations', 'budgetReceipts'] as const) for (const k of await tx.objectStore(s).index('byExpense').getAllKeys(id)) await tx.objectStore(s).delete(k)
      await tx.objectStore('budgetExpenses').delete(id); await tx.done
      const other = <T extends { expenseId: string }>(l: T[]) => l.filter((x) => x.expenseId !== id)
      set({ expenses: get().expenses.filter((x) => x.id !== id), items: other(get().items), allocations: other(get().allocations), receipts: other(get().receipts) })
    },
    async recordSettlement(p) {
      if (p.id) { const dup = get().settlements.find((x) => x.id === p.id); if (dup) return dup }
      const b = budget(p.budgetId); money(p.amount, 'The amount'); need(p.fromId !== p.toId, 'Someone cannot settle with themselves.')
      const ms = mine(b.id); const from = ms.find((m) => m.id === p.fromId), to = ms.find((m) => m.id === p.toId); need(from && to, 'Both people must be on this budget.')
      const date = p.date ?? new Date().toISOString().slice(0, 10); need(DATE.test(date), 'That date is not valid.'); const now = p.now ?? Date.now()
      if (!p.force) { const twin = get().settlements.find((x) => !x.voidedAt && x.budgetId === b.id && x.fromId === from.id && x.toId === to.id && x.amount === p.amount && Math.abs(now - x.createdAt) < DUPLICATE_WINDOW_MS); need(!twin, `That looks like a duplicate of the ${fmt(p.amount, b.currency)} just recorded from ${from.name} to ${to.name}.`) }
      const row: BudgetSettlement = { id: p.id ?? newId(), budgetId: b.id, fromId: from.id, toId: to.id, amount: p.amount, date, at: new Date(`${date}T12:00:00`).getTime() || now, note: p.note?.trim() || undefined, reference: p.reference?.trim() || undefined, createdAt: now }
      await put('budgetSettlements', row); set({ settlements: [...get().settlements, row] }); return row
    },
    async voidSettlement(id, reason) {
      const cur = get().settlements.find((x) => x.id === id); need(cur, 'That settlement no longer exists.'); need(!cur.voidedAt, 'That settlement was already voided.')
      const row = { ...cur, voidedAt: Date.now(), voidReason: reason?.trim() || undefined }; await put('budgetSettlements', row); set({ settlements: upsert(get().settlements, row) }); return row
    },
    summary(budgetId) {
      const t = get().budgets.find((x) => x.id === budgetId); if (!t) return null
      const own = <T extends { budgetId: string }>(l: T[]) => l.filter((x) => x.budgetId === budgetId)
      const d: BudgetData = { members: mine(budgetId), payments: own(get().payments), expenses: own(get().expenses), categories: own(get().categories), allocations: own(get().allocations), settlements: own(get().settlements) }
      return summarize(t, d)
    },
    find(q, includeArchived = false) {
      const n = q.trim().toLowerCase(); const ts = get().budgets.filter((t) => includeArchived || !t.archivedAt); if (!n) return []
      const exact = ts.filter((t) => t.title.toLowerCase() === n); if (exact.length) return exact
      return ts.filter((t) => t.title.toLowerCase().includes(n) || n.includes(t.title.toLowerCase().replace(/\s*budget$/, '')) && t.title.length > 2)
    },
  }
})
