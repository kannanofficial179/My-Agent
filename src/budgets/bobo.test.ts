import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { dropContextCache } from '@/agent/context'
import { handleMessage, setPreprocessor } from '@/agent/dialogue'
import { startAgent } from '@/agent/index'
import { setNavigator } from '@/agent/nav'
import { parseBudget } from './chat'
import { useBudgets } from './store'

const NOW = new Date(2026, 11, 6, 9, 0, 0)
const say = (t: string) => handleMessage(t, { now: NOW })
const yes = () => say('yes')
const S = () => useBudgets.getState()

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); window.location.hash = '#/'
  await useApp.getState().reload(); await usePA.getState().load(); setPreprocessor(null); setNavigator((to) => { window.location.hash = `#${to}` }); await startAgent()
  useBudgets.setState({ loaded: false, budgets: [], members: [], payments: [], expenses: [], categories: [], items: [], allocations: [], settlements: [], receipts: [] })
})
afterEach(() => vi.restoreAllMocks())

describe('parser', () => {
  const ctx = { budgets: [{ title: 'Alpha', people: ['Ann', 'Ben'] }] }
  it('leaves unrelated requests alone', () => {
    for (const t of ['add milk to my shopping list', 'add a song to my playlist', 'what is the weather', 'Ann paid the bill at the cafe yesterday and left', 'create a note about budget ideas', 'how much is left on my phone plan']) expect(parseBudget(t, ctx)).toBeNull()
    expect(parseBudget('Ann paid 500', { budgets: [] })).toBeNull()
  })
  it('reads each kind of request', () => {
    expect(parseBudget('Create a budget for ₹5,000', ctx)).toMatchObject({ kind: 'create', total: 500000, currency: 'INR', members: [] })
    expect(parseBudget('make a budget called Rent for $1200 with Sam, Lee and Kim', ctx)).toMatchObject({ kind: 'create', title: 'Rent', total: 120000, currency: 'USD', members: ['Sam', 'Lee', 'Kim'] })
    expect(parseBudget('add Cy to the Alpha budget', ctx)).toMatchObject({ kind: 'addPerson', name: 'Cy', budget: 'Alpha' })
    expect(parseBudget('Ann paid 500', ctx)).toMatchObject({ kind: 'pay', person: 'Ann', amount: 50000 })
    expect(parseBudget('Mark Ben paid ₹1,000', ctx)).toMatchObject({ kind: 'pay', person: 'Ben', amount: 100000 })
    expect(parseBudget('mark Ann as paid', ctx)).toMatchObject({ kind: 'pay', person: 'Ann', amount: undefined })
    expect(parseBudget('show people who haven\'t paid', ctx)).toMatchObject({ kind: 'status', what: 'unpaid' })
    expect(parseBudget('how much is pending?', ctx)).toMatchObject({ kind: 'status', what: 'pending' })
    expect(parseBudget('How much did we spend on food?', ctx)).toMatchObject({ kind: 'status', what: 'expenses', category: 'food' })
    expect(parseBudget('show my total expenses', ctx)).toMatchObject({ kind: 'status', what: 'expenses' })
    expect(parseBudget('add expense lunch 450', ctx)).toMatchObject({ kind: 'expense', name: 'Lunch', amount: 45000 })
    expect(parseBudget('add a Food category', ctx)).toMatchObject({ kind: 'addCategory', name: 'Food' })
    expect(parseBudget('add a hotel expense of 3000 paid by Ann split among everyone', ctx)).toMatchObject({ kind: 'expense', name: 'Hotel', amount: 300000, paidBy: ['Ann'], split: 'everyone' })
    expect(parseBudget('add 3 plates of biryani at 120 each to the lunch expense', ctx)).toMatchObject({ kind: 'items', expense: 'lunch', items: [{ name: 'Biryani', quantity: 3, unit: 'plates', unitPrice: 12000 }] })
    expect(parseBudget('Ben paid me back 500', ctx)).toMatchObject({ kind: 'settle', from: 'Ben', to: 'me', amount: 50000 })
    expect(parseBudget('I paid Ben back 300', ctx)).toMatchObject({ kind: 'settle', from: 'me', to: 'Ben', amount: 30000 })
    expect(parseBudget('who owes me money', ctx)).toMatchObject({ kind: 'status', what: 'owedToMe' })
    expect(parseBudget('show all expenses paid by Ben', ctx)).toMatchObject({ kind: 'status', what: 'paidBy', person: 'Ben' })
    expect(parseBudget('show food spending', ctx)).toMatchObject({ kind: 'status', what: 'expenses', category: 'food' })
    expect(parseBudget('Ben paid me back', ctx)).toMatchObject({ kind: 'settle', from: 'Ben', to: 'me', amount: undefined })
  })
})

describe('Bobo works from the stored records', () => {
  it('creates, collects contributions and answers with real numbers; refuses what it cannot do', async () => {
    expect((await say('how much is pending?')).text).not.toMatch(/₹/)   // nothing stored: it does not invent balances
    const made = await say('Create a budget called Alpha for ₹5,000 with Ann, Ben, Cy, Dee, Eli'); expect(made.ok).toBe(true); expect(made.text).toMatch(/₹5,000/); expect(made.text).toMatch(/₹1,000 each/)
    expect(S().budgets).toHaveLength(1); expect(S().members).toHaveLength(5); expect(S().categories.map((c) => c.name)).toContain('Food')
    expect((await say('Mark Ann paid ₹1,000')).text).toMatch(/in full/); await say('Ben paid 1000')
    expect((await say('Cy paid ₹500')).text).toMatch(/₹500 still to go/)
    expect((await say('how much is pending?')).text).toMatch(/₹2,500 in contributions is outstanding/)
    const who = await say('show people who haven\'t paid'); expect(who.text).toMatch(/Cy: ₹500/); expect(who.text).toMatch(/Dee: ₹1,000/); expect(who.text).not.toMatch(/Ann/)
    expect((await say('Zed paid 100')).ok).not.toBe(false); expect(S().payments).toHaveLength(3)   // not a participant: nothing recorded
  })
  it('adds categories, asks for what is missing, records who paid and who shares, and answers about it', async () => {
    await say('Create a budget called Trip for ₹9,000 with Ann, Ben, Cy'); await say('I am Ann')
    expect(S().budgets[0].selfId).toBe(S().members.find((m) => m.name === 'Ann')!.id)
    expect((await say('add a Gifts category')).text).toMatch(/Added the Gifts category/); expect(S().categories.map((c) => c.name)).toContain('Gifts')
    expect((await say('add a Gifts category')).ok).toBe(false)   // duplicate
    const q1 = await say('add a hotel expense'); expect(q1.text).toMatch(/How much was the hotel expense/); expect(S().expenses).toHaveLength(0)
    const q2 = await say('3000'); expect(q2.text).toMatch(/Who paid for Hotel/); expect(S().expenses).toHaveLength(0)   // still missing the payer: nothing invented
    expect((await say('Ann')).text).toMatch(/Who shared Hotel/); expect(S().expenses).toHaveLength(0)   // it never assumes everyone
    const done = await say('everyone'); expect(done.ok).toBe(true); expect(done.text).toMatch(/Hotel/); expect(done.text).toMatch(/paid by Ann/); expect(S().expenses).toHaveLength(1)
    expect(S().expenses[0]).toMatchObject({ amount: 300000, payers: [{ memberId: S().budgets[0].selfId, amount: 300000 }] }); expect(S().allocations).toHaveLength(3)
    expect((await say('who owes me money?')).text).toMatch(/You are owed ₹2,000/); expect((await say('how much does each person owe?')).text).toMatch(/Ben: owes ₹1,000/)
    expect((await say('Show all expenses paid by Ann')).text).toMatch(/Ann paid ₹3,000/); expect((await say('Show my total expenses')).text).toMatch(/₹3,000 spent/)
  })
  it('records items for an existing expense, a split among chosen people, and reimbursements', async () => {
    await say('Create a budget called Fest for ₹20,000 with Ann, Ben, Cy'); await say('I am Ann')
    const e = await say('add a lunch expense with 3 biryani at 120 and 2 juice at 40 paid by Ben split among Ann and Ben in Food category'); expect(e.ok).toBe(true); expect(e.text).toMatch(/₹440/)
    const lunch = S().expenses[0]; expect(S().items.filter((i) => i.expenseId === lunch.id)).toHaveLength(2); expect(lunch.split.participants).toHaveLength(2); expect(S().categories.find((c) => c.id === lunch.categoryId)!.name).toBe('Food')
    const more = await say('add 2 tea at 15 to the lunch expense'); expect(more.ok).toBe(true); expect(S().expenses[0].amount).toBe(47000); expect(S().items.filter((i) => i.expenseId === lunch.id)).toHaveLength(3)
    expect((await say('how much did we spend on food')).text).toMatch(/₹470 on Food/)
    expect((await say('and how much did we spend there?')).text).toMatch(/₹470 on Food/)   // "there" is the category just discussed
    expect((await say('who owes me money?')).text).toMatch(/Nobody owes you/)   // Ann owes Ben, not the other way round
    expect((await say('Ann paid Ben back 100')).text).toMatch(/Recorded ₹100 from Ann to Ben/); expect(S().settlements).toHaveLength(1)
    expect(S().payments).toHaveLength(0)   // a reimbursement is never a contribution
    expect((await say('Ann paid Ben back')).ok).not.toBe(true)   // no amount: it will not guess
    expect((await say('how much does each person owe?')).text).toMatch(/Ann: owes ₹135/)
    expect(S().settlements).toHaveLength(1)
  })
  it('asks before changing everyone’s share, and keeps payments', async () => {
    await say('Create a budget called Alpha for ₹1,000 with Ann, Ben'); await say('Ann paid 500')
    const ask = await say('add Cy to the Alpha budget'); expect(ask.text).toMatch(/₹500 to ₹333\.34/); expect(S().members).toHaveLength(2)
    await yes(); expect(S().members).toHaveLength(3); expect(S().payments).toHaveLength(1); expect(S().payments[0].amount).toBe(50000)
  })
  it('asks which budget when several exist and none is named', async () => {
    await say('Create a budget called Alpha for ₹100 with Ann'); await say('Create a budget called Beta for ₹200 with Ann')
    expect((await say('how much is pending?')).text).toMatch(/Beta/)   // the one just created is the one being discussed
    expect((await say('how much is pending in Alpha')).text).toMatch(/Alpha/)
    const later = Date.now() + 31 * 60_000; vi.spyOn(Date, 'now').mockReturnValue(later)
    const r = await say('how much is pending?'); expect(r.text).toMatch(/Which budget/)
  })
})
