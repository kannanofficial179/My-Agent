import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, BookOpen, Clock, Trophy } from 'lucide-react'
import { Badge, Button, Modal, Segmented } from '@/components/ui'
import { gameById } from '../registry'
import { useApp } from '@/store/app'
import { fmtTime } from './finish'

export function TimerChip({ ms }: { ms: number }) {
  const timed = useApp((s) => s.settings.timed)
  if (!timed) return <Badge tone="muted">Untimed</Badge>
  return <div className="flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 font-mono text-sm tabular-nums" aria-label="Elapsed time"><Clock size={14} className="text-muted" />{fmtTime(ms)}</div>
}

/** Standard page chrome for every game: back to hub, title, rules, level picker slot. */
export function GameFrame({ gameId, subtitle, right, children }: { gameId: string; subtitle?: ReactNode; right?: ReactNode; children: ReactNode }) {
  const g = gameById(gameId)!
  const [rules, setRules] = useState(false)
  const Icon = g.icon
  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Link to="/" aria-label="Back to Home" className="grid h-10 w-10 place-items-center rounded-full bg-surface-2 text-muted transition hover:text-ink"><ArrowLeft size={18} /></Link>
        <div className="grid h-10 w-10 place-items-center rounded-2xl bg-surface-2 text-accent"><Icon size={20} strokeWidth={1.75} /></div>
        <div className="min-w-0 flex-[1_1_9rem]"><h1 className="truncate text-2xl font-semibold tracking-tight">{g.name}</h1>{subtitle && <div className="text-[13px] text-muted">{subtitle}</div>}</div>
        <div className="flex items-center gap-2">{right}<Button size="sm" onClick={() => setRules(true)} icon={<BookOpen size={14} />}>How to play</Button></div>
      </div>
      {children}
      <Modal open={rules} onClose={() => setRules(false)} title={`How to play ${g.name}`}>
        <ul className="space-y-2 text-[15px] leading-relaxed text-muted">{g.rules.map((r) => <li key={r}>• {r}</li>)}</ul>
      </Modal>
    </div>
  )
}

export function ConfirmModal({ open, title, body, confirm, danger, onConfirm, onClose }: { open: boolean; title: string; body: ReactNode; confirm: string; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="text-[15px] text-muted">{body}</div>
      <div className="mt-5 flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} onClick={() => { onClose(); onConfirm() }}>{confirm}</Button></div>
    </Modal>
  )
}

export function ResultModal({ open, title, stats, explanation, onAgain, onHub, onClose, newBest }: {
  open: boolean; title: string; stats: { label: string; value: ReactNode }[]; explanation?: ReactNode; onAgain: () => void; onHub: () => void; onClose: () => void; newBest?: boolean
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      {newBest && <div className="mb-3 flex items-center gap-2 text-sm text-accent"><Trophy size={16} />New personal best</div>}
      <div className="grid grid-cols-2 gap-2">{stats.map((s) => <div key={s.label} className="rounded-2xl bg-surface-2 px-4 py-3"><div className="text-xs text-muted">{s.label}</div><div className="text-xl font-semibold tabular-nums">{s.value}</div></div>)}</div>
      {explanation && <div className="mt-4 text-[14px] leading-relaxed text-muted">{explanation}</div>}
      <div className="mt-5 flex flex-wrap justify-end gap-2"><Button onClick={onHub}>All games</Button><Button variant="primary" onClick={onAgain}>Play again</Button></div>
    </Modal>
  )
}

export function LevelPicker<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return <div className="overflow-x-auto"><Segmented value={value} options={options} onChange={onChange} label={label} /></div>
}

export function StatRow({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      {items.map((i) => <div key={i.label} className="rounded-2xl bg-surface-2 px-4 py-2"><div className="text-[11px] text-muted">{i.label}</div><div className="text-[17px] font-semibold tabular-nums">{i.value}</div></div>)}
    </div>
  )
}
