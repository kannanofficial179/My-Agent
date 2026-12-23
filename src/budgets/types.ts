/** Budgets live inside Notes. All money is stored as whole minor units (paise, cents) so nothing ever drifts by a fraction. */
export interface Budget {
  id: string; schema: number
  title: string
  /** What the budget is for. Free text: the suggestions below are only suggestions. */
  purpose: string
  /** Planned total, minor units. */
  total: number
  currency: string
  /** Optional date (YYYY-MM-DD) and description. */
  date?: string; /** Optional end date. */ endDate?: string; description?: string
  /** Which participant is the person using the app, so “who owes me” has an answer. */
  selfId?: string
  /** 'equal': every participant owes total ÷ participants. 'custom': each carries their own target. A budget may have no participants at all. */
  split: 'equal' | 'custom'
  /** Custom shares may add up to less than the total only when the user explicitly allows it. */
  allowUnallocated: boolean
  archivedAt?: number
  createdAt: number; updatedAt: number
}
export interface BudgetMember {
  id: string; budgetId: string; name: string
  /** Position in the list; decides who takes the odd minor unit when a total does not divide evenly. */
  order: number
  /** Custom split only. */
  share?: number
  /** Removed members stay on record so their payments are never lost. */
  removedAt?: number
  createdAt: number
}
/** A payment into the budget fund by a member. Never edited or deleted: a mistake is voided and stays in the history. */
export interface BudgetPayment {
  id: string; budgetId: string; memberId: string; memberName: string
  amount: number
  at: number
  note?: string
  voidedAt?: number; voidReason?: string
  createdAt: number
}
/** A named group of spending inside a budget, with an optional planned amount (0 = not planned). */
export interface BudgetCategory { id: string; budgetId: string; name: string; allocated: number; order: number; createdAt: number; updatedAt: number }
export type SplitMethod = 'equal' | 'custom' | 'percent' | 'quantity'
/** Who shares an expense and how. `values`: custom = minor units, percent = percentages. Quantity uses each item's own `shares`. */
export interface SplitSpec { method: SplitMethod; participants: string[]; values?: Record<string, number> }
/** Who paid the merchant. `memberId: null` is the shared fund, which is not a person and never gets reimbursed. */
export interface Payer { memberId: string | null; amount: number }
/** A purchase. `amount` is the final total (items − discount + charges). Payment, allocation and reimbursement are three separate records. */
export interface BudgetExpense {
  id: string; budgetId: string; categoryId: string; name: string
  date: string
  subtotal: number; discount: number; charges: number; amount: number
  payers: Payer[]
  split: SplitSpec
  /** How it was paid: cash, UPI, card… free text. */
  method?: string
  description?: string
  receiptId?: string
  createdAt: number; updatedAt: number
  /** Older rows only: replaced by categoryId and payers the first time they are loaded. */
  category?: string; paidBy?: string | null
}
export interface ExpenseItem { id: string; expenseId: string; budgetId: string; name: string; quantity: number; unit?: string; unitPrice: number; total: number; order: number; /** Quantity split: how many units each participant had. */ shares?: Record<string, number> }
/** What one participant owes for one expense. The amounts of an expense always add up to its total exactly. */
export interface ExpenseAllocation { id: string; expenseId: string; budgetId: string; memberId: string; amount: number }
/** Money handed from one participant to another to settle a balance. Voided, never deleted. */
export interface BudgetSettlement { id: string; budgetId: string; fromId: string; toId: string; amount: number; date: string; at: number; note?: string; reference?: string; voidedAt?: number; voidReason?: string; createdAt: number }
export interface BudgetReceipt { id: string; budgetId: string; expenseId: string; image: string; createdAt: number }
export const DEFAULT_CATEGORIES = ['Stay', 'Food', 'Transport', 'Shopping', 'Activities', 'Tickets', 'Medical', 'Other'] as const
/** Suggestions only. Anything typed is accepted, and values already used are offered again. */
export const PURPOSES = ['Personal', 'Travel', 'Events', 'Shopping', 'Education', 'Savings', 'Custom'] as const
export const METHODS = ['Cash', 'UPI', 'Card', 'Bank transfer'] as const
export const CURRENCIES: Record<string, { symbol: string; decimals: number; label: string }> = {
  INR: { symbol: '₹', decimals: 2, label: 'Indian rupee' }, USD: { symbol: '$', decimals: 2, label: 'US dollar' }, EUR: { symbol: '€', decimals: 2, label: 'Euro' },
  GBP: { symbol: '£', decimals: 2, label: 'Pound' }, AED: { symbol: 'AED ', decimals: 2, label: 'Dirham' }, JPY: { symbol: '¥', decimals: 0, label: 'Yen' },
}
