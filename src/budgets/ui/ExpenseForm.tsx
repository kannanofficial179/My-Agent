import { useMemo, useRef, useState, type FormEvent } from 'react'
import { ImageIcon, Plus, Trash2, X } from 'lucide-react'
import { Button, cx } from '@/components/ui'
import { Field, inputCls } from '@/pa/forms'
import { compressImage } from '@/lib/image'
import { newId } from '@/lib/game'
import { allocate, finalTotal, lineTotal } from '../ledger'
import { activeMembers, dayOf, fmt, parseAmount, timeNow, toMajor } from '../logic'
import { readAmount } from '../calc'
import { CalcField } from './CalcField'
import { useBudgets, type ItemInput } from '../store'
import { DEFAULT_CATEGORIES, METHODS, type Budget, type BudgetExpense, type SplitMethod } from '../types'
import { setBudgetFocus } from '../focus'
import { Suggest } from './forms'

interface Row { k: string; name: string; qty: string; unit: string; price: string; shares: Record<string, string> }
const today = () => dayOf()
/** Not chosen yet: saving asks, instead of taking the money from the wrong person. */
const ASK = '?'
const num = (s: string) => { const v = Number(String(s).replace(',', '.')); return Number.isFinite(v) ? v : NaN }
const text = (minor: number | undefined, cur: string) => (minor === undefined ? '' : String(toMajor(minor, cur)))
const METHODS_SPLIT: { v: SplitMethod; label: string }[] = [{ v: 'equal', label: 'Equal' }, { v: 'custom', label: 'Amounts' }, { v: 'percent', label: 'Percent' }, { v: 'quantity', label: 'By quantity' }]
/** "50", "1,200.50" or "10%" of a base amount. */
const amountOrPercent = (raw: string, base: number, cur: string): number | null => { const t = raw.trim(); if (!t) return 0; if (t.endsWith('%')) { const p = num(t.slice(0, -1)); return Number.isFinite(p) && p >= 0 && p <= 100 ? Math.round((base * p) / 100) : null } const v = readAmount(t, cur); return 'error' in v ? null : v.minor }

/** One purchase: items, discount and charges, who paid the merchant, who shares it and how. Saved as a unit. */
export function ExpenseForm({ budget, initial, category: cat0, onDone, onSaved }: { budget: Budget; initial?: BudgetExpense; category?: string; onDone: () => void; onSaved?: (e: BudgetExpense) => void }) {
  const st = useBudgets(); const cur = budget.currency, c = (n: number) => fmt(n, cur)
  const ms = activeMembers(st.members.filter((m) => m.budgetId === budget.id)); const everyone = st.members.filter((m) => m.budgetId === budget.id)
  const cats = st.categories.filter((x) => x.budgetId === budget.id).sort((a, b) => a.order - b.order)
  const oldItems = initial ? st.items.filter((i) => i.expenseId === initial.id).sort((a, b) => a.order - b.order) : []
  const newKey = useRef(newId()); const [name, setName] = useState(initial?.name ?? ''); const [category, setCategory] = useState(initial ? cats.find((x) => x.id === initial.categoryId)?.name ?? '' : cat0 ?? '')
  const [date, setDate] = useState(initial?.date ?? today()); const [time, setTime] = useState(initial ? initial.time ?? '' : timeNow()); const [method, setMethod] = useState(initial?.method ?? ''); const [description, setDescription] = useState(initial?.description ?? '')
  const [rows, setRows] = useState<Row[]>(oldItems.map((i) => ({ k: i.id, name: i.name, qty: String(i.quantity), unit: i.unit ?? '', price: text(i.unitPrice, cur), shares: Object.fromEntries(Object.entries(i.shares ?? {}).map(([k, v]) => [k, String(v)])) })))
  const [manual, setManual] = useState(initial && !oldItems.length ? initial.calc ?? text(initial.subtotal, cur) : ''); const [discount, setDiscount] = useState(initial?.discount ? text(initial.discount, cur) : ''); const [charges, setCharges] = useState(initial?.charges ? text(initial.charges, cur) : '')
  const [multi, setMulti] = useState((initial?.payers.length ?? 0) > 1); const [payer, setPayer] = useState(initial?.payers.length === 1 ? initial.payers[0].memberId ?? '' : st.payments.some((p) => p.budgetId === budget.id && !p.voidedAt) ? '' : budget.selfId && ms.some((m) => m.id === budget.selfId) ? budget.selfId : ms.length === 1 ? ms[0].id : ASK)
  const [payRows, setPayRows] = useState<{ id: string; amount: string }[]>(initial && initial.payers.length > 1 ? initial.payers.map((p) => ({ id: p.memberId ?? '', amount: text(p.amount, cur) })) : [{ id: ms[0]?.id ?? '', amount: '' }, { id: ms[1]?.id ?? '', amount: '' }])
  const [method2, setMethod2] = useState<SplitMethod>(initial?.split.method ?? 'equal'); const [picked, setPicked] = useState<string[]>(initial?.split.participants ?? ms.map((m) => m.id))
  const [vals, setVals] = useState<Record<string, string>>(Object.fromEntries(Object.entries(initial?.split.values ?? {}).map(([k, v]) => [k, initial?.split.method === 'custom' ? text(v, cur) : String(v)])))
  const [receipt, setReceipt] = useState<string | null | undefined>(undefined); const shown = receipt === undefined ? st.receipts.find((r) => r.id === initial?.receiptId)?.image : receipt ?? undefined; const file = useRef<HTMLInputElement>(null)
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)

  const typed = manual.trim() ? readAmount(manual, cur) : null
  const lines = rows.map((r) => { const q = num(r.qty), p = parseAmount(r.price || '0', cur); return { q, p, total: p === null ? NaN : lineTotal(q, p) } })
  const subtotal = rows.length ? lines.reduce((s, l) => s + (Number.isFinite(l.total) ? l.total : 0), 0) : typed && !('error' in typed) ? typed.minor : 0
  const disc = amountOrPercent(discount, subtotal, cur), chg = amountOrPercent(charges, subtotal, cur)
  const total = disc === null || chg === null ? 0 : finalTotal(subtotal, disc, chg)
  const useMembers = everyone.length > 0
  const inputs = useMemo(() => {
    const values = Object.fromEntries(picked.map((id) => [id, method2 === 'custom' ? parseAmount(vals[id] || '0', cur) ?? NaN : num(vals[id] || '0')]))
    return { values, items: rows.map((r, i) => ({ total: Number.isFinite(lines[i].total) ? lines[i].total : 0, shares: Object.fromEntries(picked.map((id) => [id, num(r.shares[id] || '0') || 0])) })) }
  }, [picked, vals, rows, method2]) // eslint-disable-line react-hooks/exhaustive-deps
  const preview = useMemo(() => (total > 0 && useMembers && picked.length ? allocate({ total, subtotal, items: inputs.items, split: { method: method2, participants: picked, values: inputs.values } }, c) : null), [total, subtotal, inputs, method2, picked]) // eslint-disable-line react-hooks/exhaustive-deps
  const payTotal = payRows.reduce((s, r) => s + (parseAmount(r.amount || '0', cur) ?? 0), 0)

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('')
    if (disc === null || chg === null) return setErr('A discount or charge must be an amount, or a percentage such as 10%.')
    const items: ItemInput[] = []
    for (const [i, r] of rows.entries()) { const p = parseAmount(r.price || '0', cur); if (p === null) return setErr(`Item ${i + 1}: the price is not valid.`); items.push({ name: r.name, quantity: num(r.qty), unit: r.unit, unitPrice: p, shares: method2 === 'quantity' ? Object.fromEntries(picked.map((id) => [id, num(r.shares[id] || '0') || 0]).filter(([, v]) => (v as number) > 0)) : undefined }) }
    if (!rows.length && (!typed || 'error' in typed)) return setErr(typed && 'error' in typed && /[-+×÷*/x]/.test(manual.trim().slice(1)) ? typed.error : 'Enter the amount, or add the items.')
    if (useMembers && !multi && payer === ASK) return setErr('Choose who paid.')
    let payers = undefined as { memberId: string | null; amount: number }[] | undefined
    if (useMembers) { if (!multi) payers = payer ? [{ memberId: payer, amount: total }] : undefined; else { payers = payRows.filter((r) => r.amount.trim()).map((r) => ({ memberId: r.id || null, amount: parseAmount(r.amount, cur) ?? NaN })); if (!payers.length) return setErr('Enter what each payer paid.') } }
    setBusy(true)
    try {
      const saved = await st.saveExpense({
        id: initial?.id ?? newKey.current, baseUpdatedAt: initial?.updatedAt, budgetId: budget.id, category, name, date, items: rows.length ? items : undefined, subtotal: rows.length ? undefined : subtotal, calc: typed && !('error' in typed) ? typed.calc : undefined, time: time || undefined, discount: disc, charges: chg, payers,
        split: useMembers ? { method: method2, participants: picked, values: method2 === 'custom' || method2 === 'percent' ? inputs.values : undefined } : undefined, method, description, receipt,
      })
      setBudgetFocus({ budgetId: budget.id, categoryId: saved.categoryId, expenseId: saved.id }); onSaved?.(saved); onDone()
    } catch (x) { setErr(x instanceof Error ? x.message : 'That did not work.'); setBusy(false) }
  }
  const setRow = (k: string, p: Partial<Row>) => setRows(rows.map((r) => (r.k === k ? { ...r, ...p } : r)))
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])
  const nameOf = (id: string) => everyone.find((m) => m.id === id)?.name ?? '?'
  const small = cx(inputCls, 'h-9 px-2')

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Expense"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="What was it for?" className={inputCls} aria-label="Expense name" /></Field>
        <Field label="Category"><input value={category} onChange={(e) => setCategory(e.target.value)} list="exp-cats" placeholder="Pick or type a new one" className={inputCls} aria-label="Category" /></Field>
        <div className="grid grid-cols-[1.35fr_1fr] gap-2"><Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} aria-label="Expense date" /></Field><Field label="Time"><input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputCls} aria-label="Expense time" /></Field></div>
        <Field label="Paid with"><input value={method} onChange={(e) => setMethod(e.target.value)} list="exp-methods" placeholder="Cash, UPI, card…" className={inputCls} aria-label="Payment method" /></Field>
      </div>
      <Suggest id="exp-cats" values={[...cats.map((x) => x.name), ...(budget.kind === 'personal' ? [] : DEFAULT_CATEGORIES)]} /><Suggest id="exp-methods" values={[...METHODS, ...st.expenses.map((x) => x.method ?? '').filter(Boolean)]} />

      <section className="space-y-2" aria-label="Items">
        <div className="flex items-center justify-between"><h3 className="text-sm font-medium">Items</h3>
          <Button type="button" size="sm" icon={<Plus size={14} />} onClick={() => setRows([...rows, { k: newId(), name: '', qty: '1', unit: '', price: '', shares: {} }])}>Add item</Button></div>
        {rows.length === 0 ? <Field label="Amount"><CalcField value={manual} onChange={setManual} currency={cur} label="Expense amount" placeholder="500, or 5 × 100" /></Field> : (
          <ul className="space-y-2">{rows.map((r, i) => (
            <li key={r.k} className="rounded-2xl bg-surface-2/60 p-2.5">
              <div className="grid grid-cols-[1fr_auto] gap-2"><input value={r.name} onChange={(e) => setRow(r.k, { name: e.target.value })} placeholder="Item" aria-label={`Item ${i + 1} name`} className={small} />
                <button type="button" aria-label={`Remove item ${i + 1}`} onClick={() => setRows(rows.filter((x) => x.k !== r.k))} className="grid h-9 w-9 place-items-center rounded-full text-muted hover:text-bad"><Trash2 size={14} /></button></div>
              <div className="mt-2 grid grid-cols-[4.5rem_5rem_1fr_auto] items-center gap-2">
                <input inputMode="decimal" value={r.qty} onChange={(e) => setRow(r.k, { qty: e.target.value })} aria-label={`Item ${i + 1} quantity`} className={small} />
                <input value={r.unit} onChange={(e) => setRow(r.k, { unit: e.target.value })} placeholder="unit" aria-label={`Item ${i + 1} unit`} className={small} />
                <input inputMode="decimal" value={r.price} onChange={(e) => setRow(r.k, { price: e.target.value })} placeholder="price each" aria-label={`Item ${i + 1} unit price`} className={small} />
                <span className="min-w-[4.5rem] text-right text-sm tabular-nums" aria-label={`Item ${i + 1} total`}>{Number.isFinite(lines[i].total) ? c(lines[i].total) : '—'}</span></div>
              {method2 === 'quantity' && useMembers && <div className="mt-2 flex flex-wrap gap-2 border-t border-line pt-2">{picked.map((id) => <label key={id} className="flex items-center gap-1 text-xs text-muted">{nameOf(id)}<input inputMode="decimal" value={r.shares[id] ?? ''} onChange={(e) => setRow(r.k, { shares: { ...r.shares, [id]: e.target.value } })} placeholder="0" aria-label={`${nameOf(id)} units of item ${i + 1}`} className={cx(small, 'w-14')} /></label>)}</div>}
            </li>))}</ul>)}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Discount"><input value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="amount or 10%" className={inputCls} aria-label="Discount" /></Field>
          <Field label="Taxes, tip, fees"><input value={charges} onChange={(e) => setCharges(e.target.value)} placeholder="amount or 5%" className={inputCls} aria-label="Extra charges" /></Field>
        </div>
        <div className="flex items-baseline justify-between rounded-xl bg-accent/10 px-3 py-2"><span className="text-sm text-muted">{subtotal !== total ? `${c(subtotal)} − ${c(disc ?? 0)} + ${c(chg ?? 0)}` : 'Total'}</span><span className="text-lg font-semibold tabular-nums" aria-label="Final total">{c(total)}</span></div>
      </section>

      {useMembers && <>
        <section className="space-y-2" aria-label="Who paid">
          <div className="flex items-center justify-between"><h3 className="text-sm font-medium">Who paid the merchant</h3><button type="button" className="text-[12.5px] text-accent" onClick={() => setMulti(!multi)}>{multi ? 'One payer' : 'Several payers'}</button></div>
          {!multi ? <select value={payer} onChange={(e) => setPayer(e.target.value)} className={inputCls} aria-label="Paid by">{payer === ASK && <option value={ASK}>Choose who paid</option>}<option value="">Shared fund (not a person)</option>{ms.map((m) => <option key={m.id} value={m.id}>{m.name} (out of pocket)</option>)}</select> : (
            <div className="space-y-2">{payRows.map((r, i) => <div key={i} className="flex gap-2"><select value={r.id} onChange={(e) => setPayRows(payRows.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)))} className={cx(inputCls, 'min-w-0 flex-1')} aria-label={`Payer ${i + 1}`}><option value="">Shared fund</option>{ms.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
              <input inputMode="decimal" value={r.amount} onChange={(e) => setPayRows(payRows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} placeholder="paid" aria-label={`Payer ${i + 1} amount`} className={cx(inputCls, 'w-28')} /></div>)}
              <div className="flex items-center justify-between text-[12.5px]"><button type="button" className="text-accent" onClick={() => setPayRows([...payRows, { id: '', amount: '' }])}>Add payer</button><span className={cx(payTotal === total ? 'text-good' : 'text-muted')}>{c(payTotal)} of {c(total)}</span></div></div>)}
        </section>
        <section className="space-y-2" aria-label="Who shares">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-medium">Who shares it</h3>
            <div className="inline-flex rounded-full bg-surface-2 p-0.5" role="radiogroup" aria-label="Split method">{METHODS_SPLIT.map((o) => <button key={o.v} type="button" role="radio" aria-checked={method2 === o.v} disabled={o.v === 'quantity' && !rows.length} onClick={() => setMethod2(o.v)} className={cx('rounded-full px-2.5 py-1 text-[12.5px] font-medium disabled:opacity-40', method2 === o.v ? 'bg-bg shadow-sm' : 'text-muted')}>{o.label}</button>)}</div></div>
          <ul className="space-y-1.5">{ms.map((m) => { const on = picked.includes(m.id), share = preview && 'amounts' in preview ? preview.amounts[m.id] : undefined; return (
            <li key={m.id} className="flex items-center gap-2"><label className="flex min-w-0 flex-1 items-center gap-2 text-sm"><input type="checkbox" checked={on} onChange={() => toggle(m.id)} aria-label={`${m.name} shares this`} /><span className={cx('truncate', !on && 'text-muted line-through')}>{m.name}</span></label>
              {on && (method2 === 'custom' || method2 === 'percent') && <input inputMode="decimal" value={vals[m.id] ?? ''} onChange={(e) => setVals({ ...vals, [m.id]: e.target.value })} placeholder={method2 === 'percent' ? '%' : '0'} aria-label={`${m.name} ${method2 === 'percent' ? 'percentage' : 'amount'}`} className={cx(small, 'w-24')} />}
              <span className="w-24 text-right text-sm tabular-nums text-muted" aria-label={`${m.name} share`}>{on && share !== undefined ? c(share) : '—'}</span></li>) })}</ul>
          {preview && 'error' in preview && <p role="status" className="text-[13px] text-warn">{preview.error}</p>}
        </section>
      </>}

      <Field label="Description (optional)"><input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} aria-label="Description" /></Field>
      <div className="flex items-center gap-3">
        <input ref={file} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden aria-label="Receipt file" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setReceipt(await compressImage(f, 1000, 0.7)) } catch { setErr('That picture could not be added.') } e.target.value = '' }} />
        {shown ? <div className="relative"><img src={shown} alt="Receipt" className="h-16 w-16 rounded-xl object-cover" /><button type="button" aria-label="Remove receipt" onClick={() => setReceipt(null)} className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/60 text-white"><X size={12} /></button></div>
          : <Button type="button" size="sm" icon={<ImageIcon size={14} />} onClick={() => file.current?.click()}>Add receipt</Button>}
      </div>
      {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
      <div className="flex justify-end gap-2"><Button type="button" onClick={onDone}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{initial ? 'Save changes' : 'Add expense'}</Button></div>
    </form>
  )
}
