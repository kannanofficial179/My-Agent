import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, X } from 'lucide-react'
import { Loader } from '@/components/Loader'
import { cx } from '@/components/ui'
import { useFx } from '@/transform/Energy'
import { inOrder, useActivity } from '../activity'
import { isOnline } from '../online'
import { delay, ORB } from '../narrator'
import { BoboOrb, orbStateFor } from './BoboOrb'

/** A line stays long enough to be read. Work that takes milliseconds would otherwise flicker past; the newest line always wins. */
const READ_MS = 450
/** After this long on one operation, it says where it is waiting. */
const LONG_MS = 8000

function useSteady<T extends { line: string }>(next: T): T {
  const [shown, setShown] = useState(next); const since = useRef(0); if (!shown.line && next.line) setShown(next)
  useEffect(() => {
    if (next.line === shown.line) return
    const t = setTimeout(() => { since.current = Date.now(); setShown(next) }, Math.max(0, since.current + READ_MS - Date.now())); return () => clearTimeout(t)
  }, [next, shown.line])
  return shown
}
/** Measured time in words. Null under a second: a number there would tell nobody anything. */
export const spent = (ms?: number) => { const s = Math.round((ms ?? 0) / 1000); return s < 1 ? null : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${s % 60 ? ` ${s % 60}s` : ''}` }
export function Steps({ list }: { list: { text: string; state: 'done' | 'failed' | 'now'; error?: string; ms?: number }[] }) {
  return (
    <ol className="space-y-1.5 text-[12.5px]" data-testid="steps">
      {list.map((s, i) => <li key={i} data-state={s.state} className="flex items-start gap-2"><span aria-hidden className={cx('mt-0.5 grid h-4 w-4 shrink-0 place-items-center', s.state === 'failed' ? 'text-[#b25b6d]' : 'text-accent')}>{s.state === 'done' ? <Check size={13} /> : s.state === 'failed' ? <X size={13} /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}</span><span className="min-w-0"><span className={s.state === 'now' ? 'text-ink' : 'text-muted'}>{s.text}</span>{spent(s.ms) && <span className="ml-1.5 text-[11.5px] tabular-nums text-muted">{spent(s.ms)}</span>}{s.state === 'failed' && <span className="block text-[#b25b6d]">Didn’t work{s.error ? `: ${s.error}` : ''}</span>}</span></li>)}
    </ol>
  )
}

/**
 * What the assistant is doing right now: one quiet line where the reply will appear, a small orb and the live status.
 * It fades in after a beat (see .activity in index.css), so an answer that is ready immediately never flashes a loader.
 * What is already done can be opened below it.
 */
export function ActivityIndicator() {
  const fx = useFx()   // the flowing energy from the first moment; Bobo's warm symbol when the effects are switched off
  const { text, stage, part, step, operations } = useActivity(); const [open, setOpen] = useState(false); const [now, setNow] = useState(() => Date.now())
  const line = text ?? ''; const shown = useSteady({ line, stage })
  const running = [...operations].reverse().find((o) => o.status === 'running'); const waited = running ? now - running.started_at : 0; const past = inOrder(operations)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  if (text === null) return null                                       // the moment before the message is saved: there is nothing true to say yet
  return (
    <div role="status" aria-live="polite" data-testid="activity" data-stage={shown.stage ?? ''} className="activity px-2 py-1.5">
      <div className="flex items-center gap-3.5">
        {fx ? <Loader size={22} /> : <BoboOrb state={shown.stage ? ORB[shown.stage] : orbStateFor(shown.line)} size={22} />}
        <span key={shown.line} className="activity-text min-w-0 text-[13.5px] leading-snug">
          <span className="activity-shine" data-testid="activity-line">{shown.line}</span>
          {part !== null && <span className="text-muted tabular-nums" data-testid="activity-percent"> {Math.floor(part * 100)}% of 100%</span>}
        </span>
        {past.length > 0 && <button type="button" aria-expanded={open} aria-label={open ? 'Hide the finished steps' : `Show the finished steps (${past.length})`} onClick={() => setOpen(!open)} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><ChevronRight size={14} className={cx('transition-transform', open && 'rotate-90')} /></button>}
      </div>
      {running && waited > LONG_MS && <p data-testid="activity-wait" aria-live="off" className="mt-0.5 pl-8 text-[12px] text-muted">{delay(running.via, Math.floor(waited / 1000), isOnline(), running.stage === 'WRITING')}</p>}
      {open && past.length > 0 && <div className="mt-1.5 pl-8">{step && <p className="mb-1.5 text-[12px] text-muted">Part {step.n} of {step.of} of your message</p>}<Steps list={[...past.map((o) => ({ text: o.text, state: o.status as 'done' | 'failed', error: o.error, ms: (o.completed_at ?? o.started_at) - o.started_at })), { text: line.replace(/…$/, ''), state: 'now' as const }]} /></div>}
    </div>
  )
}
