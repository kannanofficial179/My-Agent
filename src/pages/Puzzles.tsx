import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { useSearchParams } from 'react-router-dom'
import { Lightbulb, RotateCcw, SkipForward, Flame, Target, Timer, CalendarDays, CheckCircle2, XCircle, Eye, Zap } from 'lucide-react'
import { Board, type MoveInput } from '@/components/Board'
import { Badge, Button, Card, PageHeader, Segmented, Stat, cx } from '@/components/ui'
import { CATEGORIES, PUZZLES, THEME_LABEL, dailyPuzzle, type Puzzle } from '@/data/puzzles'
import { useApp } from '@/store/app'
import { addPuzzleAttempt, bumpDaily, getPuzzleProgress, putPuzzleProgress, addTraining } from '@/db/db'
import type { PuzzleProgress } from '@/db/types'
import { getAnalysisEngine } from '@/engine/browser'
import { applyUci } from '@/lib/chessUtils'
import { eloUpdate, XP } from '@/lib/progress'
import { hintFor } from '@/lib/coach'
import { sfx } from '@/lib/sound'

type Phase = 'solving' | 'solved' | 'failed'
interface Result { puzzle: Puzzle; solved: boolean; hints: number; timeMs: number; firstTry: boolean }

function Solver({ puzzle, onResult, onNext, rush }: { puzzle: Puzzle; onResult: (r: Result) => void; onNext: () => void; rush?: boolean }) {
  const settings = useApp((s) => s.settings)
  const chessRef = useRef(new Chess(puzzle.fen))
  const [fen, setFen] = useState(puzzle.fen)
  const [step, setStep] = useState(0)
  const [phase, setPhase] = useState<Phase>('solving')
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null)
  const [wrong, setWrong] = useState<string | null>(null)
  const [hints, setHints] = useState(0)
  const [failures, setFailures] = useState(0)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('Find the best move.')
  const [dynamic, setDynamic] = useState(false)
  const [reveal, setReveal] = useState<{ from: string; to: string } | null>(null)
  const start = useRef(Date.now())
  const solver = puzzle.fen.split(' ')[1] as 'w' | 'b'
  const reported = useRef(false)

  const finish = useCallback((solved: boolean) => {
    setPhase(solved ? 'solved' : 'failed')
    if (reported.current) return                       // a retry finishes on screen but is not scored again
    reported.current = true
    onResult({ puzzle, solved, hints, timeMs: Date.now() - start.current, firstTry: failures === 0 })
  }, [onResult, puzzle, hints, failures])

  const play = useCallback((uci: string) => {
    const m = applyUci(chessRef.current, uci)
    if (!m) return null
    setFen(chessRef.current.fen()); setLastMove({ from: m.from, to: m.to })
    if (settings.sound) (m.captured ? sfx.capture : m.san.includes('+') ? sfx.check : sfx.move)()
    return m
  }, [settings.sound])

  const opponentReply = useCallback(async (nextStep: number, isDynamic: boolean) => {
    await new Promise((r) => setTimeout(r, 420))
    let uci = !isDynamic ? puzzle.solution[nextStep] : null
    if (!uci) {
      try {
        const e = await getAnalysisEngine()
        const res = await e.search(chessRef.current.fen(), { depth: 12, timeoutMs: 15000 })
        uci = res.bestmove
      } catch { uci = null }
    }
    if (uci) play(uci)
    setStep(nextStep + 1)
    setBusy(false)
  }, [puzzle.solution, play])

  const onMove = useCallback(async (inp: MoveInput) => {
    if (phase !== 'solving' || busy) return
    const uci = inp.from + inp.to + (inp.promotion ?? '')
    const expected = puzzle.solution[step]
    const solverMovesDone = Math.floor(step / 2)
    const remaining = (puzzle.mateIn ?? 1) - solverMovesDone
    let ok = !dynamic && uci === expected
    let nowDynamic = dynamic

    if (!ok && puzzle.goal === 'mate') {
      // Alternative mate: legal move that still mates in the remaining number of moves (verified by the local engine).
      const probe = new Chess(chessRef.current.fen())
      const mv = applyUci(probe, uci)
      if (mv) {
        if (probe.isCheckmate()) ok = true
        else if (remaining > 1) {
          setBusy(true); setMsg('Checking your idea with the engine…')
          try {
            const e = await getAnalysisEngine()
            const r = await e.search(probe.fen(), { depth: 14, timeoutMs: 15000 })
            const l = r.lines[0]
            if (l && l.mate !== undefined && l.mate < 0 && Math.abs(l.mate) <= remaining - 1) { ok = true; nowDynamic = true }
          } catch { /* engine unavailable → treat as wrong */ }
          setBusy(false)
        }
      }
    }

    if (!ok) {
      sfx.wrong(); setFailures((f) => f + 1); setWrong(inp.to); setMsg('Not the best move — try again.')
      setTimeout(() => setWrong(null), 700)
      if (rush) finish(false)
      return
    }
    const m = play(uci)
    if (!m) return
    setReveal(null); setDynamic(nowDynamic); setMsg('Correct!')
    const done = chessRef.current.isCheckmate() || (!nowDynamic && step + 1 >= puzzle.solution.length)
    if (done) { sfx.correct(); finish(true); return }
    setStep(step + 1); setBusy(true)
    void opponentReply(step + 1, nowDynamic)
  }, [phase, busy, puzzle, step, dynamic, rush, finish, play, opponentReply])

  const hint = () => {
    if (phase !== 'solving' || dynamic) return
    const next = Math.min(3, hints + 1)
    setHints(next)
    const exp = puzzle.solution[step]
    if (exp) {
      setMsg(hintFor(chessRef.current.fen(), exp, next as 1 | 2 | 3))
      if (next >= 2) setReveal({ from: exp.slice(0, 2), to: next === 3 ? exp.slice(2, 4) : exp.slice(0, 2) })
    }
  }

  const showSolution = () => {
    if (phase === 'solving') finish(false)
    const c = new Chess(puzzle.fen)
    const sans: string[] = []
    for (const u of puzzle.solution) { const m = applyUci(c, u); if (m) sans.push(m.san) }
    setMsg(`Solution: ${sans.join(' ')}`)
  }

  const status = phase === 'solved' ? 'good' : phase === 'failed' ? 'bad' : 'idle'
  const highlights = wrong ? { [wrong]: 'rgba(248,113,113,.7)' } : reveal ? { [reveal.from]: 'rgba(74,222,128,.6)', ...(reveal.to !== reveal.from ? { [reveal.to]: 'rgba(74,222,128,.6)' } : {}) } : undefined

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,620px)_1fr]">
      <div className="board-fit mx-auto w-full"><Board fen={fen} orientation={solver === 'w' ? 'white' : 'black'} movable={phase === 'solving' && !busy ? solver : false} onMove={onMove} lastMove={lastMove} highlights={highlights} label="Puzzle board" /></div>
      <div className="space-y-4">
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent">{solver === 'w' ? 'White' : 'Black'} to move</Badge>
            <Badge tone="gold">~{puzzle.rating}</Badge>
            <Badge>{puzzle.tier}</Badge>
            {puzzle.themes.filter((t) => phase !== 'solving' || t.startsWith('mateIn') || t === 'checkmate').slice(0, 3).map((t) => <Badge key={t}>{THEME_LABEL[t] ?? t}</Badge>)}
          </div>
          <div className={cx('flex items-center gap-2 rounded-xl px-4 py-3 text-sm', status === 'good' && 'bg-good/10 text-good', status === 'bad' && 'bg-bad/10 text-bad', status === 'idle' && 'bg-surface-2')} role="status">
            {status === 'good' ? <CheckCircle2 size={18} /> : status === 'bad' ? <XCircle size={18} /> : <Target size={18} />}
            <span>{phase === 'solved' ? (hints ? 'Solved with a hint.' : failures ? 'Solved after a mistake.' : 'Solved — well done!') : phase === 'failed' ? (msg.startsWith('Solution') ? msg : 'Not solved this time.') : msg}</span>
          </div>
          {phase !== 'solving' && <p className="text-sm leading-relaxed text-muted">{puzzle.explanation}</p>}
          <div className="flex flex-wrap gap-2">
            {phase === 'solving' && <>
              <Button size="sm" onClick={hint} disabled={hints >= 3 || dynamic} icon={<Lightbulb size={15} />}>Hint {hints ? `(${hints}/3)` : ''}</Button>
              <Button size="sm" variant="ghost" onClick={showSolution} icon={<Eye size={15} />}>Show solution</Button>
            </>}
            {phase !== 'solving' && !msg.startsWith('Solution') && puzzle.solution.length > 0 && !rush && <Button size="sm" variant="ghost" onClick={showSolution} icon={<Eye size={15} />}>Show line</Button>}
            {phase === 'failed' && !rush && <Button size="sm" onClick={() => { chessRef.current = new Chess(puzzle.fen); setFen(puzzle.fen); setStep(0); setLastMove(null); setPhase('solving'); reported.current = true; setMsg('Try again (no rating change).'); setBusy(false) }} icon={<RotateCcw size={15} />}>Retry</Button>}
            <Button size="sm" variant={phase === 'solving' ? 'ghost' : 'primary'} onClick={onNext} icon={<SkipForward size={15} />}>{phase === 'solving' ? 'Skip' : 'Next puzzle'}</Button>
          </div>
        </Card>
      </div>
    </div>
  )
}

export default function Puzzles() {
  const { profile, patchProfile, award, notify } = useApp()
  const [sp] = useSearchParams()
  const [mode, setMode] = useState<'train' | 'daily' | 'rush'>(sp.get('mode') === 'daily' ? 'daily' : 'train')
  const [cat, setCat] = useState('all')
  const [progress, setProgress] = useState<Map<string, PuzzleProgress>>(new Map())
  const [current, setCurrent] = useState<Puzzle | null>(null)
  const [serial, setSerial] = useState(0)
  const [rush, setRush] = useState<{ end: number; solved: number; strikes: number; over: boolean; tried: number; pool: Puzzle[] } | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => { void getPuzzleProgress().then((rows) => setProgress(new Map(rows.map((r) => [r.puzzleId, r])))) }, [])

  const pool = useMemo(() => {
    const theme = CATEGORIES.find((c) => c.id === cat)?.theme
    return theme ? PUZZLES.filter((p) => p.themes.includes(theme)) : PUZZLES
  }, [cat])

  const pick = useCallback((from: Puzzle[], excludeId?: string) => {
    const rating = profile!.puzzleRating
    const unsolved = from.filter((p) => !progress.get(p.id)?.solved && p.id !== excludeId)
    const candidates = (unsolved.length ? unsolved : from.filter((p) => p.id !== excludeId)).sort((a, b) => Math.abs(a.rating - rating) - Math.abs(b.rating - rating))
    const top = candidates.slice(0, 5)
    return top[Math.floor(Math.random() * top.length)] ?? from[0] ?? null
  }, [profile, progress])

  const next = useCallback(() => {
    if (mode === 'daily') { setCurrent(dailyPuzzle()); setSerial((s) => s + 1); return }
    if (mode === 'rush' && rush && !rush.over) {
      const tried = rush.tried + 1                     // Skip: past this puzzle, no life lost
      setRush({ ...rush, tried }); setCurrent(rush.pool[tried % rush.pool.length]); setSerial((s) => s + 1); return
    }
    setCurrent((cur) => pick(pool, cur?.id)); setSerial((s) => s + 1)
  }, [mode, pool, pick, rush])

  useEffect(() => { if (mode !== 'rush') { setRush(null); next() } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [mode, cat])

  // rush clock
  useEffect(() => {
    if (!rush || rush.over) return
    const id = setInterval(() => { setTick((t) => t + 1); if (Date.now() >= rush.end) endRush() }, 250)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rush])

  const endRush = useCallback(() => {
    setRush((r) => {
      if (!r || r.over) return r
      void addTraining({ module: 'puzzle-rush', at: Date.now(), total: Math.max(r.tried, r.solved), correct: r.solved, timeMs: 180000, difficulty: 0 })
      void award(Math.min(60, 10 + r.solved * 5), `Puzzle Rush: ${r.solved} solved`, 180000)
      return { ...r, over: true }
    })
  }, [award])

  const startRush = () => {
    const pool2 = [...PUZZLES].sort((a, b) => a.rating - b.rating).filter((_, i) => i % 2 === 0)
    // gradually harder, shuffled within windows
    const windows: Puzzle[] = []
    for (let i = 0; i < pool2.length; i += 6) windows.push(...pool2.slice(i, i + 6).sort(() => Math.random() - 0.5))
    setRush({ end: Date.now() + 180000, solved: 0, strikes: 0, over: false, tried: 0, pool: windows })
    setCurrent(windows[0]); setSerial((s) => s + 1)
  }

  const onResult = useCallback(async (r: Result) => {
    const p = profile!
    const prevProg = progress.get(r.puzzle.id)
    const assisted = r.hints > 0
    const score = r.solved && !assisted ? (r.firstTry ? 1 : 0.5) : r.solved ? 0.5 : 0
    const k = prevProg?.solved ? 8 : 32
    const newRating = Math.max(400, eloUpdate(p.puzzleRating, r.puzzle.rating, score, k))
    const streakOk = r.solved && !assisted && r.firstTry
    const streak = streakOk ? { current: p.puzzleStreak.current + 1, best: Math.max(p.puzzleStreak.best, p.puzzleStreak.current + 1) } : { current: 0, best: p.puzzleStreak.best }
    if (mode !== 'rush' || true) await patchProfile({ puzzleRating: newRating, puzzleStreak: streak })
    const prog: PuzzleProgress = {
      puzzleId: r.puzzle.id, solved: (prevProg?.solved ?? false) || r.solved, attempts: (prevProg?.attempts ?? 0) + 1,
      failures: (prevProg?.failures ?? 0) + (r.solved ? 0 : 1), bestTimeMs: r.solved ? Math.min(prevProg?.bestTimeMs ?? Infinity, r.timeMs) : prevProg?.bestTimeMs, lastAt: Date.now(),
    }
    await putPuzzleProgress(prog)
    setProgress((m) => new Map(m).set(prog.puzzleId, prog))
    await addPuzzleAttempt({ puzzleId: r.puzzle.id, at: Date.now(), solved: r.solved, timeMs: r.timeMs, hints: r.hints, ratingBefore: p.puzzleRating, ratingAfter: newRating, themes: r.puzzle.themes })
    await bumpDaily({ puzzles: 1, puzzlesSolved: r.solved ? 1 : 0, practiceMs: r.timeMs })
    await award(r.solved ? (prevProg?.solved ? 4 : XP.puzzleSolved) : XP.puzzleAttempt, undefined, 0)
    if (mode === 'rush') {
      setRush((rr) => {
        if (!rr || rr.over) return rr
        const upd = { ...rr, tried: rr.tried + 1, solved: rr.solved + (r.solved ? 1 : 0), strikes: rr.strikes + (r.solved ? 0 : 1) }
        if (upd.strikes >= 3) setTimeout(endRush, 0)
        return upd
      })
      setTimeout(() => { setCurrent((cur) => { void cur; return cur }); setRush((rr) => { if (rr && !rr.over) { setCurrent(rr.pool[rr.tried % rr.pool.length]); setSerial((s) => s + 1) } return rr }) }, r.solved ? 600 : 1200)
    } else if (r.solved && !assisted && r.firstTry && mode === 'daily') notify({ title: 'Daily puzzle complete', kind: 'success', to: '/puzzles' })
  }, [profile, progress, mode, patchProfile, award, notify, endRush])

  const solvedCount = [...progress.values()].filter((x) => x.solved).length
  const left = rush ? Math.max(0, Math.ceil((rush.end - Date.now()) / 1000)) : 0
  void tick

  return (
    <div>
      <PageHeader title="Puzzle Arena"
        actions={<Segmented value={mode} onChange={(m) => setMode(m)} label="Mode" options={[{ value: 'train', label: <span className="flex items-center gap-1"><Target size={14} />Train</span> }, { value: 'daily', label: <span className="flex items-center gap-1"><CalendarDays size={14} />Daily</span> }, { value: 'rush', label: <span className="flex items-center gap-1"><Timer size={14} />Timed</span> }]} />} />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Puzzle rating" value={profile!.puzzleRating} tone="gold" sub="Local estimate" />
        <Stat label="Streak" value={<span className="flex items-center gap-1.5"><Flame size={20} className="text-accent" />{profile!.puzzleStreak.current}</span>} sub={`Best ${profile!.puzzleStreak.best}`} />
        <Stat label="Solved" value={`${solvedCount} / ${PUZZLES.length}`} />
        <Stat label="Mode" value={mode === 'train' ? 'Training' : mode === 'daily' ? 'Daily' : 'Timed'} sub={mode === 'rush' && rush ? `${rush.solved} solved · ${3 - rush.strikes} lives` : undefined} />
      </div>

      {mode === 'train' && (
        <div className="mb-5 flex flex-wrap gap-1.5" role="group" aria-label="Category">
          {CATEGORIES.map((c) => {
            const n = c.theme ? PUZZLES.filter((p) => p.themes.includes(c.theme)).length : PUZZLES.length
            return <button key={c.id} onClick={() => setCat(c.id)} aria-pressed={cat === c.id} className={cx('rounded-full px-3 py-1.5 text-xs transition', cat === c.id ? 'bg-accent text-white' : 'bg-surface-2 text-muted hover:text-ink')}>{c.label} <span className="opacity-60">{n}</span></button>
          })}
        </div>
      )}

      {mode === 'rush' && (!rush || rush.over) && (
        <Card className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xl font-semibold">{rush?.over ? `Time! You solved ${rush.solved}` : 'Timed challenge'}</div>
            <p className="text-sm text-muted">Solve as many as you can in 3 minutes. Three mistakes end the run. No pressure beyond that — it’s practice.</p>
          </div>
          <Button variant="gold" size="lg" onClick={startRush} icon={<Zap size={18} />}>{rush?.over ? 'Play again' : 'Start'}</Button>
        </Card>
      )}
      {mode === 'rush' && rush && !rush.over && (
        <div className="mb-4 flex items-center gap-4 rounded-2xl bg-surface-2 px-4 py-2"><Timer size={18} className="text-accent" /><span className="font-mono text-2xl tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span><span className="text-sm text-muted">Solved {rush.solved} · Lives {3 - rush.strikes}</span></div>
      )}

      {current && (mode !== 'rush' || (rush && !rush.over)) ? (
        <Solver key={`${current.id}-${serial}`} puzzle={current} onResult={onResult} onNext={next} rush={mode === 'rush'} />
      ) : mode !== 'rush' ? <Card>Loading puzzle…</Card> : null}
    </div>
  )
}
