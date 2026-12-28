/** Budgets live inside Notes. All money is stored as whole minor units (paise, cents) so nothing ever drifts by a fraction. */
export interface Budget {
  id: string; schema: number
  /** The one built-in place for the person's own money. Its expenses are ordinary budget expenses. */
  kind?: 'personal'
  title: string
  /** What the budget is for. Free text: the suggestions below are only suggestions. */
  purpose: string
  /** Planned total, minor units. 0: no amount was set, so nothing is over or under it. For “My money” it is the limit for one month. */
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
  /** Other names Bobo should recognise. */
  aliases?: string[]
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
  /** Time of day (HH:MM), when known. */ time?: string
  /** The sum it was worked out from, as typed: “3 × 250 + 100”. */ calc?: string
  /** Looks like another expense, and the person said both are real. */ keep?: true
  via?: 'bobo'
  createdAt: number; updatedAt: number
  /** Older rows only: replaced by categoryId and payers the first time they are loaded. */
  category?: string; paidBy?: string | null
}
export interface ExpenseItem { id: string; expenseId: string; budgetId: string; name: string; quantity: number; unit?: string; unitPrice: number; total: number; order: number; /** Quantity split: how many units each participant had. */ shares?: Record<string, number> }
/** What one participant owes for one expense. The amounts of an expense always add up to its total exactly. */
export interface ExpenseAllocation { id: string; expenseId: string; budgetId: string; memberId: string; amount: number }
/** Money handed from one participant to another to settle a balance. Voided, never deleted. */
export interface BudgetSettlement { id: string; budgetId: string; fromId: string; toId: string; amount: number; date: string; at: number; note?: string; reference?: string; voidedAt?: number; voidReason?: string; createdAt: number
  /** The debt was let go for the reason in `note`: it stops being owed, but no money moved. */ waived?: true
  via?: 'bobo' }
export interface BudgetReceipt { id: string; budgetId: string; expenseId: string; image: string; createdAt: number }
export const DEFAULT_CATEGORIES = ['Stay', 'Food', 'Transport', 'Shopping', 'Activities', 'Tickets', 'Medical', 'Other'] as const
/** Suggestions only. Anything typed is accepted, and values already used are offered again. */
export const PURPOSES = ['Personal', 'Travel', 'Events', 'Shopping', 'Education', 'Savings', 'Custom'] as const
export const METHODS = ['Cash', 'UPI', 'Card', 'Bank transfer'] as const
export const CURRENCIES: Record<string, { symbol: string; decimals: number; label: string }> = {
  INR: { symbol: '₹', decimals: 2, label: 'Indian rupee' }, USD: { symbol: '$', decimals: 2, label: 'US dollar' }, EUR: { symbol: '€', decimals: 2, label: 'Euro' },
  GBP: { symbol: '£', decimals: 2, label: 'Pound' }, AED: { symbol: 'AED ', decimals: 2, label: 'Dirham' }, JPY: { symbol: '¥', decimals: 0, label: 'Yen' },
}

/** An expense exactly as it was, kept when it is edited, moved or removed, so the original can always be seen or brought back. */
export interface ExpenseSnapshot { expense: BudgetExpense; category: string; items: ExpenseItem[]; allocations: ExpenseAllocation[]; receipt?: BudgetReceipt }
export interface BudgetEvent {
  id: string; budgetId: string
  /** The expense it is about. */ refId: string
  action: 'edited' | 'deleted' | 'restored' | 'moved'
  at: number; by: 'you' | 'bobo'
  before?: ExpenseSnapshot
  /** What changed, in words. */ note?: string
  /** A removed expense that was brought back. */ undone?: true
}
/**
 * The person's own money that is not spending: spending is always a BudgetExpense. A transfer between their own accounts is neither income
 * nor an expense. got-back and paid-back name the loan they belong to, so a repayment is never counted as income or spending.
 */
export type EntryKind = 'income' | 'opening' | 'transfer' | 'lent' | 'borrowed' | 'got-back' | 'paid-back' | 'saved' | 'unsaved'
export interface MoneyEntry {
  id: string; budgetId: string; kind: EntryKind; amount: number; name: string
  date: string; time?: string
  person?: string; /** got-back and paid-back. */ loanId?: string; /** saved and unsaved. */ goalId?: string; /** Income from a repeating entry. */ planId?: string
  from?: string; to?: string
  /** Loans: when it should be repaid. */ due?: string
  /** Loans: let go with a reason. The money that moved still counts; the rest is no longer owed. */ closedAt?: number; closedReason?: string
  note?: string
  voidedAt?: number; voidReason?: string
  via?: 'bobo'
  createdAt: number; updatedAt: number
}
/** Something planned: a repeating payment or income, or a savings goal. A plan never records anything by itself. */
export interface MoneyPlan {
  id: string; budgetId: string; kind: 'recurring' | 'goal'; name: string; amount: number
  /** recurring */ flow?: 'income' | 'expense'; category?: string; subscription?: boolean; every?: 'week' | 'month' | 'year'; next?: string; /** Day of the month it started on, so the 31st comes back after February. */ anchor?: number
  /** goal: reach it by. */ by?: string
  endedAt?: number
  createdAt: number; updatedAt: number
}
export const PERSONAL_ID = 'my-money'
export const PERSONAL_CATEGORIES = ['Food', 'Groceries', 'Home', 'Transport', 'Shopping', 'Bills', 'Health', 'Fun', 'Other'] as const
