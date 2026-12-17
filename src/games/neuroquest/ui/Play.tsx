import { useEffect, useRef, useState } from 'react'
import { Flame, Pause, Play as PlayIcon, RotateCcw, LogOut, Volume2, VolumeX } from 'lucide-react'
import { ConfirmModal } from '../../shared/ui'
import { NeuroQuestEngine, type Answer } from '../engine'
import { MODE_INFO, type Session } from '../types'
import { DualBoard, FocusBoard, LogicBoard, MemoryBoard, PatternBoard } from './boards'
import { Panel, cx } from './kit'

const LEVEL_NAME = { easy: 'Easy', normal: 'Normal', hard: 'Hard', expert: 'Expert' }

export function PlayView({ session, onChange, onExit, onRestart, muted, onMute, avoid }: {
  session: Session; onChange: (s: Session) => void; onExit: () => void; onRestart: () => void
  muted: boolean; onMute: () => void; avoid?: (sig: string) => boolean
}) {
  const [paused, setPaused] = useState(false)
  const [ask, setAsk] = useState<null | 'exit' | 'restart'>(null)
  const r = session.round
  // wall time actually played: paused time and hidden-tab time do not count
  const started = useRef(performance.now()), away = useRef(0), pausedAt = useRef<number | null>(null)
  useEffect(() => { started.current = performance.now(); away.current = 0 }, [session.index])
  useEffect(() => {
    if (paused) pausedAt.current = performance.now()
    else if (pausedAt.current !== null) { away.current += performance.now() - pausedAt.current; pausedAt.current = null }
  }, [paused])
  // leaving the tab pauses the round, so a round never runs where nobody can see it
  useEffect(() => { const f = () => { if (document.hidden) setPaused(true) }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f) }, [])

  const done = (a: Answer, rt: number, timedOut: boolean) => {
    const out = NeuroQuestEngine.evaluate(r, a, rt, timedOut)
    const spent = performance.now() - started.current - away.current
    onChange({ ...NeuroQuestEngine.submit(session, out, avoid), activeMs: session.activeMs + Math.max(0, spent) })
  }
  const total = session.results.reduce((a, x) => a + x.score, 0)
  const props = { timed: session.timed, paused, onDone: done }
  const key = `${session.index}:${r.sig}`
  const name = session.mode === 'daily' ? `Daily Brain Quest · ${MODE_INFO[r.mode].name}` : MODE_INFO[r.mode].name

  return (
    <div className="mx-auto w-full max-w-[460px]">
      <div className="mb-3 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold">{name}</div>
          <div className="text-[12px] text-muted">Round {session.index + 1} of {session.total} · {LEVEL_NAME[session.level]} · step {r.tier}/10 · {session.timed ? 'Timed' : 'Untimed'}</div>
        </div>
        <button type="button" aria-label={muted ? 'Turn sound on' : 'Mute sound'} aria-pressed={muted} onClick={onMute} className="grid h-9 w-9 place-items-center rounded-full bg-surface-2 text-muted hover:text-ink">{muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button>
        <button type="button" aria-label="Pause" onClick={() => setPaused(true)} className="grid h-9 w-9 place-items-center rounded-full bg-surface-2 text-muted hover:text-ink"><Pause size={16} /></button>
      </div>
      <div className="mb-3 flex items-center gap-2 text-[13px]">
        <div className="flex h-1.5 flex-1 gap-1" aria-hidden>{Array.from({ length: session.total }, (_, i) => <span key={i} className={cx('h-full flex-1 rounded-full', i < session.index ? 'bg-[#c9a24b]' : i === session.index ? 'bg-[#e9b98a]' : 'bg-surface-3')} />)}</div>
        <span className="tabular-nums text-muted" aria-label={`Score ${total}`}>{total} pts</span>
        <span className={cx('inline-flex items-center gap-1 tabular-nums', session.streak > 1 ? 'text-[#c9763a]' : 'text-muted')} aria-label={`Streak ${session.streak}`}><Flame size={14} />{session.streak}</span>
      </div>
      <div className="relative">
        {r.mode === 'memory' && <MemoryBoard key={key} round={r} {...props} />}
        {r.mode === 'logic' && <LogicBoard key={key} round={r} {...props} />}
        {r.mode === 'focus' && <FocusBoard key={key} round={r} {...props} />}
        {r.mode === 'pattern' && <PatternBoard key={key} round={r} {...props} />}
        {r.mode === 'dual' && <DualBoard key={key} round={r} {...props} />}
        {paused && (
          <div className="absolute inset-0 z-10 grid place-items-center rounded-3xl bg-[#fbf3e6] dark:bg-[#2d241b]" role="dialog" aria-label="Paused">
            <div className="text-center"><div className="mb-1 text-lg font-semibold">Paused</div><div className="mb-4 text-[13px] text-muted">The board is hidden while you are paused.</div>
              <div className="flex flex-col gap-2"><button type="button" autoFocus onClick={() => setPaused(false)} className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-ink px-6 text-sm font-medium text-bg"><PlayIcon size={15} />Resume</button>
                <button type="button" onClick={() => setAsk('restart')} className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-surface-2 px-6 text-sm"><RotateCcw size={14} />Restart</button>
                <button type="button" onClick={() => setAsk('exit')} className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-surface-2 px-6 text-sm"><LogOut size={14} />Exit</button></div></div>
          </div>
        )}
      </div>
      {!paused && <div className="mt-3 flex justify-center gap-2 text-[12.5px]"><button type="button" onClick={() => setAsk('restart')} className="rounded-full px-3 py-1.5 text-muted hover:bg-surface-2">Restart</button><button type="button" onClick={() => setAsk('exit')} className="rounded-full px-3 py-1.5 text-muted hover:bg-surface-2">Exit</button></div>}
      <ConfirmModal open={ask === 'exit'} title="Leave this challenge?" body="Your progress is saved. Choose Continue on the NeuroQuest home screen to pick it up at the start of this round." confirm="Leave" onClose={() => setAsk(null)} onConfirm={onExit} />
      <ConfirmModal open={ask === 'restart'} title="Restart this challenge?" body="Your answers so far are discarded and you start again with fresh puzzles." confirm="Restart" danger onClose={() => setAsk(null)} onConfirm={() => { setPaused(false); onRestart() }} />
      <Panel className="mt-4 text-center text-[11.5px] text-muted">Scores describe how you did in this game. They are not clinical measurements.</Panel>
    </div>
  )
}
