import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import Notes from '@/pages/Notes'
import { closeDb, getDb, wipeAll } from '@/db/db'
import { usePA } from '@/pa/store'
import { useBudgets } from '../store'

const dlg = (name: string) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const mount = () => render(<MemoryRouter initialEntries={['/notes?tab=budget']}><Notes /></MemoryRouter>)
beforeEach(async () => { await closeDb(); await getDb(); await wipeAll(); usePA.setState({ notes: [] }); useBudgets.setState({ loaded: false, budgets: [], members: [], payments: [], expenses: [], categories: [], items: [], allocations: [], settlements: [], receipts: [] }) })
afterEach(cleanup)

it('the Budget section starts empty and Notes stays available beside it', async () => {
  mount(); expect(await screen.findByText('No budgets yet')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('radio', { name: 'Notes' })); expect(await screen.findByText('No notes yet')).toBeInTheDocument()
})

it('creates a budget with people, records a partial and a second payment, adds an expense, and it survives a reload', async () => {
  mount(); fireEvent.click(await screen.findByText('New budget'))
  type('Budget title', 'Team fund'); type('Purpose', 'Events'); type('Total amount', '3000'); type('Participants', 'Ann\nBen\nCy')
  fireEvent.click(screen.getByText('Create budget'))
  expect(await screen.findByTestId('budget-detail')).toBeInTheDocument()
  expect(screen.getAllByText(/₹1,000/).length).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole('radio', { name: 'People' }))
  const row = (n: string) => screen.getByText(n).closest('li')!
  fireEvent.click(within(row('Ann')).getByText('Pay')); type('Payment amount', '400'); dlg('Record payment')
  await waitFor(() => expect(within(row('Ann')).getByText('Partial')).toBeInTheDocument()); expect(within(row('Ann')).getByText('₹600 remaining')).toBeInTheDocument()
  fireEvent.click(within(row('Ann')).getByText('Pay')); expect((screen.getByLabelText('Payment amount') as HTMLInputElement).value).toBe('600'); dlg('Record payment')
  await waitFor(() => expect(within(row('Ann')).getByText('Paid')).toBeInTheDocument())
  fireEvent.click(screen.getByRole('radio', { name: 'Expenses' })); fireEvent.click(screen.getByText('Add expense')); type('Expense name', 'Venue'); type('Expense amount', '750'); type('Category', 'Hall'); fireEvent.change(screen.getByLabelText('Paid by'), { target: { value: useBudgets.getState().members[0].id } }); dlg('Add expense')
  expect(await screen.findByText('Venue')).toBeInTheDocument()
  expect(useBudgets.getState().summary(useBudgets.getState().budgets[0].id)).toMatchObject({ collected: 100000, pending: 200000, spent: 75000, remainingBudget: 225000, fundSpent: 0, memberSpent: 75000, cashOnHand: 100000 })
  cleanup(); useBudgets.setState({ loaded: false, budgets: [], members: [], payments: [], expenses: [], categories: [], items: [], allocations: [], settlements: [], receipts: [] }); await closeDb()
  mount(); fireEvent.click(await screen.findByText('Team fund')); await screen.findByTestId('budget-detail'); 
  fireEvent.click(screen.getByRole('radio', { name: 'People' })); expect(within((await screen.findByText('Ann')).closest('li')!).getByText('Paid')).toBeInTheDocument()
})

it('rejects invalid amounts in the form and deleting asks first', async () => {
  const b = await useBudgets.getState().createBudget({ title: 'Solo', total: 10000, members: [] }); await useBudgets.getState().load()
  render(<MemoryRouter initialEntries={[`/notes?tab=budget&b=${b.id}`]}><Notes /></MemoryRouter>)
  fireEvent.click(await screen.findByRole('radio', { name: 'Expenses' })); fireEvent.click(screen.getByText('Add expense')); type('Expense name', 'x'); type('Expense amount', '-5'); dlg('Add expense')
  expect(await screen.findByText('Enter the amount, or add the items.')).toBeInTheDocument(); expect(useBudgets.getState().expenses).toHaveLength(0); fireEvent.click(within(screen.getByRole('dialog')).getByText('Cancel'))
  fireEvent.click(screen.getByLabelText('Delete budget')); expect(screen.getByText(/permanently removes/)).toBeInTheDocument(); expect(useBudgets.getState().budgets).toHaveLength(1)
  fireEvent.click(within(screen.getByRole('dialog')).getByText('Delete')); await waitFor(() => expect(useBudgets.getState().budgets).toHaveLength(0))
})
