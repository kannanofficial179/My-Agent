import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Empty } from '@/components/ui'
import { byCategory, byMonth, currenciesIn, home, monthEnd, mySpending } from '../insight'
import { dayOf, fmt } from '../logic'
import { useBudgets } from '../store'
import { useAct } from './act'
import { Bar, Glass, paint, rise } from './bits'
import { Columns, Donut, Trend } from './charts'
import { CurrencyPick, usePeriod } from './Home'

const monthName = (ym: string, long?: boolean) => new Date(`${ym}-15T12:00:00`).toLocaleDateString(undefined, long ? { month: 'long', year: 'numeric' } : { month: 'short' })
/** The person's own picture over time. Groups count only as their share; repayments and transfers never appear as spending. */
export function Insights() {
  const st = useBudgets(), act = useAct(), all = currenciesIn(st), [picked, setCur] = useState<string | null>(null), cur = picked && all.includes(picked) ? picked : all[0] ?? 'INR', { range, bar } = usePeriod(), months = useMemo(() => byMonth(st, cur, 6), [st, cur]), h = useMemo(() => home(st, cur, range), [st, cur, range]), colour = useMemo(() => paint(byCategory(st, mySpending(st, cur)).map((s) => s.name)), [st, cur]), cats = byCategory(st, h.mine), c = (n: number) => fmt(n, cur), any = months.some((m) => m.income || m.spent || m.lent || m.borrowed), when = range.id === 'custom' ? 'in these dates' : range.label.toLowerCase(), ym = dayOf().slice(0, 7), [now, was] = [months[5], months[4]]
  const groups = [...h.mine.filter((m) => !m.own).reduce((m, x) => m.set(x.budget.id, { name: x.budget.title, amount: (m.get(x.budget.id)?.amount ?? 0) + x.amount }), new Map<string, { name: string; amount: number }>())].sort((a, b) => b[1].amount - a[1].amount), income = months.some((m) => m.income), loans = months.some((m) => m.lent || m.borrowed)
  if (!any && !h.mine.length) return <Empty title="Nothing to show yet">Charts are drawn only from what you record. Add an expense or some income and they begin.</Empty>
  const month = (k: string) => act.list(monthName(k, true), [...mySpending(st, cur, { id: 'custom', from: `${k}-01`, to: monthEnd(k), label: '' }).map((m) => m.expense.id), ...st.entries.filter((e) => e.kind === 'income' && !e.voidedAt && e.date.startsWith(k)).map((e) => e.id)])
  return <div className="space-y-4" data-testid="insights">
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <motion.div {...rise(0)}><Glass title={income ? 'Income and spending' : 'Spending by month'}>{was.spent > 0 && now.spent > 0 && <p className="mb-2 text-[13.5px] text-muted">{now.spent === was.spent ? `The same as ${monthName(was.month)}` : `${c(Math.abs(now.spent - was.spent))} ${now.spent > was.spent ? 'more' : 'less'} than all of ${monthName(was.month)}`}, so far in {monthName(ym)}.</p>}<Columns label="Income and spending over six months" currency={cur} series={income ? [{ name: 'Income', colour: 'var(--b3)' }, { name: 'Spent', colour: 'var(--b1)' }] : [{ name: 'Spent', colour: 'var(--b1)' }]} rows={months.map((m) => ({ key: m.month, label: monthName(m.month), title: monthName(m.month, true), values: income ? [m.income, m.spent] : [m.spent] }))} onPick={month} height={220} /></Glass></motion.div>
      {income && <motion.div {...rise(1)}><Glass title="Left over each month"><Trend label="Income minus spending over six months" currency={cur} rows={months.map((m) => ({ key: m.month, label: monthName(m.month), title: monthName(m.month, true), value: m.left }))} /></Glass></motion.div>}
      {loans && <motion.div {...rise(2)}><Glass title="Lent and borrowed"><Columns label="Lent and borrowed over six months" currency={cur} series={[{ name: 'Lent', colour: 'var(--b2)' }, { name: 'Borrowed', colour: 'var(--b5)' }]} rows={months.map((m) => ({ key: m.month, label: monthName(m.month), title: monthName(m.month, true), values: [m.lent, m.borrowed] }))} height={180} /></Glass></motion.div>}
    </div>
    <div className="flex flex-wrap items-start justify-between gap-2 pt-2"><div className="min-w-0 max-w-full">{bar}</div><CurrencyPick value={cur} all={all} onChange={setCur} /></div>
    {h.mine.length ? <div className="grid items-start gap-4 lg:grid-cols-2">
      <Glass title="By category"><Donut slices={cats} colour={colour} currency={cur} onPick={(s) => act.list(s.length === 1 ? s[0].name : 'Other categories', h.mine.filter((m) => s.some((x) => x.id === (st.categories.find((k) => k.id === m.expense.categoryId)?.name ?? 'Other').toLowerCase())).map((m) => m.expense.id))} /></Glass>
      <Glass title="On your own and in groups"><ul className="space-y-3.5 text-[14px]">{[{ id: '', name: 'Your own spending', amount: h.own }, ...groups.map(([id, g]) => ({ id, name: `Your share of ${g.name}`, amount: g.amount }))].filter((x) => x.amount).map((x) => <li key={x.id}><button type="button" onClick={() => (x.id ? act.open(x.id) : act.list('Your own spending', h.mine.filter((m) => m.own).map((m) => m.expense.id)))} className="w-full text-left"><span className="flex justify-between gap-3"><span className="truncate">{x.name}</span><b className="font-semibold tabular-nums">{c(x.amount)}</b></span><Bar part={x.amount / h.spent} colour={x.id ? 'var(--b2)' : 'var(--b1)'} label={`${Math.round((x.amount / h.spent) * 100)}% of your spending`} className="mt-1.5" /></button></li>)}</ul></Glass></div> : <p className="px-1 text-[14px] text-muted">You have no spending recorded {when}.</p>}
  </div>
}
