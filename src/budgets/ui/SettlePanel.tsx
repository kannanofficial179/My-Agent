import { useRef, useState, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Ban, Check, Handshake } from 'lucide-react'
import { Button, Empty, Modal, cx } from '@/components/ui'
import { Field, inputCls } from '@/pa/forms'
import { newId } from '@/lib/game'
import { setBudgetFocus } from '../focus'
import { debts, type Debt } from '../insight'
import { activeMembers, dayOf, fmt, parseAmount, toMajor } from '../logic'
import { useBudgets } from '../store'
import type { Budget, BudgetSettlement } from '../types'
import { Avatar, Bar, Glass, Money, Pills, Tag, dayLabel } from './bits'

export function SettleForm({ budget, from, to, amount, onDone }: { budget: Budget; from?: string; to?: string; amount?: number; onDone: () => void }) {
  const st = useBudgets(); const ms = st.members.filter((m) => m.budgetId === budget.id && (!m.removedAt || m.id === from || m.id === to)); const key = useRef(newId())
  const [f, setF] = useState(from ?? ms[0]?.id ?? ''); const [t, setT] = useState(to ?? ms.find((m) => m.id !== (from ?? ms[0]?.id))?.id ?? ''); const [amt, setAmt] = useState(amount ? String(toMajor(amount, budget.currency)) : '')
  const [date, setDate] = useState(dayOf()); const [ref, setRef] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [free, setFree] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); const a = parseAmount(amt, budget.currency); if (a === null) return setErr('Enter an amount above zero.'); if (free && !note.trim()) return setErr('Say why it is being let go.'); setBusy(true)
    try { await st.recordSettlement({ budgetId: budget.id, fromId: f, toId: t, amount: a, date, reference: free ? undefined : ref, note, waived: free || undefined, id: key.current }); onDone() } catch (x) { setErr(x instanceof Error ? x.message : 'That did not work.'); setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="space-y-3.5">
      <Pills value={free ? 'free' : 'paid'} options={[{ value: 'paid', label: 'Money was paid' }, { value: 'free', label: 'Let it go' }]} onChange={(v) => setFree(v === 'free')} label="How it was settled" />
      <p className="text-[13px] text-muted">{free ? 'The debt is cancelled for a reason you give. No money is counted as moved.' : 'Record money that has actually changed hands between two people. Nothing counts as settled until you record it here.'}</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={free ? 'Owed by' : 'Paid by'}><select value={f} onChange={(e) => setF(e.target.value)} className={inputCls} aria-label="Sender">{ms.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
        <Field label={free ? 'Owed to' : 'Received by'}><select value={t} onChange={(e) => setT(e.target.value)} className={inputCls} aria-label="Receiver">{ms.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
        <Field label="Amount"><input autoFocus inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} className={inputCls} aria-label="Settlement amount" /></Field>
        <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} aria-label="Settlement date" /></Field>
      </div>
      {!free && <Field label="Reference (optional)"><input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UPI or transaction reference" className={inputCls} aria-label="Reference" /></Field>}
      <Field label={free ? 'Reason' : 'Note (optional)'}><input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} aria-label="Note" /></Field>
      {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
      <div className="flex justify-end gap-2"><Button type="button" onClick={onDone}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{free ? 'Let it go' : 'Record settlement'}</Button></div>
    </form>
  )
}

const STATE: Record<Debt['state'], { tone: 'good' | 'warn' | 'muted'; text: string }> = { paid: { tone: 'good', text: 'Fully paid' }, partial: { tone: 'warn', text: 'Partly paid' }, pending: { tone: 'warn', text: 'Pending' }, cancelled: { tone: 'muted', text: 'Let go' } }
/** Who owes whom, how each debt came about, the fewest payments that would close them all, and every repayment recorded. */
export function SettlePanel({ budget: b, onRecord }: { budget: Budget; onRecord: (from?: string, to?: string, amount?: number) => void }) {
  const st = useBudgets(), s = st.summary(b.id)!, c = (n: number) => fmt(n, b.currency), name = (id: string) => st.members.find((m) => m.id === id)?.name ?? '?', [view, setView] = useState<'few' | 'each'>('few'), [voiding, setVoiding] = useState<BudgetSettlement | null>(null), [why, setWhy] = useState(''), [err, setErr] = useState('')
  const d = debts(st, b.id), history = st.settlements.filter((x) => x.budgetId === b.id).sort((x, y) => y.date.localeCompare(x.date) || y.createdAt - x.createdAt), left = s.transfers.reduce((n, t) => n + t.amount, 0), involved = d.pairs.length > 0 || history.length > 0, back = history.reduce((n, x) => n + (x.voidedAt ? 0 : x.amount), 0)
  if (activeMembers(st.members.filter((m) => m.budgetId === b.id)).length < 2) return <Empty icon={<Handshake size={24} />} title="Nothing to settle">Settling up needs at least two participants. Add people, then record who paid for each expense.</Empty>
  if (!involved) return <Empty icon={<Handshake size={24} />} title="No balances yet">Add an expense and choose who paid and who shares it.</Empty>
  return <div className="space-y-4">
    <Glass title={left ? `${c(left)} to settle` : 'Everyone is square'} aside={<Button size="sm" variant="primary" icon={<Handshake size={14} />} onClick={() => { setBudgetFocus({ budgetId: b.id }); onRecord() }}>Record settlement</Button>}>
      {left > 0 && back > 0 && <div className="mb-4"><Bar part={back / (back + left)} colour="var(--b3)" label={`${c(back)} settled so far`} className="!h-2.5" /><p className="mt-1.5 text-[13px] text-muted">{c(back)} settled so far</p></div>}
      {left === 0 ? <motion.p initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="flex items-center gap-2.5 rounded-2xl bg-good/10 p-3.5 text-[14px] text-good"><Check size={18} aria-hidden />Nothing left to settle.</motion.p> : <>
        <Pills value={view} options={[{ value: 'few', label: 'Fewest payments' }, { value: 'each', label: 'Debt by debt' }]} onChange={setView} label="How to show it" className="mb-3" />
        {view === 'few' ? <><ul aria-label="Suggested transfers"><AnimatePresence initial={false}>{s.transfers.map((t) => <motion.li key={`${t.from}-${t.to}`} layout exit={{ opacity: 0, x: 60 }} transition={{ duration: 0.35 }} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line py-3 first:border-0 first:pt-0"><Avatar name={name(t.from)} id={t.from} /><span className="min-w-0 flex-1 basis-32 text-[14.5px]"><b className="font-medium">{name(t.from)}</b> <span className="text-muted">pays</span> <b className="font-medium">{name(t.to)}</b></span><Money value={t.amount} currency={b.currency} className="text-[16px] font-semibold" /><Button size="sm" onClick={() => { setBudgetFocus({ budgetId: b.id }); onRecord(t.from, t.to, t.amount) }}>Record</Button></motion.li>)}</AnimatePresence></ul><p className="mt-2 text-[12.5px] text-muted">A suggestion only. Nothing is settled until you record it, and the original debts stay as they are.</p></>
          : <><ul aria-label="Debts">{d.pairs.map((p) => <li key={`${p.from}-${p.to}`} className="border-t border-line py-3 first:border-0 first:pt-0"><div className="flex items-center gap-3"><Avatar name={name(p.from)} id={p.from} /><span className="min-w-0 flex-1 text-[14.5px]"><b className="font-medium">{name(p.from)}</b> <span className="text-muted">owes</span> <b className="font-medium">{name(p.to)}</b></span><span className="font-semibold tabular-nums">{c(p.gross)}</span>{d.direct && <Tag tone={STATE[p.state].tone}>{STATE[p.state].text}</Tag>}</div>{d.direct && p.repaid > 0 && <div className="ml-12 mt-1.5"><Bar part={p.repaid / p.gross} colour="var(--b3)" label={`${c(p.repaid)} of ${c(p.gross)} repaid`} /><p className="mt-1 text-[12.5px] text-muted">{c(p.repaid)} repaid{p.left ? `, ${c(p.left)} left` : ''}</p></div>}</li>)}</ul><p className="mt-2 text-[12.5px] text-muted">{d.direct ? 'As the bills made them, before anything was simplified.' : 'As the bills made them. Some repayments took a shorter way, so what is left is shown under “Fewest payments”.'}</p></>}</>}
    </Glass>
    <Glass title="Each person"><ul aria-label="Balances" className="space-y-1">{s.balances.map((r) => <li key={r.member.id} className="flex items-center gap-3 py-1.5"><Avatar name={r.member.name} id={r.member.id} /><span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-medium">{r.member.name}{r.member.id === b.selfId && <span className="ml-1.5 text-[12.5px] font-normal text-muted">you</span>}</span><span className="block text-[12.5px] text-muted">paid {c(r.paid)}, own share {c(r.share)}</span></span><span className={cx('text-right text-[14px] font-semibold tabular-nums', r.net > 0 ? 'text-good' : r.net < 0 ? 'text-bad' : 'text-muted')}>{r.net === 0 ? 'Settled' : c(Math.abs(r.net))}{r.net !== 0 && <span className="block text-[12px] font-normal text-muted">{r.net > 0 ? 'gets back' : 'owes'}</span>}</span></li>)}</ul><p className="mt-2 text-[12.5px] text-muted">Counts only what people paid out of their own pocket. Money the shared fund paid is covered by contributions.</p></Glass>
    {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
    <Glass title="Settlement history">{history.length === 0 ? <p className="text-[14px] text-muted">No repayments recorded yet.</p> : <ul aria-label="Settlement history">{history.map((x) => <li key={x.id} className={cx('flex items-center gap-3 border-t border-line py-2.5 text-[14px] first:border-0', !!x.voidedAt && 'opacity-60')}><span className="min-w-0 flex-1"><span className={cx('block truncate', !!x.voidedAt && 'line-through')}>{x.waived ? `${name(x.toId)} let ${name(x.fromId)} off` : `${name(x.fromId)} paid ${name(x.toId)}`}</span><span className="block truncate text-[12.5px] text-muted">{[dayLabel(x.date, dayOf()), x.reference, x.note, x.voidReason && `cancelled: ${x.voidReason}`].filter(Boolean).join(', ')}</span></span><span className="font-medium tabular-nums">{c(x.amount)}</span>{x.voidedAt ? <Tag tone="muted">Cancelled</Tag> : <button type="button" aria-label={`Cancel the payment from ${name(x.fromId)} to ${name(x.toId)}`} title="Cancel" onClick={() => { setWhy(''); setVoiding(x) }} className="grid h-9 w-9 place-items-center rounded-full text-muted hover:text-bad"><Ban size={15} /></button>}</li>)}</ul>}</Glass>
    <Modal open={!!voiding} onClose={() => setVoiding(null)} title="Cancel this repayment?">{voiding && <div className="space-y-3 text-[14px]"><p className="text-muted">{name(voiding.fromId)}’s {c(voiding.amount)} to {name(voiding.toId)} stops counting, and the debt comes back. It stays in the history with your reason.</p><label className="block">Reason<input autoFocus value={why} onChange={(e) => setWhy(e.target.value)} aria-label="Reason" placeholder="Entered twice, wrong amount" className={cx(inputCls, 'mt-1.5')} /></label><div className="flex justify-end gap-2"><Button onClick={() => setVoiding(null)}>Keep it</Button><Button variant="danger" disabled={!why.trim()} onClick={() => { const v = voiding; setVoiding(null); void st.voidSettlement(v.id, why).catch((x: unknown) => setErr(x instanceof Error ? x.message : 'That did not work.')) }}>Cancel repayment</Button></div></div>}</Modal>
  </div>
}
