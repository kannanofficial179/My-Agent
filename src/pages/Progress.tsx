import { EntertainmentCard } from '@/components/EntertainmentCard'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Medal, Trophy, UserCircle, Brain as BrainIcon, ArrowRight } from 'lucide-react'
import { Card, Empty, PageHeader, Progress as Bar2, Segmented } from '@/components/ui'
import { RulesTab } from '@/life/ui/RulesTab'
import { PlanTab } from '@/guidance/ui/PlanTab'
import { PeopleTab } from '@/people/ui/PeopleTab'
import { BrainProgress } from './Training'
import { ProductivityTiles } from '@/pa/widgets'
import { usePA } from '@/pa/store'
import { useNow } from '@/pa/hooks'
import { dateKey, focusMinutesByDay, parseKey, tasksCompletedByDay } from '@/pa/logic'
import { listGames, listPuzzleAttempts } from '@/db/db'
import type { GameRecord, PuzzleAttempt } from '@/db/types'
import { THEME_LABEL } from '@/data/puzzles'
import { puzzleHistory, ratingHistory, recordOf, themeStats } from '@/lib/stats'
import { useApp } from '@/store/app'

const tip = { background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--ink)', fontSize: 12 }
const axis = { fill: 'var(--muted)', fontSize: 11 }
// two weeks hold every weekday twice, so these charts are labelled by date
const dayTick = (k: unknown) => parseKey(String(k)).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

function ChessProgress() {
  const profile = useApp((s) => s.profile)!
  const [games, setGames] = useState<GameRecord[]>([]); const [attempts, setAttempts] = useState<PuzzleAttempt[]>([])
  useEffect(() => { void Promise.all([listGames(), listPuzzleAttempts()]).then(([g, a]) => { setGames(g); setAttempts(a) }) }, [])
  const rec = useMemo(() => recordOf(games), [games])
  const rh = useMemo(() => ratingHistory(games, profile.rating).map((p, i) => ({ i, rating: p.rating })), [games, profile.rating])
  const ph = useMemo(() => puzzleHistory(attempts).map((p, i) => ({ i, rating: p.rating })), [attempts])
  const themes = useMemo(() => themeStats(attempts), [attempts])
  return (
    <div className="space-y-5">
      <Card className="grid grid-cols-2 gap-y-6 p-6 sm:grid-cols-4 [&>div:not(:first-child)]:sm:border-l [&>div:not(:first-child)]:sm:border-line [&>div:not(:first-child)]:sm:pl-6">
        {[{ l: 'Local rating', v: profile.rating, s: `Peak ${profile.ratingPeak}` }, { l: 'Games played', v: rec.played, s: `${rec.wins}W · ${rec.draws}D · ${rec.losses}L` }, { l: 'Win rate', v: `${rec.winPct}%`, s: 'against the AI' }, { l: 'Puzzle rating', v: profile.puzzleRating, s: `Streak ${profile.puzzleStreak.current} · best ${profile.puzzleStreak.best}` }].map((x) => (
          <div key={x.l}><div className="text-[13px] text-muted">{x.l}</div><div className="mt-1.5 text-[32px] font-semibold leading-none tracking-tight tabular-nums">{x.v}</div><div className="mt-2 text-[13px] text-muted">{x.s}</div></div>))}
      </Card>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="p-6"><h3 className="mb-4 font-medium">Chess rating</h3>{rh.length > 1 ? <div className="h-44"><ResponsiveContainer width="100%" height="100%"><AreaChart data={rh} margin={{ left: -20, right: 8 }}><defs><linearGradient id="cr" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--accent)" stopOpacity={0.22} /><stop offset="100%" stopColor="var(--accent)" stopOpacity={0} /></linearGradient></defs><CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="i" hide /><YAxis domain={['dataMin - 20', 'dataMax + 20']} tick={axis} tickLine={false} axisLine={false} /><Tooltip contentStyle={tip} /><Area dataKey="rating" stroke="var(--accent)" strokeWidth={2} fill="url(#cr)" /></AreaChart></ResponsiveContainer></div> : <Empty title="Play a rated game">Your rating curve appears after your first rated game.</Empty>}</Card>
        <Card className="p-6"><h3 className="mb-4 font-medium">Puzzle rating</h3>{ph.length > 1 ? <div className="h-44"><ResponsiveContainer width="100%" height="100%"><AreaChart data={ph} margin={{ left: -20, right: 8 }}><CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="i" hide /><YAxis domain={['dataMin - 20', 'dataMax + 20']} tick={axis} tickLine={false} axisLine={false} /><Tooltip contentStyle={tip} /><Area dataKey="rating" stroke="var(--gold)" strokeWidth={2} fill="var(--accent)" fillOpacity={0.08} /></AreaChart></ResponsiveContainer></div> : <Empty title="Solve a few puzzles" />}</Card>
        <Card className="p-6"><h3 className="mb-4 font-medium">Tactical skills</h3>{themes.all.some((t) => t.attempts) ? <div className="space-y-3 text-sm">{[...themes.weakest.filter((t) => !themes.strongest.includes(t)), ...themes.strongest].map((t) => <div key={t.theme}><div className="flex justify-between"><span>{THEME_LABEL[t.theme] ?? t.theme}</span><span className="tabular-nums text-muted">{t.pct}%</span></div><Bar2 className="mt-1 h-1" value={t.pct} tone={themes.strongest.includes(t) ? 'good' : 'accent'} /></div>)}{!themes.weakest.length && !themes.strongest.length && <p className="text-muted">Needs ≥3 attempts per theme.</p>}</div> : <Empty title="No puzzle data yet" />}</Card>
      </div>
    </div>
  )
}

export default function ProgressPage() {
  const [params, setParams] = useSearchParams()
  const tab = ['rules', 'people', 'plan'].includes(params.get('tab') ?? '') ? (params.get('tab') as 'rules' | 'people' | 'plan') : 'overview'
  const tasks = usePA((s) => s.tasks), focus = usePA((s) => s.focus)
  const today = dateKey(useNow(60000))
  const done = useMemo(() => tasksCompletedByDay(tasks, today, 14), [tasks, today])
  const mins = useMemo(() => focusMinutesByDay(focus, today, 14), [focus, today])
  return (
    <div className="space-y-12">
      <PageHeader title="Progress" />
      <Segmented label="Progress sections" value={tab} onChange={(v) => setParams(v === 'overview' ? {} : { tab: v }, { replace: true })} options={[{ value: 'overview', label: 'Overview' }, { value: 'rules', label: 'Rules' }, { value: 'people', label: 'People' }, { value: 'plan', label: 'Plan' }]} />
      {tab === 'rules' ? <RulesTab /> : tab === 'people' ? <PeopleTab /> : tab === 'plan' ? <PlanTab /> : <>

      <section aria-labelledby="prod-h" className="space-y-5">
        <h2 id="prod-h" className="text-[22px] font-semibold tracking-tight">Productivity</h2>
        <ProductivityTiles />
        <div className="grid gap-5 lg:grid-cols-2">
          {[{ t: 'Tasks completed · 14 days', d: done, k: 'count' }, { t: 'Focus minutes · 14 days', d: mins, k: 'minutes' }].map((c) => (
            <Card key={c.t} className="p-6"><h3 className="mb-4 font-medium">{c.t}</h3><div className="h-44"><ResponsiveContainer width="100%" height="100%"><BarChart data={c.d as unknown as Record<string, unknown>[]} margin={{ left: -24, right: 4 }}><CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="day" tickFormatter={dayTick} tick={axis} tickLine={false} axisLine={false} interval="preserveEnd" minTickGap={14} /><YAxis allowDecimals={false} tick={axis} tickLine={false} axisLine={false} /><Tooltip contentStyle={tip} labelFormatter={dayTick} cursor={{ fill: 'rgba(120,120,120,.08)' }} /><Bar dataKey={c.k} fill="var(--accent)" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div></Card>
          ))}
        </div>
      </section>

      <EntertainmentCard />

      <section aria-labelledby="brain-h" className="space-y-5">
        <h2 id="brain-h" className="flex items-center gap-2 text-[22px] font-semibold tracking-tight"><BrainIcon size={20} className="text-accent" />Brain training</h2>
        <BrainProgress />
      </section>

      <section aria-labelledby="chess-h" className="space-y-5">
        <h2 id="chess-h" className="text-[22px] font-semibold tracking-tight">Chess</h2>
        <ChessProgress />
      </section>

      <section aria-label="More" className="grid gap-4 sm:grid-cols-3">
        {[{ to: '/achievements', icon: Medal, t: 'Achievements', d: 'Badges for steady learning' }, { to: '/leaderboard', icon: Trophy, t: 'Leaderboard', d: 'Your personal records' }, { to: '/profile', icon: UserCircle, t: 'Profile', d: 'Name, goals and totals' }].map((l) => (
          <Link key={l.to} to={l.to} className="card group flex items-center gap-4 p-5 transition hover:-translate-y-0.5"><div className="grid h-11 w-11 place-items-center rounded-2xl bg-surface-2 text-accent"><l.icon size={20} strokeWidth={1.75} /></div><div className="min-w-0 flex-1"><div className="font-medium">{l.t}</div><div className="text-[13px] text-muted">{l.d}</div></div><ArrowRight size={16} className="text-muted transition group-hover:translate-x-0.5" /></Link>
        ))}
      </section>
      </>}
    </div>
  )
}
