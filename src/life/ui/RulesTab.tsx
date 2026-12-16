import { askConfirm } from '../../components/Dialogs'

import { fromRules } from '@/share/serialize'
import { ShareIcon } from '@/share/ui/ShareButton'
import { useEffect, useMemo, useState } from 'react'
import { Archive, Check, CircleSlash, Flame, Image as ImageIcon, Pause, Pencil, Play, Plus, ShieldCheck, Trash2, X } from 'lucide-react'
import { Badge, Button, Card, Empty, Modal, Segmented, cx } from '@/components/ui'
import { addDays, dateKey, parseKey } from '@/pa/logic'
import { useNow } from '@/pa/hooks'
import { usePagePublish } from '@/agent/page/context'
import { adherence, bestStreak, mostMissed, ruleDueOn, streak, weekCells } from '../logic'
import { useLife } from '../store'
import type { PersonalRule, RuleEntry, RuleStatus } from '../types'
import { BackgroundSection } from './BackgroundSection'
import { PRIORITY_LABEL, describeSchedule, errorText } from './common'
import { RuleForm } from './RuleForm'

const DOT: Record<RuleEntry['status'], string> = { followed: 'bg-good', missed: 'bg-warn', skipped: 'bg-muted/50' }
const pct = (r: number | null) => (r === null ? '—' : `${Math.round(r * 100)}%`)

function WeekDots({ rule, entries, today }: { rule: PersonalRule; entries: RuleEntry[]; today: string }) {
  return (
    <div className="flex gap-1" role="img" aria-label="Last seven days">
      {weekCells(rule, entries, today).map((c) => (
        <span key={c.date} title={`${c.date}: ${c.status ?? (c.due ? 'not marked' : 'not due')}`} className={cx('h-2.5 w-2.5 rounded-full', c.status ? DOT[c.status] : c.due ? 'border border-line bg-transparent' : 'bg-surface-3 opacity-50')} />
      ))}
    </div>
  )
}

function RuleCard({ rule, entries, today, onOpen }: { rule: PersonalRule; entries: RuleEntry[]; today: string; onOpen: () => void }) {
  const mine = useMemo(() => entries.filter((e) => e.ruleId === rule.id), [entries, rule.id])
  const todayEntry = mine.find((e) => e.date === today)
  const due = ruleDueOn(rule, today)
  const run = streak(rule, mine, today)
  const [err, setErr] = useState('')
  const mark = (s: RuleEntry['status']) => useLife.getState().markRule(rule.id, today, s).catch((e) => setErr(errorText(e)))
  return (
    <Card className={cx('flex flex-col gap-3 p-4', rule.status !== 'active' && 'opacity-75')}>
      <button onClick={onOpen} className="flex min-w-0 items-start justify-between gap-3 text-left" aria-label={`Open rule ${rule.title}`}>
        <div className="min-w-0"><div className="line-clamp-2 break-words text-[15px] font-semibold">{rule.title}</div><div className="mt-0.5 text-[12.5px] text-muted">{rule.category} · {describeSchedule(rule.frequency, rule.days)}</div></div>
        <div className="flex shrink-0 items-center gap-2">{rule.priority === 'high' && <Badge tone="gold">High</Badge>}{run > 0 && <span className="flex items-center gap-1 text-[13px] font-medium text-accent"><Flame size={14} />{run}</span>}</div>
      </button>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <WeekDots rule={rule} entries={mine} today={today} />
        {rule.status === 'active' && due ? (
          <div className="flex gap-1.5" role="group" aria-label={`Today for ${rule.title}`}>
            <Button size="sm" variant={todayEntry?.status === 'followed' ? 'primary' : 'soft'} onClick={() => mark('followed')} aria-pressed={todayEntry?.status === 'followed'} icon={<Check size={14} />}>Followed</Button>
            <Button size="sm" variant={todayEntry?.status === 'missed' ? 'primary' : 'ghost'} onClick={() => mark('missed')} aria-pressed={todayEntry?.status === 'missed'}>Missed</Button>
            <Button size="sm" variant={todayEntry?.status === 'skipped' ? 'primary' : 'ghost'} onClick={onOpen} aria-label="Skip today with a reason" icon={<CircleSlash size={14} />} />
          </div>
        ) : <span className="text-[12.5px] text-muted">{rule.status === 'paused' ? (rule.pausedUntil ? `Paused until ${rule.pausedUntil}` : 'Paused') : rule.status === 'active' ? 'Not due today' : rule.status[0].toUpperCase() + rule.status.slice(1)}</span>}
      </div>
      {err && <p role="alert" className="text-xs text-bad">{err}</p>}
    </Card>
  )
}

function RuleDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const rule = useLife((s) => s.rules.find((r) => r.id === id)); const entries = useLife((s) => s.ruleEntries)
  const today = dateKey(useNow(60000)); const [edit, setEdit] = useState(false); const [reason, setReason] = useState(''); const [err, setErr] = useState(''); const [days, setDays] = useState('3')
  const mine = useMemo(() => entries.filter((e) => e.ruleId === id).sort((a, b) => b.date.localeCompare(a.date)), [entries, id])
  if (!rule) return null
  const L = useLife.getState()
  const run = (p: Promise<unknown>) => p.then(() => setErr('')).catch((e) => setErr(errorText(e)))
  const week = adherence(rule, mine, addDays(today, -6), today, today), month = adherence(rule, mine, addDays(today, -29), today, today)
  if (edit) return <RuleForm initial={rule} onDone={() => setEdit(false)} />
  return (
    <div className="space-y-5" data-share-host>
      <div><div className="text-[13px] text-muted">{rule.category} · {describeSchedule(rule.frequency, rule.days)} · {PRIORITY_LABEL[rule.priority]} priority</div>{rule.description && <p className="mt-2 text-sm">{rule.description}</p>}
        {rule.target && <p className="mt-1 text-sm text-muted">Target: {rule.target.count} {rule.target.unit}</p>}</div>
      <div className="grid grid-cols-4 gap-2 text-center">
        {[['This week', pct(week.rate)], ['30 days', pct(month.rate)], ['Streak', String(streak(rule, mine, today))], ['Best', String(bestStreak(rule, mine, today))]].map(([k, v]) => <div key={k} className="rounded-2xl bg-surface-2 py-2.5"><div className="text-lg font-semibold tabular-nums">{v}</div><div className="text-[11.5px] text-muted">{k}</div></div>)}
      </div>
      {rule.status === 'active' && ruleDueOn(rule, today) && (
        <div className="space-y-2"><div className="text-[13px] font-medium">Today</div>
          <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => run(L.markRule(id, today, 'followed'))}>Followed</Button><Button size="sm" onClick={() => run(L.markRule(id, today, 'missed'))}>Missed</Button>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for skipping (optional)" aria-label="Skip reason" className="h-10 min-w-0 flex-1 basis-full rounded-full border border-line bg-surface-2 px-3 text-[13px] outline-none focus:border-accent sm:h-8 sm:basis-40" /><Button size="sm" onClick={() => run(L.markRule(id, today, 'skipped', reason).then(() => setReason('')))}>Skip today</Button></div></div>
      )}
      <div className="flex flex-wrap gap-2 py-1">
        <Button size="sm" icon={<Pencil size={14} />} onClick={() => setEdit(true)}>Edit</Button>
        {rule.status === 'active' ? <>
          <Button size="sm" icon={<Pause size={14} />} onClick={() => run(L.setRuleStatus(id, 'paused', addDays(today, Math.max(1, Number(days) || 1))))}>Pause</Button>
          <label className="flex items-center gap-1.5 text-[13px] text-muted">for<input value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} className="h-8 w-12 rounded-full border border-line bg-surface-2 px-2 text-center text-[13px] text-ink outline-none" aria-label="Days to pause" />days</label>
          <Button size="sm" icon={<Check size={14} />} onClick={() => run(L.setRuleStatus(id, 'completed'))}>Mark completed</Button>
        </> : <Button size="sm" icon={<Play size={14} />} onClick={() => run(L.setRuleStatus(id, 'active'))}>{rule.status === 'paused' ? 'Resume' : 'Make active'}</Button>}
        {rule.status !== 'archived' && <Button size="sm" variant="ghost" icon={<Archive size={14} />} onClick={() => run(L.setRuleStatus(id, 'archived'))}>Archive</Button>}
        <ShareIcon build={() => fromRules([rule])} label={`Share ${rule.title}`} />
        <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={() => { void askConfirm(`Delete “${rule.title}”?`, { body: `Its history of ${mine.length} day${mine.length === 1 ? '' : 's'} stays in your records.`, yes: 'Delete', danger: true }).then((ok) => { if (ok) void L.deleteRule(id).then(onClose).catch((e) => setErr(errorText(e))) }) }}>Delete</Button>
      </div>
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}
      <div><div className="mb-2 text-[13px] font-medium">History</div>
        {mine.length ? <ul className="max-h-48 space-y-1 overflow-auto pr-1">{mine.map((e) => (
          <li key={e.id} className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2 text-[13px]"><span className="flex items-center gap-2"><span className={cx('h-2 w-2 rounded-full', DOT[e.status])} />{parseKey(e.date).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}<span className="text-muted">{e.status === 'followed' ? 'Followed' : e.status === 'missed' ? 'Missed' : `Skipped${e.reason ? ` — ${e.reason}` : ''}`}</span></span>
            <button aria-label="Clear this mark" onClick={() => void L.clearRuleMark(id, e.date)} className="-my-1.5 -mr-2 grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:text-ink"><X size={14} /></button></li>))}</ul>
          : <p className="text-sm text-muted">Nothing recorded yet. Mark today to start your history.</p>}</div>
    </div>
  )
}

export function RulesTab() {
  const rules = useLife((s) => s.rules), entries = useLife((s) => s.ruleEntries), loaded = useLife((s) => s.loaded)
  const today = dateKey(useNow(60000)); const [filter, setFilter] = useState<RuleStatus>('active'); const [openId, setOpen] = useState<string | null>(null); const [adding, setAdding] = useState(false); const [bg, setBg] = useState(false)
  useEffect(() => { if (!loaded) void useLife.getState().load() }, [loaded])
  const open = rules.find((r) => r.id === openId)
  usePagePublish('rules', open ? { entity: { type: 'rule', id: open.id, name: open.title } } : null)
  const active = rules.filter((r) => r.status === 'active')
  const shown = rules.filter((r) => r.status === filter).sort((a, b) => Number(b.priority === 'high') - Number(a.priority === 'high') || a.createdAt - b.createdAt)
  const week = useMemo(() => { let f = 0, m = 0; for (const r of active) { const a = adherence(r, entries, addDays(today, -6), today, today); f += a.followed; m += a.missed } return f + m ? f / (f + m) : null }, [active, entries, today])
  const missed = useMemo(() => mostMissed(active, entries, today).slice(0, 3), [active, entries, today])
  const topStreak = Math.max(0, ...active.map((r) => streak(r, entries, today)))
  const counts = (s: RuleStatus) => rules.filter((r) => r.status === s).length
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-3 gap-2.5">
        {[{ k: 'Active rules', v: String(active.length), i: <ShieldCheck size={16} /> }, { k: 'Followed this week', v: pct(week), i: <Check size={16} /> }, { k: 'Longest current streak', v: `${topStreak}`, i: <Flame size={16} /> }].map((t) => (
          <Card key={t.k} className="min-w-0 p-3.5 sm:p-4"><div className="flex items-start gap-1.5 text-[11.5px] leading-tight text-muted sm:text-[12px]"><span className="mt-px shrink-0">{t.i}</span><span className="min-w-0">{t.k}</span></div><div className="mt-1 text-xl font-semibold tabular-nums sm:text-2xl">{t.v}</div></Card>))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Rule status" value={filter} onChange={setFilter} options={(['active', 'paused', 'completed', 'archived'] as const).map((s) => ({ value: s, label: `${s[0].toUpperCase()}${s.slice(1)}${counts(s) ? ` · ${counts(s)}` : ''}` }))} />
        <Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>New rule</Button>
      </div>
      {shown.length ? <div className="grid gap-3 md:grid-cols-2">{shown.map((r) => <RuleCard key={r.id} rule={r} entries={entries} today={today} onOpen={() => setOpen(r.id)} />)}</div>
        : <Empty icon={<ShieldCheck size={28} />} title={filter === 'active' ? 'No rules yet' : `No ${filter} rules`}>{filter === 'active' ? 'A rule is a commitment you choose for yourself, like “no screens after 10 PM”. Start with one that matters to you. You can also ask Bobo to create it.' : 'Rules you move here will show up in this list.'}</Empty>}
      {missed.length > 0 && (
        <Card className="space-y-2 p-5"><h3 className="font-medium">Worth a closer look</h3>
          <p className="text-sm text-muted">These were marked missed most often in the last 30 days. A miss is information, not a verdict: they may need a smaller step, a different time, or a gentler schedule.</p>
          <ul className="space-y-1 text-sm">{missed.map((m) => <li key={m.rule.id} className="flex justify-between"><button className="text-left font-medium hover:underline" onClick={() => setOpen(m.rule.id)}>{m.rule.title}</button><span className="text-muted">{m.missed} of {m.of} marked days</span></li>)}</ul></Card>)}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-5"><div className="min-w-0 flex-1 basis-56"><h3 className="text-[17px] font-semibold">Personalize background</h3><p className="mt-0.5 text-sm text-muted">Pick a picture and choose which pages show it.</p></div><Button icon={<ImageIcon size={16} />} onClick={() => setBg(true)}>Personalize</Button></Card>
      <Modal open={bg} onClose={() => setBg(false)} title="Personalize background" wide><BackgroundSection /></Modal>
      <Modal open={adding} onClose={() => setAdding(false)} title="New rule"><RuleForm onDone={() => setAdding(false)} /></Modal>
      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.title ?? 'Rule'} wide>{open && <RuleDetail id={open.id} onClose={() => setOpen(null)} />}</Modal>
    </div>
  )
}
