import { createContext, useContext } from 'react'
import type { LedgerRow } from '../insight'
import type { EntryKind, MoneyPlan } from '../types'

/** What any budget screen can open on top of itself. The sheets live once, at the top, so a card's glass never holds one inside it. */
export interface Act {
  add: (o?: { budgetId?: string; category?: string }) => void
  edit: (expenseId: string) => void
  record: (row: LedgerRow) => void
  /** The records behind a chart. */
  list: (title: string, ids: string[]) => void
  entry: (kind: EntryKind, link?: { loanId?: string; goalId?: string }) => void
  plan: (kind: MoneyPlan['kind'], plan?: MoneyPlan) => void
  open: (budgetId: string, view?: string, person?: string) => void
  say: (text: string, undo?: () => Promise<unknown>) => void
}
export const ActContext = createContext<Act | null>(null)
export const useAct = () => { const a = useContext(ActContext); if (!a) throw new Error('Budget screens need their sheets.'); return a }
