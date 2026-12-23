import { useState } from 'react'
import { ArrowLeft, Pencil, Plus, Receipt, Trash2 } from 'lucide-react'
import { Badge, Button, Empty, Modal, Progress, cx } from '@/components/ui'
import { Field, inputCls } from '@/pa/forms'
import { fmt, parseAmount, toMajor } from '../logic'
import { useBudgets } from '../store'
import type { Budget, BudgetCategory, BudgetExpense } from '../types'
import { CountUp } from './CountUp'

const pct = (a: number, b: number) => (b > 0 ? Math.max(0, Math.min(100, (a / b) * 100)) : 0)

/** Rename a category and set what is planned for it. Empty or zero means not planned. */
export function CategoryForm({ budget, initial, onDone }: { budget: Budget; initial?: BudgetCategory; onDone: () => void }) {
  const st = useBudgets(); const [name, setName] = useState(initial?.name ?? ''); const [plan, setPlan] = useState(initial?.allocated ? String(toMajor(initial.allocated, budget.currency)) : ''); const [err, setErr] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); const a = plan.trim() ? parseAmount(plan, budget.currency) : 0; if (a === null) return setErr('The planned amount must be a number above zero, or empty.')
    try { initial ? await st.updateCategory(initial.id, { name, allocated: a }) : await st.addCategory(budget.id, name, a); onDone() } catch (x) { setErr(x instanceof Error ? x.message : 'That did not work.') }
  }
  return (
    <form onSubmit={submit} className="space-y-3.5">
      <Field label="Category name"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Food, Stay, Gifts…" className={inputCls} aria-label="Category name" /></Field>
      <Field label="Planned amount (optional)"><input inputMode="decimal" value={plan} onChange={(e) => setPlan(e.target.value)} placeholder="How much do you plan to spend here?" className={inputCls} aria-label="Planned amount" /></Field>
      {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
      <div className="flex justify-end gap-2"><Button type="button" onClick={onDone}>Cancel</Button><Button type="submit" variant="primary">{initial ? 'Save' : 'Add category'}</Button></div>
    </form>
  )
}

/** One category on its own: planned versus spent, who paid, who owes, and every transaction in it. */
export function CategoryView({ budget: b, categoryId, onBack, onAdd, onOpen }: { budget: Budget; categoryId: string; onBack: () => void; onAdd: (category: string) => void; onOpen: (e: BudgetExpense) => void }) {
  const st = useBudgets(); const s = st.summary(b.id)!, cs = s.categories.find((x) => x.category.id === categoryId); const [edit, setEdit] = useState(false); const [del, setDel] = useState(false); const [to, setTo] = useState(''); const [err, setErr] = useState('')
  if (!cs) return <Empty title="That category is gone"><Button onClick={onBack}>Back</Button></Empty>
  const c = (n: number) => fmt(n, b.currency), name = (id: string | null) => (id ? st.members.find((m) => m.id === id)?.name ?? '?' : 'Shared fund'), others = s.categories.filter((x) => x.category.id !== categoryId)
  const sorted = [...cs.expenses].sort((x, y) => y.date.localeCompare(x.date) || y.createdAt - x.createdAt)
  return (
    <div className="space-y-4" data-testid="category-view">
      <div className="flex items-center gap-2">
        <button className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-surface-2" aria-label="Back to categories" onClick={onBack}><ArrowLeft size={17} /></button>
        <h3 className="min-w-0 flex-1 truncate text-lg font-semibold">{cs.category.name}</h3>
        <Button size="sm" variant="ghost" aria-label="Edit category" icon={<Pencil size={14} />} onClick={() => setEdit(true)} /><Button size="sm" variant="ghost" aria-label="Delete category" icon={<Trash2 size={14} />} onClick={() => { setTo(others[0]?.category.id ?? ''); setDel(true) }} />
        <Button size="sm" variant="primary" icon={<Plus size={14} />} onClick={() => onAdd(cs.category.name)}>Add expense</Button>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {[['Planned', cs.allocated ? <CountUp value={cs.allocated} currency={b.currency} /> : 'Not planned'], ['Spent', <CountUp value={cs.spent} currency={b.currency} />], ['Left', cs.remaining === null ? '—' : <CountUp value={cs.remaining} currency={b.currency} className={cs.overBudget ? 'text-bad' : undefined} />], ['Transactions', String(cs.count)]].map(([l, v]) => (
          <div key={String(l)} className="rounded-2xl border border-line bg-surface p-3.5"><div className="text-[11px] uppercase tracking-wide text-muted">{l}</div><div className="mt-1 text-[19px] font-semibold tabular-nums">{v}</div></div>))}
      </div>
      {cs.allocated > 0 && <div><div className="mb-1 flex justify-between text-xs text-muted"><span>{cs.overBudget ? `${c(-cs.remaining!)} over the plan` : 'Of the plan'}</span><span>{Math.round(pct(cs.spent, cs.allocated))}%</span></div><Progress value={pct(cs.spent, cs.allocated)} /></div>}
      {cs.count === 0 ? <Empty icon={<Receipt size={24} />} title="No expenses here yet">Add one and it is counted in this category.</Empty> : <>
        <section aria-label="Breakdown"><h4 className="mb-1.5 text-sm font-medium">Breakdown</h4><div className="space-y-1.5">{sorted.map((e) => <div key={e.id} className="flex items-center gap-2 text-xs"><span className="w-28 shrink-0 truncate text-muted">{e.name}</span><Progress value={pct(e.amount, cs.spent)} className="flex-1" /><span className="w-24 text-right tabular-nums">{c(e.amount)}</span></div>)}</div></section>
        <section aria-label="Who paid"><h4 className="mb-1.5 text-sm font-medium">Who paid</h4><ul className="flex flex-wrap gap-2">{cs.payers.map((p) => <li key={p.memberId ?? 'fund'}><Badge tone={p.memberId ? 'gold' : 'muted'}>{name(p.memberId)} {c(p.amount)}</Badge></li>)}</ul></section>
        {cs.people.length > 0 && <section aria-label="People in this category"><h4 className="mb-1.5 text-sm font-medium">People</h4><ul className="space-y-1.5">{cs.people.map((p) => (
          <li key={p.member.id} className="flex flex-wrap items-center gap-x-3 rounded-xl border border-line px-3 py-2 text-sm"><span className="min-w-0 flex-1 truncate">{p.member.name}</span><span className="text-xs text-muted">paid {c(p.paid)} · share {c(p.share)}</span>
            <span className={cx('w-28 text-right text-xs font-medium tabular-nums', p.net > 0 ? 'text-good' : p.net < 0 ? 'text-bad' : 'text-muted')}>{p.net > 0 ? `gets back ${c(p.net)}` : p.net < 0 ? `owes ${c(-p.net)}` : 'even'}</span></li>))}</ul><p className="mt-1 text-xs text-muted">For this category alone, before settlements.</p></section>}
        <section aria-label="Category transactions"><h4 className="mb-1.5 text-sm font-medium">Transactions</h4><ul className="space-y-1.5">{sorted.map((e) => (
          <li key={e.id}><button onClick={() => onOpen(e)} className="flex w-full items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-left text-sm hover:bg-surface-2"><span className="w-14 shrink-0 text-xs text-muted">{e.date.slice(5)}</span><span className="min-w-0 flex-1 truncate">{e.name}<span className="text-muted"> · {e.payers.map((p) => name(p.memberId)).join(', ')}</span></span><span className="tabular-nums">{c(e.amount)}</span></button></li>))}</ul></section></>}
      <Modal open={edit} onClose={() => setEdit(false)} title="Edit category"><CategoryForm budget={b} initial={cs.category} onDone={() => setEdit(false)} /></Modal>
      <Modal open={del} onClose={() => setDel(false)} title={`Delete “${cs.category.name}”?`}>
        <div className="space-y-3 text-sm">
          {cs.count > 0 ? <><p className="text-muted">{cs.count} expense{cs.count === 1 ? '' : 's'} ({c(cs.spent)}) will move to another category. Nothing is lost and the totals stay the same.</p>
            {others.length ? <select value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} aria-label="Move expenses to">{others.map((x) => <option key={x.category.id} value={x.category.id}>{x.category.name}</option>)}</select> : <p className="text-bad">Add another category first, so there is somewhere to move them.</p>}</> : <p className="text-muted">This category has no expenses.</p>}
          {err && <p role="alert" className="text-bad">{err}</p>}
          <div className="flex justify-end gap-2"><Button onClick={() => setDel(false)}>Cancel</Button><Button variant="danger" disabled={cs.count > 0 && !to} onClick={() => void st.deleteCategory(categoryId, cs.count ? to : undefined).then(() => { setDel(false); onBack() }, (x: unknown) => setErr(x instanceof Error ? x.message : 'That did not work.'))}>Delete category</Button></div></div>
      </Modal>
    </div>
  )
}
