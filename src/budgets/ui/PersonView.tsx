import { useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowLeft, HandCoins } from 'lucide-react'
import { Button, Empty, cx } from '@/components/ui'
import { inputCls } from '@/pa/forms'
import { debts, ledger, personStats } from '../insight'
import { fmt } from '../logic'
import { useBudgets } from '../store'
import type { Budget } from '../types'
import { useAct } from './act'
import { Avatar, Glass, Money, Rosette, Tag, errorOf, hueOf, rise } from './bits'
import { Row } from './Ledger'

/** One person in one budget: what they paid, what was theirs, and what is still between them and the others. */
export function PersonView({ budget: b, memberId, onBack, onSettle }: { budget: Budget; memberId: string; onBack: () => void; onSettle: (from: string, to: string, amount: number) => void }) {
  const st = useBudgets(), act = useAct(), p = personStats(st, b.id, memberId), c = (n: number) => fmt(n, b.currency), name = (id: string) => st.members.find((m) => m.id === id)?.name ?? '?', [alias, setAlias] = useState((p?.member.aliases ?? []).join(', '))
  if (!p) return <Empty title="That person is not here any more"><Button onClick={onBack}>Back</Button></Empty>
  const open = debts(st, b.id).open.filter((o) => o.from === memberId || o.to === memberId), rows = ledger(st, b.id, fmt).filter((r) => r.people.includes(memberId)), me = b.selfId === memberId, hue = hueOf(memberId), top = Math.max(1, p.paid, p.share)
  const save = () => { const list = alias.split(',').map((x) => x.trim()).filter(Boolean); if (list.join() !== (p.member.aliases ?? []).join()) void st.setAliases(memberId, list).then(() => act.say('Saved. Bobo knows those names now.'), (e) => act.say(errorOf(e))) }
  return <div className="space-y-4" data-testid="person-view">
    <motion.section {...rise(0)} className="b-glass relative overflow-hidden p-5 sm:p-6"><span className="absolute -right-12 -top-12" style={{ color: hue }}><Rosette seed={memberId} size={210} draw className="opacity-35" /></span>
      <div className="relative flex items-center gap-3"><button type="button" aria-label="Back to people" onClick={onBack} className="grid h-10 w-10 place-items-center rounded-full text-muted hover:bg-surface-2"><ArrowLeft size={17} /></button><Avatar name={p.member.name} id={memberId} size={52} /><div className="min-w-0"><h3 className="truncate text-[22px] font-semibold">{p.member.name}</h3><p className="text-[13px] text-muted">{me ? 'This is you' : p.member.removedAt ? 'No longer in this budget' : b.title}</p></div></div>
      <div className="relative mt-5"><p className="text-[14px] text-muted">{p.net > 0 ? 'Gets back' : p.net < 0 ? 'Still owes' : 'Balance'}</p><span className={cx('block text-[38px] font-semibold leading-tight tracking-[-0.03em]', p.net > 0 ? 'text-good' : p.net < 0 && 'text-bad')}>{p.net ? <Money value={Math.abs(p.net)} currency={b.currency} /> : 'All settled'}</span></div>
      <div className="relative mt-4 space-y-2 text-[13.5px]">{[['Paid for the group and themselves', p.paid, 'var(--b1)'], ['Their own share of it', p.share, 'var(--b2)']].map(([l, v, col]) => <div key={l as string}><div className="flex justify-between"><span className="text-muted">{l}</span><b className="font-semibold tabular-nums">{c(v as number)}</b></div><div className="mt-1 h-2"><motion.div className="h-full rounded-r-[4px]" style={{ background: col as string }} initial={{ width: 0 }} animate={{ width: `${((v as number) / top) * 100}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} /></div></div>)}</div></motion.section>
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Glass title="In detail"><dl className="space-y-2 text-[14px]">{([['Bills only for them', p.personal], ['Their part of shared bills', p.shared], ['Owed to others, from all bills', p.owed], ['Others owe them, from all bills', p.owedToThem], ['Already repaid', p.repaid], ['Already received back', p.received], ...(p.contributed ? [['Put into the shared fund', p.contributed]] : [])] as [string, number][]).map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-muted">{k}</dt><dd className="font-medium tabular-nums">{c(v)}</dd></div>)}</dl>{p.state !== 'none' && <div className="mt-3"><Tag tone={p.state === 'paid' ? 'good' : 'warn'}>{{ paid: 'Fully repaid', partial: 'Partly repaid', pending: 'Nothing repaid yet', cancelled: 'Let go' }[p.state]}</Tag></div>}</Glass>
      <div className="space-y-4">{open.length > 0 && <Glass title="Still open"><ul className="space-y-1.5">{open.map((o) => { const other = o.from === memberId ? o.to : o.from; return <li key={other} className="flex items-center gap-3 text-[14px]"><Avatar name={name(other)} id={other} size={32} /><span className="min-w-0 flex-1">{o.from === memberId ? <>Owes {name(other)}</> : <>{name(other)} owes</>} <b className="font-semibold tabular-nums">{c(o.amount)}</b></span><Button size="sm" icon={<HandCoins size={14} />} onClick={() => onSettle(o.from, o.to, o.amount)}>Record</Button></li> })}</ul></Glass>}
        {!p.member.removedAt && <Glass title="Other names">{!me && <button type="button" onClick={() => void st.setSelf(b.id, memberId).then(() => act.say(`Got it: you are ${p.member.name} here.`))} className="mb-3 min-h-10 text-[13.5px] font-medium text-accent">This is me</button>}<label className="block text-[13px] text-muted">Nicknames Bobo should understand, separated by commas<input value={alias} onChange={(e) => setAlias(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} aria-label="Other names" placeholder="Dura, Durai anna" className={cx(inputCls, 'mt-1.5')} /></label></Glass>}</div></div>
    <Glass title="History">{rows.length ? <ul className="-mx-2" aria-label={`History of ${p.member.name}`}>{rows.map((r) => <li key={r.id}><Row r={r} onOpen={() => act.record(r)} /></li>)}</ul> : <p className="text-[14px] text-muted">Nothing recorded with {p.member.name} yet.</p>}</Glass>
  </div>
}
