import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb, dumpAll, getDb, restoreAll, wipeAll } from '@/db/db'
import { allocate, balances, distribute, lineTotal, suggestTransfers } from './ledger'
import { useBudgets } from './store'
import type { Budget, SplitSpec } from './types'

const T = () => useBudgets.getState()
const EMPTY = { loaded: false, budgets: [], members: [], payments: [], expenses: [], categories: [], items: [], allocations: [], settlements: [], receipts: [] }
const reset = async () => { await closeDb(); await getDb(); await wipeAll(); useBudgets.setState(EMPTY) }
const mk = (members = ['P1', 'P2', 'P3'], total = 1_000_000) => T().createBudget({ title: 'B', total, members, categories: ['Food', 'Stay'] })
const id = (b: Budget, n: string) => T().members.find((m) => m.budgetId === b.id && m.name === n)!.id
const share = (eid: string, mid: string) => T().allocations.find((a) => a.expenseId === eid && a.memberId === mid)?.amount ?? 0
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

describe('line items and distribution', () => {
  it('quantity × unit price, rounded to a whole unit', () => { expect(lineTotal(3, 12000)).toBe(36000); expect(lineTotal(1.5, 9999)).toBe(14999); expect(lineTotal(0, 5)).toBeNaN(); expect(lineTotal(-1, 5)).toBeNaN(); expect(lineTotal(1, 1.5)).toBeNaN() })
  it('distribute always adds up to the total, in proportion', () => {
    expect(distribute(100, [1, 1, 1])).toEqual([34, 33, 33]); expect(distribute(10, [1, 3])).toEqual([3, 7]); expect(distribute(5, [0, 0])).toEqual([3, 2])
    for (const [t, w] of [[999999, [1, 2, 3, 4, 5, 6, 7]], [1, [5, 5, 5]], [123456789, [33.3, 33.3, 33.4]], [0, [1, 2]]] as [number, number[]][]) expect(sum(distribute(t, w))).toBe(t)
  })
})

describe('split methods', () => {
  type It = { total: number; shares?: Record<string, number> }
  const base = { total: 10000, subtotal: 10000, items: [] as It[] }
  const run = (split: SplitSpec, extra: Partial<typeof base> = {}) => allocate({ ...base, ...extra, split })
  it('equal, with the odd unit going to the first people', () => { expect(run({ method: 'equal', participants: ['a', 'b', 'c'] })).toEqual({ amounts: { a: 3334, b: 3333, c: 3333 } }) })
  it('excluding someone means they owe nothing', () => { expect(run({ method: 'equal', participants: ['a', 'c'] })).toEqual({ amounts: { a: 5000, c: 5000 } }) })
  it('custom amounts must match the total exactly', () => {
    expect(run({ method: 'custom', participants: ['a', 'b'], values: { a: 7000, b: 3000 } })).toEqual({ amounts: { a: 7000, b: 3000 } })
    expect(run({ method: 'custom', participants: ['a', 'b'], values: { a: 7000, b: 2000 } })).toMatchObject({ error: expect.stringMatching(/short/) }); expect(run({ method: 'custom', participants: ['a', 'b'], values: { a: 8000, b: 3000 } })).toMatchObject({ error: expect.stringMatching(/over/) })
    expect(run({ method: 'custom', participants: ['a', 'b'], values: { a: -1, b: 10001 } })).toMatchObject({ error: expect.stringMatching(/zero or more/) })
  })
  it('percentages must make 100 and are rounded without losing a unit', () => {
    expect(run({ method: 'percent', participants: ['a', 'b', 'c'], values: { a: 50, b: 25, c: 25 } })).toEqual({ amounts: { a: 5000, b: 2500, c: 2500 } })
    const r = run({ method: 'percent', participants: ['a', 'b', 'c'], values: { a: 33.33, b: 33.33, c: 33.34 } }, { total: 10001 }) as { amounts: Record<string, number> }; expect(sum(Object.values(r.amounts))).toBe(10001)
    expect(run({ method: 'percent', participants: ['a', 'b'], values: { a: 60, b: 30 } })).toMatchObject({ error: expect.stringMatching(/90%/) })
  })
  it('quantity split follows who had how many units, and an unclaimed item is shared', () => {
    const items: It[] = [{ total: 6000, shares: { a: 2, b: 1 } }, { total: 3000, shares: { c: 1 } }, { total: 1000 }]
    const r = run({ method: 'quantity', participants: ['a', 'b', 'c'] }, { items }) as { amounts: Record<string, number> }
    expect(r.amounts).toEqual({ a: 4000 + 333 + 1, b: 2000 + 333, c: 3000 + 333 }); expect(sum(Object.values(r.amounts))).toBe(10000)
    expect(run({ method: 'quantity', participants: ['a'] })).toMatchObject({ error: expect.stringMatching(/needs items/) })
  })
  it('a discount or extra charge is shared in proportion, not lost', () => {
    const items: It[] = [{ total: 8000, shares: { a: 1 } }, { total: 2000, shares: { b: 1 } }], r = run({ method: 'quantity', participants: ['a', 'b'] }, { items, subtotal: 10000, total: 9000 }) as { amounts: Record<string, number> }
    expect(r.amounts).toEqual({ a: 7200, b: 1800 })
  })
})

describe('expenses are saved whole: items, allocations, payers, receipt', () => {
  beforeEach(reset)
  it('multiple items, quantities, unit prices, discount and charges give the final total', async () => {
    const b = await mk(); const e = await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'Dinner', items: [{ name: 'Plate', quantity: 3, unit: 'pcs', unitPrice: 12000 }, { name: 'Juice', quantity: 2, unitPrice: 5050 }, { name: 'Rice', quantity: 1.5, unit: 'kg', unitPrice: 8000 }], discount: 3000, charges: 2500 })
    expect(e).toMatchObject({ subtotal: 36000 + 10100 + 12000, discount: 3000, charges: 2500, amount: 58100 + 2500 - 3000 }); expect(T().items.filter((i) => i.expenseId === e.id).map((i) => i.total)).toEqual([36000, 10100, 12000])
    expect(sum(T().allocations.filter((a) => a.expenseId === e.id).map((a) => a.amount))).toBe(e.amount); expect(T().expenses[0].payers).toEqual([{ memberId: null, amount: e.amount }])
  })
  it('rejects bad items, discounts bigger than the bill, and payers that do not add up', async () => {
    const b = await mk(); const ok = { budgetId: b.id, category: 'Food', name: 'x', subtotal: 10000 }
    await expect(T().saveExpense({ ...ok, items: [{ name: ' ', quantity: 1, unitPrice: 1 }] })).rejects.toThrow(/needs a name/); await expect(T().saveExpense({ ...ok, items: [{ name: 'a', quantity: 0, unitPrice: 1 }] })).rejects.toThrow(/quantity/)
    await expect(T().saveExpense({ ...ok, items: [{ name: 'a', quantity: 1, unitPrice: -1 }] })).rejects.toThrow(/price/); await expect(T().saveExpense({ ...ok, discount: 20000 })).rejects.toThrow(/discount/)
    await expect(T().saveExpense({ ...ok, subtotal: 0 })).rejects.toThrow(/above zero/); await expect(T().saveExpense({ ...ok, payers: [{ memberId: id(b, 'P1'), amount: 4000 }] })).rejects.toThrow(/short/)
    await expect(T().saveExpense({ ...ok, payers: [{ memberId: 'ghost', amount: 10000 }] })).rejects.toThrow(/not on this budget/); await expect(T().saveExpense({ ...ok, split: { method: 'equal', participants: [] } })).rejects.toThrow(/at least one/)
    expect(T().expenses).toHaveLength(0); expect(await (await getDb()).getAll('budgetAllocations')).toEqual([])
  })
  it('a failed save leaves nothing behind (atomic)', async () => {
    const b = await mk(); await expect(T().saveExpense({ budgetId: b.id, category: 'Brand new', name: 'x', subtotal: 100, split: { method: 'custom', participants: [id(b, 'P1')], values: { [id(b, 'P1')]: 5 } } })).rejects.toThrow(/short/)
    const db = await getDb(); expect(await db.getAll('budgetExpenses')).toEqual([]); expect(T().categories.map((c) => c.name).sort()).toEqual(['Food', 'Stay']); expect((await db.getAll('budgetCategories')).length).toBe(2)
  })
  it('who paid, who owes: one person pays a group bill, others owe their shares', async () => {
    const b = await mk(); const [p1, p2, p3] = ['P1', 'P2', 'P3'].map((n) => id(b, n))
    await T().saveExpense({ budgetId: b.id, category: 'Stay', name: 'Hotel', subtotal: 90000, payers: [{ memberId: p1, amount: 90000 }] })
    const s = T().summary(b.id)!, by = (n: string) => s.balances.find((x) => x.member.name === n)!
    expect(by('P1')).toMatchObject({ paid: 90000, share: 30000, net: 60000, owedToThem: 60000, owes: 0 }); expect(by('P2')).toMatchObject({ paid: 0, share: 30000, net: -30000, owes: 30000 })
    expect(s.transfers).toEqual(expect.arrayContaining([{ from: p2, to: p1, amount: 30000 }, { from: p3, to: p1, amount: 30000 }])); expect(sum(s.balances.map((x) => x.net))).toBe(0)
    expect(s).toMatchObject({ spent: 90000, fundSpent: 0, memberSpent: 90000, collected: 0, cashOnHand: 0 })   // contributions and merchant payments never mix
  })
  it('several payers, a partial reimbursement, then a full one', async () => {
    const b = await mk(); const [p1, p2, p3] = ['P1', 'P2', 'P3'].map((n) => id(b, n))
    await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'Feast', subtotal: 60000, payers: [{ memberId: p1, amount: 40000 }, { memberId: p2, amount: 20000 }] })
    let s = T().summary(b.id)!; expect(s.balances.map((x) => x.net)).toEqual([20000, 0, -20000])
    await T().recordSettlement({ budgetId: b.id, fromId: p3, toId: p1, amount: 5000 }); s = T().summary(b.id)!
    expect(s.balances.map((x) => x.net)).toEqual([15000, 0, -15000]); expect(s.balances[2]).toMatchObject({ sent: 5000, owes: 20000 }); expect(s.reimbursed).toBe(5000); expect(s.transfers).toEqual([{ from: p3, to: p1, amount: 15000 }])
    await T().recordSettlement({ budgetId: b.id, fromId: p3, toId: p1, amount: 15000, now: Date.now() + 10_000 }); s = T().summary(b.id)!; expect(s.balances.map((x) => x.net)).toEqual([0, 0, 0]); expect(s.transfers).toEqual([]); expect(s.spent).toBe(60000)   // reimbursing never changes spending
  })
  it('an expense paid partly by the fund and partly by a person only counts the person’s part as owed', async () => {
    const b = await mk(['A', 'B'], 100000); await T().recordPayment({ budgetId: b.id, memberId: id(b, 'A'), amount: 30000, now: 1 })
    await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'Mixed', subtotal: 20000, payers: [{ memberId: null, amount: 10000 }, { memberId: id(b, 'A'), amount: 10000 }] })
    const s = T().summary(b.id)!; expect(s).toMatchObject({ collected: 30000, spent: 20000, fundSpent: 10000, memberSpent: 10000, cashOnHand: 20000 }); expect(s.balances.map((x) => x.net)).toEqual([5000, -5000])
  })
  it('a voided settlement stops counting but stays on record; a settlement cannot be to oneself or a stranger', async () => {
    const b = await mk(); const [p1, p2] = [id(b, 'P1'), id(b, 'P2')]
    await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'x', subtotal: 3000, payers: [{ memberId: p1, amount: 3000 }] }); const st = await T().recordSettlement({ budgetId: b.id, fromId: p2, toId: p1, amount: 1000, note: 'upi', reference: 'REF1' })
    await T().voidSettlement(st.id, 'typo'); expect(T().summary(b.id)!.reimbursed).toBe(0); expect(T().settlements).toHaveLength(1); expect(T().settlements[0]).toMatchObject({ reference: 'REF1', voidReason: 'typo' })
    await expect(T().recordSettlement({ budgetId: b.id, fromId: p1, toId: p1, amount: 5 })).rejects.toThrow(/themselves/); await expect(T().recordSettlement({ budgetId: b.id, fromId: p1, toId: 'x', amount: 5 })).rejects.toThrow(/Both people/); await expect(T().recordSettlement({ budgetId: b.id, fromId: p1, toId: p2, amount: -5 })).rejects.toThrow(/above zero/)
  })
  it('settlement suggestions use few transfers and zero everyone out', () => {
    const nets = [{ id: 'a', net: 5000 }, { id: 'b', net: -3000 }, { id: 'c', net: -2000 }, { id: 'd', net: 7000 }, { id: 'e', net: -7000 }], t = suggestTransfers(nets)
    expect(t.length).toBeLessThanOrEqual(4); const after = Object.fromEntries(nets.map((n) => [n.id, n.net])); for (const x of t) { after[x.from] += x.amount; after[x.to] -= x.amount }; expect(Object.values(after).every((v) => v === 0)).toBe(true)
    expect(suggestTransfers([{ id: 'a', net: 0 }])).toEqual([])
  })
  it('rounding: a bill that does not divide still balances to the last unit', async () => {
    const b = await mk(['P1', 'P2', 'P3'], 100000); const p1 = id(b, 'P1'); const e = await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'Odd', subtotal: 10001, payers: [{ memberId: p1, amount: 10001 }] })
    expect([share(e.id, p1), share(e.id, id(b, 'P2')), share(e.id, id(b, 'P3'))]).toEqual([3334, 3334, 3333]); const s = T().summary(b.id)!; expect(sum(s.balances.map((x) => x.net))).toBe(0); expect(s.balances[0].net).toBe(10001 - 3334)
  })
  it('editing replaces the items and allocations atomically and refuses to overwrite a newer change', async () => {
    const b = await mk(); const e = await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'Lunch', items: [{ name: 'A', quantity: 1, unitPrice: 3000 }] })
    const e2 = await T().saveExpense({ id: e.id, baseUpdatedAt: e.updatedAt, budgetId: b.id, category: 'Food', name: 'Lunch', items: [{ name: 'A', quantity: 2, unitPrice: 3000 }, { name: 'B', quantity: 1, unitPrice: 600 }] })
    expect(e2.amount).toBe(6600); expect(T().items.filter((i) => i.expenseId === e.id)).toHaveLength(2); expect(T().allocations.filter((a) => a.expenseId === e.id)).toHaveLength(3); expect(sum(T().allocations.map((a) => a.amount))).toBe(6600)
    await expect(T().saveExpense({ id: e.id, baseUpdatedAt: e.updatedAt, budgetId: b.id, category: 'Food', name: 'stale', subtotal: 1 })).rejects.toThrow(/changed somewhere else/); expect(T().expenses[0].name).toBe('Lunch')
    expect(await (await getDb()).getAll('budgetItems')).toHaveLength(2)
  })
  it('adding items to an existing expense recalculates the split and the single payer’s amount', async () => {
    const b = await mk(); const p1 = id(b, 'P1'); const e = await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'Lunch', items: [{ name: 'A', quantity: 1, unitPrice: 3000 }], payers: [{ memberId: p1, amount: 3000 }] })
    const e2 = await T().addExpenseItems(e.id, [{ name: 'B', quantity: 2, unitPrice: 1500 }]); expect(e2.amount).toBe(6000); expect(e2.payers).toEqual([{ memberId: p1, amount: 6000 }]); expect(share(e.id, p1)).toBe(2000)
    await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'Custom', subtotal: 100, split: { method: 'custom', participants: [p1], values: { [p1]: 100 } }, id: 'c1' })
    await expect(T().addExpenseItems('c1', [{ name: 'x', quantity: 1, unitPrice: 1 }])).rejects.toThrow(/custom/)
  })
  it('a double submit saves once; a look-alike within seconds is refused', async () => {
    const b = await mk(); const a = await T().saveExpense({ id: 'x1', budgetId: b.id, category: 'Food', name: 'Tea', subtotal: 500, now: 1000 }); const c = await T().saveExpense({ id: 'x1', budgetId: b.id, category: 'Food', name: 'Tea', subtotal: 500, now: 1001 }); expect(c.id).toBe(a.id)
    await expect(T().saveExpense({ budgetId: b.id, category: 'Food', name: 'tea', subtotal: 500, now: 1500 })).rejects.toThrow(/duplicate/); expect(T().expenses).toHaveLength(1); expect(T().allocations.filter((x) => x.expenseId === 'x1')).toHaveLength(3)
  })
  it('receipts attach, replace and go with the expense', async () => {
    const b = await mk(); const e = await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'r', subtotal: 100, receipt: 'data:image/jpeg;base64,AAA' }); expect(T().receipts).toHaveLength(1); expect(e.receiptId).toBe(T().receipts[0].id)
    await expect(T().saveExpense({ budgetId: b.id, category: 'Food', name: 'bad', subtotal: 100, receipt: 'http://x' })).rejects.toThrow(/picture/)
    await T().saveExpense({ id: e.id, baseUpdatedAt: e.updatedAt, budgetId: b.id, category: 'Food', name: 'r', subtotal: 100, receipt: null }); expect(T().receipts).toHaveLength(0); expect(await (await getDb()).getAll('budgetReceipts')).toEqual([])
    const f = await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'r2', subtotal: 100, receipt: 'data:image/jpeg;base64,BBB' }); await T().deleteExpense(f.id); const db = await getDb()
    for (const s of ['budgetReceipts', 'budgetItems', 'budgetAllocations'] as const) expect((await db.getAll(s)).filter((x) => x.expenseId === f.id)).toEqual([])
  })
})

describe('categories', () => {
  beforeEach(reset)
  it('add, rename, plan, reorder and delete', async () => {
    const b = await mk(); const food = T().categoryOf(b.id, 'food')!; await T().updateCategory(food.id, { name: 'Meals', allocated: 300000 }); expect(T().categoryOf(b.id, 'MEALS')!.allocated).toBe(300000)
    const c = await T().addCategory(b.id, ' Gifts ', 100000); expect(c.name).toBe('Gifts'); await expect(T().addCategory(b.id, 'gifts')).rejects.toThrow(/already/)
    await T().moveCategory(c.id, -1); const order = T().categories.filter((x) => x.budgetId === b.id).sort((a, z) => a.order - z.order).map((x) => x.name); expect(order).toEqual(['Meals', 'Gifts', 'Stay']); await T().moveCategory(T().categoryOf(b.id, 'Meals')!.id, -1)
    expect(T().categories.filter((x) => x.budgetId === b.id).sort((a, z) => a.order - z.order)[0].name).toBe('Meals')
    await expect(T().addCategory(b.id, 'Huge', 700000)).rejects.toThrow(/more than/); await expect(T().updateBudget(b.id, { total: 350000 })).rejects.toThrow(/planned at/)
    await T().deleteCategory(c.id); expect(T().categoryOf(b.id, 'Gifts')).toBeUndefined()
  })
  it('deleting a category that has expenses needs somewhere to move them', async () => {
    const b = await mk(); await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'x', subtotal: 500 }); const food = T().categoryOf(b.id, 'Food')!, stay = T().categoryOf(b.id, 'Stay')!
    await expect(T().deleteCategory(food.id)).rejects.toThrow(/Choose a category/); await T().deleteCategory(food.id, stay.id); expect(T().expenses[0].categoryId).toBe(stay.id); expect(T().summary(b.id)!.spent).toBe(500)
  })
  it('category dashboard figures: planned, spent, remaining, count, payers, people', async () => {
    const b = await mk(); const food = T().categoryOf(b.id, 'Food')!; await T().updateCategory(food.id, { allocated: 100000 }); const [p1, p2] = [id(b, 'P1'), id(b, 'P2')]
    await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'a', subtotal: 30000, payers: [{ memberId: p1, amount: 30000 }] }); await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'b', subtotal: 60000, payers: [{ memberId: p2, amount: 20000 }, { memberId: null, amount: 40000 }] }); await T().saveExpense({ budgetId: b.id, category: 'Stay', name: 'c', subtotal: 1000 })
    const c = T().summary(b.id)!.categories.find((x) => x.category.id === food.id)!
    expect(c).toMatchObject({ allocated: 100000, spent: 90000, remaining: 10000, count: 2, overBudget: false }); expect(c.payers).toEqual([{ memberId: null, amount: 40000 }, { memberId: p1, amount: 30000 }, { memberId: p2, amount: 20000 }])
    expect(c.people.find((x) => x.member.id === p1)).toMatchObject({ paid: 30000, share: 30000, net: 13333 }); expect(T().summary(b.id)!).toMatchObject({ categoryPlanned: 100000, categoryUnplanned: 900000 })
    await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'd', subtotal: 20000 }); expect(T().summary(b.id)!.categories.find((x) => x.category.id === food.id)).toMatchObject({ remaining: -10000, overBudget: true })
  })
})

describe('older rows, persistence and sync', () => {
  beforeEach(reset)
  it('expenses saved before categories existed are converted on load, keeping their totals', async () => {
    const b = await mk(['A', 'B'], 100000); const db = await getDb()
    await db.put('budgetExpenses', { id: 'old', budgetId: b.id, name: 'Tea', amount: 5001, date: '2026-01-01', paidBy: id(b, 'A'), category: 'Snacks', createdAt: 1, updatedAt: 1 } as never)
    useBudgets.setState(EMPTY); await T().load(); const e = T().expenses.find((x) => x.id === 'old')!
    expect(T().categories.find((c) => c.id === e.categoryId)!.name).toBe('Snacks'); expect(e.payers).toEqual([{ memberId: id(b, 'A'), amount: 5001 }]); expect(e.category).toBeUndefined(); expect([share('old', id(b, 'A')), share('old', id(b, 'B'))]).toEqual([2501, 2500])
    useBudgets.setState(EMPTY); await T().load(); expect(T().categories.filter((c) => c.name === 'Snacks')).toHaveLength(1); expect(T().allocations.filter((a) => a.expenseId === 'old')).toHaveLength(2)
  })
  it('everything survives a reload and is in the sync payload; merging twice changes nothing; deleting a budget removes every record', async () => {
    const b = await mk(); const p1 = id(b, 'P1'); const e = await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'Dinner', items: [{ name: 'A', quantity: 2, unitPrice: 1000 }], payers: [{ memberId: p1, amount: 2000 }], receipt: 'data:image/jpeg;base64,AAA' }); await T().recordSettlement({ budgetId: b.id, fromId: id(b, 'P2'), toId: p1, amount: 300, now: 5 })
    const before = T().summary(b.id); useBudgets.setState(EMPTY); await closeDb(); await T().load(); expect(T().summary(b.id)).toEqual(before)
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    try {
      const cloud = await dumpAll({ cloud: true }); for (const s of ['budgetCategories', 'budgetItems', 'budgetAllocations', 'budgetSettlements', 'budgetReceipts', 'budgetExpenses'] as const) expect(cloud[s].length).toBeGreaterThan(0)
      await restoreAll(JSON.parse(JSON.stringify(cloud)), 'merge'); await restoreAll(JSON.parse(JSON.stringify(cloud)), 'merge'); const db = await getDb(); expect(await db.getAll('budgetAllocations')).toHaveLength(3); expect(await db.getAll('budgetItems')).toHaveLength(1)
    } finally { Object.defineProperty(navigator, 'onLine', { value: true, configurable: true }) }
    await T().deleteBudget(b.id); const db = await getDb(); for (const s of ['budgets', 'budgetMembers', 'budgetPayments', 'budgetExpenses', 'budgetCategories', 'budgetItems', 'budgetAllocations', 'budgetSettlements', 'budgetReceipts'] as const) expect(await db.getAll(s)).toEqual([]); void e
  })
  it('budget changes recompute category headroom and keep every expense and allocation', async () => {
    const b = await mk(['A', 'B'], 200000); await T().updateCategory(T().categoryOf(b.id, 'Food')!.id, { allocated: 150000 }); await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'x', subtotal: 40000 })
    await T().updateBudget(b.id, { total: 160000 }); expect(T().summary(b.id)).toMatchObject({ total: 160000, remainingBudget: 120000, categoryUnplanned: 10000, perPerson: 80000 }); expect(T().allocations).toHaveLength(2)
  })
  it('balances only count people involved and ignore removed members with nothing to settle', async () => {
    const b = await mk(['A', 'B']); await T().removeMember(id(b, 'B')); expect(balances(T().members, [], [], [])).toHaveLength(2); expect(T().summary(b.id)!.balances.map((x) => x.member.name)).toEqual(['A'])
  })
})
