import { useRef, useState, type FormEvent } from 'react'
import { Button, cx } from '@/components/ui'
import { Field, inputCls } from '@/pa/forms'
import { newId } from '@/lib/game'
import { usePA } from '@/pa/store'
import { readAmount } from '../calc'
import { goalSaved, loans } from '../insight'
import { dayOf, fmt, toMajor } from '../logic'
import { useBudgets } from '../store'
import { PERSONAL_ID, type Budget, type EntryKind, type MoneyPlan } from '../types'
import { CalcField } from './CalcField'
import { ExpenseForm } from './ExpenseForm'
import { Avatar, Pill, errorOf } from './bits'
import { Suggest } from './forms'

const INTRO: Record<EntryKind, string> = {
  income: 'Money you received to keep: salary, sales, interest.', opening: 'What you already had when you began. It counts in your balance, not as income.', transfer: 'Between your own accounts. It is neither income nor spending.',
  lent: 'Money someone should give back to you. It is not spending.', borrowed: 'Money you should give back. It is not income.', 'got-back': 'Part or all of a loan coming back to you.', 'paid-back': 'Part or all of what you borrowed.', saved: 'Put aside for a goal. It leaves your available balance but is still yours.', unsaved: 'Taken back out of a goal.',
}
export const ENTRY_TITLE: Record<EntryKind, string> = { income: 'Add income', opening: 'Starting balance', transfer: 'Move between your accounts', lent: 'Money you lent', borrowed: 'Money you borrowed', 'got-back': 'Repayment received', 'paid-back': 'Repayment made', saved: 'Add to savings', unsaved: 'Take from savings' }

export function EntryForm({ kind, loanId, goalId, onDone, onSaved }: { kind: EntryKind; loanId?: string; goalId?: string; onDone: () => void; onSaved: (t: string) => void }) {
  const st = useBudgets(), cur = st.budgets.find((b) => b.id === PERSONAL_ID)?.currency ?? 'INR', key = useRef(newId()), loan = loans(st).find((l) => l.entry.id === loanId), goal = st.plans.find((p) => p.id === goalId)
  const [amount, setAmount] = useState(loan ? String(toMajor(loan.left, cur)) : ''), [name, setName] = useState(''), [person, setPerson] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [due, setDue] = useState(''), [date, setDate] = useState(dayOf()), [note, setNote] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const accounts = [...new Set(['Bank', 'Cash', 'UPI wallet', 'Savings account', ...st.entries.flatMap((e) => [e.from, e.to]).filter((x): x is string => !!x)])]
  const submit = async (e: FormEvent) => { e.preventDefault(); setErr(''); const a = readAmount(amount, cur); if ('error' in a) return setErr(a.error); setBusy(true)
    try { const r = await st.addEntry({ id: key.current, kind, amount: a.minor, name, person, from, to, due, date, note, loanId, goalId }); onDone(); onSaved(`Recorded ${fmt(r.amount, cur)}: ${r.name}.`) } catch (x) { setErr(errorOf(x)); setBusy(false) } }
  return <form onSubmit={submit} className="space-y-3.5">
    <p className="text-[13px] text-muted">{INTRO[kind]}{loan ? ` ${fmt(loan.left, cur)} is left with ${loan.entry.person}.` : goal ? ` ${goal.name}: ${fmt(goalSaved(st, goal.id), cur)} of ${fmt(goal.amount, cur)}.` : ''}</p>
    <Field label="Amount"><CalcField autoFocus value={amount} onChange={setAmount} currency={cur} label="Amount" placeholder="500, or 5 × 100" /></Field>
    {kind === 'income' && <Field label="What was it?"><input value={name} onChange={(e) => setName(e.target.value)} list="income-names" placeholder="Salary, freelance, interest" className={inputCls} aria-label="Income name" /></Field>}
    {(kind === 'lent' || kind === 'borrowed') && <><Field label={kind === 'lent' ? 'Lent to' : 'Borrowed from'}><input value={person} onChange={(e) => setPerson(e.target.value)} list="loan-people" className={inputCls} aria-label="Person" /></Field><Field label="To be repaid by (optional)"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputCls} aria-label="Due date" /></Field></>}
    {kind === 'transfer' && <div className="grid grid-cols-2 gap-3"><Field label="From"><input value={from} onChange={(e) => setFrom(e.target.value)} list="accounts" className={inputCls} aria-label="From account" /></Field><Field label="To"><input value={to} onChange={(e) => setTo(e.target.value)} list="accounts" className={inputCls} aria-label="To account" /></Field></div>}
    <div className="grid grid-cols-2 gap-3"><Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} aria-label="Date" /></Field><Field label="Note (optional)"><input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} aria-label="Note" /></Field></div>
    <Suggest id="income-names" values={['Salary', 'Freelance', 'Interest', 'Refund', ...st.entries.filter((e) => e.kind === 'income').map((e) => e.name)]} /><Suggest id="accounts" values={accounts} /><Suggest id="loan-people" values={[...st.members.map((m) => m.name), ...st.entries.map((e) => e.person ?? '').filter(Boolean)]} />
    {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
    <div className="flex justify-end gap-2"><Button type="button" onClick={onDone}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>Save</Button></div>
  </form>
}

export function PlanForm({ kind, initial, onDone, onSaved }: { kind: MoneyPlan['kind']; initial?: MoneyPlan; onDone: () => void; onSaved: (t: string) => void }) {
  const st = useBudgets(), cur = st.budgets.find((b) => b.id === PERSONAL_ID)?.currency ?? 'INR', goal = kind === 'goal'
  const [name, setName] = useState(initial?.name ?? ''), [amount, setAmount] = useState(initial ? String(toMajor(initial.amount, cur)) : ''), [flow, setFlow] = useState(initial?.flow ?? 'expense'), [every, setEvery] = useState(initial?.every ?? 'month'), [next, setNext] = useState(initial?.next ?? dayOf()), [category, setCategory] = useState(initial?.category ?? 'Bills'), [sub, setSub] = useState(!!initial?.subscription), [by, setBy] = useState(initial?.by ?? ''), [remind, setRemind] = useState(false), [err, setErr] = useState('')
  const submit = async (e: FormEvent) => { e.preventDefault(); setErr(''); const a = readAmount(amount, cur); if ('error' in a) return setErr(a.error)
    try {
      const p = await st.savePlan({ id: initial?.id, kind, name, amount: a.minor, ...(goal ? { by } : { flow, every, next, category, subscription: sub }) })
      let told = ''; if (remind && p.next) { const at = new Date(`${p.next}T09:00:00`).getTime(); if (at > Date.now()) { await usePA.getState().addReminder({ title: `${p.flow === 'income' ? 'Expect' : 'Pay'} ${p.name}, ${fmt(p.amount, cur)}`, at }); told = ' A reminder is set for that morning.' } else told = ' No reminder was set, because 9 am on that day has passed.' }
      onDone(); onSaved(`Saved ${p.name}.${told}`)
    } catch (x) { setErr(errorOf(x)) } }
  return <form onSubmit={submit} className="space-y-3.5">
    <p className="text-[13px] text-muted">{goal ? 'Add to it whenever you like. What you put aside is still yours, so it is not counted as spending.' : 'When it is due you are asked. Nothing is recorded until you say it was paid.'}</p>
    <Field label={goal ? 'What are you saving for?' : 'Name'}><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={goal ? 'A bike, a trip home' : 'Rent, phone plan, salary'} className={inputCls} aria-label="Plan name" /></Field>
    <Field label={goal ? 'How much do you need?' : 'Amount each time'}><CalcField value={amount} onChange={setAmount} currency={cur} label="Plan amount" /></Field>
    {goal ? <Field label="By when? (optional)"><input type="date" value={by} onChange={(e) => setBy(e.target.value)} className={inputCls} aria-label="Goal date" /></Field> : <>
      <div className="flex gap-1.5" role="radiogroup" aria-label="Direction">{(['expense', 'income'] as const).map((f) => <Pill key={f} role="radio" aria-checked={flow === f} on={flow === f} onClick={() => setFlow(f)}>{f === 'expense' ? 'I pay it' : 'I receive it'}</Pill>)}</div>
      <div className="grid grid-cols-2 gap-3"><Field label="Repeats"><select value={every} onChange={(e) => setEvery(e.target.value as 'month')} className={inputCls} aria-label="Repeats"><option value="week">Every week</option><option value="month">Every month</option><option value="year">Every year</option></select></Field><Field label="Next on"><input type="date" value={next} onChange={(e) => setNext(e.target.value)} className={inputCls} aria-label="Next date" /></Field></div>
      {flow === 'expense' && <Field label="Category"><input value={category} onChange={(e) => setCategory(e.target.value)} list="plan-cats" className={inputCls} aria-label="Plan category" /></Field>}<Suggest id="plan-cats" values={st.categories.filter((c) => c.budgetId === PERSONAL_ID).map((c) => c.name)} />
      {flow === 'expense' && <label className="flex min-h-10 items-center gap-2 text-[13.5px]"><input type="checkbox" checked={sub} onChange={(e) => setSub(e.target.checked)} /> It is a subscription</label>}
      <label className="flex min-h-10 items-center gap-2 text-[13.5px]"><input type="checkbox" checked={remind} onChange={(e) => setRemind(e.target.checked)} /> Remind me at 9 am on that day</label></>}
    {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
    <div className="flex justify-end gap-2"><Button type="button" onClick={onDone}>Cancel</Button><Button type="submit" variant="primary">Save</Button></div>
  </form>
}

/** Choose where it belongs, then the ordinary expense form for that place. */
export function AddExpense({ budgetId, category, onDone, onSaved }: { budgetId?: string; category?: string; onDone: () => void; onSaved: (t: string) => void }) {
  const st = useBudgets(), open = st.budgets.filter((b) => !b.archivedAt).sort((a, b) => Number(b.kind === 'personal') - Number(a.kind === 'personal') || b.updatedAt - a.updatedAt), [at, setAt] = useState(budgetId ?? PERSONAL_ID), b: Budget | undefined = st.budgets.find((x) => x.id === at)
  if (!b) return null
  return <div className="space-y-4">
    {!budgetId && open.length > 1 && <div className="b-scroll -mx-1 flex gap-1.5 overflow-x-auto px-1 py-0.5" role="radiogroup" aria-label="Where it belongs">{open.map((x) => <Pill key={x.id} role="radio" aria-checked={x.id === at} on={x.id === at} onClick={() => setAt(x.id)}>{x.title}</Pill>)}</div>}
    <ExpenseForm key={at} budget={b} category={category} onDone={onDone} onSaved={(e) => onSaved(`Added ${e.name}, ${fmt(e.amount, b.currency)}, to “${b.title}”.`)} />
  </div>
}

export function LimitForm({ onDone, onSaved }: { onDone: () => void; onSaved: (t: string) => void }) {
  const st = useBudgets(), b = st.budgets.find((x) => x.id === PERSONAL_ID)!, cats = st.categories.filter((c) => c.budgetId === b.id).sort((x, y) => x.order - y.order), text = (n: number) => (n ? String(toMajor(n, b.currency)) : ''), [total, setTotal] = useState(text(b.total)), [each, setEach] = useState<Record<string, string>>(Object.fromEntries(cats.map((c) => [c.id, text(c.allocated)]))), [extra, setExtra] = useState(''), [err, setErr] = useState('')
  const submit = async (e: FormEvent) => { e.preventDefault(); setErr('')
    const read = (s: string) => { if (!s.trim()) return 0; const v = readAmount(s, b.currency); if ('error' in v) throw new Error(v.error); return v.minor }
    try {
      const t = read(total), next = cats.map((c) => ({ c, v: read(each[c.id] ?? '') })), sum = next.reduce((n, x) => n + x.v, 0); if (t && sum > t) throw new Error(`The categories add up to ${fmt(sum, b.currency)}, more than the ${fmt(t, b.currency)} for the month.`)
      if (b.total) await st.updateBudget(b.id, { total: null })   // lift it first, so lowering one limit never trips over another
      for (const x of next) if (x.v !== x.c.allocated) await st.updateCategory(x.c.id, { allocated: x.v }); if (extra.trim()) await st.addCategory(b.id, extra); if (t) await st.updateBudget(b.id, { total: t }); onDone(); onSaved('Limits saved.')
    } catch (x) { setErr(errorOf(x)) } }
  return <form onSubmit={submit} className="space-y-3.5"><p className="text-[13px] text-muted">For one calendar month, on your own spending. Leave a box empty for no limit.</p>
    <Field label="Everything together"><input autoFocus inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} className={inputCls} aria-label="Monthly limit" /></Field>
    <ul className="space-y-2">{cats.map((c) => <li key={c.id} className="flex items-center gap-3 text-[14px]"><span className="min-w-0 flex-1 truncate">{c.name}</span><input inputMode="decimal" value={each[c.id] ?? ''} onChange={(e) => setEach({ ...each, [c.id]: e.target.value })} placeholder="no limit" aria-label={`Limit for ${c.name}`} className={cx(inputCls, 'w-32')} /></li>)}</ul>
    <Field label="Add your own category (optional)"><input value={extra} onChange={(e) => setExtra(e.target.value)} className={inputCls} aria-label="New category" /></Field>
    {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}<div className="flex justify-end gap-2"><Button type="button" onClick={onDone}>Cancel</Button><Button type="submit" variant="primary">Save limits</Button></div></form>
}
export const Who = ({ name }: { name: string }) => <Avatar name={name} id={name.toLowerCase()} />
