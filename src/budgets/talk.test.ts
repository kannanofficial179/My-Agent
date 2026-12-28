import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { dropContextCache } from '@/agent/context'
import { handleMessage, setPreprocessor } from '@/agent/dialogue'
import { startAgent } from '@/agent/index'
import { setNavigator } from '@/agent/nav'
import { clearPendingExpense } from '@/agent/actions/budgets'
import { clearBudgetFocus } from './focus'
import { personStats } from './insight'
import { parseMoney, plain, readWho, type Ctx } from './talk'
import { useBudgets } from './store'

const say = async (t: string) => handleMessage(t, { now: new Date() })
const S = () => useBudgets.getState()
const R = 100
const ctx: Ctx = { budgets: [{ title: 'Ooty Trip', people: ['Durai', 'A', 'C', 'D'], aliases: { dura: 'Durai' } }], expenses: ['Food', 'Gifts'], loans: ['Ravi'], recent: true }

describe('reading sentences', () => {
  const p = (t: string, c = ctx) => parseMoney(t, c)
  it('expenses', () => {
    expect(p('Durai spent 500 on food.')).toMatchObject({ kind: 'expense', name: 'Food', amount: 500 * R, paidBy: ['Durai'] })
    expect(p('Durai spent ₹100 on food five times.')).toMatchObject({ items: [{ name: 'Food', quantity: 5, unitPrice: 100 * R }], paidBy: ['Durai'] })
    expect(p('Durai bought food five times at 100 each.')).toMatchObject({ items: [{ quantity: 5, unitPrice: 100 * R }] })
    expect(p('A paid 1200 for hotel, split equally between everyone.')).toMatchObject({ name: 'Hotel', amount: 1200 * R, paidBy: ['A'], split: 'everyone' })
    expect(p('Add 300 for petrol, shared only by Durai and A.')).toMatchObject({ name: 'Petrol', amount: 300 * R, split: ['Durai', 'A'], paidBy: undefined })
    expect(p('Add 200 for gifts.')).toMatchObject({ name: 'Gifts', amount: 200 * R }); expect(p('dura spent 3 x 250 + 100 on tea')).toMatchObject({ amount: 850 * R, calc: '3 × 250 + 100', paidBy: ['Durai'] })
    expect(p('Durai spent 200 on a gift for himself')).toMatchObject({ name: 'Gift', split: ['Durai'] }); expect(p('C paid 90 for snacks yesterday in the Ooty trip')).toMatchObject({ name: 'Snacks', date: 'yesterday', budget: 'Ooty Trip', paidBy: ['C'] })
    expect(p('Kumar spent 400 on lunch')).toEqual({ kind: 'stranger', name: 'Kumar' })
  })
  it('budgets, corrections, moves, repayments', () => {
    expect(p('Create an Ooty trip budget.')).toMatchObject({ kind: 'create', title: 'Ooty Trip', members: [] }); expect(p('Create a group for Durai, A, C and D.')).toMatchObject({ kind: 'create', members: ['Durai', 'A', 'C', 'D'] }); expect(p('Start a birthday celebration expense tracker.')).toMatchObject({ kind: 'create', title: 'Birthday Celebration' })
    expect(p('Change the food expense to 600.')).toMatchObject({ kind: 'edit', target: { name: 'Food' }, amount: 600 * R }); expect(p('That 200 gift expense was actually 250.')).toMatchObject({ kind: 'edit', target: { name: 'Gifts', amount: 200 * R }, amount: 250 * R }); expect(p('Remove the duplicate transaction.')).toMatchObject({ kind: 'remove', duplicate: true })
    expect(p('Move this expense to Ooty trip.')).toMatchObject({ kind: 'move', to: 'Ooty Trip', target: { last: true } }); expect(p('Add another 200')).toEqual({ kind: 'again', amount: 200 * R, name: undefined })
    expect(p('A returned 100 to Durai.')).toMatchObject({ kind: 'settle', from: 'A', to: 'Durai', amount: 100 * R }); expect(p('Durai received 200 from C.')).toMatchObject({ kind: 'settle', from: 'C', to: 'Durai', amount: 200 * R })
    expect(p('I lent Mala 500')).toMatchObject({ kind: 'entry', entry: 'lent', person: 'Mala', amount: 500 * R }); expect(p('Ravi paid me back 200')).toMatchObject({ kind: 'loanBack', person: 'Ravi', toMe: true }); expect(p('I got my salary 50000')).toMatchObject({ entry: 'income', amount: 50000 * R, name: 'Salary' }); expect(p('set my food limit to 5000')).toMatchObject({ kind: 'limit', category: 'Food', amount: 5000 * R })
  })
  it('questions', () => {
    for (const [t, w] of [['How much did Durai spend?', 'personSpent'], ['Who spent the most?', 'most'], ['How much does everyone owe Durai?', 'owedTo'], ["Show today's expenses.", 'period'], ['Which category is consuming most of our budget?', 'topCategory'], ['How much money is remaining?', 'left'], ['Show pending repayments.', 'repayments'], ['Who has not settled yet?', 'repayments'], ['who owes Durai', 'owedTo'], ['what does A owe', 'owes']]) expect(p(t), t).toMatchObject({ kind: 'ask', what: w })
  })
  it('leaves everything else alone', () => {
    for (const t of ['I spent 2 hours on chess', 'I spent 3 days in Ooty', 'set the volume to 50', 'change the timer to 10', 'delete the shopping note', 'add milk to my list', 'play food songs', 'move my knight to e4', 'who won the match', 'how much time is remaining', 'create a playlist for the trip', 'create a study group plan', 'start a focus session', 'add 5 minutes', 'remove the last task', 'what is 5 × 100', 'Ann paid 500', 'show my tasks', 'set my water limit to 3000', 'Durai is a good friend', 'A gift for mom', 'who are you', 'add another song', 'I bought a new phone']) expect(p(t), t).toBeNull()
    for (const t of ['Change the food to spicy', 'remove duplicates', 'add another 200', 'A returned 100 to Durai']) expect(parseMoney(t, { budgets: [] }), t).toBeNull()
  })
  it('casual typing: loose verbs, any order, “us”, 7k, words for numbers', () => {
    const train = { kind: 'expense', name: 'Train', amount: 7000 * R, paidBy: ['A'], split: 'everyone' }
    for (const t of ['user A provide a 7000 for train us', 'A provide 7000 for train us', 'A provided 7k for train for us', 'A gave 7000 for train for all of us', 'a give 7000 rs for train us', 'A has given 7000 to us for train', 'A pay 7000 train for everyone', 'A paid for train 7000 for us', 'A gave train 7000 us', '7000 for train by A for all', 'train 7000 by A for us', 'train 7000 A paid for us', '7000 train A gave for us', 'A spend seven thousand for train us', 'A spent 7 thousand on train for our gang', 'bobo user A put 7,000 for train us', 'A gave 7000/- for train us', 'A already paid 7000 for the train, us all', 'A train ku 7000 kuduthan ellarukkum', 'A 7000 trainku kuduthaan ellarukum', 'train ku A 7000 potan namakku', 'A ellarukkum train ku 7000 rs kattinan']) expect(p(t), t).toMatchObject(train)
    for (const t of ['A provide 7000 for train', 'user A gave 7k for train', 'train 7000 by A', 'A train ku 7000 selavu pannan']) { const v = p(t); expect(v, t).toMatchObject({ kind: 'expense', name: 'Train', amount: 7000 * R, paidBy: ['A'] }); expect((v as { split?: string }).split, t).toBeUndefined() }
    expect(p('dura give 300 for tea for A and C')).toMatchObject({ name: 'Tea', paidBy: ['Durai'], split: ['A', 'C'] }); expect(p('i gave 500 for petrol us yesterday')).toMatchObject({ name: 'Petrol', paidBy: ['me'], split: 'everyone', date: 'yesterday' }); expect(p('A provide 7000 for train us in the Ooty trip')).toMatchObject({ name: 'Train', split: 'everyone', budget: 'Ooty Trip' })
    expect(p('naan sappadu ku 250 kuduthen')).toMatchObject({ name: 'Sappadu', amount: 250 * R, paidBy: ['me'] }); expect(p('A gave 7000 for us')).toMatchObject({ kind: 'expense', name: '', amount: 7000 * R, split: 'everyone' })
    expect(p('A gave Durai 500')).toMatchObject({ kind: 'settle', from: 'A', to: 'Durai', amount: 500 * R }); expect(p('A give 500 to Durai')).toMatchObject({ kind: 'settle', from: 'A', to: 'Durai' }); expect(p('user Kumar provide 400 for lunch us')).toEqual({ kind: 'stranger', name: 'Kumar' })
  })
  it('casual questions', () => {
    expect(plain('who need to give money to me', ctx)).toBe('who owes me')
    for (const [t, w] of [['how much A spend', 'personSpent'], ['A how much spent', 'personSpent'], ['how much A need to give Durai', 'owes'], ['how much i have to give', 'owes'], ['who all need to give Durai', 'owedTo'], ['who all have to pay', 'repayments'], ['A evlo selavu pannan', 'personSpent']]) expect(p(t), t).toMatchObject({ kind: 'ask', what: w })
  })
  it('casual reading never grabs other talk', () => {
    for (const t of ['give me 5 ideas for a trip', 'I gave 3 apples for mom', 'I put 2 eggs for breakfast', 'A will pay 500 for train', "A didn't pay 500 for train", 'should A pay 500 for food?', 'play 7 songs for us', 'provide 5 tips for train travel', 'I spent 20 minutes for lunch', 'set alarm for 7 for us', 'train me for chess', 'I gave 100 percent for the exam', 'A gave me 5 good ideas', 'remind A to pay 500 for food', 'we pay attention to 3 things', 'enaku 5 paatu podu']) expect(p(t), t).toBeNull()
  })
  it('answers to “who paid, and who shared it?”', () => {
    const both = { payer: true, share: true }; expect(readWho('Durai, everyone', ctx, both)).toEqual({ paidBy: ['Durai'], split: 'everyone' }); expect(readWho('A paid, for Durai and A', ctx, both)).toEqual({ paidBy: ['A'], split: ['Durai', 'A'] }); expect(readWho('Durai paid and everyone shared it', ctx, both)).toEqual({ paidBy: ['Durai'], split: 'everyone' }); expect(readWho('Durai', ctx, both)).toEqual({ paidBy: ['Durai'] }); expect(readWho('everyone', ctx, both)).toEqual({ split: 'everyone' })
    expect(readWho('only Durai and C', ctx, { payer: false, share: true })).toEqual({ split: ['Durai', 'C'] }); expect(readWho('the shared fund', ctx, { payer: true, share: false })).toEqual({ paidBy: 'fund' }); expect(readWho('what is the weather', ctx, both)).toBeNull()
  })
})

describe('the whole conversation', () => {
  beforeEach(async () => {
    await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); clearPendingExpense(); clearBudgetFocus(); window.location.hash = '#/'
    await useApp.getState().reload(); await usePA.getState().load(); setPreprocessor(null); setNavigator((to) => { window.location.hash = `#${to}` }); await startAgent()
    useBudgets.setState({ loaded: false, budgets: [], members: [], payments: [], expenses: [], categories: [], items: [], allocations: [], settlements: [], receipts: [], events: [], entries: [], plans: [] })
  })
  afterEach(() => vi.restoreAllMocks())
  const start = async () => { expect((await say('Create an Ooty trip budget.')).text).toMatch(/Created “Ooty Trip”/); const b = S().budgets[0]; for (const n of ['Durai', 'A', 'C', 'D']) await S().addMember(b.id, n); return b }
  const net = (n: string) => { const m = S().members.find((x) => x.name === n)!; return personStats(S(), m.budgetId, m.id)! }

  it('the worked example, spoken: asks who shared, never assumes everyone', async () => {
    await start(); const q = await say('Durai spent ₹100 on food five times.'); expect(q.text).toMatch(/Who shared Food/); expect(S().expenses).toHaveLength(0)
    const r = await say('everyone'); expect(r.text).toMatch(/5 × ₹100 = ₹500/); expect(r.text).toMatch(/₹125 each/); expect(S().items[0]).toMatchObject({ quantity: 5, unitPrice: 100 * R, total: 500 * R })
    const g = await say('Durai spent 200 on a gift for himself'); expect(g.text).toMatch(/only for Durai/); expect(net('Durai')).toMatchObject({ paid: 700 * R, share: 325 * R, net: 375 * R })
    expect((await say('How much did Durai spend?')).text).toMatch(/paid ₹700.*share of the spending is ₹325/); expect((await say('How much does everyone owe Durai?')).text).toMatch(/owed ₹375[\s\S]*A: ₹125[\s\S]*C: ₹125[\s\S]*D: ₹125/)
    expect((await say('Who spent the most?')).text).toMatch(/^Durai paid the most/); expect((await say('How much did we spend on food?')).text).toMatch(/₹500 on Food/); expect((await say('Which category is consuming most of our budget?')).text).toMatch(/Food takes the most.*71%/); expect((await say("Show today's expenses.")).text).toMatch(/₹700 spent[\s\S]*Food ₹500/)
    expect((await say('How much money is remaining?')).text).toMatch(/no amount set/)
    expect((await say('A returned 100 to Durai.')).text).toMatch(/Recorded ₹100 from A to Durai\. A still owes ₹25/); expect((await say('Show pending repayments.')).text).toMatch(/₹275 is still to be repaid[\s\S]*A owes Durai ₹25 \(₹100 already repaid\)/); expect((await say('Durai received 200 from C.')).text).toMatch(/C is now owed ₹75/); expect((await say('Who has not settled yet?')).ok).toBe(true)
    expect(S().expenses).toHaveLength(2); expect(S().payments).toHaveLength(0)
  })
  it('asks one question when both payer and people are missing, and takes both in one answer', async () => {
    await start(); const q = await say('Add 200 for gifts.'); expect(q.text).toMatch(/Who paid for Gifts, and who shared it/); const r = await say('A, everyone'); expect(r.text).toMatch(/Added Gifts \(Gifts\), ₹200, paid by A, shared equally by everyone, ₹50 each/)
    const p = await say('Add 300 for petrol, shared only by Durai and A.'); expect(p.text).toMatch(/Who paid for Petrol/); expect((await say('Durai')).text).toMatch(/\(Transport\).*paid by Durai, shared equally by Durai, A, ₹150 each/); expect((await say('A paid 1200 for hotel, split equally between everyone.')).text).toMatch(/Added Hotel \(Stay\), ₹1,200, paid by A.*₹300 each/); expect(S().expenses).toHaveLength(3)
  })
  it('follow-ups, repeats and corrections: nothing twice, nothing changed without a yes', async () => {
    await start(); await say('A paid 500 for food, split between everyone'); const again = await say('A paid 500 for food, split between everyone'); expect(again.text).toMatch(/didn’t add it twice/); expect(S().expenses).toHaveLength(1)
    await say('add it again'); expect(S().expenses).toHaveLength(2); expect((await say('Add another 200')).text).toMatch(/another ₹200 for Food, paid by A/); expect(S().expenses).toHaveLength(3)
    expect((await say('Remove the duplicate transaction.')).text).toMatch(/Remove Food, ₹500.*\?/); expect(S().expenses).toHaveLength(3); await say('yes'); expect(S().expenses.map((e) => e.amount).sort()).toEqual([20000, 50000])
    expect((await say('Change the food expense to 600.')).text).toMatch(/Which one/); const ask = await say('Change the 500 food expense to 600'); expect(ask.text).toMatch(/from ₹500 to ₹600/); expect(S().expenses.some((e) => e.amount === 60000)).toBe(false); await say('yes'); expect(S().expenses.some((e) => e.amount === 60000)).toBe(true); expect(S().events.at(-1)).toMatchObject({ action: 'edited', by: 'bobo' })
    await say('That 200 food expense was actually 250.'); await say('no'); expect(S().expenses.some((e) => e.amount === 25000)).toBe(false); await say('That 200 food expense was actually 250.'); await say('yes'); expect(S().expenses.some((e) => e.amount === 25000)).toBe(true)
    const b2 = await S().createBudget({ title: 'Room', members: ['Durai', 'A', 'C', 'D'] }); expect((await say('Move this expense to Room')).text).toMatch(/Move Food, ₹250.*“Room”/); await say('yes'); expect(S().summary(b2.id)!.spent).toBe(25000)
  })
  it('the person’s own money: no group needed, and a group is never mixed in', async () => {
    expect((await say('I spent 200 on lunch')).text).toMatch(/Added Lunch \(Food\), ₹200\. It is in My money/); await say('I got my salary 50000'); await say('I lent Ravi 500'); expect((await say('what is my balance')).text).toMatch(/₹49,300 available/); expect((await say('How much did I spend this month?')).text).toMatch(/₹200 this month/)
    expect((await say('Ravi paid me back 200')).text).toMatch(/₹300 is still to come/); expect((await say('who owes me')).text).toMatch(/Ravi: ₹300/); expect((await say('Ravi paid me back 900')).ok).not.toBe(true); expect((await say('set my food limit to 5000')).text).toMatch(/Food limit is ₹5,000 a month/)
    await say('Create a group for me, Durai and A'); await say('Durai spent 900 on dinner, split between everyone'); expect((await say('How much did I spend this month?')).text).toMatch(/₹500 this month: ₹200 of your own and ₹300 as your share/); expect(S().summary('my-money')!.spent).toBe(200 * R)
  })
  it('the train, typed the casual way, recorded once and shared exactly', async () => {
    await start(); const r = await say('user A provide a 7000 for train us'); expect(r.text).toMatch(/Added Train \(Transport\), ₹7,000, paid by A, shared equally by everyone, ₹1,750 each/); expect(S().expenses).toHaveLength(1); expect(net('A')).toMatchObject({ paid: 7000 * R, share: 1750 * R, net: 5250 * R })
    expect((await say('user A provide a 7000 for train us')).text).toMatch(/didn’t add it twice/); expect((await say('how much A spend')).text).toMatch(/₹7,000/); expect((await say('who all need to give A')).text).toMatch(/owed ₹5,250[\s\S]*C: ₹1,750/)
    const q = await say('Durai give 600 for tea'); expect(q.text).toMatch(/Who shared Tea/); expect((await say('us')).text).toMatch(/₹150 each/); expect((await say('C gave A 1750')).text).toMatch(/Recorded ₹1,750 from C to A/); expect(S().expenses).toHaveLength(2)
  })
  it('does not record a stranger or an amount nobody gave', async () => { await start(); expect((await say('Kumar spent 400 on lunch')).text).toMatch(/don’t know Kumar/); expect((await say('A paid back Durai')).ok).not.toBe(true); expect(S().expenses).toHaveLength(0); expect(S().settlements).toHaveLength(0) })
})
