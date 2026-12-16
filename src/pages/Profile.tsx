import { useEffect, useState } from 'react'
import { Flame, Trophy, Puzzle, Clock, Pencil, Check } from 'lucide-react'
import { Button, Card, PageHeader, Progress, Stat } from '@/components/ui'
import { useApp } from '@/store/app'
import { levelFromXp, skillTitle } from '@/lib/progress'
import { listGames, listDaily } from '@/db/db'
import { recordOf } from '@/lib/stats'

const COLORS = ['#8a6d3b', '#5b8667', '#6b7f99', '#a1676a', '#7c6f8f', '#3a3b3f']

export default function Profile() {
  const { profile, patchProfile } = useApp()
  const p = profile!
  const [name, setName] = useState(p.name)
  const [editing, setEditing] = useState(false)
  const [rec, setRec] = useState({ wins: 0, losses: 0, draws: 0, played: 0, winPct: 0 })
  const [hours, setHours] = useState(0)
  useEffect(() => { void listGames().then((g) => setRec(recordOf(g))); void listDaily().then((d) => setHours(d.reduce((a, x) => a + x.practiceMs, 0) / 3600000)) }, [])
  const lv = levelFromXp(p.xp)
  return (
    <div>
      <PageHeader title="Profile" />
      <Card className="mb-6 flex flex-wrap items-center gap-5">
        <div className="grid h-20 w-20 place-items-center rounded-full text-3xl font-semibold text-white" style={{ background: p.color }}>{p.name[0]?.toUpperCase()}</div>
        <div className="min-w-0 flex-1">
          {editing ? (
            <form className="flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); await patchProfile({ name: name.trim().slice(0, 24) || p.name }); setEditing(false) }}><input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={24} aria-label="Display name" className="h-10 w-full min-w-0 rounded-xl border border-line bg-surface-2 px-3 outline-none focus:border-accent sm:w-auto" /><Button type="submit" variant="primary" icon={<Check size={16} />}>Save</Button></form>
          ) : <div className="flex items-center gap-2"><h2 className="min-w-0 break-words text-2xl font-semibold tracking-tight">{p.name}</h2><button aria-label="Edit name" onClick={() => setEditing(true)} className="text-muted hover:text-ink"><Pencil size={16} /></button></div>}
          <div className="mt-1 text-sm text-muted">Level {lv.level} · {skillTitle(lv.level)} · member since {new Date(p.createdAt).toLocaleDateString()}</div>
          <Progress tone="gold" className="mt-3 max-w-sm" value={lv.pct} />
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Accent colour">{COLORS.map((c) => <button key={c} onClick={() => patchProfile({ color: c })} aria-label={`Colour ${c}`} aria-pressed={p.color === c} className="h-6 w-6 rounded-full" style={{ background: c, boxShadow: p.color === c ? '0 0 0 2px var(--ink)' : undefined }} />)}</div>
        </div>
      </Card>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Local rating" value={p.rating} tone="gold" icon={<Trophy size={16} />} sub={`Peak ${p.ratingPeak}`} />
        <Stat label="Puzzle rating" value={p.puzzleRating} icon={<Puzzle size={16} />} />
        <Stat label="Learning streak" value={`${p.streak.current} d`} icon={<Flame size={16} />} sub={`Best ${p.streak.best}`} />
        <Stat label="Time practised" value={`${hours.toFixed(1)} h`} icon={<Clock size={16} />} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card><h2 className="mb-3 text-sm font-semibold">Record vs AI</h2><div className="grid grid-cols-4 gap-2 text-center [&>div]:min-w-0 [&>div>div:first-child]:text-2xl sm:[&>div>div:first-child]:text-3xl"><div><div className="text-3xl font-semibold text-good">{rec.wins}</div><div className="text-xs text-muted">wins</div></div><div><div className="text-3xl font-semibold">{rec.draws}</div><div className="text-xs text-muted">draws</div></div><div><div className="text-3xl font-semibold text-bad">{rec.losses}</div><div className="text-xs text-muted">losses</div></div><div><div className="text-3xl font-semibold text-accent">{rec.winPct}%</div><div className="text-xs text-muted">win rate</div></div></div></Card>
        <Card><h2 className="mb-3 text-sm font-semibold">Weekly goal</h2><div className="flex items-center gap-3"><input type="range" min={30} max={600} step={15} value={p.weeklyGoalMinutes} onChange={(e) => patchProfile({ weeklyGoalMinutes: Number(e.target.value) })} aria-label="Weekly goal in minutes" className="flex-1 accent-[var(--accent)]" /><b className="w-24 text-right tabular-nums">{p.weeklyGoalMinutes} min</b></div><p className="mt-2 text-xs text-muted">A gentle target. Missing it never breaks anything.</p></Card>
      </div>
    </div>
  )
}
