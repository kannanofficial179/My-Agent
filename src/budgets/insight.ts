/**
 * What the screens and Bobo say about money, worked out from the stored records each time and never kept anywhere else.
 * Three things are kept apart throughout: what a person spent of their own, their share of what a group spent, and money that only
 * changed hands (repayments, loans, contributions, moves between their own accounts), which is never spending and never income.
 */
import { balances, distribute } from './ledger'
import { activeMembers, dayOf, sameName } from './logic'
import type { Budget, BudgetCategory, BudgetEvent, BudgetExpense, BudgetMember, BudgetPayment, BudgetSettlement, ExpenseAllocation, ExpenseItem, MoneyEntry, MoneyPlan } from './types'

export interface Books { budgets: Budget[]; members: BudgetMember[]; payments: BudgetPayment[]; expenses: BudgetExpense[]; categories: BudgetCategory[]; items: ExpenseItem[]; allocations: ExpenseAllocation[]; settlements: BudgetSettlement[]; events: BudgetEvent[]; entries: MoneyEntry[]; plans: MoneyPlan[] }

// ---------------------------------------------------------------- periods
export type RangeId = 'today' | 'week' | 'month' | 'last' | 'all' | 'custom'
export interface Range { id: RangeId; from: string; to: string; label: string }
export const shift = (d: string, n: number) => { const [y, m, x] = d.split('-').map(Number); return dayOf(new Date(y, m - 1, x + n, 12)) }
export const monthEnd = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }
export const monthBack = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number); return dayOf(new Date(y, m - 1 - n, 1, 12)).slice(0, 7) }
export function rangeOf(id: RangeId, today = dayOf(), custom?: { from: string; to: string }): Range {
  const ym = today.slice(0, 7)
  if (id === 'today') return { id, from: today, to: today, label: 'Today' }
  if (id === 'week') { const [y, m, d] = today.split('-').map(Number), from = shift(today, -((new Date(y, m - 1, d, 12).getDay() + 6) % 7)); return { id, from, to: shift(from, 6), label: 'This week' } }
  if (id === 'last') { const l = monthBack(ym, 1); return { id, from: `${l}-01`, to: monthEnd(l), label: 'Last month' } }
  if (id === 'custom' && custom) { const [a, b] = custom.from <= custom.to ? [custom.from, custom.to] : [custom.to, custom.from]; return { id, from: a, to: b, label: 'Chosen dates' } }
  if (id === 'all') return { id, from: '0000-01-01', to: '9999-12-31', label: 'All time' }
  return { id: 'month', from: `${ym}-01`, to: monthEnd(ym), label: 'This month' }
}
const inside = (d: string, r: Range) => d >= r.from && d <= r.to
const sum = <T>(l: T[], f: (x: T) => number) => l.reduce((n, x) => n + f(x), 0)

// ---------------------------------------------------------------- the person's own side of things
/** A budget nobody else was ever part of: everything in it is the person's own. */
export const isSolo = (b: Books, id: string) => !b.members.some((m) => m.budgetId === id)
export const catName = (b: Books, id: string) => b.categories.find((c) => c.id === id)?.name ?? 'Other'
export interface Mine { expense: BudgetExpense; budget: Budget; /** The person's part of it. */ amount: number; own: boolean }
/** Their own spending, and their share (not the whole bill) of what they shared. Groups where they have not said who they are stay out. */
export function mySpending(b: Books, currency: string, r?: Range): Mine[] {
  const out: Mine[] = [], where = new Map(b.budgets.filter((x) => x.currency === currency).map((x) => [x.id, { x, solo: isSolo(b, x.id) }])), share = new Map(b.allocations.map((a) => [`${a.expenseId}:${a.memberId}`, a.amount]))
  for (const e of b.expenses) {
    const w = where.get(e.budgetId); if (!w || (r && !inside(e.date, r))) continue
    const amount = w.solo ? e.amount : w.x.selfId ? share.get(`${e.id}:${w.x.selfId}`) ?? 0 : 0
    if (amount) out.push({ expense: e, budget: w.x, amount, own: w.solo })
  }
  return out
}
const liveEntries = (b: Books, currency: string) => b.entries.filter((e) => !e.voidedAt && b.budgets.find((x) => x.id === e.budgetId)?.currency === currency)

export type LoanState = 'pending' | 'partial' | 'paid' | 'cancelled'
export interface Loan { entry: MoneyEntry; back: number; left: number; state: LoanState; repayments: MoneyEntry[] }
export function loans(b: Books): Loan[] {
  return b.entries.filter((e) => (e.kind === 'lent' || e.kind === 'borrowed') && !e.voidedAt).map((entry) => {
    const repayments = b.entries.filter((x) => x.loanId === entry.id && !x.voidedAt), back = sum(repayments, (x) => x.amount), rest = entry.amount - back
    return { entry, back, left: entry.closedAt ? 0 : rest, state: rest <= 0 ? 'paid' : entry.closedAt ? 'cancelled' : back ? 'partial' : 'pending', repayments }
  })
}
const booksOf = (b: Books, id: string) => ({ members: b.members.filter((m) => m.budgetId === id), expenses: b.expenses.filter((e) => e.budgetId === id), allocations: b.allocations.filter((a) => a.budgetId === id), settlements: b.settlements.filter((s) => s.budgetId === id) })
export const balancesOf = (b: Books, id: string) => { const x = booksOf(b, id); return balances(x.members, x.expenses, x.allocations, x.settlements) }

export interface Owing { name: string; /** Above zero: they owe the person. */ amount: number; from: string; budgetId?: string; loanId?: string }
/** Everyone the person is square with or not, group by group and loan by loan. */
export function owing(b: Books, currency: string): Owing[] {
  const out: Owing[] = []
  for (const x of b.budgets) if (x.currency === currency && x.selfId) for (const p of debts(b, x.id).open) {
    const name = (id: string) => b.members.find((m) => m.id === id)?.name ?? '?'
    if (p.to === x.selfId) out.push({ name: name(p.from), amount: p.amount, from: x.title, budgetId: x.id }); else if (p.from === x.selfId) out.push({ name: name(p.to), amount: -p.amount, from: x.title, budgetId: x.id })
  }
  if (b.budgets.find((x) => x.kind === 'personal')?.currency === currency) for (const l of loans(b)) if (l.left > 0) out.push({ name: l.entry.person!, amount: l.entry.kind === 'lent' ? l.left : -l.left, from: 'Loan', loanId: l.entry.id })
  return out.sort((a, z) => Math.abs(z.amount) - Math.abs(a.amount))
}

export interface Home {
  income: number; spent: number; own: number; shared: number; lent: number; borrowed: number
  /** As things stand now, whatever period is chosen. */
  owedToMe: number; iOwe: number
  /** Everything that came in minus everything that went out, to date. Null until some income or a starting balance is recorded: it would only be a debt that is not one. */
  balance: number | null; /** Of that balance, put aside for goals. */ saved: number
  mine: Mine[]
  /** Groups whose spending is left out because the person has not said which participant they are. */ unknown: Budget[]
}
export function home(b: Books, currency: string, r: Range): Home {
  const entries = liveEntries(b, currency), at = entries.filter((e) => inside(e.date, r)), of = (l: MoneyEntry[], ...k: MoneyEntry['kind'][]) => sum(l.filter((e) => k.includes(e.kind)), (e) => e.amount)
  const mine = mySpending(b, currency, r), own = sum(mine.filter((m) => m.own), (m) => m.amount), shared = sum(mine.filter((m) => !m.own), (m) => m.amount)
  // money that really left or reached the person's hands
  let cash = of(entries, 'income', 'opening', 'borrowed', 'got-back') - of(entries, 'lent', 'paid-back')
  for (const x of b.budgets) if (x.currency === currency) {
    const mineIn = b.expenses.filter((e) => e.budgetId === x.id); if (isSolo(b, x.id)) { cash -= sum(mineIn, (e) => e.amount); continue }
    if (!x.selfId) continue
    cash -= sum(mineIn, (e) => e.payers.find((p) => p.memberId === x.selfId)?.amount ?? 0) + sum(b.payments.filter((p) => p.budgetId === x.id && p.memberId === x.selfId && !p.voidedAt), (p) => p.amount)
    for (const s of b.settlements) if (s.budgetId === x.id && !s.voidedAt && !s.waived) cash += s.toId === x.selfId ? s.amount : s.fromId === x.selfId ? -s.amount : 0
  }
  const o = owing(b, currency), saved = of(entries, 'saved') - of(entries, 'unsaved')
  return {
    income: of(at, 'income'), spent: own + shared, own, shared, lent: of(at, 'lent'), borrowed: of(at, 'borrowed'),
    owedToMe: sum(o.filter((x) => x.amount > 0), (x) => x.amount), iOwe: 0 - sum(o.filter((x) => x.amount < 0), (x) => x.amount),
    balance: entries.some((e) => e.kind === 'income' || e.kind === 'opening') ? cash - saved : null, saved, mine,
    unknown: b.budgets.filter((x) => x.currency === currency && !x.archivedAt && !isSolo(b, x.id) && !x.selfId && b.expenses.some((e) => e.budgetId === x.id)),
  }
}
/** Totals of different currencies are never added together: each is its own set of books. */
export const currenciesIn = (b: Books) => { const used = new Set(b.budgets.filter((x) => !x.archivedAt).map((x) => x.currency)); return ['INR', ...[...used].filter((c) => c !== 'INR').sort()].filter((c) => c === 'INR' ? used.has(c) || used.size === 0 : true) }

// ---------------------------------------------------------------- who owes whom, debt by debt
export interface Debt { from: string; to: string; gross: number; repaid: number; left: number; state: LoanState }
/**
 * Every debt as it came about: for each bill, what each person owes each of its payers. The parts are fitted so that rows and columns both add
 * up exactly, which makes the debts of a person add up to the same balance the settlement list uses.
 */
export function debts(b: Books, budgetId: string): { pairs: Debt[]; /** What is still open, along the original debts. */ open: { from: string; to: string; amount: number }[]; /** Repayments all went along a debt, so each debt has its own state. */ direct: boolean } {
  const x = booksOf(b, budgetId), gross = new Map<string, number>(), key = (a: string, c: string) => `${a}>${c}`, add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v)
  for (const e of x.expenses) {
    const al = x.allocations.filter((a) => a.expenseId === e.id), pay = e.payers.filter((p): p is { memberId: string; amount: number } => !!p.memberId), M = sum(pay, (p) => p.amount); if (!M || !al.length) continue
    const rows = distribute(M, al.map((a) => a.amount)), cols = pay.map((p) => p.amount), cell = rows.map((r) => cols.map((c) => Math.floor((r * c) / M)))
    // hand out what rounding left over, first come first served, without breaking a row or a column
    const rr = rows.map((r, i) => r - sum(cell[i], (v) => v)), cc = cols.map((c, j) => c - sum(cell, (row) => row[j]))
    for (let i = 0, j = 0; i < rr.length && j < cc.length;) { const v = Math.min(rr[i], cc[j]); cell[i][j] += v; rr[i] -= v; cc[j] -= v; if (!rr[i]) i++; else j++ }
    al.forEach((a, i) => pay.forEach((p, j) => { if (a.memberId !== p.memberId && cell[i][j]) add(gross, key(a.memberId, p.memberId), cell[i][j]) }))
  }
  // A owes B 50 and B owes A 20 is one debt of 30
  const net = new Map<string, number>(); for (const [k, v] of gross) { const [a, c] = k.split('>'), other = gross.get(key(c, a)) ?? 0; if (v > other) net.set(k, v - other) }
  const paid = new Map<string, number>(); for (const s of x.settlements) if (!s.voidedAt) add(paid, key(s.fromId, s.toId), s.amount)
  let direct = true; for (const k of paid.keys()) { const [a, c] = k.split('>'); if (!net.has(k) && !(net.has(key(c, a)) && (paid.get(key(c, a)) ?? 0) >= paid.get(k)!)) direct = false }
  const pairs: Debt[] = [...net].map(([k, g]) => { const [from, to] = k.split('>'), repaid = Math.max(0, (paid.get(k) ?? 0) - (paid.get(key(to, from)) ?? 0)); if (repaid > g) direct = false; return { from, to, gross: g, repaid, left: Math.max(0, g - repaid), state: repaid >= g ? 'paid' : repaid ? 'partial' : 'pending' } })
  const open = direct ? pairs.filter((p) => p.left).map((p) => ({ from: p.from, to: p.to, amount: p.left })) : fewest(balances(x.members, x.expenses, x.allocations, x.settlements).map((r) => ({ id: r.member.id, net: r.net })))
  return { pairs: pairs.sort((p, q) => q.gross - p.gross), open: open.sort((p, q) => q.amount - p.amount), direct }
}
function fewest(nets: { id: string; net: number }[]) {
  const up = nets.filter((n) => n.net > 0).map((n) => ({ ...n })), down = nets.filter((n) => n.net < 0).map((n) => ({ id: n.id, net: -n.net })), out: { from: string; to: string; amount: number }[] = []
  while (up.length && down.length) { up.sort((a, z) => z.net - a.net); down.sort((a, z) => z.net - a.net); const v = Math.min(up[0].net, down[0].net); out.push({ from: down[0].id, to: up[0].id, amount: v }); if (!(up[0].net -= v)) up.shift(); if (!(down[0].net -= v)) down.shift() }
  return out
}

// ---------------------------------------------------------------- one person in one budget
export interface PersonStats { member: BudgetMember; /** Handed to shops and sellers from their own pocket. */ paid: number; /** Bills only they benefited from. */ personal: number; /** Their part of bills shared with others. */ shared: number; share: number; owed: number; owedToThem: number; repaid: number; received: number; net: number; contributed: number; state: LoanState | 'none' }
export function personStats(b: Books, budgetId: string, memberId: string): PersonStats | null {
  const row = balancesOf(b, budgetId).find((r) => r.member.id === memberId); if (!row) return null
  const mine = b.allocations.filter((a) => a.budgetId === budgetId && a.memberId === memberId && a.amount > 0), alone = new Set(mine.filter((a) => b.allocations.every((x) => x.expenseId !== a.expenseId || x.memberId === memberId || !x.amount)).map((a) => a.expenseId))
  const personal = sum(mine.filter((a) => alone.has(a.expenseId)), (a) => a.amount), d = debts(b, budgetId), owed = sum(d.pairs.filter((p) => p.from === memberId), (p) => p.gross), owedToThem = sum(d.pairs.filter((p) => p.to === memberId), (p) => p.gross)
  return { member: row.member, paid: row.paid, personal, shared: row.share - personal, share: row.share, owed, owedToThem, repaid: row.sent, received: row.received, net: row.net, contributed: sum(b.payments.filter((p) => p.budgetId === budgetId && p.memberId === memberId && !p.voidedAt), (p) => p.amount), state: !row.owes ? 'none' : row.net >= 0 ? 'paid' : row.sent ? 'partial' : 'pending' }
}

// ---------------------------------------------------------------- charts
export interface Slice { id: string; name: string; amount: number; count: number }
export function byCategory(b: Books, rows: { expense: BudgetExpense; amount: number }[]): Slice[] {
  const m = new Map<string, Slice>()   // by name: “Food” in two budgets is one slice
  for (const r of rows) { const name = catName(b, r.expense.categoryId), k = name.toLowerCase(), s = m.get(k) ?? { id: k, name, amount: 0, count: 0 }; s.amount += r.amount; s.count++; m.set(k, s) }
  return [...m.values()].sort((a, z) => z.amount - a.amount)
}
export interface Day { date: string; amount: number }
/** Every day of the period up to today, empty days included. */
export function byDay(rows: { expense: BudgetExpense; amount: number }[], r: Range, today = dayOf()): Day[] {
  const seen = rows.map((x) => x.expense.date).sort(), from = r.id === 'all' ? seen[0] ?? today : r.from, last = seen[seen.length - 1] ?? today, end = r.to < today ? r.to : last > today ? (last < r.to ? last : r.to) : today, out: Day[] = [], at = new Map<string, number>()
  for (const x of rows) at.set(x.expense.date, (at.get(x.expense.date) ?? 0) + x.amount)
  for (let d = from, i = 0; d <= end && i < 400; d = shift(d, 1), i++) out.push({ date: d, amount: at.get(d) ?? 0 })
  return out
}
export interface Month { month: string; income: number; spent: number; left: number; lent: number; borrowed: number }
export function byMonth(b: Books, currency: string, n = 6, today = dayOf()): Month[] {
  return Array.from({ length: n }, (_, i) => monthBack(today.slice(0, 7), n - 1 - i)).map((month) => { const h = home(b, currency, { id: 'custom', from: `${month}-01`, to: monthEnd(month), label: month }); return { month, income: h.income, spent: h.spent, left: h.income - h.spent, lent: h.lent, borrowed: h.borrowed } })
}
export interface BudgetFacts { people: { member: BudgetMember; paid: number; share: number }[]; categories: Slice[]; days: Day[]; shared: number; individual: number; spent: number; rows: { expense: BudgetExpense; amount: number }[] }
export function budgetFacts(b: Books, budgetId: string, r: Range = rangeOf('all'), today = dayOf()): BudgetFacts {
  const ex = b.expenses.filter((e) => e.budgetId === budgetId && inside(e.date, r)), rows = ex.map((expense) => ({ expense, amount: expense.amount })), al = b.allocations.filter((a) => a.budgetId === budgetId && a.amount > 0)
  const many = new Set(ex.filter((e) => al.filter((a) => a.expenseId === e.id).length > 1).map((e) => e.id)), ids = new Set(ex.map((e) => e.id)), spent = sum(ex, (e) => e.amount), shared = sum(ex.filter((e) => many.has(e.id)), (e) => e.amount)
  const people = b.members.filter((m) => m.budgetId === budgetId).sort((a, z) => a.order - z.order).map((member) => ({ member, paid: sum(ex, (e) => e.payers.find((p) => p.memberId === member.id)?.amount ?? 0), share: sum(al.filter((a) => a.memberId === member.id && ids.has(a.expenseId)), (a) => a.amount) })).filter((p) => !p.member.removedAt || p.paid || p.share)
  return { people, categories: byCategory(b, rows), days: byDay(rows, r, today), shared, individual: spent - shared, spent, rows }
}

// ---------------------------------------------------------------- the ledger
/** The expense a later one looks like a copy of: same place, day, name, amount, payer and people. */
export function duplicates(b: Books): Map<string, string> {
  const seen = new Map<string, string>(), out = new Map<string, string>()
  for (const e of [...b.expenses].sort((a, z) => a.createdAt - z.createdAt || (a.id < z.id ? -1 : 1))) {
    const k = [e.budgetId, e.date, e.name.trim().toLowerCase(), e.amount, e.payers.map((p) => `${p.memberId}:${p.amount}`).sort(), [...e.split.participants].sort()].join('|')
    const first = seen.get(k); if (first) { if (!e.keep) out.set(e.id, first) } else seen.set(k, e.id)
  }
  return out
}
export type LedgerKind = 'expense' | 'contribution' | 'repayment' | 'income' | 'loan' | 'transfer' | 'saving'
export interface LedgerRow { id: string; kind: LedgerKind; budgetId: string; budget: string; name: string; calc: string; amount: number; currency: string; /** −1 out, 1 in, 0 only moved. */ way: -1 | 0 | 1; by: string; category: string; categoryId?: string; date: string; time?: string; order: number; shared: string; status: string; tone: 'good' | 'warn' | 'muted' | 'bad'; cancelled?: boolean; people: string[]; duplicateOf?: string; expense?: BudgetExpense; settlement?: BudgetSettlement; payment?: BudgetPayment; entry?: MoneyEntry }
export function ledger(b: Books, budgetId: string | undefined, money: (n: number, currency: string) => string): LedgerRow[] {
  const out: LedgerRow[] = [], dup = duplicates(b), nameOf = (id: string | null) => (id ? b.members.find((m) => m.id === id)?.name ?? '?' : 'Shared fund'), loan = new Map(loans(b).map((l) => [l.entry.id, l]))
  for (const x of b.budgets) {
    if (budgetId && x.id !== budgetId) continue
    const solo = isSolo(b, x.id), base = { budgetId: x.id, budget: x.title, currency: x.currency }, bal = new Map(solo ? [] : balancesOf(b, x.id).map((r) => [r.member.id, r])), all = activeMembers(b.members.filter((m) => m.budgetId === x.id)).length
    for (const e of b.expenses) if (e.budgetId === x.id) {
      const items = b.items.filter((i) => i.expenseId === e.id), al = b.allocations.filter((a) => a.expenseId === e.id && a.amount > 0), payers = new Set(e.payers.map((p) => p.memberId)), owe = e.payers.some((p) => p.memberId) ? al.filter((a) => !payers.has(a.memberId)) : []
      const calc = items.length === 1 ? `${items[0].quantity} × ${money(items[0].unitPrice, x.currency)}` : items.length ? `${items.length} items` : e.calc ?? (e.discount || e.charges ? `${money(e.subtotal, x.currency)}${e.discount ? ` − ${money(e.discount, x.currency)}` : ''}${e.charges ? ` + ${money(e.charges, x.currency)}` : ''}` : '')
      const done = owe.every((a) => (bal.get(a.memberId)?.net ?? 0) >= 0), some = owe.some((a) => bal.get(a.memberId)?.sent)
      out.push({ ...base, id: e.id, kind: 'expense', name: e.name, calc, amount: e.amount, way: -1, by: solo ? 'You' : e.payers.map((p) => nameOf(p.memberId)).join(', '), category: catName(b, e.categoryId), categoryId: e.categoryId, date: e.date, time: e.time, order: e.createdAt, shared: solo ? '' : al.length === 1 ? `Only ${nameOf(al[0].memberId)}` : al.length === all && all > 1 ? `Everyone (${all})` : al.map((a) => nameOf(a.memberId)).join(', '), status: solo ? 'Paid' : !owe.length ? 'Paid' : done ? 'Settled' : some ? 'Partly settled' : 'To settle', tone: solo || !owe.length || done ? 'good' : 'warn', people: [...al.map((a) => a.memberId), ...e.payers.flatMap((p) => p.memberId ?? [])], duplicateOf: dup.get(e.id), expense: e })
    }
    for (const p of b.payments) if (p.budgetId === x.id) out.push({ ...base, id: p.id, kind: 'contribution', name: `${nameOf(p.memberId)} contributed`, calc: '', amount: p.amount, way: 1, by: nameOf(p.memberId), category: 'Contribution', date: dayOf(p.at), order: p.createdAt, shared: '', status: p.voidedAt ? 'Cancelled' : 'Received', tone: p.voidedAt ? 'muted' : 'good', cancelled: !!p.voidedAt, people: [p.memberId], payment: p })
    for (const s of b.settlements) if (s.budgetId === x.id) out.push({ ...base, id: s.id, kind: 'repayment', name: s.waived ? `${nameOf(s.toId)} let ${nameOf(s.fromId)} off` : `${nameOf(s.fromId)} paid back ${nameOf(s.toId)}`, calc: '', amount: s.amount, way: 0, by: nameOf(s.fromId), category: s.waived ? 'Let go' : 'Repayment', date: s.date, order: s.createdAt, shared: '', status: s.voidedAt ? 'Cancelled' : s.waived ? 'Let go' : 'Repaid', tone: s.voidedAt || s.waived ? 'muted' : 'good', cancelled: !!s.voidedAt, people: [s.fromId, s.toId], settlement: s })
    for (const m of b.entries) if (m.budgetId === x.id) { const l = loan.get(m.id), kind: LedgerKind = m.kind === 'income' || m.kind === 'opening' ? 'income' : m.kind === 'transfer' ? 'transfer' : m.kind === 'saved' || m.kind === 'unsaved' ? 'saving' : 'loan'
      out.push({ ...base, id: m.id, kind, name: m.name, calc: '', amount: m.amount, way: kind === 'transfer' || kind === 'saving' ? 0 : m.kind === 'lent' || m.kind === 'paid-back' ? -1 : 1, by: m.kind === 'borrowed' || m.kind === 'got-back' ? m.person ?? '' : 'You', category: { income: 'Income', opening: 'Starting balance', transfer: 'Own transfer', lent: 'Lent', borrowed: 'Borrowed', 'got-back': 'Repayment', 'paid-back': 'Repayment', saved: 'Savings', unsaved: 'Savings' }[m.kind], date: m.date, time: m.time, order: m.createdAt, shared: '', status: m.voidedAt ? 'Cancelled' : l ? { pending: 'Pending', partial: `${money(l.left, x.currency)} left`, paid: 'Fully repaid', cancelled: 'Let go' }[l.state] : 'Done', tone: m.voidedAt ? 'muted' : l && l.left ? 'warn' : 'good', cancelled: !!m.voidedAt, people: [], entry: m }) }
  }
  return out.sort((a, z) => z.date.localeCompare(a.date) || (z.time ?? '').localeCompare(a.time ?? '') || z.order - a.order)
}

// ---------------------------------------------------------------- plans
export const goalSaved = (b: Books, id: string) => sum(b.entries.filter((e) => e.goalId === id && !e.voidedAt), (e) => (e.kind === 'saved' ? e.amount : -e.amount))
export const duePlans = (b: Books, today = dayOf(), ahead = 7) => b.plans.filter((p) => p.kind === 'recurring' && !p.endedAt && p.next! <= shift(today, ahead)).sort((a, z) => a.next!.localeCompare(z.next!))
export const findPeople = (ms: BudgetMember[], q: string) => { const n = q.trim(), exact = ms.filter((m) => sameName(m.name, n) || m.aliases?.some((a) => sameName(a, n))); if (exact.length) return exact; const l = n.toLowerCase(); return l.length < 2 ? [] : ms.filter((m) => m.name.toLowerCase().includes(l)) }
