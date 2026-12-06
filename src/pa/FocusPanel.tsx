import { useState } from 'react'
import { Pause, Play, Square } from 'lucide-react'
import { Button, cx } from '@/components/ui'
import { usePA } from './store'
import { useNow } from './hooks'
import { dateKey, fmtMMSS, focusElapsed, focusRemaining } from './logic'
import { useApp } from '@/store/app'

const R = 54, C = 2 * Math.PI * R

/** Pomodoro-style focus timer. State survives refreshes (stored locally) and sessions are saved to your history. */
export function FocusPanel({ onStarted }: { onStarted?: () => void }) {
  const active = usePA((s) => s.active), sessions = usePA((s) => s.focus)
  const defMin = useApp((s) => s.settings.focusMinutes)
  const patchSettings = useApp((s) => s.patchSettings)
  const now = useNow(250).getTime()
  const [label, setLabel] = useState('')
  const options = [...new Set([15, 25, 45, 60, defMin])].sort((a, b) => a - b)
  const today = dateKey(new Date(now))
  const todays = sessions.filter((s) => dateKey(new Date(s.startedAt)) === today).sort((a, b) => b.startedAt - a.startedAt)
  const todayMin = Math.round(todays.reduce((a, s) => a + s.actualMs, 0) / 60000)
  const pct = active ? focusElapsed(active, now) / active.plannedMs : 0
  const planned = active ? Math.round(active.plannedMs / 60000) : defMin

  return (
    <div className="grid items-center gap-6 sm:grid-cols-[auto_1fr]" data-testid="focus-panel">
      <div className="relative mx-auto h-36 w-36">
        <svg viewBox="0 0 120 120" className="-rotate-90" aria-hidden><circle cx="60" cy="60" r={R} fill="none" stroke="var(--surface-3)" strokeWidth="6" /><circle cx="60" cy="60" r={R} fill="none" stroke="var(--accent)" strokeWidth="6" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(1, pct))} className="transition-[stroke-dashoffset] duration-300" /></svg>
        <div className="absolute inset-0 grid place-items-center text-center"><div><div className="text-[30px] font-light tabular-nums tracking-tight" role="timer" aria-label="Time remaining">{fmtMMSS(active ? focusRemaining(active, now) : planned * 60000)}</div><div className="text-[11px] text-muted">{active ? (active.pausedAt ? 'paused' : active.label || 'focusing') : 'ready'}</div></div></div>
      </div>
      <div className="space-y-3">
        {active ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => usePA.getState().togglePauseFocus()} icon={active.pausedAt ? <Play size={15} /> : <Pause size={15} />}>{active.pausedAt ? 'Resume' : 'Pause'}</Button>
            <Button onClick={() => void usePA.getState().endFocus(false)} icon={<Square size={14} />}>End session</Button>
          </div>
        ) : (
          <>
            <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="What will you focus on? (optional)" aria-label="Focus label" className="h-10 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm outline-none transition focus:border-accent" />
            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Session length">{options.map((m) => <button key={m} role="radio" aria-checked={m === defMin} onClick={() => void patchSettings({ focusMinutes: m })} className={cx('h-9 rounded-full px-3.5 text-[13px] font-medium transition', m === defMin ? 'bg-ink text-bg' : 'bg-surface-2 text-muted hover:text-ink')}>{m} min</button>)}</div>
            <Button variant="primary" onClick={() => { usePA.getState().startFocus(defMin, label.trim() || undefined); onStarted?.() }} icon={<Play size={15} />}>Start {defMin}-minute focus</Button>
          </>
        )}
        <div className="text-[13px] text-muted">Today: <b className="text-ink">{todayMin} min</b> in {todays.length} session{todays.length === 1 ? '' : 's'}</div>
      </div>
    </div>
  )
}
