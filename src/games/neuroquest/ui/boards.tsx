import { useEffect, useRef, useState } from 'react'
import { Check, Delete, X } from 'lucide-react'
import { judgeMemory } from '../gen-memory'
import { describe } from '../gen-pattern'
import type { Answer } from '../engine'
import type { DualRound, FocusRound, LogicRound, MemoryRound, PatternRound } from '../types'
import { snd } from '../snd'
import { Burst, Panel, ShapeGlyph, TimeBar, cx, useRoundTimer } from './kit'

export interface BoardProps<R> { round: R; timed: boolean; paused: boolean; onDone: (a: Answer, rtMs: number, timedOut: boolean) => void }
const HUE = ['#3b2f26', '#8a5a2b', '#6b4a7a', '#2f6b62']

function Continue({ onClick, label = 'Continue' }: { onClick: () => void; label?: string }) {
  return <button type="button" autoFocus onClick={onClick} className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-full bg-ink text-sm font-medium text-bg transition active:scale-[.98]">{label}</button>
}
function Feedback({ ok, timedOut, children }: { ok: boolean; timedOut?: boolean; children: React.ReactNode }) {
  return (
    <div role="status" className={cx('mt-3 rounded-2xl px-3.5 py-3 text-[14px] leading-relaxed', ok ? 'bg-good/10 text-ink' : 'bg-bad/10 text-ink')}>
      <div className={cx('mb-1 flex items-center gap-1.5 text-[13px] font-semibold', ok ? 'text-good' : 'text-bad')}>{ok ? <Check size={15} /> : <X size={15} />}{ok ? 'Correct' : timedOut ? 'Time is up' : 'Not quite'}</div>
      {children}
    </div>
  )
}

// ---------- Memory Matrix ----------
export function MemoryBoard({ round, paused, onDone }: BoardProps<MemoryRound>) {
  const [phase, setPhase] = useState<'ready' | 'show' | 'input' | 'end'>('ready')
  const [lit, setLit] = useState<number | null>(null)
  const [taps, setTaps] = useState<number[]>([])
  const [wrong, setWrong] = useState<number | null>(null)
  const [burst, setBurst] = useState(0)
  const startedAt = useRef(0)
  const n = round.size * round.size

  // The sequence plays on its own; if the player pauses mid-way it simply plays again from the start on resume.
  useEffect(() => {
    if (paused) { setLit(null); if (phase === 'show') setPhase('ready'); return }
    if (phase === 'ready') { const t = setTimeout(() => setPhase('show'), 800); return () => clearTimeout(t) }
    if (phase !== 'show') return
    const timers: ReturnType<typeof setTimeout>[] = []; let i = 0
    const step = () => {
      if (i >= round.seq.length) { setLit(null); timers.push(setTimeout(() => { startedAt.current = performance.now(); setPhase('input') }, 380)); return }
      setLit(round.seq[i]); snd.tap()
      timers.push(setTimeout(() => { setLit(null); i++; timers.push(setTimeout(step, 230)) }, round.showMs))
    }
    step()
    return () => timers.forEach(clearTimeout)
  }, [phase, paused, round])

  const tap = (i: number) => {
    if (phase !== 'input' || paused) return
    const next = [...taps, i], j = judgeMemory(round, next)
    setTaps(next)
    if (j.mistake) { setWrong(i); setPhase('end'); snd.bad(); setTimeout(() => onDone({ mode: 'memory', taps: next }, performance.now() - startedAt.current, false), 1500) }
    else if (j.done) { setPhase('end'); setBurst(Date.now()); snd.good(); setTimeout(() => onDone({ mode: 'memory', taps: next }, performance.now() - startedAt.current, false), 1000) }
    else snd.tap()
  }
  const expected = wrong !== null ? round.seq[taps.length - 1] : null
  const label = phase === 'ready' ? 'Get ready…' : phase === 'show' ? 'Watch the tiles' : phase === 'input' ? `Your turn: ${taps.length} of ${round.seq.length}` : wrong !== null ? 'Not quite: the tile you needed is outlined' : 'Perfect'
  return (
    <Panel>
      <div role="status" aria-live="polite" className="mb-3 text-center text-[15px] font-medium">{label}</div>
      <div className="relative mx-auto grid w-full max-w-[360px] gap-2" style={{ gridTemplateColumns: `repeat(${round.size}, 1fr)` }}>
        <Burst at={burst} />
        {Array.from({ length: n }, (_, i) => {
          const on = lit === i, tapped = taps.includes(i) && i !== wrong, bad = wrong === i, hint = expected === i
          return (
            <button key={i} type="button" aria-label={`Tile ${Math.floor(i / round.size) + 1}, ${(i % round.size) + 1}${on ? ', lit' : ''}`} disabled={phase !== 'input'} onClick={() => tap(i)}
              className={cx('nq-tile aspect-square rounded-2xl border border-[#f1c9a5]/60 active:scale-95', bad && 'nq-shake')}
              style={{ background: on ? 'linear-gradient(145deg,#f6c99c,#e48a4a)' : bad ? '#e7a79a' : tapped ? '#f3dcc2' : 'rgba(255,255,255,.55)', boxShadow: on ? '0 0 28px 4px rgba(228,138,74,.55)' : hint ? 'inset 0 0 0 3px #c9a24b' : 'none' }} />
          )
        })}
      </div>
    </Panel>
  )
}

// ---------- Focus Hunter (also used by Dual Task) ----------
export function FocusGrid({ round, disabled, reveal, picked, onPick }: { round: FocusRound; disabled: boolean; reveal: boolean; picked: number | null; onPick: (i: number) => void }) {
  const px = round.size <= 3 ? 44 : round.size <= 5 ? 32 : 26
  return (
    <div role="group" aria-label="Find the symbol that is different" className="mx-auto grid w-full max-w-[380px] gap-1.5" style={{ gridTemplateColumns: `repeat(${round.size}, 1fr)` }}>
      {round.cells.map((c, i) => {
        const isT = i === round.target, bad = picked === i && !isT
        return (
          <button key={i} type="button" disabled={disabled} onClick={() => onPick(i)} aria-label={`Symbol ${i + 1}`}
            className={cx('nq-tile aspect-square rounded-xl border font-mono font-semibold leading-none active:scale-95', reveal && isT ? 'border-good bg-good/15' : bad ? 'nq-shake border-bad bg-bad/15' : 'border-[#f1c9a5]/50 bg-white/55')}
            style={{ fontSize: px, color: HUE[c.hue] }}>{c.glyph}</button>
        )
      })}
    </div>
  )
}

export function FocusBoard({ round, timed, paused, onDone }: BoardProps<FocusRound>) {
  const [picked, setPicked] = useState<number | null>(null)
  const [over, setOver] = useState<'hit' | 'miss' | 'time' | null>(null)
  const [burst, setBurst] = useState(0)
  const finish = (a: Extract<Answer, { mode: 'focus' }>, rt: number, to: boolean, wait: number) => setTimeout(() => onDone(a, rt, to), wait)
  const t = useRoundTimer({ active: !paused && over === null, limitMs: timed ? round.limitMs : null, onExpire: () => { setOver('time'); snd.bad(); finish({ mode: 'focus', cell: null }, round.limitMs, true, 1100) } })
  const pick = (i: number) => {
    if (over || paused) return
    const rt = t.read(); setPicked(i)
    if (i === round.target) { setOver('hit'); setBurst(Date.now()); snd.good() } else { setOver('miss'); snd.bad() }
    finish({ mode: 'focus', cell: i }, rt, false, 900)
  }
  return (
    <Panel>
      <div className="mb-3 flex items-center justify-between text-[13px] text-muted"><span>Tap the symbol that is different</span>{over === 'time' && <span className="font-medium text-bad">Time is up</span>}</div>
      {timed && <div className="mb-3"><TimeBar frac={t.frac} label="Time left" /></div>}
      <div className="relative"><Burst at={burst} /><FocusGrid round={round} disabled={over !== null || paused} reveal={over !== null} picked={picked} onPick={pick} /></div>
    </Panel>
  )
}

// ---------- Number Logic ----------
export function LogicBoard({ round, timed, paused, onDone }: BoardProps<LogicRound>) {
  const [chosen, setChosen] = useState<number | null>(null)
  const [done, setDone] = useState<null | { rt: number; timedOut: boolean }>(null)
  const t = useRoundTimer({ active: !paused && !done, limitMs: timed ? round.limitMs : null, onExpire: () => { setDone({ rt: round.limitMs, timedOut: true }); snd.bad() } })
  const pick = (v: number) => { if (done || paused) return; setChosen(v); setDone({ rt: t.read(), timedOut: false }); v === round.answer ? snd.good() : snd.bad() }
  const ok = done !== null && !done.timedOut && chosen === round.answer
  return (
    <Panel>
      {timed && <div className="mb-3"><TimeBar frac={t.frac} label="Time left" /></div>}
      <div className="text-center text-[15px] font-medium">{round.prompt}</div>
      {round.kind !== 'odd' && round.shown.length > 0 && (
        <div className="my-4 flex flex-wrap items-center justify-center gap-2" aria-label={`Sequence: ${round.shown.map((x) => (x === null ? 'blank' : x)).join(', ')}`}>
          {round.shown.map((x, i) => <span key={i} className={cx('grid h-11 min-w-11 place-items-center rounded-xl px-2.5 font-mono text-[18px] font-semibold tabular-nums', x === null ? 'border-2 border-dashed border-[#e48a4a] text-[#e48a4a]' : 'bg-white/70')}>{x ?? '?'}</span>)}
          {round.kind === 'sequence' && <span className="grid h-11 min-w-11 place-items-center rounded-xl border-2 border-dashed border-[#e48a4a] px-2.5 font-mono text-[18px] font-semibold text-[#e48a4a]">?</span>}
        </div>
      )}
      <div className={cx('mt-3 grid gap-2', round.options.length === 5 ? 'grid-cols-5' : 'grid-cols-2')} role="group" aria-label="Answers">
        {round.options.map((o) => {
          const right = done && o === round.answer, bad = done && chosen === o && o !== round.answer
          return <button key={o} type="button" disabled={!!done || paused} onClick={() => pick(o)} className={cx('nq-tile h-12 rounded-2xl border font-mono text-[18px] font-semibold tabular-nums active:scale-95', right ? 'border-good bg-good/15' : bad ? 'nq-shake border-bad bg-bad/15' : 'border-[#f1c9a5]/55 bg-white/65')}>{o}</button>
        })}
      </div>
      {done && <><Feedback ok={ok} timedOut={done.timedOut}>{round.explanation}</Feedback><Continue onClick={() => onDone({ mode: 'logic', value: done.timedOut ? null : chosen }, done.rt, done.timedOut)} /></>}
    </Panel>
  )
}

// ---------- Pattern Master ----------
export function PatternBoard({ round, timed, paused, onDone }: BoardProps<PatternRound>) {
  const [chosen, setChosen] = useState<number | null>(null)
  const [done, setDone] = useState<null | { rt: number; timedOut: boolean }>(null)
  const t = useRoundTimer({ active: !paused && !done, limitMs: timed ? round.limitMs : null, onExpire: () => { setDone({ rt: round.limitMs, timedOut: true }); snd.bad() } })
  const pick = (i: number) => { if (done || paused) return; setChosen(i); setDone({ rt: t.read(), timedOut: false }); i === round.answer ? snd.good() : snd.bad() }
  const ok = done !== null && !done.timedOut && chosen === round.answer
  return (
    <Panel>
      {timed && <div className="mb-3"><TimeBar frac={t.frac} label="Time left" /></div>}
      <div className="mb-3 text-center text-[15px] font-medium">{round.kind === 'matrix' ? 'Which shape completes the grid?' : 'Which shape comes next?'}</div>
      <div className="mx-auto grid max-w-[340px] gap-2" style={{ gridTemplateColumns: `repeat(${round.cols}, 1fr)` }}>
        {round.cells.map((c, i) => <div key={i} className={cx('grid aspect-square place-items-center rounded-xl', c ? 'bg-white/70' : 'border-2 border-dashed border-[#e48a4a]')}>{c ? <ShapeGlyph s={c} className="h-[78%] w-[78%]" /> : <span className="font-mono text-xl font-semibold text-[#e48a4a]">?</span>}</div>)}
      </div>
      <div className={cx('mx-auto mt-4 grid max-w-[360px] gap-2', round.options.length > 4 ? 'grid-cols-3' : 'grid-cols-4')} role="group" aria-label="Choices">
        {round.options.map((o, i) => {
          const right = done && i === round.answer, bad = done && chosen === i && i !== round.answer
          return <button key={i} type="button" aria-label={describe(o)} disabled={!!done || paused} onClick={() => pick(i)} className={cx('nq-tile grid aspect-square place-items-center rounded-2xl border active:scale-95', right ? 'border-good bg-good/15' : bad ? 'nq-shake border-bad bg-bad/15' : 'border-[#f1c9a5]/55 bg-white/65')}><ShapeGlyph s={o} className="h-[76%] w-[76%]" /></button>
        })}
      </div>
      {done && <><Feedback ok={ok} timedOut={done.timedOut}>{round.explanation}</Feedback><Continue onClick={() => onDone({ mode: 'pattern', option: done.timedOut ? null : chosen }, done.rt, done.timedOut)} /></>}
    </Panel>
  )
}

// ---------- Dual Task ----------
/** One target hunt inside a Dual Task round. Mounted fresh for every probe so each one has its own stopwatch. */
function ProbeStage({ probe, limitMs, timed, paused, onResult }: { probe: FocusRound; limitMs: number; timed: boolean; paused: boolean; onResult: (hit: boolean, rtMs: number) => void }) {
  const [picked, setPicked] = useState<number | null>(null)
  const [timedOut, setTimedOut] = useState(false)
  const settled = picked !== null || timedOut
  const t = useRoundTimer({ active: !paused && !settled, limitMs: timed ? limitMs : null, onExpire: () => { setTimedOut(true); snd.bad(); onResult(false, limitMs) } })
  const pick = (i: number) => { if (settled || paused) return; const hit = i === probe.target; setPicked(i); hit ? snd.good() : snd.bad(); onResult(hit, t.read()) }
  return (
    <div>
      <div className="mb-2 text-center text-[13px] text-muted">Keep the digits in mind. Tap the symbol that is different.</div>
      {timed && <div className="mb-3"><TimeBar frac={t.frac} label="Time left for this symbol" /></div>}
      <FocusGrid round={probe} disabled={settled || paused} reveal={settled} picked={picked} onPick={pick} />
    </div>
  )
}

export function DualBoard({ round, timed, paused, onDone }: BoardProps<DualRound>) {
  const [phase, setPhase] = useState<'show' | 'probe' | 'recall' | 'review'>('show')
  const [idx, setIdx] = useState(0)
  const [probes, setProbes] = useState<{ hit: boolean; rtMs: number }[]>([])
  const [typed, setTyped] = useState<number[]>([])

  // The digits are shown again from the start if the player pauses while they are on screen.
  useEffect(() => {
    if (paused || phase !== 'show') return
    const t = setTimeout(() => setPhase('probe'), round.showMs)
    return () => clearTimeout(t)
  }, [phase, paused, round])

  const record = (hit: boolean, rt: number) => {
    setProbes((p) => [...p, { hit, rtMs: rt }])
    setTimeout(() => { if (idx + 1 >= round.probes.length) setPhase('recall'); else setIdx((i) => i + 1) }, 650)
  }
  const rightDigits = typed.filter((d, i) => d === round.digits[i]).length
  const hits = probes.filter((p) => p.hit).length
  const add = (d: number) => { if (typed.length < round.digits.length) { snd.tap(); setTyped([...typed, d]) } }

  return (
    <Panel>
      <div className="mb-2 flex items-center justify-between text-[12.5px] text-muted"><span>Task 1: remember the digits</span><span>Task 2: find the odd symbol ({Math.min(idx + 1, round.probes.length)}/{round.probes.length})</span></div>
      {phase === 'show' && <div role="status" aria-live="polite"><div className="mb-3 text-center text-[15px] font-medium">Remember these digits</div><div className="flex justify-center gap-2" aria-label={`Digits: ${round.digits.join(' ')}`}>{round.digits.map((d, i) => <span key={i} className="grid h-14 w-11 place-items-center rounded-xl bg-white/75 font-mono text-[28px] font-semibold">{d}</span>)}</div></div>}
      {phase === 'probe' && <ProbeStage key={idx} probe={round.probes[idx]} limitMs={round.probeLimitMs} timed={timed} paused={paused} onResult={record} />}
      {(phase === 'recall' || phase === 'review') && (
        <div>
          <div className="mb-3 text-center text-[15px] font-medium">{phase === 'recall' ? 'Type the digits in order' : 'Both tasks, scored separately'}</div>
          <div className="flex justify-center gap-2" aria-label="Your digits">
            {round.digits.map((d, i) => {
              const have = typed[i] !== undefined, ok = phase === 'review' && typed[i] === d, bad = phase === 'review' && !ok
              return <span key={i} className={cx('grid h-14 w-11 place-items-center rounded-xl font-mono text-[26px] font-semibold', ok ? 'bg-good/15 text-good' : bad ? 'bg-bad/15 text-bad' : 'bg-white/75')}>{have ? typed[i] : <i className="not-italic text-muted/40">·</i>}</span>
            })}
          </div>
          {phase === 'review' && <div className="mt-2 text-center text-[13px] text-muted">Correct sequence: <span className="font-mono font-semibold text-ink">{round.digits.join(' ')}</span></div>}
          {phase === 'recall' && (
            <div className="mx-auto mt-4 grid max-w-[260px] grid-cols-3 gap-2">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => <button key={d} type="button" onClick={() => add(d)} className="nq-tile h-12 rounded-2xl border border-[#f1c9a5]/55 bg-white/65 font-mono text-[18px] font-semibold active:scale-95">{d}</button>)}
              <button type="button" aria-label="Delete last digit" onClick={() => setTyped(typed.slice(0, -1))} className="nq-tile grid h-12 place-items-center rounded-2xl border border-[#f1c9a5]/55 bg-white/40 active:scale-95"><Delete size={18} /></button>
              <button type="button" onClick={() => add(0)} className="nq-tile h-12 rounded-2xl border border-[#f1c9a5]/55 bg-white/65 font-mono text-[18px] font-semibold active:scale-95">0</button>
              <button type="button" aria-label="Check my answer" disabled={typed.length !== round.digits.length} onClick={() => { setPhase('review'); rightDigits === round.digits.length ? snd.good() : snd.bad() }} className="nq-tile grid h-12 place-items-center rounded-2xl bg-ink text-bg active:scale-95 disabled:opacity-35"><Check size={18} /></button>
            </div>
          )}
          {phase === 'review' && (
            <>
              <div className="mt-3 grid grid-cols-2 gap-2 text-center text-[13px]">
                <div className="rounded-2xl bg-white/60 px-3 py-2"><div className="text-muted">Memory</div><b className="text-[16px] tabular-nums">{rightDigits}/{round.digits.length}</b></div>
                <div className="rounded-2xl bg-white/60 px-3 py-2"><div className="text-muted">Focus</div><b className="text-[16px] tabular-nums">{hits}/{round.probes.length}</b></div>
              </div>
              <Continue onClick={() => onDone({ mode: 'dual', typed, probes }, probes.reduce((a, p) => a + p.rtMs, 0), false)} />
            </>
          )}
        </div>
      )}
    </Panel>
  )
}
