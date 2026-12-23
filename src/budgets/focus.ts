/** What the person is looking at in the Budget section, so Bobo can resolve “this category”, “that expense” or “him”. Lives only in memory. */
export interface BudgetFocus { budgetId?: string; categoryId?: string; expenseId?: string; memberId?: string; at: number }
let f: BudgetFocus = { at: 0 }
export const setBudgetFocus = (p: Partial<Omit<BudgetFocus, 'at'>>) => { f = { ...f, ...p, at: Date.now() } }
export const clearBudgetFocus = () => { f = { at: 0 } }
/** Fresh for half an hour, then forgotten. */
export const budgetFocus = (): BudgetFocus => (Date.now() - f.at < 30 * 60_000 ? f : { at: 0 })
