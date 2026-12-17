import { Award, Lock } from 'lucide-react'
import { ACHIEVEMENTS, currentDailyStreak, dailyTrend, skillLevel, weeklyTrend, type Bucket, type Profile } from '../profile'
import { MODES, SKILLS, SKILL_INFO } from '../types'
import { modeName } from './Result'
import { Panel, cx } from './kit'

const LEVEL = { easy: 'Easy', normal: 'Normal', hard: 'Hard', expert: 'Expert' }

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <div className="h-8 text-[11px] text-muted">Needs 2+ sessions</div>
  const w = 100, h = 30, pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - (v / 100) * h}`).join(' ')
  return <svg viewBox={`0 0 ${w} ${h}`} className="h-8 w-full" preserveAspectRatio="none" aria-hidden><polyline points={pts} fill="none" stroke="#c9a24b" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>
}

/** Accuracy per day or week. A bar only exists where there was real play; empty periods stay empty. */
function Bars({ data, title }: { data: Bucket[]; title: string }) {
  const any = data.some((d) => d.sessions > 0)
  return (
    <Panel>
      <div className="mb-2 text-[14px] font-semibold">{title}</div>
      {!any ? <div className="py-5 text-center text-[13px] text-muted">Nothing played in this period yet.</div> : (
        <div className="flex h-28 items-end gap-1.5" role="img" aria-label={`${title}: ${data.map((d) => `${d.label} ${d.accuracy === null ? 'no play' : `${d.accuracy} percent`}`).join(', ')}`}>
          {data.map((d) => (
            <div key={d.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <div className="text-[10.5px] tabular-nums text-muted">{d.accuracy === null ? '' : `${d.accuracy}%`}</div>
              <div className={cx('w-full rounded-t-lg', d.accuracy === null && 'bg-surface-3')} style={{ height: d.accuracy === null ? 3 : `${Math.max(6, d.accuracy * 0.72)}px`, background: d.accuracy === null ? undefined : 'linear-gradient(180deg,#e9b98a,#c9a24b)' }} />
              <div className="text-[10.5px] text-muted">{d.label}</div>
            </div>
          ))}
        </div>
      )}
      <div className="mt-2 text-[11.5px] text-muted">Average accuracy of finished challenges. {data.reduce((a, d) => a + d.sessions, 0)} played in this period.</div>
    </Panel>
  )
}

export function DashboardView({ profile }: { profile: Profile }) {
  const streak = currentDailyStreak(profile)
  const records = Object.entries(profile.bests).map(([k, b]) => { const [m, lv, t] = k.split(':'); return { k, m, lv: lv as keyof typeof LEVEL, timed: t === 't', ...b } }).sort((a, b) => b.score - a.score)
  const empty = profile.sessions.length === 0
  return (
    <div className="mx-auto w-full max-w-[460px] space-y-3" data-testid="nq-dashboard">
      <Panel className="text-[12.5px] leading-relaxed text-muted">These numbers describe how you played these games. They are not clinical measurements and are not evidence that your intelligence has changed.</Panel>
      {empty && <Panel className="py-6 text-center text-[14px] text-muted">No results yet. Finish a challenge and your progress shows up here.</Panel>}
      <div className="grid grid-cols-2 gap-2">
        {SKILLS.map((s) => { const k = skillLevel(profile, s); return (
          <Panel key={s} className="!p-3"><div className="text-[12px] text-muted">{SKILL_INFO[s]}</div><div className="text-[24px] font-semibold tabular-nums">{k.value === null ? '–' : k.value}</div>{k.samples > 0 && <Spark values={k.series} />}<div className="text-[10.5px] text-muted">{k.samples ? `from ${k.samples} session${k.samples === 1 ? '' : 's'}` : 'not played yet'}</div></Panel>
        ) })}
        <Panel className="!p-3"><div className="text-[12px] text-muted">Daily streak</div><div className="text-[24px] font-semibold tabular-nums">{streak}</div><div className="text-[10.5px] text-muted">Best: {profile.daily.best} day{profile.daily.best === 1 ? '' : 's'}</div></Panel>
      </div>
      <Bars data={dailyTrend(profile, 7)} title="This week, day by day" />
      <Bars data={weeklyTrend(profile, 6)} title="The last six weeks" />
      <Panel>
        <div className="mb-2 text-[14px] font-semibold">Personal records</div>
        {records.length === 0 ? <div className="text-[13px] text-muted">None yet.</div> : <ul className="space-y-1.5">{records.slice(0, 8).map((r) => <li key={r.k} className="flex items-baseline justify-between gap-2 text-[13.5px]"><span>{modeName(r.m)} · {LEVEL[r.lv]}{r.timed ? '' : ' · untimed'}</span><b className="tabular-nums">{r.score}</b></li>)}</ul>}
        <div className="mt-2 text-[11.5px] text-muted">{MODES.map((m) => `${modeName(m)}: ${profile.sessions.filter((s) => s.mode === m).length}`).join(' · ')}</div>
      </Panel>
      <Panel>
        <div className="mb-2 text-[14px] font-semibold">Achievements</div>
        <ul className="space-y-2">{ACHIEVEMENTS.map((a) => { const at = profile.achievements[a.id]; return (
          <li key={a.id} className={cx('flex items-center gap-2.5 text-[13.5px]', !at && 'opacity-55')}>{at ? <Award size={17} className="shrink-0 text-[#c9a24b]" /> : <Lock size={16} className="shrink-0" />}<div><div className="font-medium">{a.name}</div><div className="text-[12px] text-muted">{a.how}{at ? ` · ${new Date(at).toLocaleDateString()}` : ''}</div></div></li>
        ) })}</ul>
      </Panel>
    </div>
  )
}
