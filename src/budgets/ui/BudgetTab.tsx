import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Archive, ArchiveRestore, ArrowLeft, Ban, ChevronDown, ChevronUp, Pencil, Plus, Receipt, Trash2, Users, Wallet } from 'lucide-react'
import { Badge, Button, Card, Empty, Modal, Progress, cx } from '@/components/ui'
import { ConfirmModal } from '@/games/shared/ui'
import { usePagePublish } from '@/agent/page/context'
import { fmt } from '../logic'
import { useBudgets } from '../store'
import type { Budget, BudgetExpense, BudgetPayment } from '../types'
import { setBudgetFocus, clearBudgetFocus } from '../focus'
import { BudgetForm, ParticipantsModal, PaymentForm } from './forms'
import { CategoryForm, CategoryView } from './CategoryView'
import { CountUp } from './CountUp'
import { ExpenseForm } from './ExpenseForm'
import { SettlePanel } from './SettlePanel'

const pct = (a: number, b: number) => (b > 0 ? Math.max(0, Math.min(100, (a / b) * 100)) : 0)
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const TONE = { paid: 'good', partial: 'warn', pending: 'muted' } as const

function Figure({ label, value, currency, sub, tone }: { label: string; value: number; currency: string; sub?: string; tone?: 'bad' | 'good' }) {
  return <div className="rounded-2xl border border-line bg-surface/80 p-3.5 backdrop-blur"><div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
    <div className={cx('mt-1 text-[19px] font-semibold tabular-nums', tone === 'bad' && 'text-bad', tone === 'good' && 'text-good')}><CountUp value={value} currency={currency} /></div>{sub && <div className="mt-0.5 text-[11.5px] text-muted">{sub}</div>}</div>
}

export function BudgetTab() {
  const st = useBudgets(); const [sp, setSp] = useSearchParams(); const id = sp.get('b'); const [archived, setArchived] = useState(false); const [form, setForm] = useState<'new' | null>(null)
  useEffect(() => { if (!st.loaded) void st.load() }, [st.loaded])   // eslint-disable-line react-hooks/exhaustive-deps
  const sel = st.budgets.find((b) => b.id === id) ?? null
  usePagePublish('budget', sel ? { entity: { type: 'budget', id: sel.id, name: sel.title }, workflow: 'budget-detail' } : null)
  const open = (b: string | null) => { const n = new URLSearchParams(sp); b ? n.set('b', b) : n.delete('b'); setSp(n) }
  const list = useMemo(() => st.budgets.filter((b) => !!b.archivedAt === archived).sort((a, b) => b.updatedAt - a.updatedAt), [st.budgets, archived])
  const archivedCount = st.budgets.filter((b) => b.archivedAt).length
  return (
    <div>
      {sel ? <Detail budget={sel} onBack={() => open(null)} /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full bg-surface-2 p-1" role="radiogroup" aria-label="Budgets shown">{[false, true].map((a) => <button key={String(a)} role="radio" aria-checked={archived === a} onClick={() => setArchived(a)} className={cx('rounded-full px-3.5 py-1.5 text-[13px] font-medium', archived === a ? 'bg-bg shadow-sm ring-1 ring-[var(--line)]' : 'text-muted')}>{a ? `Archived${archivedCount ? ` (${archivedCount})` : ''}` : 'Active'}</button>)}</div>
            <span className="flex-1" /><Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm('new')}>New budget</Button>
          </div>
          {list.length === 0 ? <Empty icon={<Wallet size={26} />} title={archived ? 'Nothing archived' : 'No budgets yet'}>{archived ? 'Budgets you archive stay here with their full history.' : 'Create a budget for anything: a purchase, a month, an event, a group fund. Add people only if others contribute.'}</Empty> : (
            <ul className="grid gap-3 sm:grid-cols-2" aria-label="Budgets">{list.map((b) => { const s = st.summary(b.id)!; return (
              <li key={b.id}><button onClick={() => open(b.id)} className="w-full rounded-2xl border border-line bg-surface p-4 text-left transition hover:bg-surface-2">
                <div className="flex items-start justify-between gap-2"><span className="min-w-0 truncate font-medium">{b.title}</span><Badge tone="gold">{b.purpose}</Badge></div>
                <div className="mt-2 flex items-baseline justify-between text-sm"><span className="tabular-nums">{fmt(s.spent, b.currency)} <span className="text-muted">of {fmt(b.total, b.currency)} spent</span></span></div>
                <Progress value={pct(s.spent, b.total)} className="mt-1.5" />
                {s.rows.length > 0 && <div className="mt-2 text-xs text-muted">{fmt(s.collected, b.currency)} collected · {fmt(s.pending, b.currency)} outstanding · {s.rows.length} people</div>}
              </button></li>) })}</ul>)}
        </div>)}
      <Modal open={form === 'new'} onClose={() => setForm(null)} title="New budget"><BudgetForm onDone={(b) => { setForm(null); if (b) open(b.id) }} /></Modal>
    </div>
  )
}

type Sheet = null | 'edit' | 'people' | 'archive' | 'delete' | 'category' | { pay?: string } | { expense?: BudgetExpense; category?: string }
type View = 'overview' | 'categories' | 'expenses' | 'people' | 'settle' | 'history'
const VIEWS: [View, string][] = [['overview', 'Overview'], ['categories', 'Categories'], ['expenses', 'Expenses'], ['people', 'People'], ['settle', 'Settle'], ['history', 'History']]
function Detail({ budget: b, onBack }: { budget: Budget; onBack: () => void }) {
  const st = useBudgets(); const [sp, setSp] = useSearchParams(); const s = st.summary(b.id)!; const [sheet, setSheet] = useState<Sheet>(null); const [voiding, setVoiding] = useState<BudgetPayment | null>(null); const [deleting, setDeleting] = useState<BudgetExpense | null>(null)
  const view = (VIEWS.find(([v]) => v === sp.get('v'))?.[0] ?? 'overview') as View, catId = sp.get('c')
  const go = (v: View, c?: string) => { const n = new URLSearchParams(sp); v === 'overview' ? n.delete('v') : n.set('v', v); c ? n.set('c', c) : n.delete('c'); setSp(n, { replace: true }) }
  useEffect(() => { setBudgetFocus({ budgetId: b.id, categoryId: catId ?? undefined }); return () => clearBudgetFocus() }, [b.id, catId])
  const payments = st.payments.filter((p) => p.budgetId === b.id), expenses = st.expenses.filter((e) => e.budgetId === b.id).sort((x, y) => y.date.localeCompare(x.date) || y.createdAt - x.createdAt)
  const settlements = st.settlements.filter((x) => x.budgetId === b.id)
  const history = useMemo(() => [...payments.map((p) => ({ k: 'p' as const, at: p.at, p })), ...expenses.map((e) => ({ k: 'e' as const, at: new Date(`${e.date}T12:00:00`).getTime(), e })), ...settlements.map((x) => ({ k: 's' as const, at: x.at, x }))].sort((a, c) => c.at - a.at), [payments, expenses, settlements])
  const has = s.rows.length > 0, c = (n: number) => fmt(n, b.currency), who = (id: string | null) => (id ? st.members.find((m) => m.id === id)?.name ?? '?' : 'Shared fund'), catName = (id: string) => st.categories.find((x) => x.id === id)?.name ?? 'Other'
  const [err, setErr] = useState(''); const guard = async (f: () => Promise<unknown>) => { setErr(''); try { await f() } catch (x) { setErr(x instanceof Error ? x.message : 'That did not work.') } }
  const cats = s.categories
  return (
    <div className="space-y-4" data-testid="budget-detail">
      <div className="flex items-center gap-2">
        <button className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-surface-2" aria-label="Back to budgets" onClick={onBack}><ArrowLeft size={17} /></button>
        <div className="min-w-0 flex-1"><h2 className="truncate text-xl font-semibold">{b.title}</h2><div className="flex flex-wrap items-center gap-x-2 text-xs text-muted"><Badge tone="gold">{b.purpose}</Badge>{b.date && <span>{b.date}{b.endDate ? ` → ${b.endDate}` : ''}</span>}{b.archivedAt && <Badge>Archived</Badge>}</div></div>
        <Button size="sm" variant="ghost" aria-label="Edit budget" icon={<Pencil size={14} />} onClick={() => setSheet('edit')}><span className="hidden sm:inline">Edit</span></Button>
        <Button size="sm" variant="ghost" aria-label={b.archivedAt ? 'Restore budget' : 'Archive budget'} icon={b.archivedAt ? <ArchiveRestore size={14} /> : <Archive size={14} />} onClick={() => (b.archivedAt ? void guard(() => st.archive(b.id, false)) : setSheet('archive'))}><span className="hidden sm:inline">{b.archivedAt ? 'Restore' : 'Archive'}</span></Button>
        <Button size="sm" variant="ghost" aria-label="Delete budget" icon={<Trash2 size={14} />} onClick={() => setSheet('delete')} />
      </div>
      {b.description && <p className="text-sm text-muted">{b.description}</p>}
      <div className="-mx-1 overflow-x-auto px-1"><div className="inline-flex rounded-full bg-surface-2 p-1" role="radiogroup" aria-label="Section">{VIEWS.map(([v, label]) => <button key={v} role="radio" aria-checked={view === v} onClick={() => go(v)} className={cx('whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition', view === v ? 'bg-bg shadow-sm ring-1 ring-[var(--line)]' : 'text-muted hover:text-ink')}>{label}</button>)}</div></div>
      {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}

      {view === 'overview' && <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          <Figure label="Budget" value={b.total} currency={b.currency} sub={s.perPerson !== null && has ? `${c(s.perPerson)} each` : undefined} />
          <Figure label="Spent" value={s.spent} currency={b.currency} sub={`${expenses.length} expense${expenses.length === 1 ? '' : 's'}`} />
          <Figure label="Budget left" value={s.remainingBudget} currency={b.currency} sub={s.overBudget ? 'Over budget' : 'not yet spent'} tone={s.overBudget ? 'bad' : undefined} />
          {has && <Figure label="Collected" value={s.collected} currency={b.currency} sub={`of ${c(s.expected)} expected`} tone="good" />}
          {has && <Figure label="Outstanding" value={s.pending} currency={b.currency} sub={`${s.pendingCount + s.partialCount} still to contribute`} tone={s.pending ? 'bad' : 'good'} />}
          {has && <Figure label="Cash in hand" value={s.cashOnHand} currency={b.currency} sub="collected − paid by the fund" tone={s.cashOnHand < 0 ? 'bad' : undefined} />}
          {s.reimbursed > 0 && <Figure label="Reimbursed" value={s.reimbursed} currency={b.currency} sub="between participants" />}
        </div>
        <Card className="space-y-3 p-4">
          {has && <div><div className="mb-1 flex justify-between text-xs text-muted"><span>Contributions collected</span><span>{Math.round(pct(s.collected, s.expected))}%</span></div><Progress value={pct(s.collected, s.expected)} tone="good" /></div>}
          <div><div className="mb-1 flex justify-between text-xs text-muted"><span>Spent of budget</span><span>{Math.round(pct(s.spent, b.total))}%</span></div><Progress value={pct(s.spent, b.total)} /></div>
          {s.spent > 0 && <p className="text-xs text-muted">{c(s.fundSpent)} paid from the shared fund · {c(s.memberSpent)} paid by people out of pocket. Spending is counted once, whoever paid.</p>}
          {s.categoryUnplanned < 0 || s.categoryPlanned > 0 ? <p className="text-xs text-muted">{c(s.categoryPlanned)} planned across categories{s.categoryUnplanned > 0 ? `, ${c(s.categoryUnplanned)} not assigned` : ''}.</p> : null}
        </Card>
        {cats.some((x) => x.spent) && <section aria-label="Spending by category"><h3 className="mb-2 text-sm font-medium">By category</h3><div className="space-y-1.5">{cats.filter((x) => x.spent || x.allocated).map((x) => <button key={x.category.id} onClick={() => go('categories', x.category.id)} className="flex w-full items-center gap-2 text-left text-xs"><span className="w-24 shrink-0 truncate text-muted">{x.category.name}</span><Progress value={pct(x.spent, x.allocated || s.spent)} className="flex-1" /><span className="w-24 text-right tabular-nums">{c(x.spent)}</span></button>)}</div></section>}
        {s.balances.some((x) => x.paid || x.share) && <section aria-label="By person"><h3 className="mb-2 text-sm font-medium">By person</h3><ul className="space-y-1.5">{s.balances.map((x) => <li key={x.member.id} className="flex flex-wrap items-center gap-x-3 rounded-xl border border-line px-3 py-2 text-sm"><span className="min-w-0 flex-1 truncate">{x.member.name}</span><span className="text-xs text-muted">paid {c(x.paid)} · share {c(x.share)}</span></li>)}</ul></section>}
      </div>}

      {view === 'categories' && (catId && cats.some((x) => x.category.id === catId) ? <CategoryView budget={b} categoryId={catId} onBack={() => go('categories')} onAdd={(category) => setSheet({ category })} onOpen={(e) => setSheet({ expense: e })} /> : <div className="space-y-3">
        <div className="flex items-center"><span className="flex-1 text-sm text-muted">Tap a category to see everything in it.</span><Button size="sm" variant="primary" icon={<Plus size={14} />} onClick={() => setSheet('category')}>Add category</Button></div>
        {cats.length === 0 ? <Empty icon={<Receipt size={24} />} title="No categories yet">Add categories like Food or Transport to group your spending. Adding an expense with a new category name creates it too.</Empty> : <ul className="grid gap-2.5 sm:grid-cols-2" aria-label="Categories">{cats.map((x, i) => (
          <li key={x.category.id} className="flex items-stretch gap-1.5"><button onClick={() => go('categories', x.category.id)} className="min-w-0 flex-1 rounded-2xl border border-line bg-surface/80 p-3.5 text-left backdrop-blur transition hover:bg-surface-2">
            <div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{x.category.name}</span><span className="text-xs text-muted">{x.count} {x.count === 1 ? 'expense' : 'expenses'}</span></div>
            <div className="mt-1.5 text-sm tabular-nums"><CountUp value={x.spent} currency={b.currency} className={x.overBudget ? 'text-bad' : undefined} /> <span className="text-muted">{x.allocated ? `of ${c(x.allocated)}` : 'spent'}</span></div>
            {x.allocated > 0 && <Progress value={pct(x.spent, x.allocated)} className="mt-1.5" />}</button>
            <div className="flex flex-col justify-center"><button aria-label={`Move ${x.category.name} up`} disabled={i === 0} onClick={() => void guard(() => st.moveCategory(x.category.id, -1))} className="grid h-7 w-7 place-items-center rounded-full text-muted hover:text-ink disabled:opacity-25"><ChevronUp size={15} /></button>
              <button aria-label={`Move ${x.category.name} down`} disabled={i === cats.length - 1} onClick={() => void guard(() => st.moveCategory(x.category.id, 1))} className="grid h-7 w-7 place-items-center rounded-full text-muted hover:text-ink disabled:opacity-25"><ChevronDown size={15} /></button></div></li>))}</ul>}
      </div>)}

      {view === 'expenses' && <div className="space-y-3">
        <div className="flex justify-end"><Button size="sm" variant="primary" icon={<Plus size={14} />} onClick={() => setSheet({ expense: undefined })}>Add expense</Button></div>
        {expenses.length === 0 ? <Empty icon={<Receipt size={24} />} title="No expenses yet">Add what you spend. It is counted separately from contributions collected.</Empty> : <ul className="space-y-2" aria-label="Expenses">{expenses.map((e) => { const n = st.items.filter((i) => i.expenseId === e.id).length; return (
          <li key={e.id} className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-3.5">
            <button className="min-w-0 flex-1 text-left" onClick={() => { setBudgetFocus({ expenseId: e.id, categoryId: e.categoryId }); setSheet({ expense: e }) }} aria-label={`Edit ${e.name}`}><div className="truncate text-sm font-medium">{e.name}</div>
              <div className="truncate text-xs text-muted">{catName(e.categoryId)} · {e.date}{n ? ` · ${n} item${n === 1 ? '' : 's'}` : ''} · paid by {e.payers.map((p) => who(p.memberId)).join(', ')}{e.method ? ` · ${e.method}` : ''}</div></button>
            <span className="tabular-nums font-medium">{c(e.amount)}</span>
            <button aria-label={`Delete ${e.name}`} onClick={() => setDeleting(e)} className="grid h-8 w-8 place-items-center rounded-full text-muted hover:text-bad"><Trash2 size={14} /></button></li>) })}</ul>}
      </div>}

      {view === 'people' && <div className="space-y-3">
        <div className="flex justify-end gap-2"><Button size="sm" icon={<Users size={14} />} onClick={() => setSheet('people')}>Manage</Button>{has && <Button size="sm" variant="primary" icon={<Plus size={14} />} onClick={() => setSheet({ pay: undefined })}>Record contribution</Button>}</div>
        {has || s.removed.length ? <ul className="space-y-2" aria-label="Participants">{[...s.rows, ...s.removed].map((r) => { const gone = !!r.member.removedAt; return (
          <li key={r.member.id} className="rounded-2xl border border-line bg-surface p-3.5">
            <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-medium">{r.member.name}{gone && <span className="ml-1.5 text-xs font-normal text-muted">removed</span>}</span>
              {!gone && <Badge tone={TONE[r.status]}>{r.status === 'paid' ? 'Paid' : r.status === 'partial' ? 'Partial' : 'Pending'}</Badge>}
              {!gone && r.remaining > 0 && <Button size="sm" onClick={() => setSheet({ pay: r.member.id })}>Pay</Button>}</div>
            <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-[13px] tabular-nums text-muted"><span>{c(r.paid)} / {c(r.expected)}</span><span>{gone ? 'contributions kept on record' : r.remaining ? `${c(r.remaining)} remaining` : r.extra ? `${c(r.extra)} extra` : 'settled'}</span></div>
            {!gone && <Progress value={pct(r.paid, r.expected)} tone="good" className="mt-2" />}
          </li>) })}</ul> : <Empty icon={<Users size={24} />} title="Just you">This budget has no participants. Add people if others take part, then track what each contributes and who paid for what.</Empty>}
      </div>}

      {view === 'settle' && <SettlePanel budget={b} />}

      {view === 'history' && (history.length === 0 ? <Empty title="No transactions yet">Contributions, expenses and settlements appear here in order, each kept apart.</Empty> : <ul className="space-y-1.5" aria-label="Transaction history">{history.map((h) => h.k === 'p' ? (
        <li key={h.p.id} className={cx('flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-sm', !!h.p.voidedAt && 'opacity-60')}>
          <span className="w-12 shrink-0 text-xs text-muted">{day(h.at)}</span><span className={cx('min-w-0 flex-1 truncate', !!h.p.voidedAt && 'line-through')}>{h.p.memberName} contributed{h.p.note ? ` · ${h.p.note}` : ''}</span>
          <span className="tabular-nums text-good">+{c(h.p.amount)}</span>{h.p.voidedAt ? <Badge>Voided</Badge> : <button aria-label={`Void contribution by ${h.p.memberName}`} title="Void" onClick={() => setVoiding(h.p)} className="grid h-7 w-7 place-items-center rounded-full text-muted hover:text-bad"><Ban size={14} /></button>}
        </li>) : h.k === 'e' ? (
        <li key={h.e.id} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-sm"><span className="w-12 shrink-0 text-xs text-muted">{day(h.at)}</span><span className="min-w-0 flex-1 truncate">{h.e.name} <span className="text-muted">· {catName(h.e.categoryId)} · {h.e.payers.map((p) => who(p.memberId)).join(', ')}</span></span><span className="tabular-nums">−{c(h.e.amount)}</span></li>) : (
        <li key={h.x.id} className={cx('flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-sm', !!h.x.voidedAt && 'opacity-60')}><span className="w-12 shrink-0 text-xs text-muted">{day(h.at)}</span><span className={cx('min-w-0 flex-1 truncate', !!h.x.voidedAt && 'line-through')}>{who(h.x.fromId)} reimbursed {who(h.x.toId)}</span><span className="tabular-nums">{c(h.x.amount)}</span></li>))}</ul>)}

      <Modal open={sheet === 'edit'} onClose={() => setSheet(null)} title="Edit budget"><BudgetForm initial={b} onDone={() => setSheet(null)} /></Modal>
      <ParticipantsModal budget={b} open={sheet === 'people'} onClose={() => setSheet(null)} />
      <Modal open={sheet === 'category'} onClose={() => setSheet(null)} title="Add category"><CategoryForm budget={b} onDone={() => setSheet(null)} /></Modal>
      <Modal open={typeof sheet === 'object' && !!sheet && 'pay' in sheet} onClose={() => setSheet(null)} title="Record contribution">{typeof sheet === 'object' && sheet && 'pay' in sheet && <PaymentForm key={sheet.pay ?? 'any'} budget={b} memberId={sheet.pay} remaining={s.rows.find((r) => r.member.id === sheet.pay)?.remaining} onDone={() => setSheet(null)} />}</Modal>
      <Modal wide open={typeof sheet === 'object' && !!sheet && ('expense' in sheet || 'category' in sheet)} onClose={() => setSheet(null)} title={typeof sheet === 'object' && sheet && 'expense' in sheet && sheet.expense ? 'Edit expense' : 'Add expense'}>{typeof sheet === 'object' && sheet && ('expense' in sheet || 'category' in sheet) && <ExpenseForm key={('expense' in sheet && sheet.expense?.id) || 'new'} budget={b} initial={'expense' in sheet ? sheet.expense : undefined} category={'category' in sheet ? sheet.category : undefined} onDone={() => setSheet(null)} />}</Modal>
      <ConfirmModal open={!!deleting} title="Delete this expense?" body={deleting ? `“${deleting.name}” (${c(deleting.amount)}) is removed with its items, shares and receipt. Balances are recalculated. This cannot be undone.` : ''} confirm="Delete expense" danger onClose={() => setDeleting(null)} onConfirm={() => deleting && void guard(() => st.deleteExpense(deleting.id))} />
      <ConfirmModal open={sheet === 'archive'} title="Archive this budget?" body="It moves out of your active list. Every contribution, expense and settlement is kept, and you can restore it any time." confirm="Archive" onClose={() => setSheet(null)} onConfirm={() => void guard(() => st.archive(b.id))} />
      <ConfirmModal open={sheet === 'delete'} title={`Delete “${b.title}”?`} body={`This permanently removes the budget with its ${payments.length} contribution${payments.length === 1 ? '' : 's'}, ${expenses.length} expense${expenses.length === 1 ? '' : 's'} and ${settlements.length} settlement${settlements.length === 1 ? '' : 's'}. It cannot be undone. Archive it instead to keep the history.`} confirm="Delete" danger onClose={() => setSheet(null)} onConfirm={() => void guard(async () => { await st.deleteBudget(b.id); onBack() })} />
      <ConfirmModal open={!!voiding} title="Void this contribution?" body={voiding ? `${voiding.memberName}’s contribution of ${c(voiding.amount)} stops counting toward the totals. It stays in the history, marked as voided.` : ''} confirm="Void contribution" danger onClose={() => setVoiding(null)} onConfirm={() => voiding && void guard(() => st.voidPayment(voiding.id))} />
    </div>
  )
}
