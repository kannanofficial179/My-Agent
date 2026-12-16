import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Activity, BellRing, CalendarDays, AlarmClock, GraduationCap, ListTodo, Timer, Flame } from 'lucide-react'
import { Card, Progress } from '@/components/ui'
import { listGames, listLessonProgress } from '@/db/db'
import { listRuns } from '@/db/games'
import type { GameRun } from '@/db/types'
import { gameById } from '@/games/registry'
import { levelFromXp, skillTitle } from '@/lib/progress'
import { LESSONS } from '@/data/lessons'
import { useApp } from '@/store/app'
import { usePA } from './store'
import { useNow } from './hooks'
import { FocusPanel } from './FocusPanel'
import { WidgetHeader } from './widgets'
import { dateKey, fmtAgo, fmtClockTime, focusMinutesByDay, recentActivity, relativeDay, tasksCompletedByDay, upcomingActivities } from './logic'

const tip = { background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--ink)', fontSize: 12 }
const KIND_ICON = { event: CalendarDays, task: ListTodo, reminder: BellRing, alarm: AlarmClock } as const

/** Section 3 — Daily overview. */
export function OverviewSection() {
  const profile = useApp((s) => s.profile)!
  const { events, tasks, reminders, alarms, notes, focus } = { events: usePA((s) => s.events), tasks: usePA((s) => s.tasks), reminders: usePA((s) => s.reminders), alarms: usePA((s) => s.alarms), notes: usePA((s) => s.notes), focus: usePA((s) => s.focus) }
  const now = useNow(60000); const today = dateKey(now)
  const [runs, setRuns] = useState<GameRun[]>([]); const [chess, setChess] = useState<{ at: number; text: string }[]>([]); const [lessons, setLessons] = useState(0)
  useEffect(() => { void (async () => {
    setRuns(await listRuns())
    setChess((await listGames()).filter((g) => g.status === 'finished').slice(0, 5).map((g) => ({ at: g.updatedAt, text: `Finished a chess game vs ${g.mode === 'ai' ? (g.playerColor === 'w' ? g.black : g.white).name : g.black.name}` })))
    setLessons((await listLessonProgress()).length)
  })() }, [])

  const upcoming = useMemo(() => upcomingActivities({ events, tasks, reminders, alarms }, now), [events, tasks, reminders, alarms, now])
  const doneWeek = useMemo(() => tasksCompletedByDay(tasks, today), [tasks, today])
  const focusWeek = useMemo(() => focusMinutesByDay(focus, today), [focus, today])
  const activity = useMemo(() => recentActivity({ notes, tasks, focus, runs: runs.map((r) => ({ gameName: gameById(r.gameId)?.name ?? r.gameId, at: r.at, won: r.won })), chess }, 8), [notes, tasks, focus, runs, chess])
  const lv = levelFromXp(profile.xp)
  const [charts, setCharts] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches)
  const [allActivity, setAllActivity] = useState(false)

  return (
    <section aria-labelledby="overview-heading" data-testid="overview-section">
      <div className="mb-3"><h2 id="overview-heading" className="text-[19px] font-semibold tracking-tight">Daily overview</h2><p className="hidden text-[13px] text-muted sm:block">What’s ahead, how you’re doing, and what you’ve done.</p></div>
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
        <Card className="p-4" data-testid="upcoming">
          <WidgetHeader icon={CalendarDays} tone="cal" title="Upcoming activities" />
          {upcoming.length === 0 ? <p className="py-3 text-sm text-muted">Nothing scheduled in the next three days.</p> : (
            <ul className="space-y-1">{upcoming.map((u, i) => { const Icon = KIND_ICON[u.kind]; const k = dateKey(u.at); return (
              <li key={i} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-surface-2/70"><Icon size={16} strokeWidth={1.75} className="shrink-0 text-accent" /><span className="min-w-0 flex-1 truncate text-sm">{u.title}</span><span className="shrink-0 text-xs text-muted">{relativeDay(k, today)}{u.allDay ? '' : `, ${fmtClockTime(`${String(u.at.getHours()).padStart(2, '0')}:${String(u.at.getMinutes()).padStart(2, '0')}`)}`}</span></li>) })}</ul>
          )}
        </Card>
        <Card className="p-4" data-testid="focus-section">
          <WidgetHeader icon={Timer} tone="focus" title="Focus sessions" />
          <FocusPanel />
        </Card>

        <Card className="p-4">
          <WidgetHeader icon={GraduationCap} tone="note" title="Learning progress" action={<Link to="/progress" className="text-[13px] text-accent hover:underline">Progress</Link>} />
          <div className="flex items-baseline justify-between"><div className="text-xl font-semibold tracking-tight">Level {lv.level} <span className="text-[15px] font-normal text-muted">· {skillTitle(lv.level)}</span></div><span className="text-xs text-muted">{profile.xp} XP</span></div>
          <Progress className="mt-3" value={lv.pct} />
          <ul className="mt-4 grid grid-cols-3 gap-2 text-center text-[13px]"><li className="rounded-2xl bg-surface-2/70 py-2.5"><div className="flex items-center justify-center gap-1 font-semibold tabular-nums"><Flame size={13} className="text-accent" />{profile.streak.current}</div><div className="text-muted">day streak</div></li><li className="rounded-2xl bg-surface-2/70 py-2.5"><div className="font-semibold tabular-nums">{lessons}/{LESSONS.length}</div><div className="text-muted">lessons</div></li><li className="rounded-2xl bg-surface-2/70 py-2.5"><div className="font-semibold tabular-nums">{profile.puzzleRating}</div><div className="text-muted">puzzle rating</div></li></ul>
        </Card>
        <Card className="p-4" data-testid="productivity-charts">
          <WidgetHeader icon={Activity} tone="task" title="Productivity statistics" action={<button className="text-[12.5px] font-medium text-accent hover:underline" onClick={() => setCharts((c) => !c)} aria-expanded={charts}>{charts ? 'Hide charts' : 'Show charts'}</button>} />
          {charts && <div className="grid grid-cols-2 gap-4">
            {[{ t: 'Tasks done', d: doneWeek, k: 'count' as const }, { t: 'Focus minutes', d: focusWeek, k: 'minutes' as const }].map((c) => (
              <div key={c.t}><div className="mb-1 text-xs text-muted">{c.t} · 7 days</div><div className="h-28"><ResponsiveContainer width="100%" height="100%"><BarChart data={c.d as unknown as Record<string, unknown>[]} margin={{ left: -28, right: 0, top: 4 }}><CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="label" tick={{ fill: 'var(--muted)', fontSize: 10 }} tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} tickLine={false} axisLine={false} /><Tooltip contentStyle={tip} cursor={{ fill: 'rgba(120,120,120,.08)' }} /><Bar dataKey={c.k} fill="var(--accent)" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></div>
            ))}
          </div>}
          {!charts && <p className="text-[13px] text-muted">Charts are hidden to save space — tap “Show charts”.</p>}
        </Card>

        <Card className="p-4 lg:col-span-2" data-testid="recent-activity">
          <WidgetHeader icon={Activity} tone="games" title="Recent activity" action={activity.length > 4 ? <button className="text-[12.5px] font-medium text-accent hover:underline" onClick={() => setAllActivity((a) => !a)}>{allActivity ? 'Show less' : `Show all ${activity.length}`}</button> : undefined} />
          {activity.length === 0 ? <p className="py-3 text-sm text-muted">Your notes, tasks, focus sessions and games will appear here as you use the app.</p> : (
            <ul className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">{(allActivity ? activity : activity.slice(0, 4)).map((a, i) => <li key={i} className="flex items-center justify-between gap-3 border-b border-line py-2.5 text-sm last:border-0 sm:[&:nth-last-child(2)]:border-0"><span className="min-w-0 truncate">{a.text}</span><span className="shrink-0 text-xs text-muted">{fmtAgo(a.at, now.getTime())}</span></li>)}</ul>
          )}
        </Card>
      </div>
    </section>
  )
}
