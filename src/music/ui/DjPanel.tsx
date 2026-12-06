import { useState } from 'react'
import { Moon, Sparkles, Timer, X } from 'lucide-react'
import { runAction } from '@/agent/pipeline'
import { usePlayer } from '@/music/player'
import { useSleep, fmtRemaining } from '@/music/sleep'
import { MODE_LIST, modeLabel, type Mode } from '@/music/mood'
import { getDj } from '@/music/dj'
import { useApp } from '@/store/app'
import { cx } from '@/components/ui'

const SLEEP_OPTS: { label: string; run: () => Promise<unknown> }[] = [15, 30, 45, 60].map((m) => ({ label: `${m} min`, run: () => runAction('startSleepTimer', { kind: 'time', minutes: m }) }))
  .concat([{ label: 'End of song', run: () => runAction('startSleepTimer', { kind: 'track' }) }, { label: 'End of queue', run: () => runAction('startSleepTimer', { kind: 'queue' }) }])

/** Mood chips + sleep timer. Every tap runs the same verified actions the assistant uses, and the result is reported honestly. */
export function DjPanel() {
  const notify = useApp((s) => s.notify); const [busy, setBusy] = useState<Mode | null>(null); const [open, setOpen] = useState(false)
  const timer = useSleep((s) => s.timer); const now = useSleep((s) => s.now); const session = getDj(); void now
  const rem = timer?.kind === 'time' ? Math.max(0, (timer.endsAt ?? 0) - Date.now()) : null
  const pick = async (mode: Mode) => {
    setBusy(mode)
    const playing = usePlayer.getState().status === 'playing'
    const r = await runAction('generateMusicQueue', { mode, play: true, keepCurrent: playing })
    setBusy(null)
    notify(r.status === 'ok' ? { title: `${modeLabel(mode)} mode`, body: r.result.message, kind: 'success', to: '/music' } : { title: `${modeLabel(mode)} mode`, body: r.status === 'failed' || r.status === 'invalid' ? r.message : 'Could not build that queue.', kind: 'warn' })
  }
  const sleep = async (run: () => Promise<unknown>) => { await run(); setOpen(false) }
  return (
    <section aria-label="Personal DJ" className="mb-6 rounded-3xl border border-line bg-surface/70 p-3.5 backdrop-blur-xl">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-[13px] font-semibold"><Sparkles size={14} className="text-accent" />Personal DJ<span className="font-normal text-muted"> · from your library</span></h2>
        <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className={cx('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium', timer ? 'bg-accent text-white' : 'bg-surface-2 text-muted hover:text-ink')}>
          {timer ? <Moon size={13} /> : <Timer size={13} />}{timer ? (rem !== null ? fmtRemaining(rem) : timer.kind === 'track' ? 'After song' : 'After queue') : 'Sleep timer'}
        </button>
      </div>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 hide-scrollbar">
        {MODE_LIST.map((m) => (
          <button key={m} onClick={() => void pick(m)} disabled={busy !== null} aria-pressed={session?.mode === m}
            className={cx('shrink-0 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition active:scale-95 disabled:opacity-60', session?.mode === m ? 'bg-accent text-white' : 'bg-surface-2 hover:bg-line')}>
            {busy === m ? '…' : modeLabel(m)}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-muted">Moods are estimated from song titles and artists, not measured from the audio.</p>
      {open && (
        <div className="mt-3 border-t border-line pt-3">
          <div className="flex flex-wrap gap-1.5">
            {SLEEP_OPTS.map((o) => <button key={o.label} onClick={() => void sleep(o.run)} className="rounded-full bg-surface-2 px-3 py-1.5 text-[12.5px] font-medium hover:bg-line">{o.label}</button>)}
            {timer && <>
              <button onClick={() => void sleep(() => runAction('extendSleepTimer', { minutes: 15 }))} className="rounded-full bg-surface-2 px-3 py-1.5 text-[12.5px] font-medium hover:bg-line">+15 min</button>
              <button onClick={() => void sleep(() => runAction('cancelSleepTimer', {}))} className="flex items-center gap-1 rounded-full bg-bad/10 px-3 py-1.5 text-[12.5px] font-medium text-bad"><X size={12} />Cancel</button>
            </>}
          </div>
          <p className="mt-2 text-[11px] text-muted">Fades out before stopping. The countdown keeps running while paused. It runs inside the app, so Android may delay it if the app is frozen in the background.</p>
        </div>
      )}
    </section>
  )
}
