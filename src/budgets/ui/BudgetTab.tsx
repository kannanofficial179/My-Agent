import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { Button, Modal } from '@/components/ui'
import { usePagePublish } from '@/agent/page/context'
import { ledger, type LedgerRow } from '../insight'
import { fmt } from '../logic'
import { useBudgets } from '../store'
import { PERSONAL_ID, type EntryKind, type MoneyPlan } from '../types'
import { ActContext, type Act } from './act'
import { Pills, Skeleton, errorOf } from './bits'
import { Detail } from './Detail'
import { ExpenseForm } from './ExpenseForm'
import { BudgetForm } from './forms'
import { Home } from './Home'
import { Insights } from './Insights'
import { LedgerView, Row } from './Ledger'
import { AddExpense, ENTRY_TITLE, EntryForm, PlanForm } from './moneyForms'
import { MyMoney } from './MyMoney'
import { RecordSheet } from './Record'

type Section = 'home' | 'money' | 'all' | 'insights'
const SECTIONS: { value: Section; label: string }[] = [{ value: 'home', label: 'Home' }, { value: 'money', label: 'My money' }, { value: 'all', label: 'All transactions' }, { value: 'insights', label: 'Insights' }]
type Open = null | { t: 'new' } | { t: 'add'; budgetId?: string; category?: string } | { t: 'edit'; id: string } | { t: 'record'; row: LedgerRow } | { t: 'list'; title: string; ids: string[] } | { t: 'entry'; kind: EntryKind; loanId?: string; goalId?: string } | { t: 'plan'; kind: MoneyPlan['kind']; plan?: MoneyPlan }

export function BudgetTab() {
  const st = useBudgets(), [sp, setSp] = useSearchParams(), id = sp.get('b'), sel = st.budgets.find((b) => b.id === id && b.kind !== 'personal') ?? null, view: Section = SECTIONS.find((s) => s.value === sp.get('view'))?.value ?? 'home', [open, setOpen] = useState<Open>(null), [toast, setToast] = useState<{ n: number; text: string; undo?: () => Promise<unknown> } | null>(null), [failed, setFailed] = useState(''), n = useRef(0)
  const load = useCallback(() => { setFailed(''); void useBudgets.getState().load().then(() => useBudgets.getState().personal()).catch((e) => setFailed(errorOf(e))) }, [])
  useEffect(() => { if (!st.loaded || !st.budgets.some((b) => b.id === PERSONAL_ID)) load() }, [st.loaded, load])   // eslint-disable-line react-hooks/exhaustive-deps
  const mine = view === 'money' && !sel && st.budgets.find((b) => b.id === PERSONAL_ID)
  usePagePublish('budget', sel ? { entity: { type: 'budget', id: sel.id, name: sel.title }, workflow: 'budget-detail' } : mine ? { entity: { type: 'budget', id: mine.id, name: mine.title }, workflow: 'my-money' } : null)
  const goTo = useCallback((set: Record<string, string | undefined>) => setSp((cur) => { const x = new URLSearchParams(cur); for (const k of ['b', 'v', 'c', 'p', 'view']) x.delete(k); for (const [k, v] of Object.entries(set)) if (v) x.set(k, v); return x }), [setSp])
  useEffect(() => { document.scrollingElement?.scrollTo?.({ top: 0 }) }, [id, view])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.undo ? 8000 : 4000); return () => clearTimeout(t) }, [toast])
  const close = () => setOpen(null)
  const act = useMemo<Act>(() => ({ add: (o) => setOpen({ t: 'add', ...o }), edit: (x) => setOpen({ t: 'edit', id: x }), record: (row) => setOpen({ t: 'record', row }), list: (title, ids) => setOpen({ t: 'list', title, ids }), entry: (kind, link) => setOpen({ t: 'entry', kind, ...link }), plan: (kind, plan) => setOpen({ t: 'plan', kind, plan }), open: (b, v, p) => { setOpen(null); goTo({ b, v, p }) }, say: (text, undo) => setToast({ n: ++n.current, text, undo }) }), [goTo])
  const editing = open?.t === 'edit' ? st.expenses.find((e) => e.id === open.id) : undefined, home = editing && st.budgets.find((b) => b.id === editing.budgetId)
  const behind = useMemo(() => (open?.t === 'list' ? ledger(st, undefined, fmt).filter((r) => open.ids.includes(r.id)) : []), [open, st])
  return <MotionConfig reducedMotion="user"><ActContext.Provider value={act}><div className="budget">
    {failed ? <div className="b-glass p-8 text-center"><p className="font-medium">Your budgets could not be opened</p><p className="mt-1 text-[14px] text-muted">{failed}</p><Button className="mt-4" onClick={load}>Try again</Button></div>
      : !st.loaded || !st.budgets.some((b) => b.id === PERSONAL_ID) ? <Skeleton />
      : <AnimatePresence mode="wait" initial={false}><motion.div key={sel ? sel.id : view} initial={{ opacity: 0, y: sel ? 14 : 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }}>
        {sel ? <Detail budget={sel} onBack={() => goTo({})} /> : <div className="space-y-5"><Pills value={view} options={SECTIONS} onChange={(v) => goTo({ view: v === 'home' ? undefined : v })} label="Budget sections" />
          {view === 'money' ? <MyMoney /> : view === 'all' ? <LedgerView /> : view === 'insights' ? <Insights /> : <Home onNew={() => setOpen({ t: 'new' })} go={(v) => goTo({ view: v })} />}</div>}
      </motion.div></AnimatePresence>}

    <Modal open={open?.t === 'new'} onClose={close} title="New budget"><BudgetForm onDone={(b) => { close(); if (b) goTo({ b: b.id }) }} /></Modal>
    <Modal wide open={open?.t === 'add'} onClose={close} title="Add expense">{open?.t === 'add' && <AddExpense budgetId={open.budgetId} category={open.category} onDone={close} onSaved={act.say} />}</Modal>
    <Modal wide open={!!editing && !!home} onClose={close} title="Edit expense">{editing && home && <ExpenseForm key={editing.id} budget={home} initial={editing} onDone={close} onSaved={(e) => act.say(`Saved ${e.name}. The original is in the history.`)} />}</Modal>
    <Modal open={open?.t === 'record'} onClose={close} title={open?.t === 'record' ? open.row.name : ''}>{open?.t === 'record' && <RecordSheet row={ledger(st, open.row.budgetId, fmt).find((r) => r.id === open.row.id) ?? open.row} onDone={close} />}</Modal>
    <Modal wide open={open?.t === 'list'} onClose={close} title={open?.t === 'list' ? open.title : ''}>{open?.t === 'list' && <ul aria-label={open.title} className="-mx-2">{behind.map((r) => <li key={r.id}><Row r={r} where onOpen={() => act.record(r)} /></li>)}</ul>}</Modal>
    <Modal open={open?.t === 'entry'} onClose={close} title={open?.t === 'entry' ? ENTRY_TITLE[open.kind] : ''}>{open?.t === 'entry' && <EntryForm kind={open.kind} loanId={open.loanId} goalId={open.goalId} onDone={close} onSaved={act.say} />}</Modal>
    <Modal open={open?.t === 'plan'} onClose={close} title={open?.t === 'plan' ? (open.kind === 'goal' ? 'Savings goal' : 'Repeating payment') : ''}>{open?.t === 'plan' && <PlanForm kind={open.kind} initial={open.plan} onDone={close} onSaved={act.say} />}</Modal>
    <AnimatePresence>{toast && <motion.div key={toast.n} role="status" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} className="fixed inset-x-3 bottom-[max(92px,calc(env(safe-area-inset-bottom)+88px))] z-[75] mx-auto flex w-fit max-w-[min(560px,calc(100vw-24px))] items-center gap-3 rounded-full bg-ink px-5 py-3 text-[14px] text-bg shadow-lg lg:bottom-8"><span className="min-w-0">{toast.text}</span>{toast.undo && <button type="button" className="-my-2 min-h-10 shrink-0 font-semibold underline underline-offset-4" onClick={() => { const u = toast.undo!; setToast(null); void u().then(() => act.say('Put back.'), (e) => act.say(errorOf(e))) }}>Undo</button>}</motion.div>}</AnimatePresence>
  </div></ActContext.Provider></MotionConfig>
}
