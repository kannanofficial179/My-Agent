import { balances, suggestTransfers, type PersonBalance, type Transfer } from './ledger'
import { CURRENCIES, type Budget, type BudgetCategory, type BudgetExpense, type BudgetMember, type BudgetPayment, type BudgetSettlement, type ExpenseAllocation } from './types'

const cur = (c: string) => CURRENCIES[c] ?? CURRENCIES.INR
const factor = (c: string) => 10 ** cur(c).decimals

/** "1,500.50" / "₹1500" / "1.5k" → minor units, or null when it is not a usable positive amount. */
export function parseAmount(raw: string | number, currency = 'INR'): number | null {
  let s = String(raw).trim().toLowerCase().replace(/[₹$€£,\s]|rs\.?|inr|usd|eur|gbp|aed|jpy/g, '')
  let mult = 1
  if (/k$/.test(s)) { mult = 1000; s = s.slice(0, -1) }
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const v = Math.round(Number(s) * mult * factor(currency))
  return Number.isSafeInteger(v) && v > 0 && v <= 1e12 ? v : null
}
export const toMajor = (minor: number, currency: string) => minor / factor(currency)
export function fmt(minor: number, currency = 'INR'): string {
  const { symbol, decimals } = cur(currency)
  const neg = minor < 0, abs = Math.abs(minor), f = factor(currency)
  const whole = Math.floor(abs / f), frac = abs % f
  const w = currency === 'INR' ? indian(whole) : String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${neg ? '−' : ''}${symbol}${w}${decimals && frac ? `.${String(frac).padStart(decimals, '0')}` : ''}`
}
const indian = (n: number) => { const s = String(n); if (s.length <= 3) return s; return `${s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${s.slice(-3)}` }

/** Splits `total` among `n` so the parts always add up to exactly `total`; the first people take the odd units. */
export function splitEvenly(total: number, n: number): number[] {
  if (n <= 0) return []
  const base = Math.floor(total / n), rem = total - base * n
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0))
}

export const activeMembers = (members: BudgetMember[]) => members.filter((m) => !m.removedAt).sort((a, b) => a.order - b.order)
export const livePayments = (p: BudgetPayment[]) => p.filter((x) => !x.voidedAt)

export type PayStatus = 'paid' | 'partial' | 'pending'
export interface MemberRow { member: BudgetMember; expected: number; paid: number; remaining: number; extra: number; status: PayStatus; payments: BudgetPayment[] }
export interface CategoryStat {
  category: BudgetCategory; allocated: number; spent: number; remaining: number | null; count: number; overBudget: boolean
  expenses: BudgetExpense[]
  /** Who paid the merchants for this category (null id = shared fund). */
  payers: { memberId: string | null; amount: number }[]
  /** Per person, for this category only and before any settlement. */
  people: { member: BudgetMember; paid: number; share: number; net: number }[]
}
export interface BudgetData { members: BudgetMember[]; payments: BudgetPayment[]; expenses: BudgetExpense[]; categories?: BudgetCategory[]; allocations?: ExpenseAllocation[]; settlements?: BudgetSettlement[] }
export interface BudgetSummary {
  total: number; perPerson: number | null; expected: number; unallocated: number
  /** Contributions into the shared fund. Not spending. */
  collected: number; pending: number
  /** Every expense once, whoever paid it. */
  spent: number; remainingBudget: number
  /** Of what was spent: paid from the shared fund, and paid by people out of pocket. */
  fundSpent: number; memberSpent: number
  /** Collected minus what the fund itself paid. People paying out of pocket does not touch it. */
  cashOnHand: number
  reimbursed: number
  paidCount: number; pendingCount: number; partialCount: number
  rows: MemberRow[]; removed: MemberRow[]
  byCategory: { category: string; amount: number }[]
  categories: CategoryStat[]
  categoryPlanned: number; categoryUnplanned: number
  balances: PersonBalance[]; transfers: Transfer[]
  overBudget: boolean
}

export function summarize(budget: Budget, d: BudgetData): BudgetSummary {
  const { members, expenses } = d, act = activeMembers(members), live = livePayments(d.payments)
  const allocations = d.allocations ?? [], settlements = d.settlements ?? [], cats = [...(d.categories ?? [])].sort((a, b) => a.order - b.order)
  const equal = splitEvenly(budget.total, act.length)
  const row = (m: BudgetMember, expected: number): MemberRow => {
    const mine = live.filter((p) => p.memberId === m.id), paid = mine.reduce((s, p) => s + p.amount, 0)
    return { member: m, expected, paid, remaining: Math.max(0, expected - paid), extra: Math.max(0, paid - expected), status: !expected && !budget.total ? 'paid' : paid <= 0 ? 'pending' : paid >= expected ? 'paid' : 'partial', payments: mine }
  }
  const rows = act.map((m, i) => row(m, budget.split === 'equal' ? equal[i] : m.share ?? 0))
  const removed = members.filter((m) => m.removedAt && live.some((p) => p.memberId === m.id)).map((m) => row(m, 0))
  const expected = rows.reduce((s, r) => s + r.expected, 0), collected = live.reduce((s, p) => s + p.amount, 0)
  const spent = expenses.reduce((s, e) => s + e.amount, 0)
  const fundSpent = expenses.reduce((s, e) => s + e.payers.reduce((t, p) => (p.memberId ? t : t + p.amount), 0), 0)
  const bal = balances(members, expenses, allocations, settlements).filter((b) => !b.member.removedAt || b.paid || b.share || b.sent || b.received)
  const stats: CategoryStat[] = cats.map((c) => {
    const ex = expenses.filter((e) => e.categoryId === c.id), sp = ex.reduce((s, e) => s + e.amount, 0)
    const pay = new Map<string | null, number>(); for (const e of ex) for (const p of e.payers) pay.set(p.memberId, (pay.get(p.memberId) ?? 0) + p.amount)
    const b = balances(members, ex, allocations, []).filter((x) => x.paid || x.share)
    return { category: c, allocated: c.allocated, spent: sp, remaining: c.allocated > 0 ? c.allocated - sp : null, count: ex.length, overBudget: c.allocated > 0 && sp > c.allocated, expenses: ex, payers: [...pay].map(([memberId, amount]) => ({ memberId, amount })).sort((x, y) => y.amount - x.amount), people: b.map((x) => ({ member: x.member, paid: x.paid, share: x.share, net: x.paid - x.owedOnPaid })) }
  })
  const planned = cats.reduce((s, c) => s + c.allocated, 0)
  return {
    total: budget.total, perPerson: budget.split === 'equal' && act.length ? Math.floor(budget.total / act.length) : null,
    expected, unallocated: budget.total - expected, collected, pending: rows.reduce((s, r) => s + r.remaining, 0), spent, remainingBudget: budget.total ? budget.total - spent : 0,
    fundSpent, memberSpent: spent - fundSpent, cashOnHand: collected - fundSpent, reimbursed: settlements.filter((s) => !s.voidedAt && !s.waived).reduce((a, s) => a + s.amount, 0),
    paidCount: rows.filter((r) => r.status === 'paid').length, partialCount: rows.filter((r) => r.status === 'partial').length, pendingCount: rows.filter((r) => r.status === 'pending').length,
    rows, removed, byCategory: stats.filter((s) => s.spent).map((s) => ({ category: s.category.name, amount: s.spent })).sort((a, b) => b.amount - a.amount),
    categories: stats, categoryPlanned: planned, categoryUnplanned: budget.total - planned,
    balances: bal, transfers: suggestTransfers(bal.map((b) => ({ id: b.member.id, net: b.net }))), overBudget: budget.total > 0 && spent > budget.total,
  }
}

/** Why a set of custom shares cannot be saved, or null when they are fine. */
export function validateShares(total: number, shares: number[], allowUnallocated: boolean, currency = 'INR'): string | null {
  if (shares.some((s) => !Number.isSafeInteger(s) || s < 0)) return 'Every share must be zero or more.'
  if (!total) return null   // no amount was set, so there is nothing the targets must add up to
  const sum = shares.reduce((a, b) => a + b, 0)
  if (sum > total) return `The shares add up to ${fmt(sum, currency)}, which is ${fmt(sum - total, currency)} over the total.`
  if (sum < total && !allowUnallocated) return `The shares add up to ${fmt(sum, currency)}; ${fmt(total - sum, currency)} is not assigned. Assign it, or allow an unallocated total.`
  return null
}

/** What changing the member count does to an equal split, for the confirmation shown first. */
export function recalcPreview(budget: Budget, count: number, after: number) {
  const f = (n: number) => (n ? splitEvenly(budget.total, n) : [])
  const a = f(count), b = f(after)
  return { before: a[0] ?? 0, after: b[0] ?? 0, beforeMax: a[0] ?? 0, afterMax: b[0] ?? 0, uneven: b.length > 0 && b[0] !== b[b.length - 1] }
}

/** Today where the person is, not in Greenwich: at 2 am in India it is already the new day. */
export const dayOf = (d: Date | number = Date.now()) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }
export const timeNow = (d: Date | number = Date.now()) => { const x = new Date(d); return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}` }
export const realDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && dayOf(new Date(`${s}T12:00:00`)) === s
export const norm = (s: string) => s.trim().replace(/\s+/g, ' ')
export const sameName = (a: string, b: string) => norm(a).toLowerCase() === norm(b).toLowerCase()
