import { useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Ban, Handshake } from 'lucide-react'
import { Badge, Button, Empty, Modal, cx } from '@/components/ui'
import { ConfirmModal } from '@/games/shared/ui'
import { Field, inputCls } from '@/pa/forms'
import { newId } from '@/lib/game'
import { setBudgetFocus } from '../focus'
import { activeMembers, fmt, parseAmount, toMajor } from '../logic'
import { useBudgets } from '../store'
import type { Budget, BudgetSettlement } from '../types'
import { CountUp } from './CountUp'

function SettleForm({ budget, from, to, amount, onDone }: { budget: Budget; from?: string; to?: string; amount?: number; onDone: () => void }) {
  const st = useBudgets(); const ms = st.members.filter((m) => m.budgetId === budget.id && (!m.removedAt || m.id === from || m.id === to)); const key = useRef(newId())
  const [f, setF] = useState(from ?? ms[0]?.id ?? ''); const [t, setT] = useState(to ?? ms.find((m) => m.id !== (from ?? ms[0]?.id))?.id ?? ''); const [amt, setAmt] = useState(amount ? String(toMajor(amount, budget.currency)) : '')
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10)); const [ref, setRef] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); const a = parseAmount(amt, budget.currency); if (a === null) return setErr('Enter an amount above zero.'); setBusy(true)
    try { await st.recordSettlement({ budgetId: budget.id, fromId: f, toId: t, amount: a, date, reference: ref, note, id: key.current }); onDone() } catch (x) { setErr(x instanceof Error ? x.message : 'That did not work.'); setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="space-y-3.5">
      <p className="text-[13px] text-muted">Record money that has actually changed hands between two people. Nothing counts as settled until you record it here.</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Paid by"><select value={f} onChange={(e) => setF(e.target.value)} className={inputCls} aria-label="Sender">{ms.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
        <Field label="Received by"><select value={t} onChange={(e) => setT(e.target.value)} className={inputCls} aria-label="Receiver">{ms.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
        <Field label="Amount"><input autoFocus inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} className={inputCls} aria-label="Settlement amount" /></Field>
        <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} aria-label="Settlement date" /></Field>
      </div>
      <Field label="Reference (optional)"><input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UPI or transaction reference" className={inputCls} aria-label="Reference" /></Field>
      <Field label="Note (optional)"><input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} aria-label="Note" /></Field>
      {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
      <div className="flex justify-end gap-2"><Button type="button" onClick={onDone}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>Record settlement</Button></div>
    </form>
  )
}

/** Who owes whom, the shortest way to settle, and every settlement recorded. */
export function SettlePanel({ budget: b }: { budget: Budget }) {
  const st = useBudgets(); const s = st.summary(b.id)!, c = (n: number) => fmt(n, b.currency); const name = (id: string) => st.members.find((m) => m.id === id)?.name ?? '?'
  const [form, setForm] = useState<null | { from?: string; to?: string; amount?: number }>(null); const [voiding, setVoiding] = useState<BudgetSettlement | null>(null); const [err, setErr] = useState('')
  const history = st.settlements.filter((x) => x.budgetId === b.id).sort((x, y) => y.at - x.at || y.createdAt - x.createdAt)
  const involved = s.balances.length > 1 || s.balances.some((x) => x.paid || x.sent || x.received)
  if (activeMembers(st.members.filter((m) => m.budgetId === b.id)).length < 2) return <Empty icon={<Handshake size={24} />} title="Nothing to settle">Settling up needs at least two participants. Add people, then record who paid for each expense.</Empty>
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2"><h3 className="flex-1 text-sm font-medium">Who owes whom</h3><Button size="sm" variant="primary" icon={<Handshake size={14} />} onClick={() => setForm({})}>Record settlement</Button></div>
      <p className="text-xs text-muted">Counts only what people paid out of their own pocket. Money the shared fund paid is covered by contributions and never appears here.</p>
      {!involved ? <Empty title="No balances yet">Add an expense and choose who paid and who shares it.</Empty> : <>
        <ul className="space-y-2" aria-label="Balances">{s.balances.map((r) => (
          <li key={r.member.id} className="rounded-2xl border border-line bg-surface p-3.5">
            <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-medium">{r.member.name}{r.member.id === b.selfId && <span className="ml-1.5 text-xs font-normal text-muted">you</span>}</span>
              {r.net === 0 ? <Badge tone="good">Settled</Badge> : r.net > 0 ? <Badge tone="good">Gets back <CountUp value={r.net} currency={b.currency} /></Badge> : <Badge tone="bad">Owes <CountUp value={-r.net} currency={b.currency} /></Badge>}</div>
            <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[12.5px] text-muted sm:grid-cols-4">
              <div><dt className="inline">Paid </dt><dd className="inline tabular-nums text-ink">{c(r.paid)}</dd></div><div><dt className="inline">Share </dt><dd className="inline tabular-nums text-ink">{c(r.share)}</dd></div>
              <div><dt className="inline">Reimbursed out </dt><dd className="inline tabular-nums text-ink">{c(r.sent)}</dd></div><div><dt className="inline">Reimbursed in </dt><dd className="inline tabular-nums text-ink">{c(r.received)}</dd></div></dl>
          </li>))}</ul>
        <div><h3 className="mb-2 text-sm font-medium">Suggested transfers</h3>
          {s.transfers.length === 0 ? <p className="rounded-xl bg-good/10 p-3 text-sm text-good">Everyone is square. Nothing left to settle.</p> : <ul className="space-y-1.5" aria-label="Suggested transfers">{s.transfers.map((t) => (
            <li key={`${t.from}-${t.to}`} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-sm"><span className="min-w-0 truncate">{name(t.from)}</span><ArrowRight size={14} className="shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate">{name(t.to)}</span><span className="font-medium tabular-nums">{c(t.amount)}</span>
              <Button size="sm" onClick={() => { setBudgetFocus({ budgetId: b.id }); setForm({ from: t.from, to: t.to, amount: t.amount }) }}>Record</Button></li>))}</ul>}
          <p className="mt-1.5 text-xs text-muted">Suggestions only: they are not settled until you record them.</p></div></>}
      {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
      <div><h3 className="mb-2 text-sm font-medium">Settlement history</h3>
        {history.length === 0 ? <p className="text-sm text-muted">No settlements recorded yet.</p> : <ul className="space-y-1.5" aria-label="Settlement history">{history.map((x) => (
          <li key={x.id} className={cx('flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-sm', !!x.voidedAt && 'opacity-60')}>
            <span className="w-14 shrink-0 text-xs text-muted">{x.date.slice(5)}</span><span className={cx('min-w-0 flex-1 truncate', !!x.voidedAt && 'line-through')}>{name(x.fromId)} → {name(x.toId)}{x.reference ? ` · ${x.reference}` : x.note ? ` · ${x.note}` : ''}</span>
            <span className="tabular-nums">{c(x.amount)}</span>{x.voidedAt ? <Badge>Voided</Badge> : <button aria-label={`Void settlement from ${name(x.fromId)} to ${name(x.toId)}`} title="Void" onClick={() => setVoiding(x)} className="grid h-7 w-7 place-items-center rounded-full text-muted hover:text-bad"><Ban size={14} /></button>}</li>))}</ul>}</div>
      <Modal open={!!form} onClose={() => setForm(null)} title="Record settlement">{form && <SettleForm key={`${form.from}-${form.to}`} budget={b} from={form.from} to={form.to} amount={form.amount} onDone={() => setForm(null)} />}</Modal>
      <ConfirmModal open={!!voiding} title="Void this settlement?" body={voiding ? `${name(voiding.fromId)}’s ${c(voiding.amount)} to ${name(voiding.toId)} stops counting, and the balance comes back. It stays in the history, marked as voided.` : ''} confirm="Void settlement" danger onClose={() => setVoiding(null)} onConfirm={() => { if (voiding) void st.voidSettlement(voiding.id).catch((x: unknown) => setErr(x instanceof Error ? x.message : 'That did not work.')) }} />
    </div>
  )
}
