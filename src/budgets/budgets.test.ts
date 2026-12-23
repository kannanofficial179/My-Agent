import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb, dumpAll, getDb, restoreAll, wipeAll } from '@/db/db'
import { fmt, parseAmount, splitEvenly, validateShares } from './logic'
import { useBudgets } from './store'

const T = () => useBudgets.getState()
const reset = async () => { await closeDb(); await getDb(); await wipeAll(); useBudgets.setState({ loaded: false, budgets: [], members: [], payments: [], expenses: [], categories: [], items: [], allocations: [], settlements: [], receipts: [] }) }
const ooty = () => T().createBudget({ title: 'Alpha', total: 500000, members: ['Ann', 'Ben', 'Cy', 'Dee', 'Eli'] })
const mid = (name: string, budgetId?: string) => T().members.find((m) => m.name === name && (!budgetId || m.budgetId === budgetId))!.id
let clock = 1_000_000
const pay = (budgetId: string, who: string, amount: number, extra: object = {}) => T().recordPayment({ budgetId, memberId: mid(who, budgetId), amount, now: (clock += 10_000), ...extra })

describe('money helpers', () => {
  it('parses amounts into minor units and rejects junk', () => {
    expect(parseAmount('₹5,000')).toBe(500000); expect(parseAmount('1.5k')).toBe(150000); expect(parseAmount('250.50')).toBe(25050); expect(parseAmount('Rs. 1000')).toBe(100000)
    for (const bad of ['', '0', '-5', 'abc', '1e9', '1.2.3', 'NaN']) expect(parseAmount(bad)).toBeNull()
    expect(parseAmount('500', 'JPY')).toBe(500)
  })
  it('formats with Indian grouping for rupees', () => { expect(fmt(500000)).toBe('₹5,000'); expect(fmt(12345678)).toBe('₹1,23,456.78'); expect(fmt(100000)).toBe('₹1,000'); expect(fmt(83334)).toBe('₹833.34') })
  it('splits so parts always add up exactly', () => {
    expect(splitEvenly(500000, 5)).toEqual([100000, 100000, 100000, 100000, 100000])
    const parts = splitEvenly(100000, 3); expect(parts).toEqual([33334, 33333, 33333]); expect(parts.reduce((a, b) => a + b)).toBe(100000)
    for (const [t, n] of [[1, 3], [999999, 7], [100, 100], [5, 8]]) expect(splitEvenly(t, n).reduce((a, b) => a + b, 0)).toBe(t)
  })
  it('validates custom shares', () => {
    expect(validateShares(1000, [400, 600], false)).toBeNull(); expect(validateShares(1000, [400, 500], false)).toMatch(/not assigned/); expect(validateShares(1000, [400, 500], true)).toBeNull(); expect(validateShares(1000, [600, 500], true)).toMatch(/over the total/); expect(validateShares(1000, [-1, 1001], true)).toMatch(/zero or more/)
  })
})

describe('budget total: the Ooty example', () => {
  beforeEach(reset)
  it('five members, ₹5,000: ₹1,000 each, two paid, three pending', async () => {
    const t = await ooty(); await pay(t.id, 'Ann', 100000); await pay(t.id, 'Ben', 100000)
    const s = T().summary(t.id)!
    expect(s.perPerson).toBe(100000); expect(s.collected).toBe(200000); expect(s.pending).toBe(300000); expect(s.paidCount).toBe(2); expect(s.pendingCount).toBe(3); expect(s.partialCount).toBe(0)
    expect(s.rows.map((r) => [r.member.name, r.expected, r.paid, r.status])).toEqual([['Ann', 100000, 100000, 'paid'], ['Ben', 100000, 100000, 'paid'], ['Cy', 100000, 0, 'pending'], ['Dee', 100000, 0, 'pending'], ['Eli', 100000, 0, 'pending']])
  })
  it('partial, then more payments by the same person, recalculate every time', async () => {
    const t = await ooty(); await pay(t.id, 'Cy', 50000)
    let r = T().summary(t.id)!.rows.find((x) => x.member.name === 'Cy')!; expect([r.status, r.remaining]).toEqual(['partial', 50000])
    await pay(t.id, 'Cy', 30000); r = T().summary(t.id)!.rows.find((x) => x.member.name === 'Cy')!; expect([r.status, r.paid, r.remaining, r.payments.length]).toEqual(['partial', 80000, 20000, 2])
    await pay(t.id, 'Cy', 20000); r = T().summary(t.id)!.rows.find((x) => x.member.name === 'Cy')!; expect([r.status, r.remaining]).toEqual(['paid', 0])
    expect(T().summary(t.id)!.collected).toBe(100000)
  })
  it('overpaying shows as extra and does not reduce anyone else’s balance', async () => {
    const t = await ooty(); await pay(t.id, 'Ann', 150000); const s = T().summary(t.id)!
    expect(s.rows[0]).toMatchObject({ status: 'paid', extra: 50000, remaining: 0 }); expect(s.pending).toBe(400000); expect(s.collected).toBe(150000)
  })
  it('rejects zero, negative, fractional, NaN and absurd payments, and strangers', async () => {
    const t = await ooty()
    for (const a of [0, -100, 1.5, NaN, Infinity, 1e15]) await expect(pay(t.id, 'Ann', a)).rejects.toThrow(/above zero/)
    await expect(T().recordPayment({ budgetId: t.id, memberId: 'nope', amount: 100 })).rejects.toThrow(/not on this budget/)
    expect(T().payments).toHaveLength(0); expect(await (await getDb()).getAll('budgetPayments')).toEqual([])
  })
  it('a double tap cannot record twice: same id is idempotent, and a look-alike is refused', async () => {
    const t = await ooty(); const a = await T().recordPayment({ budgetId: t.id, memberId: mid('Ann'), amount: 1000, id: 'k1', now: 5000 })
    const b = await T().recordPayment({ budgetId: t.id, memberId: mid('Ann'), amount: 1000, id: 'k1', now: 5001 }); expect(b.id).toBe(a.id)
    await expect(T().recordPayment({ budgetId: t.id, memberId: mid('Ann'), amount: 1000, now: 5500 })).rejects.toThrow(/duplicate/)
    await T().recordPayment({ budgetId: t.id, memberId: mid('Ann'), amount: 1000, now: 5500, force: true }); await T().recordPayment({ budgetId: t.id, memberId: mid('Ann'), amount: 1000, now: 9000 })
    expect(T().payments).toHaveLength(3)
  })
  it('a voided payment stays in the history but stops counting', async () => {
    const t = await ooty(); const p = await pay(t.id, 'Ann', 100000); await T().voidPayment(p.id, 'wrong person')
    expect(T().summary(t.id)!.collected).toBe(0); expect(T().payments).toHaveLength(1); expect(T().payments[0].voidReason).toBe('wrong person'); await expect(T().voidPayment(p.id)).rejects.toThrow(/already/)
  })
})

describe('total changes, members and rounding', () => {
  beforeEach(reset)
  it('changing the total recalculates shares and leaves payments alone', async () => {
    const t = await ooty(); await pay(t.id, 'Ann', 100000); const before = [...T().payments]
    await T().updateBudget(t.id, { total: 600000 }); const s = T().summary(t.id)!
    expect(s.perPerson).toBe(120000); expect(s.rows[0]).toMatchObject({ status: 'partial', remaining: 20000 }); expect(T().payments).toEqual(before)
    await expect(T().updateBudget(t.id, { total: 0 })).rejects.toThrow(/above zero/); await expect(T().updateBudget(t.id, { total: -5 })).rejects.toThrow()
  })
  it('adding a member reshuffles what is owed but never touches a payment', async () => {
    const t = await ooty(); await pay(t.id, 'Ann', 100000); const before = JSON.stringify(T().payments)
    await T().addMember(t.id, 'Anu'); const s = T().summary(t.id)!
    expect(s.rows).toHaveLength(6); expect(s.rows.map((r) => r.expected)).toEqual([83334, 83334, 83333, 83333, 83333, 83333]); expect(s.rows.reduce((a, r) => a + r.expected, 0)).toBe(500000)
    expect(JSON.stringify(T().payments)).toBe(before); expect(s.rows[0]).toMatchObject({ status: 'paid', extra: 16666 })
    await expect(T().addMember(t.id, ' anu ')).rejects.toThrow(/already/)
  })
  it('removing a member keeps their payments on record, collected stays honest', async () => {
    const t = await ooty(); await pay(t.id, 'Eli', 40000); await T().removeMember(mid('Eli'))
    const s = T().summary(t.id)!; expect(s.rows).toHaveLength(4); expect(s.perPerson).toBe(125000); expect(s.collected).toBe(40000); expect(s.removed).toHaveLength(1); expect(s.removed[0].paid).toBe(40000)
    expect(T().payments).toHaveLength(1); expect(T().members.some((m) => m.name === 'Eli')).toBe(true)
  })
  it('allows a budget with no participants, and a removed name can be reused', async () => {
    const t = await T().createBudget({ title: 'Solo', total: 1000, members: ['A'] }); await T().removeMember(mid('A')); expect(T().summary(t.id)!.rows).toEqual([])
    await T().addMember(t.id, 'B'); await T().removeMember(mid('B')); await expect(T().addMember(t.id, 'B')).resolves.toBeTruthy()
  })
  it('rounding: ₹1,000 across 3 people adds to exactly ₹1,000', async () => {
    const t = await T().createBudget({ title: 'R', total: 100000, members: ['A', 'B', 'C'] }); const s = T().summary(t.id)!
    expect(s.rows.map((r) => r.expected)).toEqual([33334, 33333, 33333]); expect(s.expected).toBe(100000)
    await pay(t.id, 'A', 33334); await pay(t.id, 'B', 33333); await pay(t.id, 'C', 33333); const f = T().summary(t.id)!; expect(f.pending).toBe(0); expect(f.paidCount).toBe(3)
  })
  it('custom split must match the total unless unallocated is chosen', async () => {
    await expect(T().createBudget({ title: 'C', total: 1000, members: ['A', 'B'], split: 'custom', shares: [400, 500] })).rejects.toThrow(/not assigned/)
    await expect(T().createBudget({ title: 'C', total: 1000, members: ['A', 'B'], split: 'custom', shares: [600, 500] })).rejects.toThrow(/over the total/)
    const ok = await T().createBudget({ title: 'C', total: 1000, members: ['A', 'B'], split: 'custom', shares: [400, 600] }); const s = T().summary(ok.id)!
    expect(s.rows.map((r) => r.expected)).toEqual([400, 600]); expect(s.unallocated).toBe(0)
    const loose = await T().createBudget({ title: 'D', total: 1000, members: ['A', 'B'], split: 'custom', shares: [400, 500], allowUnallocated: true }); expect(T().summary(loose.id)!.unallocated).toBe(100)
    await expect(T().updateBudget(ok.id, { total: 2000 })).rejects.toThrow(/not assigned/)
  })
  it('switching equal → custom starts from the equal split and can be edited', async () => {
    const t = await ooty(); await T().setSplit(t.id, 'custom'); expect(T().summary(t.id)!.rows.map((r) => r.expected)).toEqual(Array(5).fill(100000))
    await T().setSplit(t.id, 'custom', { [mid('Ann')]: 200000, [mid('Ben')]: 0, [mid('Cy')]: 100000, [mid('Dee')]: 100000, [mid('Eli')]: 100000 }); expect(T().summary(t.id)!.rows[0].expected).toBe(200000)
    await expect(T().setSplit(t.id, 'custom', { [mid('Ann')]: 1 })).rejects.toThrow(/not assigned/); await T().setSplit(t.id, 'equal'); expect(T().summary(t.id)!.perPerson).toBe(100000)
  })
  it('validates the budget itself', async () => {
    await expect(T().createBudget({ title: ' ', total: 1, members: ['A'] })).rejects.toThrow(/title/); await expect(T().createBudget({ title: 'x', total: 0, members: ['A'] })).rejects.toThrow(/above zero/)
    await expect(T().createBudget({ title: 'x', total: 100, members: ['A', 'a'] })).rejects.toThrow(/same name/)
    await expect(T().createBudget({ title: 'x', total: 100, members: ['A'], date: '12/05' })).rejects.toThrow(/date/)
  })
})

describe('expenses are not contributions', () => {
  beforeEach(reset)
  it('keeps total, collected, spent and remaining apart', async () => {
    const t = await ooty(); await pay(t.id, 'Ann', 100000); await pay(t.id, 'Ben', 100000)
    await T().addExpense({ budgetId: t.id, name: 'Hotel', amount: 200000, category: 'Stay' }); await T().addExpense({ budgetId: t.id, name: 'Lunch', amount: 100000, category: 'Food', paidBy: mid('Ann') }); await T().addExpense({ budgetId: t.id, name: 'Petrol', amount: 100000, category: 'Fuel' })
    const s = T().summary(t.id)!
    expect(s).toMatchObject({ total: 500000, collected: 200000, pending: 300000, spent: 400000, remainingBudget: 100000, fundSpent: 300000, memberSpent: 100000, cashOnHand: -100000, overBudget: false })
    expect(s.byCategory[0]).toEqual({ category: 'Stay', amount: 200000 }); expect(s.byCategory.find((c) => c.category === 'Food')!.amount).toBe(100000)
    await T().addExpense({ budgetId: t.id, name: 'Extra', amount: 200000 }); expect(T().summary(t.id)!.overBudget).toBe(true)
  })
  it('edits, deletes and validates expenses', async () => {
    const t = await ooty(); const e = await T().addExpense({ budgetId: t.id, name: 'Tea', amount: 5000 })
    await T().saveExpense({ id: e.id, baseUpdatedAt: e.updatedAt, budgetId: t.id, name: 'Tea', subtotal: 7000, category: 'Food' }); expect(T().expenses[0]).toMatchObject({ amount: 7000 }); expect(T().categories.find((c) => c.id === T().expenses[0].categoryId)!.name).toBe('Food')
    await expect(T().addExpense({ budgetId: t.id, name: 'x', amount: -1 })).rejects.toThrow(/above zero/); await expect(T().addExpense({ budgetId: t.id, name: 'x', amount: 1, paidBy: 'ghost' })).rejects.toThrow(/not on this budget/)
    await T().deleteExpense(e.id); expect(T().expenses).toEqual([])
  })
})

describe('persistence, archive, isolation and sync payload', () => {
  beforeEach(reset)
  it('everything survives a reload from IndexedDB', async () => {
    const t = await ooty(); await pay(t.id, 'Ann', 100000); await pay(t.id, 'Ben', 50000); await T().addExpense({ budgetId: t.id, name: 'Hotel', amount: 200000, category: 'Stay' }); await T().voidPayment(T().payments[1].id)
    const before = T().summary(t.id); useBudgets.setState({ loaded: false, budgets: [], members: [], payments: [], expenses: [], categories: [], items: [], allocations: [], settlements: [], receipts: [] }); await closeDb(); await T().load()
    expect(T().summary(t.id)).toEqual(before); expect(T().payments).toHaveLength(2)
  })
  it('archives and restores without losing anything; deleting removes every record', async () => {
    const t = await ooty(); await pay(t.id, 'Ann', 100); await T().archive(t.id); expect(T().budgets[0].archivedAt).toBeTruthy(); expect(T().find('alpha')).toEqual([]); expect(T().find('alpha', true)).toHaveLength(1)
    await T().archive(t.id, false); expect(T().find('alpha')).toHaveLength(1); expect(T().summary(t.id)!.collected).toBe(100)
    await T().deleteBudget(t.id); const db = await getDb(); for (const s of ['budgets', 'budgetMembers', 'budgetPayments', 'budgetExpenses'] as const) expect(await db.getAll(s)).toEqual([])
  })
  it('budgets do not leak into one another', async () => {
    const a = await ooty(); const b = await T().createBudget({ title: 'Beta', total: 300000, members: ['Ann', 'Zoe'] })
    await pay(a.id, 'Ann', 100000); expect(T().summary(b.id)!.collected).toBe(0); expect(T().summary(b.id)!.perPerson).toBe(150000)
    await expect(T().recordPayment({ budgetId: b.id, memberId: mid('Ben', a.id), amount: 100 })).rejects.toThrow(/not on this budget/)
  })
  it('works offline and goes into the account-sync payload and the backup', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    try {
      const t = await ooty(); await pay(t.id, 'Ann', 100000)
      const cloud = await dumpAll({ cloud: true }); expect(cloud.budgets).toHaveLength(1); expect(cloud.budgetMembers).toHaveLength(5); expect(cloud.budgetPayments).toHaveLength(1)
      // the other device pulls it: merge, same ids, nothing doubled; its own later payment survives
      await restoreAll(JSON.parse(JSON.stringify(cloud)), 'merge'); await pay(t.id, 'Ben', 100000); await restoreAll(JSON.parse(JSON.stringify(cloud)), 'merge')
      const db = await getDb(); expect(await db.getAll('budgetPayments')).toHaveLength(2); expect(await db.getAll('budgetMembers')).toHaveLength(5)
    } finally { Object.defineProperty(navigator, 'onLine', { value: true, configurable: true }) }
  })
})

describe('universal budgets', () => {
  beforeEach(reset)
  it('works with no participants: expenses against a personal total', async () => {
    const b = await T().createBudget({ title: 'Groceries', purpose: 'Household', total: 800000, members: [], description: 'monthly' }); await T().addExpense({ budgetId: b.id, name: 'Veg', amount: 120050, category: 'Food', method: 'UPI' })
    const s = T().summary(b.id)!; expect(s).toMatchObject({ rows: [], expected: 0, collected: 0, pending: 0, spent: 120050, remainingBudget: 679950, perPerson: null }); expect(T().budgets[0]).toMatchObject({ purpose: 'Household', description: 'monthly' }); expect(T().expenses[0].method).toBe('UPI')
  })
  it('purpose and categories are free text, and default sensibly when blank', async () => {
    const b = await T().createBudget({ title: 'x', total: 100, members: [] }); expect(b.purpose).toBe('Personal')
    await T().updateBudget(b.id, { purpose: ' Wedding fund ', title: 'Renamed' }); expect(T().budgets[0]).toMatchObject({ purpose: 'Wedding fund', title: 'Renamed' })
    await T().addExpense({ budgetId: b.id, name: 'e', amount: 1, category: 'Whatever I like' }); expect(T().categories.find((c) => c.id === T().expenses[0].categoryId)!.name).toBe('Whatever I like')
  })
  it('individual targets differ per person and pending is per person', async () => {
    const b = await T().createBudget({ title: 'x', total: 10000, members: ['P', 'Q', 'R'], split: 'custom', shares: [5000, 3000, 2000] })
    await T().recordPayment({ budgetId: b.id, memberId: mid('Q'), amount: 1000, now: 1 }); const s = T().summary(b.id)!
    expect(s.rows.map((r) => [r.expected, r.remaining, r.status])).toEqual([[5000, 5000, 'pending'], [3000, 2000, 'partial'], [2000, 2000, 'pending']]); expect(s.pending).toBe(9000)
  })
  it('a starting database holds no sample data', async () => { await T().load(); expect(T().budgets).toEqual([]); expect(T().payments).toEqual([]); expect(T().members).toEqual([]) })
})
