import { BarChart3, Brain, CalendarCheck, Eye, Flame, Grid3x3, Layers, Play, Sigma, Shapes, Volume2, VolumeX, Timer } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Segmented } from '@/components/ui'
import { currentDailyStreak, type Profile } from '../profile'
import { LEVELS, MODES, MODE_INFO, type Level, type Mode, type Session } from '../types'
import { modeName } from './Result'
import { Panel, cx } from './kit'

const ICON: Record<Mode, LucideIcon> = { memory: Grid3x3, logic: Sigma, focus: Eye, pattern: Shapes, dual: Layers }
const LEVEL = { easy: 'Easy', normal: 'Normal', hard: 'Hard', expert: 'Expert' }
const TODAY_TOGGLE = 'rounded-full px-3 py-1.5 text-[12.5px] font-medium transition'

export function HomeView({ profile, saved, today, onStart, onDaily, onContinue, onDash, onPrefs }: {
  profile: Profile; saved: Session | null; today: string
  onStart: (m: Mode) => void; onDaily: () => void; onContinue: () => void; onDash: () => void; onPrefs: (p: Partial<Profile['prefs']>) => void
}) {
  const done = profile.daily.done[today], streak = currentDailyStreak(profile, today)
  return (
    <div className="mx-auto w-full max-w-[460px] space-y-3" data-testid="nq-home">
      <Panel className="!p-5">
        <div className="flex items-center gap-3"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-[#f6c99c] to-[#e48a4a] text-white"><Brain size={24} /></div>
          <div><div className="text-[19px] font-semibold tracking-tight">NeuroQuest</div><div className="text-[13px] text-muted">The Brain Challenge: five ways to train attention, memory and reasoning.</div></div></div>
      </Panel>

      {saved && (
        <Panel className="flex items-center gap-3">
          <div className="min-w-0 flex-1"><div className="text-[14px] font-semibold">Continue your last challenge</div><div className="truncate text-[12.5px] text-muted">{modeName(saved.mode)} · round {saved.index + 1} of {saved.total}</div></div>
          <button type="button" onClick={onContinue} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-medium text-bg active:scale-95"><Play size={14} />Continue</button>
        </Panel>
      )}

      <Panel className="!p-4">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-white/70 text-[#c9763a]"><CalendarCheck size={22} /></div>
          <div className="min-w-0 flex-1"><div className="text-[15px] font-semibold">Daily Brain Quest</div>
            <div className="text-[12.5px] text-muted">{done ? `Done today: ${done.score} points · ${Math.round(done.accuracy * 100)}% accuracy` : 'Ten rounds across all five games, the same for everyone today'}</div></div>
          <div className={cx('flex items-center gap-1 text-[13px] tabular-nums', streak > 0 ? 'text-[#c9763a]' : 'text-muted')} aria-label={`Daily streak ${streak} days`}><Flame size={15} />{streak}</div>
        </div>
        {!done && <button type="button" onClick={onDaily} className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-full bg-gradient-to-r from-[#e9a066] to-[#d98441] text-sm font-medium text-white active:scale-[.98]">Start today’s challenge</button>}
      </Panel>

      <div className="space-y-2">
        <div className="flex items-center justify-between px-1"><div className="text-[13px] font-semibold text-muted">Choose a game</div>
          <div className="flex items-center gap-1">
            <button type="button" aria-pressed={profile.prefs.timed} aria-label="Timed mode" onClick={() => onPrefs({ timed: !profile.prefs.timed })} className={cx(TODAY_TOGGLE, 'inline-flex items-center gap-1', profile.prefs.timed ? 'bg-[#f6c99c]/60 text-[#8a4a18]' : 'bg-surface-2 text-muted')}><Timer size={13} />{profile.prefs.timed ? 'Timed' : 'Untimed'}</button>
            <button type="button" aria-pressed={profile.prefs.muted} aria-label={profile.prefs.muted ? 'Turn sound on' : 'Mute sound'} onClick={() => onPrefs({ muted: !profile.prefs.muted })} className="grid h-8 w-8 place-items-center rounded-full bg-surface-2 text-muted">{profile.prefs.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}</button>
          </div></div>
        <div className="overflow-x-auto"><Segmented<Level> value={profile.prefs.level} options={LEVELS.map((l) => ({ value: l, label: LEVEL[l] }))} onChange={(level) => onPrefs({ level })} label="Level" /></div>
      </div>

      <div className="grid gap-2">
        {MODES.map((m) => { const Icon = ICON[m], n = profile.sessions.filter((s) => s.mode === m).length, best = profile.bests[`${m}:${profile.prefs.level}:${profile.prefs.timed ? 't' : 'u'}`]
          return (
            <button key={m} type="button" data-testid={`nq-mode-${m}`} onClick={() => onStart(m)} className="flex items-center gap-3 rounded-3xl border border-[#f1c9a5]/45 bg-white/55 p-3.5 text-left transition active:scale-[.98] hover:bg-white/80">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#fbe3c8] to-[#f3c79a] text-[#9a5a22]"><Icon size={21} /></div>
              <div className="min-w-0 flex-1"><div className="text-[15px] font-semibold">{MODE_INFO[m].name}</div><div className="text-[12.5px] leading-snug text-muted">{MODE_INFO[m].blurb}</div></div>
              <div className="text-right text-[11.5px] tabular-nums text-muted">{best ? <><div className="text-[10.5px]">Best</div><b className="text-[14px] text-ink">{best.score}</b></> : n ? `${n} played` : 'New'}</div>
            </button>
          ) })}
      </div>
      <button type="button" onClick={onDash} className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-surface-2 text-sm font-medium"><BarChart3 size={16} />My progress</button>
    </div>
  )
}
