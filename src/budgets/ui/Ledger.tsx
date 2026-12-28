import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Copy, HandCoins, PiggyBank, Search, X } from 'lucide-react'
import { Button, Empty, cx } from '@/components/ui'
import { inputCls } from '@/pa/forms'
import { ledger, type LedgerKind, type LedgerRow, type Range } from '../insight'
import { dayOf, fmt } from '../logic'
import { useBudgets } from '../store'
import { useAct } from './act'
import { Pill, Pills, Tag, dayLabel } from './bits'

export const ICON: Record<LedgerKind, typeof ArrowUpRight> = { expense: ArrowUpRight, contribution: ArrowDownLeft, repayment: ArrowLeftRight, income: ArrowDownLeft, loan: HandCoins, transfer: ArrowLeftRight, saving: PiggyBank }
type Sort = 'new' | 'old' | 'big' | 'small'
const KINDS: { value: 'all' | LedgerKind; label: string }[] = [{ value: 'all', label: 'Everything' }, { value: 'expense', label: 'Expenses' }, { value: 'income', label: 'Income' }, { value: 'contribution', label: 'Contributions' }, { value: 'repayment', label: 'Repayments' }, { value: 'loan', label: 'Loans' }, { value: 'transfer', label: 'Transfers' }, { value: 'saving', label: 'Savings' }]

/** One record: what, how it was worked out, who, when and where it stands. The same row everywhere. */
export function Row({ r, where, onOpen }: { r: LedgerRow; where?: boolean; onOpen: () => void }) {
  const I = ICON[r.kind], today = dayOf()
  return <button type="button" onClick={onOpen} aria-label={r.kind === 'expense' ? `Open ${r.name}` : undefined} className={cx('grid w-full grid-cols-[2.5rem_1fr_auto] items-center gap-x-3 rounded-2xl px-2.5 py-2.5 text-left transition hover:bg-surface-2/70', r.cancelled && 'opacity-55')}>
    <span aria-hidden className={cx('grid h-10 w-10 place-items-center rounded-full', r.way > 0 ? 'bg-good/12 text-good' : r.way < 0 ? 'bg-[color-mix(in_srgb,var(--b1)_15%,transparent)] text-[var(--b1)]' : 'bg-surface-3/60 text-muted')}><I size={17} /></span>
    <span className="min-w-0"><span className={cx('block truncate text-[14.5px] font-medium', r.cancelled && 'line-through')}>{r.name}</span><span className="block truncate text-[12.5px] text-muted">{[dayLabel(r.date, today) + (r.time ? `, ${r.time}` : ''), r.kind === 'expense' || r.kind === 'income' ? r.category : '', r.kind === 'expense' && r.by !== 'You' ? `paid by ${r.by}` : '', where ? r.budget : ''].filter(Boolean).join(', ')}</span></span>
    <span className="text-right"><span className={cx('block text-[15px] font-semibold tabular-nums', r.way > 0 && !r.cancelled && 'text-good', r.cancelled && 'line-through')}>{r.way > 0 ? '+' : r.way < 0 ? '−' : ''}{fmt(r.amount, r.currency)}</span>{r.calc ? <span className="block text-[12px] text-muted tabular-nums">{r.calc}</span> : r.kind !== 'expense' && r.status !== 'Done' && r.status !== 'Received' ? <span className="block text-[12px] text-muted">{r.status}</span> : null}</span>
  </button>
}

export function LedgerView({ budgetId, range, only, label = 'Transactions', categoryId }: { budgetId?: string; range?: Range; only?: LedgerKind; label?: string; categoryId?: string }) {
  const st = useBudgets(), act = useAct(), [q, setQ] = useState(''), [kind, setKind] = useState<'all' | LedgerKind>(only ?? 'all'), [sort, setSort] = useState<Sort>('new'), [cat, setCat] = useState(''), [who, setWho] = useState(''), [dup, setDup] = useState(false), [many, setMany] = useState(60)
  const all = useMemo(() => ledger(st, budgetId, fmt).filter((r) => (!range || (r.date >= range.from && r.date <= range.to)) && (!only || r.kind === only) && (!categoryId || r.categoryId === categoryId)), [st, budgetId, range, only, categoryId])
  const copies = all.filter((r) => r.duplicateOf).length, cats = [...new Set(all.filter((r) => r.kind === 'expense').map((r) => r.category))].sort(), people = budgetId ? st.members.filter((m) => m.budgetId === budgetId) : []
  const term = q.trim().toLowerCase(), rows = all.filter((r) => (kind === 'all' || r.kind === kind) && (!cat || r.category === cat) && (!who || r.people.includes(who)) && (!dup || r.duplicateOf || all.some((x) => x.duplicateOf === r.id)) && (!term || `${r.name} ${r.category} ${r.by} ${r.budget} ${r.shared} ${r.expense?.description ?? ''} ${r.entry?.note ?? ''} ${r.settlement?.note ?? ''} ${r.amount / 100}`.toLowerCase().includes(term)))
  if (sort !== 'new') rows.sort((a, b) => (sort === 'old' ? a.date.localeCompare(b.date) || a.order - b.order : sort === 'big' ? b.amount - a.amount : a.amount - b.amount))
  const kinds = KINDS.filter((k) => k.value === 'all' || all.some((r) => r.kind === k.value)), out = rows.filter((r) => r.way < 0 && !r.cancelled && r.kind === 'expense'), days = sort === 'new' || sort === 'old'
  if (!all.length) return <Empty title={only === 'expense' ? 'No expenses yet' : 'No transactions yet'}>{only === 'expense' ? 'Add what you spend. It is counted separately from contributions collected.' : 'Everything you record appears here, newest first.'}</Empty>
  let shown = ''
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2"><div className="relative min-w-0 flex-1 basis-56"><Search size={16} aria-hidden className="absolute left-3.5 top-3.5 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, person, category or amount" aria-label="Search transactions" className={cx(inputCls, 'h-11 pl-10')} />{q && <button type="button" aria-label="Clear the search" onClick={() => setQ('')} className="absolute right-1.5 top-1 grid h-9 w-9 place-items-center text-muted"><X size={15} /></button>}</div>
      <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort by" className={cx(inputCls, 'h-11 !w-auto')}><option value="new">Newest first</option><option value="old">Oldest first</option><option value="big">Largest first</option><option value="small">Smallest first</option></select></div>
    {(kinds.length > 2 || cats.length > 1 || people.length > 1 || copies > 0) && <div className="flex flex-wrap items-center gap-2">
      {!only && kinds.length > 2 && <Pills value={kind} options={kinds} onChange={setKind} label="Kind of transaction" className="max-w-full" />}
      {cats.length > 1 && <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category shown" className={cx(inputCls, '!w-auto')}><option value="">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>}
      {people.length > 1 && <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person shown" className={cx(inputCls, '!w-auto')}><option value="">All people</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
      {copies > 0 && <Pill on={dup} aria-pressed={dup} onClick={() => setDup(!dup)}><Copy size={13} className="mr-1.5 inline" />{copies} possible {copies === 1 ? 'duplicate' : 'duplicates'}</Pill>}</div>}
    {(term || cat || who || kind !== 'all' || dup) && <p role="status" className="px-1 text-[13px] text-muted">{rows.length} found{out.length ? `, ${fmt(out.reduce((n, r) => n + r.amount, 0), out[0].currency)} spent` : ''}</p>}
    {rows.length === 0 ? <div className="py-10 text-center text-[14px] text-muted">Nothing matches. <button type="button" className="font-medium text-accent" onClick={() => { setQ(''); setCat(''); setWho(''); setKind(only ?? 'all'); setDup(false) }}>Clear the filters</button></div>
      : <ul aria-label={label} className="b-glass p-2"><AnimatePresence initial={false}>{rows.slice(0, many).map((r) => { const head = days && r.date !== shown; shown = r.date; return <motion.li key={r.id} layout="position" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.28 }} className="overflow-hidden">
        {head && <p className="px-2.5 pb-1 pt-3 text-[12.5px] font-medium text-muted first:pt-1">{dayLabel(r.date, dayOf())}</p>}
        <Row r={r} where={!budgetId} onOpen={() => act.record(r)} />{r.duplicateOf && <div className="mb-2 ml-14 mr-2 flex flex-wrap items-center gap-2 rounded-xl bg-warn/10 px-3 py-2 text-[12.5px]"><span className="min-w-0 flex-1">Looks like a copy of another one from the same day.</span><Button size="sm" onClick={() => void st.keepBoth(r.id).then(() => act.say('Kept both.'))}>Keep both</Button><Button size="sm" variant="danger" onClick={() => void st.deleteExpense(r.id).then((e) => act.say(`Removed ${r.name}.`, () => st.restoreExpense(e.id)))}>Remove this one</Button></div>}</motion.li> })}</AnimatePresence></ul>}
    {rows.length > many && <div className="text-center"><Button onClick={() => setMany(many + 60)}>Show {Math.min(60, rows.length - many)} more</Button></div>}
  </div>
}

export const StatusTag = ({ r }: { r: LedgerRow }) => <Tag tone={r.tone}>{r.status}</Tag>
