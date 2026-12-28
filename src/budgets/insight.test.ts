import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb, wipeAll } from '@/db/db'
import { calculate, isSum, readAmount } from './calc'
import { balancesOf, budgetFacts, byCategory, byMonth, debts, duplicates, home, ledger, loans, mySpending, owing, personStats, rangeOf } from './insight'
import { dayOf, fmt } from './logic'
import { nextDate, useBudgets } from './store'
import { PERSONAL_ID } from './types'

const T = () => useBudgets.getState()
const id = (b: { id: string }, n: string) => T().members.find((m) => m.budgetId === b.id && m.name === n)!.id
const EMPTY = { loaded: false, budgets: [], members: [], payments: [], expenses: [], categories: [], items: [], allocations: [], settlements: [], receipts: [], events: [], entries: [], plans: [] }
beforeEach(async () => { await closeDb(); await getDb(); await wipeAll(); useBudgets.setState(EMPTY); await T().load() })
const reload = async () => { useBudgets.setState(EMPTY); await closeDb(); await T().load() }
const R = 100   // one rupee
const trip = async (self = true) => T().createBudget({ title: 'Ooty Trip', members: ['Durai', 'A', 'C', 'D'], categories: ['Food'], selfIndex: self ? 0 : undefined })
/** Food 5 × ₹100 shared by four, and a ₹200 gift that is Durai's own. */
const sample = async (self = true) => {
  const b = await trip(self), du = id(b, 'Durai'), all = ['Durai', 'A', 'C', 'D'].map((n) => id(b, n))
  const food = await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'Food', items: [{ name: 'Food', quantity: 5, unitPrice: 100 * R }], payers: [{ memberId: du, amount: 500 * R }], split: { method: 'equal', participants: all } })
  const gift = await T().saveExpense({ budgetId: b.id, category: 'Gifts', name: 'Gift', subtotal: 200 * R, payers: [{ memberId: du, amount: 200 * R }], split: { method: 'equal', participants: [du] } })
  return { b, du, food, gift }
}

describe('calculator', () => {
  it('works out the sums people type', () => {
    for (const [t, v] of [['5 × 100', 500], ['3 × 250 + 100', 850], ['750 / 3', 250], ['1200 - 200', 1000], ['(2+3)*4', 20], ['1,200.50 + ₹10', 1210.5], ['5x100', 500], ['2 + 3 × 4', 14], ['-50 + 100', 50]] as const) expect(calculate(t)).toMatchObject({ minor: Math.round(v * 100), rounded: false })
    expect(calculate('3 × 250 + 100')).toMatchObject({ text: '3 × 250 + 100' }); expect(calculate('100/3')).toMatchObject({ minor: 3333, rounded: true }); expect(calculate('750/7*7')).toMatchObject({ minor: 75000, rounded: false }); expect(calculate('0.1+0.2')).toMatchObject({ minor: 30, rounded: false })
  })
  it('refuses everything that is not a sum, and never runs text', () => {
    ;(globalThis as { hacked?: number }).hacked = 0
    for (const t of ['alert(1)', 'hacked=1', 'globalThis.hacked=1', '1;2', '2**3', '[1][0]', '5 5', '(5', '5)', '5+', '', '5/0', '100-100', '10-20', '1e9*1', '9'.repeat(200), '('.repeat(30) + '1' + ')'.repeat(30), '99999999999*999']) expect(calculate(t), t).toHaveProperty('error')
    expect((globalThis as { hacked?: number }).hacked).toBe(0)
  })
  it('an amount field takes both', () => { expect(isSum('1,500')).toBe(false); expect(readAmount('1.5k')).toEqual({ minor: 150000 }); expect(readAmount('5*100')).toMatchObject({ minor: 50000, calc: '5 × 100' }); expect(readAmount('-5')).toHaveProperty('error'); expect(readAmount('')).toHaveProperty('error') })
})

describe('the worked example: Durai paid ₹700', () => {
  it('Durai’s share is ₹325, A, C and D owe ₹125 each, ₹375 comes back', async () => {
    const { b, du } = await sample(), p = personStats(T(), b.id, du)!
    expect(p).toMatchObject({ paid: 700 * R, share: 325 * R, personal: 200 * R, shared: 125 * R, net: 375 * R, owedToThem: 375 * R, owed: 0 })
    expect(debts(T(), b.id).pairs).toHaveLength(3); for (const d of debts(T(), b.id).pairs) expect(d).toMatchObject({ to: du, gross: 125 * R, left: 125 * R, state: 'pending' })
    expect(personStats(T(), b.id, id(b, 'A'))).toMatchObject({ paid: 0, share: 125 * R, owed: 125 * R, net: -125 * R, state: 'pending' })
    const item = T().items[0]; expect(item).toMatchObject({ quantity: 5, unitPrice: 100 * R, total: 500 * R })
    const rows = ledger(T(), b.id, fmt); expect(rows.find((r) => r.name === 'Food')).toMatchObject({ calc: '5 × ₹100', amount: 500 * R, by: 'Durai', shared: 'Everyone (4)', status: 'To settle' }); expect(rows.find((r) => r.name === 'Gift')).toMatchObject({ shared: 'Only Durai', status: 'Paid' })
  })
  it('partial, then full repayment; repayments are never spending; a cancelled one comes back', async () => {
    const { b, du } = await sample(), a = id(b, 'A'), pay = (n: number, i: string) => T().recordSettlement({ budgetId: b.id, fromId: a, toId: du, amount: n * R, id: i }), state = () => debts(T(), b.id).pairs.find((d) => d.from === a)!, spent = T().summary(b.id)!.spent
    await pay(100, 's1'); expect(state()).toMatchObject({ repaid: 100 * R, left: 25 * R, state: 'partial' }); await pay(100, 's1'); expect(T().settlements).toHaveLength(1)   // the same tap again
    await pay(25, 's2'); expect(state()).toMatchObject({ left: 0, state: 'paid' }); expect(personStats(T(), b.id, a)).toMatchObject({ net: 0, state: 'paid', repaid: 125 * R }); expect(T().summary(b.id)!.spent).toBe(spent); expect(T().expenses).toHaveLength(2)
    await T().voidSettlement('s2', 'wrong person'); expect(state()).toMatchObject({ left: 25 * R, state: 'partial' }); expect(T().settlements.find((s) => s.id === 's2')).toMatchObject({ voidReason: 'wrong person' })
  })
  it('letting a debt go needs a reason and moves no money', async () => {
    const { b, du } = await sample(), c = id(b, 'C'), before = home(T(), 'INR', rangeOf('all')).balance
    await expect(T().recordSettlement({ budgetId: b.id, fromId: c, toId: du, amount: 125 * R, waived: true })).rejects.toThrow(/why/)
    await T().recordSettlement({ budgetId: b.id, fromId: c, toId: du, amount: 125 * R, waived: true, note: 'birthday' }); expect(personStats(T(), b.id, c)!.net).toBe(0); expect(T().summary(b.id)!.reimbursed).toBe(0); expect(home(T(), 'INR', rangeOf('all')).balance).toBe(before)
  })
})

describe('debts always agree with the balances', () => {
  it('random bills, payers, splits and repayments', async () => {
    let seed = 7; const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
    const b = await trip(), all = ['Durai', 'A', 'C', 'D'].map((n) => id(b, n))
    for (let k = 0; k < 40; k++) {
      const total = 100 + rnd(99999), n = 1 + rnd(3), who = [...all].sort(() => rnd(3) - 1).slice(0, n), part = Math.floor(total / n), share = all.filter(() => rnd(3) > 0)
      await T().saveExpense({ id: `e${k}`, budgetId: b.id, category: 'Food', name: `x${k}`, subtotal: total, payers: who.map((memberId, i) => ({ memberId, amount: i ? part : total - part * (n - 1) })), split: { method: 'equal', participants: share.length ? share : all } })
      if (k % 5 === 4) { const o = debts(T(), b.id).open[0]; if (o) await T().recordSettlement({ id: `r${k}`, budgetId: b.id, fromId: o.from, toId: o.to, amount: Math.max(1, Math.floor(o.amount / 2)) }) }
      const bal = balancesOf(T(), b.id), d = debts(T(), b.id); expect(bal.reduce((s, r) => s + r.net, 0)).toBe(0)
      for (const r of bal) { const o = d.open.reduce((s, x) => s + (x.to === r.member.id ? x.amount : x.from === r.member.id ? -x.amount : 0), 0); expect(o).toBe(r.net) }
      expect(T().allocations.filter((a) => a.expenseId === `e${k}`).reduce((s, a) => s + a.amount, 0)).toBe(total)
    }
  })
})

describe('correcting without losing the original', () => {
  it('an edit keeps what was there; delete can be undone; the totals follow', async () => {
    const { b, food, gift } = await sample(), n = () => T().summary(b.id)!.spent
    await T().patchExpense(food.id, { amount: 600 * R }, 'bobo'); expect(n()).toBe(800 * R); const ev = T().events[0]; expect(ev).toMatchObject({ action: 'edited', by: 'bobo', refId: food.id }); expect(ev.before!.expense.amount).toBe(500 * R); expect(ev.before!.items[0]).toMatchObject({ quantity: 5 }); expect(T().allocations.filter((a) => a.expenseId === food.id).map((a) => a.amount)).toEqual([150 * R, 150 * R, 150 * R, 150 * R])
    const gone = await T().deleteExpense(gift.id); expect(n()).toBe(600 * R); await reload(); expect(n()).toBe(600 * R)
    await T().restoreExpense(gone.id); expect(n()).toBe(800 * R); expect(T().allocations.filter((a) => a.expenseId === gift.id)).toHaveLength(1); await expect(T().restoreExpense(gone.id)).rejects.toThrow(/already/); await reload(); expect(n()).toBe(800 * R)
  })
  it('refuses to guess how fixed shares or several payers should change', async () => {
    const b = await trip(), [d, a] = [id(b, 'Durai'), id(b, 'A')], e = await T().saveExpense({ budgetId: b.id, category: 'Food', name: 'x', subtotal: 1000, payers: [{ memberId: d, amount: 1000 }], split: { method: 'custom', participants: [d, a], values: { [d]: 300, [a]: 700 } } })
    await expect(T().patchExpense(e.id, { amount: 2000 })).rejects.toThrow(/fixed amounts/); await T().patchExpense(e.id, { name: 'y' }); expect(T().allocations.map((x) => x.amount)).toEqual([300, 700])
  })
  it('moving matches people by name, keeps isolation, and refuses strangers', async () => {
    const { b, food } = await sample(), o = await T().createBudget({ title: 'Other', members: ['D', 'C', 'A', 'Durai', 'Zoe'] }), p = await T().createBudget({ title: 'Pair', members: ['Durai', 'A'] })
    await expect(T().moveExpense(food.id, p.id)).rejects.toThrow(/C and D are not in/); await T().moveExpense(food.id, o.id)
    expect(T().summary(b.id)!.spent).toBe(200 * R); expect(T().summary(o.id)!.spent).toBe(500 * R); expect(personStats(T(), o.id, id(o, 'Durai'))).toMatchObject({ paid: 500 * R, share: 125 * R }); expect(T().events.filter((e) => e.action === 'moved').map((e) => e.budgetId)).toEqual([b.id, o.id]); await reload(); expect(T().summary(o.id)!.spent).toBe(500 * R); expect(T().allocations.filter((a) => a.expenseId === food.id && a.budgetId === b.id)).toHaveLength(0)
  })
  it('spots a copy, and leaves it alone once both are said to be real', async () => {
    const { b, du } = await sample(), add = (force = true) => T().saveExpense({ budgetId: b.id, category: 'Gifts', name: 'gift ', subtotal: 200 * R, payers: [{ memberId: du, amount: 200 * R }], split: { method: 'equal', participants: [du] }, force })
    const c = await add(); expect(duplicates(T()).size).toBe(1); await T().keepBoth(duplicates(T()).keys().next().value!); expect(duplicates(T()).size).toBe(0); void c
  })
})

describe('the person’s own money', () => {
  it('income, spending, loans, repayments and transfers each count once and only where they belong', async () => {
    const me = await T().personal(), day = dayOf(), all = rangeOf('all')
    expect(home(T(), 'INR', all).balance).toBeNull()
    await T().addEntry({ kind: 'income', amount: 50000 * R, name: 'Salary' }); await T().saveExpense({ budgetId: me.id, category: 'Food', name: 'Lunch', subtotal: 200 * R })
    const lent = await T().addEntry({ kind: 'lent', amount: 1000 * R, person: 'Ravi' }); const bor = await T().addEntry({ kind: 'borrowed', amount: 3000 * R, person: 'Mala' })
    expect(home(T(), 'INR', all)).toMatchObject({ income: 50000 * R, spent: 200 * R, own: 200 * R, shared: 0, lent: 1000 * R, borrowed: 3000 * R, owedToMe: 1000 * R, iOwe: 3000 * R, balance: (50000 - 200 - 1000 + 3000) * R })
    await T().addEntry({ kind: 'got-back', amount: 400 * R, loanId: lent.id }); await T().addEntry({ kind: 'paid-back', amount: 3000 * R, loanId: bor.id }); await T().addEntry({ kind: 'transfer', amount: 5000 * R, from: 'Bank', to: 'Cash' })
    expect(home(T(), 'INR', all)).toMatchObject({ income: 50000 * R, spent: 200 * R, owedToMe: 600 * R, iOwe: 0, balance: (50000 - 200 - 600) * R }); expect(loans(T()).map((l) => l.state)).toEqual(['partial', 'paid'])
    await expect(T().addEntry({ kind: 'got-back', amount: 700 * R, loanId: lent.id })).rejects.toThrow(/Only ₹600/); await T().closeLoan(lent.id, 'a gift now'); expect(loans(T())[0]).toMatchObject({ state: 'cancelled', left: 0 }); expect(home(T(), 'INR', all)).toMatchObject({ owedToMe: 0, balance: 49200 * R })
    expect(mySpending(T(), 'INR', rangeOf('today', day))).toHaveLength(1); await reload(); expect(home(T(), 'INR', all).balance).toBe(49200 * R)
  })
  it('a group counts only as the person’s share; currencies and unknown groups stay out', async () => {
    const { b } = await sample(); await T().addEntry({ kind: 'opening', amount: 1000 * R })
    expect(home(T(), 'INR', rangeOf('month'))).toMatchObject({ income: 0, spent: 325 * R, own: 0, shared: 325 * R, owedToMe: 375 * R, balance: 300 * R }); expect(owing(T(), 'INR').map((o) => [o.name, o.amount])).toEqual([['A', 125 * R], ['C', 125 * R], ['D', 125 * R]])
    await T().recordSettlement({ budgetId: b.id, fromId: id(b, 'A'), toId: id(b, 'Durai'), amount: 125 * R }); expect(home(T(), 'INR', rangeOf('month'))).toMatchObject({ income: 0, spent: 325 * R, owedToMe: 250 * R, balance: 425 * R })
    const u = await T().createBudget({ title: 'US', total: 1000, currency: 'USD', members: [] }); await T().saveExpense({ budgetId: u.id, category: 'Food', name: 'x', subtotal: 999 }); expect(home(T(), 'INR', rangeOf('month')).spent).toBe(325 * R); expect(home(T(), 'USD', rangeOf('month')).spent).toBe(999)
    await T().setSelf(b.id, null); expect(home(T(), 'INR', rangeOf('month'))).toMatchObject({ spent: 0 }); expect(home(T(), 'INR', rangeOf('month')).unknown.map((x) => x.title)).toEqual(['Ooty Trip'])
  })
  it('savings are set aside, not spent; a repeating payment is recorded once per date', async () => {
    await T().addEntry({ kind: 'income', amount: 10000 * R, name: 'Pay' }); const g = await T().savePlan({ kind: 'goal', name: 'Bike', amount: 80000 * R }); await T().addEntry({ kind: 'saved', amount: 2000 * R, goalId: g.id }); expect(home(T(), 'INR', rangeOf('all'))).toMatchObject({ spent: 0, saved: 2000 * R, balance: 8000 * R }); await expect(T().addEntry({ kind: 'unsaved', amount: 2001 * R, goalId: g.id })).rejects.toThrow(/Only/)
    const r = await T().savePlan({ kind: 'recurring', name: 'Rent', amount: 5000 * R, every: 'month', next: '2026-01-31', category: 'Home' }); await T().payPlan(r.id, '2026-01-31'); expect(T().plans.find((p) => p.id === r.id)!.next).toBe('2026-02-28'); await T().payPlan(r.id, '2026-02-28'); expect(T().plans.find((p) => p.id === r.id)!.next).toBe('2026-03-31'); expect(T().expenses.filter((e) => e.name === 'Rent')).toHaveLength(2)
    // the plan was not moved on (a crash between the two writes): paying again finds the record and does not double it
    useBudgets.setState({ plans: T().plans.map((p) => (p.id === r.id ? { ...p, next: '2026-02-28' } : p)) }); await T().payPlan(r.id, '2026-02-28'); expect(T().expenses.filter((e) => e.name === 'Rent')).toHaveLength(2)
  })
  it('two taps make one “My money”', async () => { await Promise.all([T().personal(), T().personal()]); await reload(); expect(T().budgets.filter((b) => b.id === PERSONAL_ID)).toHaveLength(1); expect(T().categories.filter((c) => c.budgetId === PERSONAL_ID)).toHaveLength(9) })
})

describe('dates and charts', () => {
  it('periods', () => { expect(rangeOf('week', '2026-12-27')).toMatchObject({ from: '2026-12-21', to: '2026-12-27' }); expect(rangeOf('last', '2026-01-05')).toMatchObject({ from: '2025-12-01', to: '2025-12-31' }); expect(rangeOf('month', '2028-02-03').to).toBe('2028-02-29'); expect(rangeOf('custom', '2026-01-01', { from: '2026-02-01', to: '2026-01-01' })).toMatchObject({ from: '2026-01-01', to: '2026-02-01' }); expect(nextDate('2026-12-31', 'month', 31)).toBe('2027-01-31'); expect(nextDate('2026-12-28', 'week')).toBe('2027-01-04'); expect(nextDate('2028-02-29', 'year', 29)).toBe('2029-02-28') })
  it('every chart adds up to the records it draws', async () => {
    const { b } = await sample(), f = budgetFacts(T(), b.id), spent = T().expenses.reduce((s, e) => s + e.amount, 0), add = (l: { amount: number }[]) => l.reduce((s, x) => s + x.amount, 0)
    expect([f.spent, add(f.categories), add(f.days), f.people.reduce((s, p) => s + p.paid, 0), f.people.reduce((s, p) => s + p.share, 0), f.shared + f.individual]).toEqual(Array(6).fill(spent)); expect(f).toMatchObject({ shared: 500 * R, individual: 200 * R })
    const m = mySpending(T(), 'INR', rangeOf('month')); expect(add(byCategory(T(), m))).toBe(325 * R); expect(byMonth(T(), 'INR').at(-1)).toMatchObject({ spent: 325 * R, income: 0, left: -325 * R })
  })
})
