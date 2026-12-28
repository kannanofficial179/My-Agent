import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Archive, CalendarClock, Plus, Wallet } from 'lucide-react'
import { Button, cx } from '@/components/ui'
import { inputCls } from '@/pa/forms'
import { byCategory, byDay, currenciesIn, duePlans, home, ledger, mySpending, owing, rangeOf, type Range, type RangeId } from '../insight'
import { dayOf, fmt } from '../logic'
import { useBudgets } from '../store'
import type { Budget } from '../types'
import { useAct } from './act'
import { Avatar, Bar, Glass, Money, Pills, Rosette, Stack, dayLabel, errorOf, hueOf, paint, rise } from './bits'
import { Columns, Donut } from './charts'
import { Row } from './Ledger'

const RANGES: { value: RangeId; label: string }[] = [{ value: 'today', label: 'Today' }, { value: 'week', label: 'This week' }, { value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'custom', label: 'Choose dates' }]
export function usePeriod(first: RangeId = 'month') {
  const [id, setId] = useState<RangeId>(first), today = dayOf(), [dates, setDates] = useState({ from: `${today.slice(0, 7)}-01`, to: today }), range = useMemo(() => rangeOf(id, today, dates), [id, today, dates])
  return { range, bar: <div className="space-y-2"><Pills value={id} options={RANGES} onChange={setId} label="Period" />{id === 'custom' && <div className="flex flex-wrap items-center gap-2 text-[13px]"><input type="date" value={dates.from} onChange={(e) => e.target.value && setDates({ ...dates, from: e.target.value })} aria-label="From" className={cx(inputCls, '!w-auto')} /><span className="text-muted">to</span><input type="date" value={dates.to} onChange={(e) => e.target.value && setDates({ ...dates, to: e.target.value })} aria-label="To" className={cx(inputCls, '!w-auto')} /></div>}</div> }
}
export const CurrencyPick = ({ value, all, onChange }: { value: string; all: string[]; onChange: (c: string) => void }) => (all.length > 1 ? <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Currency shown" className={cx(inputCls, '!w-auto rounded-full')}>{all.map((c) => <option key={c}>{c}</option>)}</select> : null)

function Figure({ name, value, currency, sub, tone, onClick }: { name: string; value: number; currency: string; sub: string; tone?: 'good' | 'bad'; onClick?: () => void }) {
  return <button type="button" disabled={!onClick} onClick={onClick} className="flex min-w-0 flex-col items-start justify-start rounded-2xl px-2.5 py-2 text-left transition enabled:hover:bg-surface-2/70"><span className="block text-[13px] text-muted">{name}</span><Money value={value} currency={currency} className={cx('mt-0.5 block max-w-full truncate text-[20px] font-semibold tracking-tight', !!value && tone === 'good' && 'text-good', !!value && tone === 'bad' && 'text-bad')} /><span className="block text-[12px] leading-snug text-muted">{sub}</span></button>
}

export function BudgetCard({ b, i }: { b: Budget; i: number }) {
  const st = useBudgets(), act = useAct(), s = st.summary(b.id)!, open = s.balances.reduce((n, r) => n + Math.max(0, r.net), 0), today = dayOf(), hue = hueOf(b.id)
  return <motion.li {...rise(i)}><button type="button" onClick={() => act.open(b.id)} className="b-glass b-card block h-full w-full p-4 text-left sm:p-5" style={{ ['--tint' as string]: hue }}>
    <span className="absolute -right-9 -top-9" style={{ color: hue }}><Rosette seed={b.id} size={136} lines={7} className="opacity-50" /></span>
    <span className="relative block max-w-[78%]"><span className="block truncate text-[17px] font-semibold tracking-tight">{b.title}</span><span className="block truncate text-[12.5px] text-muted">{b.date ? `${dayLabel(b.date, today)}${b.endDate ? ` to ${dayLabel(b.endDate, today)}` : ''}` : b.purpose === 'Personal' ? '' : b.purpose}</span></span>
    <span className="relative mt-5 flex items-baseline gap-1.5"><span className="text-[24px] font-semibold tracking-tight tabular-nums">{fmt(s.spent, b.currency)}</span><span className="text-[13px] text-muted">{b.total ? `of ${fmt(b.total, b.currency)}` : 'spent'}</span></span>
    {b.total > 0 && <Bar part={s.spent / b.total} colour={hue} label={`${Math.round((s.spent / b.total) * 100)}% of the budget spent`} className="mt-2" />}
    <span className="mt-3 flex min-h-7 items-center justify-between gap-2 text-[12.5px] text-muted"><Stack people={s.rows.map((r) => r.member)} />{!s.rows.length && <span>Just you</span>}<span className="text-right">{s.overBudget ? <b className="font-medium text-bad">{fmt(-s.remainingBudget, b.currency)} over</b> : open ? `${fmt(open, b.currency)} to settle` : s.spent && s.rows.length ? 'All settled' : ''}</span></span>
  </button></motion.li>
}

export function DueList({ limit = 4 }: { limit?: number }) {
  const st = useBudgets(), act = useAct(), today = dayOf(), due = duePlans(st, today, 10).slice(0, limit), cur = st.budgets.find((b) => b.kind === 'personal')?.currency ?? 'INR'
  if (!due.length) return null
  return <ul className="space-y-1" aria-label="Coming up">{due.map((p) => <li key={p.id} className="flex items-center gap-3 rounded-2xl px-1 py-1.5"><span aria-hidden className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-full', p.next! < today ? 'bg-bad/12 text-bad' : 'bg-surface-3/60 text-muted')}><CalendarClock size={17} /></span><span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium">{p.name}</span><span className={cx('block text-[12.5px]', p.next! < today ? 'text-bad' : 'text-muted')}>{p.next! < today ? `Was due ${dayLabel(p.next!, today)}` : p.next === today ? 'Due today' : `Due ${dayLabel(p.next!, today)}`}, {fmt(p.amount, cur)}</span></span><Button size="sm" onClick={() => void st.payPlan(p.id).then(() => act.say(p.flow === 'income' ? `Recorded ${p.name} as received.` : `Recorded ${p.name} as paid.`), (e) => act.say(errorOf(e)))}>{p.flow === 'income' ? 'Received' : 'Paid'}</Button></li>)}</ul>
}

export function Home({ onNew, go }: { onNew: () => void; go: (v: string) => void }) {
  const st = useBudgets(), act = useAct(), all = currenciesIn(st), [picked, setCur] = useState<string | null>(null), cur = picked && all.includes(picked) ? picked : all[0] ?? 'INR', { range, bar } = usePeriod(), [archived, setArchived] = useState(false), today = dayOf()
  const h = useMemo(() => home(st, cur, range), [st, cur, range]), colour = useMemo(() => paint(byCategory(st, mySpending(st, cur)).map((s) => s.name)), [st, cur]), cats = byCategory(st, h.mine), days = byDay(h.mine, range, today), people = owing(st, cur), recent = useMemo(() => ledger(st, undefined, fmt).slice(0, 5), [st])
  const list = st.budgets.filter((b) => b.kind !== 'personal' && !!b.archivedAt === archived).sort((a, b) => b.updatedAt - a.updatedAt), kept = st.budgets.filter((b) => b.archivedAt).length, empty = !st.expenses.length && !st.entries.length, when = range.id === 'custom' ? 'in these dates' : range.label.toLowerCase(), due = duePlans(st, today, 10).length > 0, c = (n: number) => fmt(n, cur)
  const records = (title: string, rows: { expense: { id: string } }[]) => act.list(title, rows.map((r) => r.expense.id))
  return <div className="space-y-5">
    <motion.section {...rise(0)} className="b-hero px-5 py-6 sm:px-8 sm:py-8" aria-label="Where you stand" data-testid="budget-hero">
      <span className="absolute -right-36 -top-28 -z-10 sm:-right-6 sm:-top-16" style={{ color: 'var(--hero-line)' }}><Rosette seed={`hobbay-${cur}`} size={330} lines={14} draw className="opacity-25 sm:opacity-55" /></span>
      <p className="b-soft text-[14px]">{h.balance === null ? `You spent ${when}` : 'Available balance'}</p>
      <Money value={h.balance ?? h.spent} currency={cur} className="mt-1 block text-[42px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[58px]" />
      <p className="b-soft mt-2 max-w-[30rem] text-[13.5px] leading-relaxed">{h.balance === null ? 'Add your income or what you already have, and this shows what is left to use.' : <>{c(h.income)} came in and {c(h.spent)} was spent {when}.{h.saved > 0 ? ` ${c(h.saved)} more is put aside in savings.` : ''}</>}</p>
      <div className="mt-5 flex flex-wrap gap-2"><button type="button" onClick={() => act.add()} className="b-hero-btn inline-flex h-11 items-center gap-2 rounded-full px-5 text-[14px] font-medium transition active:scale-[.97]"><Plus size={16} />Add expense</button><button type="button" onClick={() => act.entry('income')} className="b-hero-alt h-11 rounded-full px-5 text-[14px] font-medium transition active:scale-[.97]">Add income</button>{h.balance === null && <button type="button" onClick={() => act.entry('opening')} className="b-hero-alt h-11 rounded-full px-5 text-[14px] font-medium transition active:scale-[.97]">Set a starting balance</button>}</div>
    </motion.section>

    <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 max-w-full">{bar}</div><CurrencyPick value={cur} all={all} onChange={setCur} /></div>

    <motion.div {...rise(1)}><Glass aria-label="Totals" className="!p-2.5 sm:!p-3.5"><div className="grid grid-cols-2 gap-x-2 gap-y-1 sm:grid-cols-3 lg:grid-cols-6">
      <Figure name="Income" value={h.income} currency={cur} sub={when} tone="good" onClick={h.income ? () => act.list(`Income, ${when}`, st.entries.filter((e) => e.kind === 'income' && !e.voidedAt && e.date >= range.from && e.date <= range.to).map((e) => e.id)) : undefined} />
      <Figure name="Expenses" value={h.spent} currency={cur} sub={h.shared ? h.own ? `${c(h.own)} own, ${c(h.shared)} group share` : 'your share of groups' : when} onClick={h.spent ? () => records(`Your spending, ${when}`, h.mine) : undefined} />
      <Figure name="Lent" value={h.lent} currency={cur} sub={when} onClick={h.lent ? () => go('money') : undefined} /><Figure name="Borrowed" value={h.borrowed} currency={cur} sub={when} onClick={h.borrowed ? () => go('money') : undefined} />
      <Figure name="Owed to you" value={h.owedToMe} currency={cur} sub="as of now" tone="good" /><Figure name="You owe" value={h.iOwe} currency={cur} sub="as of now" tone="bad" /></div>
      {h.unknown.length > 0 && <div className="mx-2 mb-1 mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-warn/10 px-3 py-2 text-[13px]"><span className="min-w-0 flex-1">“{h.unknown[0].title}” is not counted in your totals yet: say which person is you.</span><Button size="sm" onClick={() => act.open(h.unknown[0].id, 'people')}>Choose</Button></div>}</Glass></motion.div>

    {h.mine.length > 0 && <div className="grid items-start gap-4 lg:grid-cols-[1.35fr_1fr]">
      <motion.div {...rise(2)}><Glass title={days.length > 1 ? 'Day by day' : 'Spent'}>{days.length > 1 ? <Columns label={`Your spending ${when}`} currency={cur} series={[{ name: 'Spent', colour: 'var(--b1)' }]} rows={days.map((d) => ({ key: d.date, label: d.date === today ? 'Today' : days.length <= 7 ? new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' }) : String(Number(d.date.slice(8))), title: dayLabel(d.date, today), values: [d.amount] }))} onPick={(k) => records(dayLabel(k, today), h.mine.filter((m) => m.expense.date === k))} /> : <ul>{ledger(st, undefined, fmt).filter((r) => h.mine.some((m) => m.expense.id === r.id)).map((r) => <li key={r.id}><Row r={r} where onOpen={() => act.record(r)} /></li>)}</ul>}</Glass></motion.div>
      <motion.div {...rise(3)}><Glass title="Where it went"><Donut slices={cats} colour={colour} currency={cur} onPick={(s) => records(s.length === 1 ? s[0].name : 'Other categories', h.mine.filter((m) => s.some((x) => x.id === (st.categories.find((k) => k.id === m.expense.categoryId)?.name ?? 'Other').toLowerCase())))} /></Glass></motion.div></div>}
    {!h.mine.length && !empty && <p className="px-1 text-[14px] text-muted">You have no spending recorded {when}.</p>}

    <section aria-label="Your budgets" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2"><h2 className="flex-1 text-[19px] font-semibold">{archived ? 'Archived budgets' : 'Your budgets'}</h2>{(kept > 0 || archived) && <Button variant="ghost" icon={<Archive size={15} />} aria-pressed={archived} onClick={() => setArchived(!archived)}>{archived ? 'Show active' : `Archived (${kept})`}</Button>}<Button variant="primary" icon={<Plus size={16} />} onClick={onNew}>New budget</Button></div>
      {list.length ? <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Budgets">{list.map((b, i) => <BudgetCard key={b.id} b={b} i={i + 3} />)}</ul>
        : <div className="b-glass flex flex-col items-center gap-2 px-6 py-10 text-center"><span className="text-accent">{archived ? <Archive size={24} /> : <Wallet size={26} />}</span><p className="font-medium">{archived ? 'Nothing archived' : 'No budgets yet'}</p><p className="max-w-md text-[14px] text-muted">{archived ? 'Budgets you archive stay here with their full history.' : 'Make one for a trip, a room, a birthday or a lunch. Add the people who share it and it works out who owes whom. Or tell Bobo: “Create an Ooty trip budget”.'}</p></div>}
    </section>

    {(people.length > 0 || due || recent.length > 0) && <div className="grid items-start gap-4 lg:grid-cols-2">
      {people.length > 0 && <Glass title="Between you and others"><ul className="space-y-1">{people.slice(0, 6).map((p, i) => <li key={i}><button type="button" onClick={() => (p.budgetId ? act.open(p.budgetId, 'settle') : go('money'))} className="flex w-full items-center gap-3 rounded-2xl px-1.5 py-1.5 text-left transition hover:bg-surface-2/70"><Avatar name={p.name} id={p.name.toLowerCase()} /><span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium">{p.name}</span><span className="block truncate text-[12.5px] text-muted">{p.from}</span></span><span className={cx('text-right text-[14px] font-semibold tabular-nums', p.amount > 0 ? 'text-good' : 'text-bad')}>{fmt(Math.abs(p.amount), cur)}<span className="block text-[12px] font-normal text-muted">{p.amount > 0 ? 'owes you' : 'you owe'}</span></span></button></li>)}</ul></Glass>}
      {due && <Glass title="Coming up"><DueList /></Glass>}
      {recent.length > 0 && <Glass title="Latest" aside={<button type="button" onClick={() => go('all')} className="min-h-10 text-[13px] font-medium text-accent">See everything</button>}><ul className="-mx-2">{recent.map((r) => <li key={r.id}><Row r={r} where onOpen={() => act.record(r)} /></li>)}</ul></Glass>}
    </div>}
  </div>
}
export type { Range }
