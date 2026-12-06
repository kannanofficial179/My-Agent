import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Brain, Clock, Target, TrendingUp, Layers } from 'lucide-react'
import { Card, Progress, cx } from '@/components/ui'
import { DailyChallenges } from '@/components/game-hub/DailyChallenges'
import { GAMES } from '@/games/registry'
import { bestText } from '@/games/format'
import { fmtTime } from '@/games/shared/finish'
import { listStats } from '@/db/games'
import { getDaily, listDaily, listGames, listPuzzleAttempts } from '@/db/db'
import type { DailyStats, GameStats } from '@/db/types'
import { categoryPerformance, gamePerformance, overallAccuracy, strongestAndWeakest, totalCompleted, totalTimeMs } from '@/features/brain-training/progress'
import { levelFromXp, skillTitle } from '@/lib/progress'
import { weekMinutes } from '@/lib/stats'
import { useApp } from '@/store/app'

const tip = { background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--ink)', fontSize: 12 }
const hours = (ms: number) => (ms >= 3600000 ? `${(ms / 3600000).toFixed(1)} h` : `${Math.round(ms / 60000)} min`)

export function BrainProgress() {
  const { profile, settings } = useApp()
  const p = profile!
  const [stats, setStats] = useState<GameStats[]>([])
  const [daily, setDaily] = useState<DailyStats[]>([])
  const [today, setToday] = useState<DailyStats | null>(null)
  const [chess, setChess] = useState({ games: 0, puzzlesSolved: 0, puzzlesTried: 0 })

  useEffect(() => {
    void (async () => {
      setStats(await listStats()); setDaily(await listDaily()); setToday(await getDaily())
      const att = await listPuzzleAttempts()
      setChess({ games: (await listGames()).filter((g) => g.status === 'finished').length, puzzlesSolved: new Set(att.filter((a) => a.solved).map((a) => a.puzzleId)).size, puzzlesTried: new Set(att.map((a) => a.puzzleId)).size })
    })()
  }, [])

  const byId = useMemo(() => new Map(stats.map((s) => [s.gameId, s])), [stats])
  const lv = levelFromXp(p.xp)
  const week = useMemo(() => weekMinutes(daily), [daily])
  const weekTotal = week.reduce((a, d) => a + d.minutes, 0)
  const cats = useMemo(() => categoryPerformance(stats), [stats])
  const { strongest, weakest } = useMemo(() => strongestAndWeakest(cats), [cats])
  const acc = overallAccuracy(stats)
  const todayMin = Math.round((today?.practiceMs ?? 0) / 60000)
  const allTimeMs = daily.reduce((a, d) => a + d.practiceMs, 0)
  const puzzleGames = ['sudoku', 'nonogram', 'sliding', 'lights-out', 'hanoi', 'river'].map((id) => byId.get(id)).filter(Boolean) as GameStats[]
  const pPlayed = puzzleGames.reduce((a, s) => a + s.played, 0), pDone = puzzleGames.reduce((a, s) => a + s.completed, 0)
  const mem = byId.get('memory-match')
  const g = (id: string) => byId.get(id)

  const Stat = ({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) => (
    <Card className="p-5"><div className="text-[13px] text-muted">{label}</div><div className="mt-1.5 text-[28px] font-semibold leading-none tracking-tight tabular-nums">{value}</div>{sub && <div className="mt-2 text-[13px] text-muted">{sub}</div>}</Card>
  )

  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Games completed" value={totalCompleted(stats) + chess.games} sub={`${chess.games} chess · ${totalCompleted(stats)} other`} />
        <Stat label="Total training time" value={hours(allTimeMs)} sub={`${hours(totalTimeMs(stats))} in non-chess games`} />
        <Stat label="Learning level" value={`Level ${lv.level}`} sub={skillTitle(lv.level)} />
        <Stat label="Accuracy (graded games)" value={acc === null ? '—' : `${Math.round(acc * 100)}%`} sub="Sudoku, quizzes, memory…" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-1">
          <div className="mb-1 flex items-center gap-2 font-medium"><Target size={16} className="text-accent" />Daily goal</div>
          <div className="mt-3 text-3xl font-semibold tabular-nums">{todayMin}<span className="text-lg font-normal text-muted"> / {settings.dailyGoalMinutes} min</span></div>
          <Progress className="mt-3" value={(todayMin / settings.dailyGoalMinutes) * 100} />
          <p className="mt-3 text-[13px] text-muted">{todayMin >= settings.dailyGoalMinutes ? 'Goal reached — nicely done.' : `${settings.dailyGoalMinutes - todayMin} minutes to go. Change the goal in Settings → Training.`}</p>
        </Card>
        <Card className="p-6 lg:col-span-2">
          <div className="mb-1 flex items-baseline justify-between"><div className="flex items-center gap-2 font-medium"><Clock size={16} className="text-accent" />This week</div><span className="text-[13px] text-muted">{Math.round(weekTotal)} / {p.weeklyGoalMinutes} min</span></div>
          <div className="h-40"><ResponsiveContainer width="100%" height="100%"><BarChart data={week} margin={{ left: -24, right: 4, top: 8 }}><CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="label" tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} /><YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} /><Tooltip contentStyle={tip} cursor={{ fill: 'rgba(120,120,120,.08)' }} /><ReferenceLine y={settings.dailyGoalMinutes} stroke="var(--muted)" strokeDasharray="4 4" /><Bar dataKey="minutes" fill="var(--accent)" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
        </Card>
      </div>

      <div className="mt-8"><DailyChallenges /></div>

      <h2 className="mb-4 mt-10 text-[19px] font-semibold tracking-tight">Progress by area</h2>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="p-6">
          <div className="mb-3 flex items-center gap-2 font-medium"><Layers size={16} className="text-accent" />Puzzle completion</div>
          <div className="text-3xl font-semibold tabular-nums">{pPlayed ? `${Math.round((pDone / pPlayed) * 100)}%` : '—'}</div>
          <p className="mt-1 text-[13px] text-muted">{pDone} of {pPlayed} logic puzzles finished (Sudoku, Nonogram, Sliding, Lights Out, Hanoi, River) · chess puzzles solved: {chess.puzzlesSolved}/{chess.puzzlesTried || 0} tried</p>
        </Card>
        <Card className="p-6">
          <div className="mb-3 flex items-center gap-2 font-medium"><Brain size={16} className="text-accent" />Memory performance</div>
          {mem ? <><div className="text-3xl font-semibold tabular-nums">{mem.accuracyN ? `${Math.round((mem.accuracySum / mem.accuracyN) * 100)}%` : '—'}</div><p className="mt-1 text-[13px] text-muted">average match accuracy over {mem.played} game{mem.played === 1 ? '' : 's'} · best {bestText(GAMES.find((x) => x.id === 'memory-match')!, mem)}</p></> : <p className="text-sm text-muted">Play Memory Match to see your statistics here.</p>}
        </Card>
        <Card className="p-6">
          <div className="mb-3 flex items-center gap-2 font-medium"><TrendingUp size={16} className="text-accent" />Strategy games</div>
          <ul className="space-y-1.5 text-sm"><li className="flex justify-between"><span className="text-muted">Chess rating (local)</span><b className="tabular-nums">{p.rating}</b></li><li className="flex justify-between"><span className="text-muted">2048 best</span><b className="tabular-nums">{g('2048')?.bestScore?.toLocaleString() ?? '—'}</b></li><li className="flex justify-between"><span className="text-muted">Hanoi fewest moves</span><b className="tabular-nums">{g('hanoi')?.bestMoves ?? '—'}</b></li></ul>
        </Card>
      </div>

      <h2 className="mb-4 mt-10 text-[19px] font-semibold tracking-tight">Strengths and areas to practise</h2>
      <Card className="p-6">
        {strongest.length ? (
          <div className="grid gap-6 sm:grid-cols-2">
            <div><div className="mb-2 text-[13px] text-muted">Strongest so far</div>{strongest.map((c) => <div key={c.cat} className="mb-2"><div className="flex justify-between text-sm"><span>{c.label}</span><span className="tabular-nums text-muted">{Math.round((c.score ?? 0) * 100)}%</span></div><Progress tone="good" className="mt-1 h-1" value={(c.score ?? 0) * 100} /></div>)}</div>
            <div><div className="mb-2 text-[13px] text-muted">Could use more practice</div>{weakest.map((c) => <div key={c.cat} className="mb-2"><div className="flex justify-between text-sm"><span>{c.label}</span><span className="tabular-nums text-muted">{Math.round((c.score ?? 0) * 100)}%</span></div><Progress className="mt-1 h-1" value={(c.score ?? 0) * 100} /></div>)}</div>
          </div>
        ) : <p className="text-sm text-muted">Play at least three sessions in two different categories and a comparison will appear here. It compares your own categories with each other — it is not a measure of intelligence.</p>}
      </Card>

      <h2 className="mb-4 mt-10 text-[19px] font-semibold tracking-tight">Every game</h2>
      <div className="card overflow-x-auto p-2">
        <table className="w-full min-w-[560px] text-sm">
          <thead><tr className="text-left text-[12px] text-muted"><th className="px-4 py-3 font-medium">Game</th><th className="px-4 py-3 font-medium">Best</th><th className="px-4 py-3 font-medium">Completed</th><th className="px-4 py-3 font-medium">Played</th><th className="px-4 py-3 font-medium">Time</th><th className="px-4 py-3 font-medium">Performance</th></tr></thead>
          <tbody>
            {GAMES.map((d) => { const s = byId.get(d.id); const perf = gamePerformance(s); return (
              <tr key={d.id} className="border-t border-line">
                <td className="px-4 py-3"><Link to={d.route} className="flex items-center gap-2.5 font-medium hover:text-accent"><d.icon size={16} strokeWidth={1.75} className="text-accent" />{d.name}</Link></td>
                <td className="px-4 py-3 tabular-nums">{bestText(d, s, p.rating)}</td>
                <td className="px-4 py-3 tabular-nums">{d.id === 'chess' ? chess.games : s?.completed ?? 0}</td>
                <td className="px-4 py-3 tabular-nums">{d.id === 'chess' ? chess.games : s?.played ?? 0}</td>
                <td className="px-4 py-3 tabular-nums">{s ? fmtTime(s.totalMs) : '—'}</td>
                <td className={cx('px-4 py-3 tabular-nums', perf === null && 'text-muted')}>{perf === null ? '—' : `${Math.round(perf * 100)}%`}</td>
              </tr>) })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** The old /training route now lives inside Progress. */
export default function Training() { return <Navigate to="/progress" replace /> }
