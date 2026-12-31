import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Notes from '@/pages/Notes'
import { closeDb, getDb, wipeAll } from '@/db/db'
import { usePA } from '@/pa/store'
import { useBudgets } from '../store'

const dlg = (name: string) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const mount = () => render(<MemoryRouter initialEntries={['/notes?tab=budget']}><Notes /></MemoryRouter>)
beforeEach(async () => { await closeDb(); await getDb(); await wipeAll(); usePA.setState({ notes: [] }); useBudgets.setState({ loaded: false, budgets: [], members: [], payments: [], expenses: [], categories: [], items: [], allocations: [], settlements: [], receipts: [], events: [], entries: [], plans: [] }) })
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
  fireEvent.click(screen.getByRole('radio', { name: 'People' })); await screen.findByRole('list', { name: 'Participants' })
  const row = (n: string) => within(screen.getByRole('list', { name: 'Participants' })).getByText(n).closest('li')!
  fireEvent.click(within(row('Ann')).getByText('Pay')); type('Payment amount', '400'); dlg('Record payment')
  await waitFor(() => expect(within(row('Ann')).getByText('Partial')).toBeInTheDocument()); expect(within(row('Ann')).getByText('₹600 remaining')).toBeInTheDocument(); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.click(within(row('Ann')).getByText('Pay')); expect((screen.getByLabelText('Payment amount') as HTMLInputElement).value).toBe('600'); dlg('Record payment')
  await waitFor(() => expect(within(row('Ann')).getByText('Paid')).toBeInTheDocument())
  fireEvent.click(screen.getByRole('radio', { name: 'Expenses' })); fireEvent.click(screen.getByText('Add expense')); type('Expense name', 'Venue'); type('Expense amount', '750'); type('Category', 'Hall'); fireEvent.change(screen.getByLabelText('Paid by'), { target: { value: useBudgets.getState().members[0].id } }); dlg('Add expense')
  expect(await screen.findByText('Venue')).toBeInTheDocument()
  expect(useBudgets.getState().summary(useBudgets.getState().budgets.find((x) => x.title === 'Team fund')!.id)).toMatchObject({ collected: 100000, pending: 200000, spent: 75000, remainingBudget: 225000, fundSpent: 0, memberSpent: 75000, cashOnHand: 100000 })
  cleanup(); useBudgets.setState({ loaded: false, budgets: [], members: [], payments: [], expenses: [], categories: [], items: [], allocations: [], settlements: [], receipts: [], events: [], entries: [], plans: [] }); await closeDb()
  mount(); fireEvent.click(await screen.findByText('Team fund')); await screen.findByTestId('budget-detail'); 
  fireEvent.click(screen.getByRole('radio', { name: 'People' })); expect(within(within(await screen.findByRole('list', { name: 'Participants' })).getByText('Ann').closest('li')!).getByText('Paid')).toBeInTheDocument()
})

it('rejects invalid amounts in the form and deleting asks first', async () => {
  const b = await useBudgets.getState().createBudget({ title: 'Solo', total: 10000, members: [] }); await useBudgets.getState().load()
  render(<MemoryRouter initialEntries={[`/notes?tab=budget&b=${b.id}`]}><Notes /></MemoryRouter>)
  fireEvent.click(await screen.findByRole('radio', { name: 'Expenses' })); fireEvent.click(screen.getByText('Add expense')); type('Expense name', 'x'); type('Expense amount', '-5'); dlg('Add expense')
  expect(await screen.findByText('Enter the amount, or add the items.')).toBeInTheDocument(); expect(useBudgets.getState().expenses).toHaveLength(0); fireEvent.click(within(screen.getByRole('dialog')).getByText('Cancel'))
  fireEvent.click(screen.getByLabelText('Delete budget')); expect(screen.getByText(/permanently removes/)).toBeInTheDocument(); expect(useBudgets.getState().budgets.filter((x) => x.kind !== 'personal')).toHaveLength(1)
  fireEvent.click(within(screen.getByRole('dialog')).getByText('Delete')); await waitFor(() => expect(useBudgets.getState().budgets.filter((x) => x.kind !== 'personal')).toHaveLength(0))
})

it('groups, own money and corrections: every figure on screen comes from the records', async () => {
  const S = () => useBudgets.getState(); await S().load(); const p = await S().personal(), b = await S().createBudget({ title: 'Ooty', members: ['Durai', 'Asha', 'Chitra', 'Dev'] }), id = (n: string) => S().members.find((m) => m.name === n)!.id, all = ['Durai', 'Asha', 'Chitra', 'Dev'].map(id)
  await S().setSelf(b.id, id('Durai')); await S().addEntry({ id: 'i1', kind: 'income', amount: 1000000, name: 'Salary' })
  await S().saveExpense({ budgetId: b.id, name: 'Food', subtotal: 50000, category: 'Food', payers: [{ memberId: id('Durai'), amount: 50000 }], split: { method: 'equal', participants: all } }); await S().saveExpense({ budgetId: b.id, name: 'Gift', subtotal: 20000, category: 'Gifts', payers: [{ memberId: id('Durai'), amount: 20000 }], split: { method: 'equal', participants: [id('Durai')] } })
  await S().saveExpense({ budgetId: p.id, name: 'Lunch', subtotal: 15000, category: 'Food' })
  mount(); const hero = await screen.findByTestId('budget-hero'); await waitFor(() => expect(hero).toHaveTextContent('₹10,000')); const totals = screen.getByLabelText('Totals')
  await waitFor(() => { expect(totals).toHaveTextContent('₹475'); expect(totals).toHaveTextContent('₹150 own, ₹325 group share'); expect(totals).toHaveTextContent('₹375') })
  fireEvent.click(within(screen.getByRole('list', { name: 'Budgets' })).getByText('Ooty')); await screen.findByTestId('budget-detail')
  fireEvent.click(screen.getByRole('radio', { name: 'Settle' })); const list = await screen.findByRole('list', { name: 'Suggested transfers' }); expect(within(list).getAllByText('₹125')).toHaveLength(3)
  fireEvent.click(within(list).getAllByRole('button', { name: 'Record' })[0]); dlg('Record settlement'); expect(await screen.findByText('₹250 to settle')).toBeInTheDocument(); expect(S().expenses).toHaveLength(3)
  fireEvent.click(screen.getByRole('radio', { name: 'People' })); fireEvent.click(await screen.findByRole('button', { name: 'Open Durai' })); const who = await screen.findByTestId('person-view'); expect(who).toHaveTextContent('₹700'); expect(who).toHaveTextContent('₹325')
  await S().deleteExpense(S().expenses.find((e) => e.name === 'Gift')!.id, 'you'); fireEvent.click(screen.getByRole('radio', { name: 'History' })); fireEvent.click(await screen.findByRole('button', { name: 'Bring back' })); await waitFor(() => expect(S().expenses.some((e) => e.name === 'Gift')).toBe(true))
})

it('the calculator in the form, and money kept apart', async () => {
  mount(); fireEvent.click(await screen.findByRole('radio', { name: 'My money' })); fireEvent.click(await screen.findByRole('button', { name: 'Add expense' })); type('Expense name', 'Tea'); type('Expense amount', '3*250+100'); dlg('Add expense')
  await waitFor(() => expect(useBudgets.getState().expenses[0]).toMatchObject({ amount: 85000, budgetId: 'my-money', calc: '3 × 250 + 100' })); expect(await screen.findByText('Tea')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('radio', { name: 'Insights' })); expect(await screen.findByTestId('insights')).toHaveTextContent('₹850'); fireEvent.click(screen.getByRole('radio', { name: 'Home' })); expect(await screen.findByText('No budgets yet')).toBeInTheDocument()
})

it('a budget added while the list is still being read stays on the list', async () => {
  const S = () => useBudgets.getState(); await S().load()
  // the last of the lists is slow, so the new budget is saved after its own list was read and before the reading is over
  const real = IDBObjectStore.prototype.getAll, request = IDBRequest.prototype; let free = () => {}, held = false
  const slow = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (this: IDBObjectStore, ...a) {
    const r = real.apply(this, a); if (held || this.name !== 'budgetPlans') return r
    held = true; const on = request.addEventListener; r.addEventListener = function (this: IDBRequest, type: string, fn: EventListener) { on.call(this, type, (e: Event) => { const result = r.result; void new Promise<void>((y) => { free = y }).then(() => { Object.defineProperty(r, 'result', { value: result, configurable: true }); fn.call(r, e) }) }) } as typeof r.addEventListener
    return r
  })
  const reading = S().load(); await waitFor(() => expect(held).toBe(true)); const b = await S().createBudget({ title: 'Trip', members: [] }); await new Promise((r) => setTimeout(r, 30)); free(); await reading; slow.mockRestore()
  expect(S().budgets.map((x) => x.id)).toContain(b.id)
})
