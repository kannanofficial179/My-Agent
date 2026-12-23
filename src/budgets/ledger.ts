/** Pure money rules for expenses: items, splits, who paid, who owes whom. Whole minor units only, so every split adds up exactly. */
import type { BudgetMember, BudgetSettlement, ExpenseAllocation, BudgetExpense, SplitSpec } from './types'

export const lineTotal = (quantity: number, unitPrice: number) => (Number.isFinite(quantity) && quantity > 0 && Number.isSafeInteger(unitPrice) && unitPrice >= 0 ? Math.round(quantity * unitPrice) : NaN)

/** Shares `total` in proportion to `weights` (largest remainder), so the parts always add up to exactly `total`. All-zero weights share equally. */
export function distribute(total: number, weights: number[]): number[] {
  const n = weights.length; if (!n) return []
  const w = weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0)), sum = w.reduce((a, b) => a + b, 0)
  const use = sum > 0 ? w : w.map(() => 1), tot = sum > 0 ? sum : n
  const quota = use.map((x) => (total * x) / tot), base = quota.map(Math.floor)
  let left = total - base.reduce((a, b) => a + b, 0)
  const order = quota.map((q, i) => ({ i, f: q - Math.floor(q) })).sort((a, b) => b.f - a.f || a.i - b.i)
  for (let k = 0; left > 0 && k < order.length; k++, left--) base[order[k].i]++
  return base
}

export interface AllocInput { total: number; subtotal: number; items: { total: number; shares?: Record<string, number> }[]; split: SplitSpec }
/** Each participant's share of one expense, or the reason it cannot be worked out. */
export function allocate(a: AllocInput, fmtMoney: (n: number) => string = String): { amounts: Record<string, number> } | { error: string } {
  const ids = [...new Set(a.split.participants)]; if (!ids.length) return { amounts: {} }
  const out = (parts: number[]) => ({ amounts: Object.fromEntries(ids.map((id, i) => [id, parts[i]])) })
  const v = a.split.values ?? {}
  switch (a.split.method) {
    case 'equal': return out(distribute(a.total, ids.map(() => 1)))
    case 'custom': {
      const vals = ids.map((id) => v[id] ?? 0); if (vals.some((x) => !Number.isSafeInteger(x) || x < 0)) return { error: 'Every amount must be zero or more.' }
      const sum = vals.reduce((x, y) => x + y, 0); if (sum !== a.total) return { error: sum < a.total ? `The amounts are ${fmtMoney(a.total - sum)} short of the total.` : `The amounts are ${fmtMoney(sum - a.total)} over the total.` }
      return out(vals)
    }
    case 'percent': {
      const vals = ids.map((id) => v[id] ?? 0); if (vals.some((x) => !Number.isFinite(x) || x < 0)) return { error: 'Every percentage must be zero or more.' }
      const sum = vals.reduce((x, y) => x + y, 0); if (Math.abs(sum - 100) > 0.005) return { error: `The percentages add up to ${Math.round(sum * 100) / 100}%, not 100%.` }
      return out(distribute(a.total, vals.map((x) => Math.round(x * 100))))
    }
    case 'quantity': {
      if (!a.items.length) return { error: 'A quantity split needs items.' }
      const base = ids.map(() => 0)
      for (const it of a.items) {
        const w = ids.map((id) => it.shares?.[id] ?? 0); if (w.some((x) => !Number.isFinite(x) || x < 0)) return { error: 'Quantities must be zero or more.' }
        distribute(it.total, w.some((x) => x > 0) ? w : w.map(() => 1)).forEach((x, i) => { base[i] += x })   // an item nobody claimed is shared equally
      }
      return out(distribute(a.total, base))   // discount and extra charges follow each person's share of the items
    }
  }
}

/** The expense total from its parts. */
export const finalTotal = (subtotal: number, discount: number, charges: number) => subtotal - discount + charges

export interface PersonBalance {
  member: BudgetMember
  /** What this person paid the merchants, from their own pocket. */
  paid: number
  /** Their actual share of every expense, whoever paid. */
  share: number
  /** The part of their share that sits against money other people paid. */
  owedOnPaid: number
  sent: number; received: number
  /** Positive: others owe them. Negative: they owe others. After settlements. */
  net: number
  /** Gross, before settlements. */
  owes: number; owedToThem: number
}
export interface Transfer { from: string; to: string; amount: number }

/**
 * Who owes whom. Only expenses a person paid out of pocket count here: money the shared fund paid is covered by the contributions
 * collected, and a contribution is never an expense payment. net = paid − share + sent − received, so everyone's net adds up to zero.
 */
export function balances(members: BudgetMember[], expenses: BudgetExpense[], allocations: ExpenseAllocation[], settlements: BudgetSettlement[]): PersonBalance[] {
  const rows = new Map([...members].sort((a, b) => a.order - b.order).map((m) => [m.id, { member: m, paid: 0, share: 0, owedOnPaid: 0, sent: 0, received: 0, net: 0, owes: 0, owedToThem: 0 } as PersonBalance]))
  for (const e of expenses) {
    const al = allocations.filter((x) => x.expenseId === e.id)
    for (const x of al) { const r = rows.get(x.memberId); if (r) r.share += x.amount }
    const M = e.payers.reduce((s, p) => (p.memberId ? s + p.amount : s), 0)
    for (const p of e.payers) if (p.memberId) { const r = rows.get(p.memberId); if (r) r.paid += p.amount }
    if (M > 0 && al.length) distribute(M, al.map((x) => x.amount)).forEach((v, i) => { const r = rows.get(al[i].memberId); if (r) r.owedOnPaid += v })
  }
  for (const s of settlements) if (!s.voidedAt) { const f = rows.get(s.fromId), t = rows.get(s.toId); if (f) f.sent += s.amount; if (t) t.received += s.amount }
  for (const r of rows.values()) { const gross = r.paid - r.owedOnPaid; r.net = gross + r.sent - r.received; r.owes = Math.max(0, -gross); r.owedToThem = Math.max(0, gross) }
  return [...rows.values()]
}

/** The fewest sensible transfers that settle every balance: the biggest debtor pays the biggest creditor, repeatedly. */
export function suggestTransfers(nets: { id: string; net: number }[]): Transfer[] {
  const cr = nets.filter((n) => n.net > 0).map((n) => ({ ...n })).sort((a, b) => b.net - a.net), db = nets.filter((n) => n.net < 0).map((n) => ({ id: n.id, net: -n.net })).sort((a, b) => b.net - a.net)
  const out: Transfer[] = []
  while (cr.length && db.length) {
    const c = cr[0], d = db[0], amt = Math.min(c.net, d.net); out.push({ from: d.id, to: c.id, amount: amt }); c.net -= amt; d.net -= amt
    if (!c.net) cr.shift(); if (!d.net) db.shift()
    cr.sort((a, b) => b.net - a.net); db.sort((a, b) => b.net - a.net)
  }
  return out
}
