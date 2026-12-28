import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button, Modal, cx } from '@/components/ui'
import { Field, inputCls } from '@/pa/forms'
import { newId } from '@/lib/game'
import { activeMembers, dayOf, fmt, parseAmount, splitEvenly, toMajor } from '../logic'
import { useBudgets } from '../store'
import { CURRENCIES, DEFAULT_CATEGORIES, PURPOSES, type Budget } from '../types'

const msg = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.')
const today = () => dayOf()
const amountText = (minor: number | undefined, cur: string) => (minor === undefined ? '' : String(toMajor(minor, cur)))
const Err = ({ text }: { text: string }) => (text ? <p role="alert" className="text-[13px] text-bad">{text}</p> : null)
const Actions = ({ onCancel, busy, children }: { onCancel: () => void; busy?: boolean; children: ReactNode }) => (
  <div className="flex justify-end gap-2 pt-1"><Button type="button" onClick={onCancel}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{children}</Button></div>
)
/** Typed text is always accepted; the list only suggests the common ones and whatever was used before. */
export const Suggest = ({ id, values }: { id: string; values: string[] }) => <datalist id={id}>{[...new Set(values)].map((v) => <option key={v} value={v} />)}</datalist>
const names = (s: string) => s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean)

/** Create a budget, or edit its basics. Participants are optional and, when editing, managed from the budget itself. */
export function BudgetForm({ initial, onDone }: { initial?: Budget; onDone: (b?: Budget) => void }) {
  const st = useBudgets(); const [title, setTitle] = useState(initial?.title ?? ''); const [purpose, setPurpose] = useState(initial?.purpose ?? '')
  const [currency, setCurrency] = useState(initial?.currency ?? 'INR'); const [total, setTotal] = useState(initial?.total ? amountText(initial.total, initial.currency) : '')
  const [date, setDate] = useState(initial?.date ?? ''); const [endDate, setEndDate] = useState(initial?.endDate ?? ''); const [startCats, setStartCats] = useState(true); const [me, setMe] = useState(-1); const [description, setDescription] = useState(initial?.description ?? '')
  const [people, setPeople] = useState(''); const [split, setSplit] = useState<'equal' | 'custom'>('equal'); const [shares, setShares] = useState<Record<string, string>>({}); const [loose, setLoose] = useState(false)
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [ask, setAsk] = useState(false)
  const list = useMemo(() => names(people), [people]); const amt = parseAmount(total, currency)
  const count = initial ? activeMembers(st.members.filter((m) => m.budgetId === initial.id)).length : 0
  const used = st.budgets.map((b) => b.purpose)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); if (total.trim() && amt === null) return setErr('Enter a total above zero, or leave it empty.')
    if (initial && !ask && amt !== null && amt !== initial.total && initial.split === 'equal' && count) { setAsk(true); return }
    setBusy(true)
    try {
      if (initial) { await st.updateBudget(initial.id, { title, purpose, ...(amt === initial.total || (amt === null && !initial.total) ? {} : { total: amt }), currency, date, endDate, description }); onDone(initial) }
      else {
        const parsed = split === 'custom' ? list.map((n) => parseAmount(shares[n] ?? '0', currency) ?? (shares[n]?.trim() && shares[n].trim() !== '0' ? NaN : 0)) : undefined
        onDone(await st.createBudget({ title, purpose, total: amt ?? undefined, currency, date, endDate, description, members: list, split: list.length && amt !== null ? split : 'equal', shares: amt !== null ? parsed : undefined, allowUnallocated: loose, categories: startCats ? [...DEFAULT_CATEGORIES] : [], selfIndex: me >= 0 ? me : undefined }))
      }
    } catch (x) { setErr(msg(x)); setBusy(false); setAsk(false) }
  }
  const per = amt !== null && count ? splitEvenly(amt, count)[0] : 0
  return (
    <form onSubmit={submit} className="space-y-3.5">
      <Field label="Title"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What is this budget for?" className={inputCls} aria-label="Budget title" /></Field>
      <div className="grid gap-3">
        <Field label="Purpose"><input value={purpose} onChange={(e) => setPurpose(e.target.value)} list="budget-purposes" placeholder="Personal, Travel, or your own" className={inputCls} aria-label="Purpose" /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts (optional)"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} aria-label="Start date" /></Field>
        <Field label="Ends (optional)"><input type="date" value={endDate} min={date || undefined} onChange={(e) => setEndDate(e.target.value)} className={inputCls} aria-label="End date" /></Field>
      </div>
      <Suggest id="budget-purposes" values={[...PURPOSES, ...used]} />
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <Field label="Budget amount (optional)"><input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="Leave empty to only track spending" className={inputCls} aria-label="Total amount" /></Field>
        <Field label="Currency"><select value={currency} onChange={(e) => setCurrency(e.target.value)} className={cx(inputCls, 'w-auto')} aria-label="Currency">{Object.entries(CURRENCIES).map(([k, v]) => <option key={k} value={k}>{k} {v.symbol.trim()}</option>)}</select></Field>
      </div>
      <Field label="Description (optional)"><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={cx(inputCls, 'h-auto py-2')} aria-label="Description" /></Field>
      {!initial && <>
        <Field label="Participants (optional)"><textarea value={people} onChange={(e) => setPeople(e.target.value)} rows={3} placeholder="Leave empty for a budget just for you. One name per line, or separated by commas." className={cx(inputCls, 'h-auto py-2')} aria-label="Participants" /></Field>
        {list.length > 0 && <Field label="Which one is you? (optional)"><select value={me} onChange={(e) => setMe(Number(e.target.value))} className={inputCls} aria-label="Which participant is you"><option value={-1}>Not listed</option>{list.map((n, i) => <option key={n} value={i}>{n}</option>)}</select></Field>}
        <label className="flex items-center gap-2 text-[13px] text-muted"><input type="checkbox" checked={startCats} onChange={(e) => setStartCats(e.target.checked)} /> Start with common categories ({DEFAULT_CATEGORIES.slice(0, 4).join(', ')}…). You can change them any time.</label>
        {list.length > 0 && amt !== null && <>
          <div className="flex items-center justify-between gap-3 text-[13px]"><span className="text-muted">Contributions</span>
            <div className="inline-flex rounded-full bg-surface-2 p-0.5" role="radiogroup" aria-label="Split">{(['equal', 'custom'] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={split === k} onClick={() => setSplit(k)} className={cx('rounded-full px-3 py-1 font-medium', split === k ? 'bg-bg shadow-sm' : 'text-muted')}>{k === 'equal' ? 'Equal' : 'Custom'}</button>)}</div></div>
          {split === 'equal' ? <p className="text-[13px] text-muted">{amt !== null ? `${fmt(splitEvenly(amt, list.length)[0], currency)} each${splitEvenly(amt, list.length).some((x, _, a) => x !== a[0]) ? ' (the odd amount goes to the first people, so it adds up exactly)' : ''}` : 'Enter a total to see each share.'}</p> : (
            <div className="space-y-2">{list.map((n) => <div key={n} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-sm">{n}</span><input inputMode="decimal" value={shares[n] ?? ''} onChange={(e) => setShares({ ...shares, [n]: e.target.value })} placeholder="0" aria-label={`Target for ${n}`} className={cx(inputCls, 'w-32')} /></div>)}
              <label className="flex items-center gap-2 text-[13px] text-muted"><input type="checkbox" checked={loose} onChange={(e) => setLoose(e.target.checked)} /> Targets may add up to less than the total</label></div>)}
        </>}
      </>}
      {ask && amt !== null && <p className="rounded-xl bg-accent/10 p-3 text-[13px]">Each of the {count} participants will now owe {fmt(per, currency)}. Payments already recorded stay exactly as they are.</p>}
      <Err text={err} /><Actions onCancel={() => onDone()} busy={busy}>{initial ? (ask ? 'Save and recalculate' : 'Save') : 'Create budget'}</Actions>
    </form>
  )
}

/** One payment from a participant. The id is made once per open form, so a double tap records it once. */
export function PaymentForm({ budget, memberId, remaining, onDone }: { budget: Budget; memberId?: string; remaining?: number; onDone: () => void }) {
  const st = useBudgets(); const id = useRef(newId()); const ms = activeMembers(st.members.filter((m) => m.budgetId === budget.id))
  const [who, setWho] = useState(memberId ?? ms[0]?.id ?? ''); const [amount, setAmount] = useState(remaining ? amountText(remaining, budget.currency) : ''); const [date, setDate] = useState(today()); const [note, setNote] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); const a = parseAmount(amount, budget.currency); if (a === null) return setErr('Enter an amount above zero.'); setBusy(true)
    try { await st.recordPayment({ budgetId: budget.id, memberId: who, amount: a, note, id: id.current, at: new Date(`${date}T12:00:00`).getTime() || Date.now() }); onDone() } catch (x) { setErr(msg(x)); setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="space-y-3.5">
      <Field label="Who paid"><select value={who} onChange={(e) => { setWho(e.target.value); setAmount('') }} className={inputCls} aria-label="Participant">{ms.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Amount (${CURRENCIES[budget.currency]?.symbol.trim() ?? budget.currency})`}><input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputCls} aria-label="Payment amount" /></Field>
        <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} aria-label="Payment date" /></Field>
      </div>
      <Field label="Note (optional)"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="UPI, cash, first half…" className={inputCls} aria-label="Note" /></Field>
      <Err text={err} /><Actions onCancel={onDone} busy={busy}>Record payment</Actions>
    </form>
  )
}

/** Add, rename and remove participants, and choose equal or custom targets. Adding to an equal split asks first. */
export function ParticipantsModal({ budget, open, onClose }: { budget: Budget; open: boolean; onClose: () => void }) {
  const st = useBudgets(); const ms = activeMembers(st.members.filter((m) => m.budgetId === budget.id))
  const [name, setName] = useState(''); const [target, setTarget] = useState(''); const [err, setErr] = useState(''); const [confirm, setConfirm] = useState(false)
  const [edit, setEdit] = useState<Record<string, string>>({}); const [loose, setLoose] = useState(budget.allowUnallocated)
  const run = async (f: () => Promise<unknown>) => { setErr(''); try { await f(); return true } catch (x) { setErr(msg(x)); return false } }
  const add = async () => { if (await run(() => st.addMember(budget.id, name, budget.split === 'custom' ? parseAmount(target, budget.currency) ?? 0 : undefined))) { setName(''); setTarget(''); setConfirm(false) } }
  const before = ms.length ? splitEvenly(budget.total, ms.length)[0] : null, after = splitEvenly(budget.total, ms.length + 1)[0]
  const saveTargets = () => run(() => st.setSplit(budget.id, 'custom', Object.fromEntries(ms.map((m) => [m.id, edit[m.id] !== undefined ? parseAmount(edit[m.id], budget.currency) ?? 0 : m.share ?? 0])), loose))
  return (
    <Modal open={open} onClose={onClose} title="Participants" wide>
      <div className="space-y-4">
        {budget.total > 0 && <div className="flex items-center justify-between gap-3 text-[13px]"><span className="text-muted">Contributions</span>
          <div className="inline-flex rounded-full bg-surface-2 p-0.5" role="radiogroup" aria-label="Split">{(['equal', 'custom'] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={budget.split === k} onClick={() => void run(() => st.setSplit(budget.id, k))} className={cx('rounded-full px-3 py-1 font-medium', budget.split === k ? 'bg-bg shadow-sm' : 'text-muted')}>{k === 'equal' ? 'Equal' : 'Custom targets'}</button>)}</div></div>}
        {ms.length === 0 ? <p className="text-sm text-muted">No participants. This budget is just for you. Add people if others contribute to it.</p> : (
          <ul className="space-y-2">{ms.map((m) => (
            <li key={m.id} className="flex items-center gap-2">
              <input defaultValue={m.name} aria-label={`Name of ${m.name}`} onBlur={(e) => e.target.value.trim() !== m.name && void run(() => st.renameMember(m.id, e.target.value))} className={cx(inputCls, 'min-w-0 flex-1')} />
              {budget.split === 'custom' && <input inputMode="decimal" aria-label={`Target for ${m.name}`} value={edit[m.id] ?? amountText(m.share ?? 0, budget.currency)} onChange={(e) => setEdit({ ...edit, [m.id]: e.target.value })} className={cx(inputCls, 'w-28')} />}
              <button type="button" aria-pressed={budget.selfId === m.id} aria-label={`${m.name} is me`} title="This is me" onClick={() => void run(() => st.setSelf(budget.id, budget.selfId === m.id ? null : m.id))} className={cx('shrink-0 rounded-full px-2.5 py-1 text-[12px] font-medium', budget.selfId === m.id ? 'bg-accent/15 text-accent' : 'bg-surface-2 text-muted')}>Me</button>
              <button type="button" aria-label={`Remove ${m.name}`} onClick={() => void run(() => st.removeMember(m.id))} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-bad"><Trash2 size={15} /></button>
            </li>))}</ul>)}
        {budget.split === 'custom' && ms.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-[13px] text-muted"><input type="checkbox" checked={loose} onChange={(e) => setLoose(e.target.checked)} /> Targets may add up to less than the total</label><Button size="sm" onClick={() => void saveTargets()}>Save targets</Button></div>}
        <div className="border-t border-line pt-3">
          <div className="flex gap-2"><input value={name} onChange={(e) => { setName(e.target.value); setConfirm(false) }} placeholder="Add a participant" aria-label="New participant" className={cx(inputCls, 'min-w-0 flex-1')} />
            {budget.split === 'custom' && <input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Target" aria-label="New participant target" className={cx(inputCls, 'w-28')} />}
            <Button variant="primary" disabled={!name.trim()} icon={<Plus size={15} />} onClick={() => (budget.total && budget.split === 'equal' && ms.length && !confirm ? setConfirm(true) : void add())}>{confirm ? 'Confirm' : 'Add'}</Button></div>
          {confirm && before !== null && <p className="mt-2 rounded-xl bg-accent/10 p-3 text-[13px]">Adding {name.trim()} changes everyone’s share from {fmt(before, budget.currency)} to {fmt(after, budget.currency)}. Payments already recorded are not changed.</p>}
        </div>
        <Err text={err} />
        <div className="flex justify-end"><Button variant="primary" onClick={onClose}>Done</Button></div>
      </div>
    </Modal>
  )
}
