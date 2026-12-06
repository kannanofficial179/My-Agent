import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { Brain as BrainIcon, Eye, Target, Compass, Scale, MemoryStick, Calculator, ArrowRight, RotateCcw, Check, X, Info } from 'lucide-react'
import { Board, type MoveInput } from '@/components/Board'
import { Badge, Button, Card, PageHeader, Progress, Segmented, Spinner, cx } from '@/components/ui'
import { MODULES, fenToMap, makeExercises, placementToFen, type Exercise, type ModuleId } from '@/lib/brain'
import { addTraining, bumpDaily, listTraining } from '@/db/db'
import type { TrainingSession } from '@/db/types'
import { getAnalysisEngine } from '@/engine/browser'
import { useApp } from '@/store/app'
import { XP } from '@/lib/progress'
import { sfx } from '@/lib/sound'
import { trainingByModule } from '@/lib/stats'

const ICONS: Record<ModuleId, typeof Eye> = { visual: Eye, tactics: Target, strategy: Compass, decision: Scale, memory: MemoryStick, calc: Calculator }
const GLYPH: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙', k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
const N_EX = 6

function ExerciseView({ ex, onDone }: { ex: Exercise; onDone: (score: number) => void }) {
  const [phase, setPhase] = useState<'memorize' | 'answer' | 'result'>(ex.kind === 'rebuild' || ex.kind === 'diff' ? 'memorize' : 'answer')
  const [left, setLeft] = useState(ex.kind === 'rebuild' || ex.kind === 'diff' ? ex.memorizeMs : 0)
  const [picked, setPicked] = useState<number | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [score, setScore] = useState(0)
  const [placed, setPlaced] = useState<Record<string, string>>({})
  const [tool, setTool] = useState<string>('P')
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null)
  const [fenNow, setFenNow] = useState(ex.fen)
  const done = useRef(false)

  useEffect(() => {
    if (phase !== 'memorize') return
    const t0 = Date.now(); const total = left
    const id = setInterval(() => { const l = total - (Date.now() - t0); if (l <= 0) { clearInterval(id); setLeft(0); setPhase('answer') } else setLeft(l) }, 100)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase === 'memorize'])

  const finish = (s: number) => { if (done.current) return; done.current = true; setScore(s); setPhase('result'); (s >= 0.99 ? sfx.correct : s > 0 ? sfx.move : sfx.wrong)() }

  const toggle = (sq: Square) => { if (phase !== 'answer') return; setSel((s) => { const n = new Set(s); n.has(sq) ? n.delete(sq) : n.add(sq); return n }) }
  const submitSquares = (targets: string[]) => {
    const t = new Set(targets); const hit = [...sel].filter((s) => t.has(s)).length; const bad = [...sel].filter((s) => !t.has(s)).length
    finish(Math.max(0, (hit - bad * 0.5) / t.size))
  }
  const onBuildClick = (sq: Square) => {
    if (phase !== 'answer' || ex.kind !== 'rebuild') return
    setPlaced((p) => { const n = { ...p }; if (tool === 'x' || n[sq] === tool) delete n[sq]; else n[sq] = tool; return n })
  }
  const submitRebuild = () => {
    const truth = fenToMap(ex.fen)
    const sqs = new Set([...Object.keys(truth), ...Object.keys(placed)])
    let ok = 0
    for (const s of sqs) if (truth[s] === placed[s]) ok++
    finish(ok / sqs.size)
  }

  const orientation = ex.orientation
  let board: React.ReactNode = null
  if (ex.kind === 'choice') {
    board = <Board fen={ex.fen} orientation={orientation} label="Exercise position" />
  } else if (ex.kind === 'squares') {
    const hl: Record<string, string> = {}
    sel.forEach((s) => (hl[s] = 'rgba(143,127,247,.7)'))
    if (phase === 'result') ex.targets.forEach((s) => (hl[s] = sel.has(s) ? 'rgba(74,222,128,.7)' : 'rgba(248,113,113,.7)'))
    board = <Board fen={ex.fen} orientation={orientation} highlights={hl} onSquareClick={toggle} label="Click squares" />
  } else if (ex.kind === 'move') {
    board = <Board fen={fenNow} orientation={orientation} movable={phase === 'answer' ? (new Chess(ex.fen).turn()) : false} lastMove={lastMove} onMove={(m: MoveInput) => {
      const c = new Chess(ex.fen); const mv = c.move({ from: m.from, to: m.to, promotion: m.promotion }); setFenNow(c.fen()); setLastMove({ from: mv.from, to: mv.to })
      finish(ex.answers.includes(m.from + m.to + (m.promotion ?? '')) ? 1 : 0)
    }} label="Find the move" />
  } else if (ex.kind === 'rebuild') {
    board = phase === 'memorize' ? <Board fen={ex.fen} label="Memorise" /> : <Board fen={phase === 'result' ? ex.fen : placementToFen(placed)} highlights={phase === 'result' ? Object.fromEntries([...new Set([...Object.keys(placed), ...Object.keys(fenToMap(ex.fen))])].map((s) => [s, fenToMap(ex.fen)[s] === placed[s] ? 'rgba(74,222,128,.45)' : 'rgba(248,113,113,.55)'])) : undefined} onSquareClick={onBuildClick} label="Rebuild the position" />
  } else if (ex.kind === 'diff') {
    const hl: Record<string, string> = {}
    sel.forEach((s) => (hl[s] = 'rgba(143,127,247,.7)'))
    if (phase === 'result') ex.targets.forEach((s) => (hl[s] = sel.has(s) ? 'rgba(74,222,128,.7)' : 'rgba(248,113,113,.7)'))
    board = <Board fen={phase === 'memorize' ? ex.fen : ex.fenB} highlights={hl} onSquareClick={toggle} label={phase === 'memorize' ? 'Memorise' : 'Find the differences'} />
  }

  const prompt = ex.kind === 'rebuild' && phase === 'memorize' ? 'Memorise every piece…' : ex.kind === 'diff' && phase === 'memorize' ? 'Memorise this position…' : ex.prompt
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,520px)_1fr]">
      <div className="board-fit mx-auto w-full">{board}</div>
      <div className="space-y-4">
        <Card className="space-y-3">
          <div className="text-lg leading-snug">{prompt}</div>
          {phase === 'memorize' && <div className="space-y-2"><Progress value={ex.kind === 'rebuild' || ex.kind === 'diff' ? (left / ex.memorizeMs) * 100 : 0} tone="gold" /><div className="text-sm tabular-nums text-muted">{(left / 1000).toFixed(1)}s</div><Button size="sm" onClick={() => setPhase('answer')}>I’m ready</Button></div>}
          {ex.kind === 'choice' && ex.moves && <div className="rounded-2xl bg-surface-2 p-3 font-mono text-sm">{ex.moves}</div>}
          {ex.kind === 'choice' && (
            <div className="space-y-2">{ex.options.map((o, i) => (
              <button key={i} disabled={phase === 'result'} onClick={() => { setPicked(i); finish(ex.correct.includes(i) ? 1 : 0) }}
                className={cx('block w-full rounded-xl border px-4 py-3 text-left text-sm transition', phase === 'result' && ex.correct.includes(i) ? 'border-good bg-good/10' : picked === i ? 'border-bad bg-bad/10' : 'border-line bg-surface-2 hover:bg-surface-3')}>{o}</button>))}</div>
          )}
          {(ex.kind === 'squares' || (ex.kind === 'diff' && phase !== 'memorize')) && phase === 'answer' && <Button variant="primary" onClick={() => submitSquares(ex.kind === 'squares' ? ex.targets : ex.targets)} disabled={!sel.size}>Check answer ({sel.size} selected)</Button>}
          {ex.kind === 'rebuild' && phase === 'answer' && (
            <div className="space-y-3"><div className="flex flex-wrap gap-1" role="toolbar" aria-label="Piece palette">{['K', 'Q', 'R', 'B', 'N', 'P', 'k', 'q', 'r', 'b', 'n', 'p', 'x'].map((p) => <button key={p} onClick={() => setTool(p)} aria-pressed={tool === p} aria-label={p === 'x' ? 'Eraser' : p} className={cx('grid h-10 w-10 place-items-center rounded-lg text-2xl', tool === p ? 'bg-accent text-white' : 'bg-surface-2 hover:bg-surface-3')}>{p === 'x' ? '⌫' : GLYPH[p]}</button>)}</div><p className="text-xs text-muted">Pick a piece, then click squares. Click a placed piece again to remove it.</p><Button variant="primary" onClick={submitRebuild}>Check answer</Button></div>
          )}
          {ex.kind === 'move' && phase === 'answer' && <p className="text-xs text-muted">Drag or click a piece to move it.</p>}
          {phase === 'result' && (
            <div className="space-y-3"><div className={cx('flex items-center gap-2 rounded-xl p-3 text-sm', score >= 0.99 ? 'bg-good/10 text-good' : score > 0 ? 'bg-warn/10 text-warn' : 'bg-bad/10 text-bad')}>{score >= 0.99 ? <Check size={16} /> : <X size={16} />}{score >= 0.99 ? 'Correct!' : score > 0 ? `Partly right (${Math.round(score * 100)}%)` : 'Not this time.'}</div><p className="text-sm text-muted">{ex.explain}</p><Button variant="primary" onClick={() => onDone(score)} icon={<ArrowRight size={16} />}>Next</Button></div>
          )}
        </Card>
      </div>
    </div>
  )
}

export default function Brain() {
  const { award } = useApp()
  const [sessions, setSessions] = useState<TrainingSession[]>([])
  const [mod, setMod] = useState<ModuleId | null>(null)
  const [diff, setDiff] = useState<1 | 2 | 3>(1)
  const [exs, setExs] = useState<Exercise[] | null>(null)
  const [i, setI] = useState(0)
  const [scores, setScores] = useState<number[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [t0, setT0] = useState(0)
  const [finished, setFinished] = useState<TrainingSession | null>(null)

  useEffect(() => { void listTraining().then(setSessions) }, [finished])
  const stats = useMemo(() => trainingByModule(sessions), [sessions])

  const start = async (m: ModuleId) => {
    setMod(m); setLoading(true); setErr(''); setFinished(null); setScores([]); setI(0)
    try {
      const engine = MODULES.find((x) => x.id === m)?.needsEngine ? await getAnalysisEngine() : undefined
      if (engine) { engine.setOption('UCI_LimitStrength', false); engine.setOption('Skill Level', 20) }
      const list = await makeExercises(m, diff, N_EX, Math.random, engine && { search: (fen, o) => engine.search(fen, o) })
      setExs(list); setT0(Date.now())
    } catch { setErr('Could not prepare this module (the engine may be unavailable). Try again.'); setMod(null) }
    setLoading(false)
  }

  const onDone = useCallback(async (score: number) => {
    const next = [...scores, score]
    setScores(next)
    if (next.length < N_EX) { setI(i + 1); return }
    const correct = next.reduce((a, b) => a + b, 0)
    const row: TrainingSession = { module: mod!, at: Date.now(), total: N_EX, correct: Math.round(correct * 100) / 100, timeMs: Date.now() - t0, difficulty: diff }
    await addTraining(row)
    await bumpDaily({ training: 1, practiceMs: row.timeMs })
    await award(XP.training + Math.round(correct * 2), 'Brain training complete')
    setFinished(row)
  }, [scores, i, mod, t0, diff, award])

  if (mod && exs && !finished && !loading) {
    return (
      <div>
        <PageHeader title={MODULES.find((m) => m.id === mod)!.title} subtitle={`Exercise ${i + 1} of ${N_EX} · difficulty ${diff}`} actions={<Button variant="ghost" onClick={() => { setMod(null); setExs(null) }}>Quit</Button>} />
        <Progress className="mb-5" value={(i / N_EX) * 100} />
        <ExerciseView key={i} ex={exs[i]} onDone={onDone} />
      </div>
    )
  }

  if (finished) {
    const pct = Math.round((finished.correct / finished.total) * 100)
    return (
      <div>
        <PageHeader title="Session complete" />
        <Card className="mx-auto max-w-lg space-y-4 text-center"><BrainIcon className="mx-auto text-accent" size={36} /><div className="font-semibold tracking-tight text-4xl">{pct}%</div><div className="text-muted">{finished.correct} of {finished.total} · {Math.round(finished.timeMs / 1000)} seconds · difficulty {finished.difficulty}</div>
          <p className="text-xs text-muted">This is practice feedback on chess-thinking drills, not an IQ or intelligence score.</p>
          <div className="flex justify-center gap-2"><Button variant="primary" onClick={() => start(finished.module as ModuleId)} icon={<RotateCcw size={16} />}>Again</Button><Button onClick={() => { setMod(null); setExs(null); setFinished(null) }}>All modules</Button></div></Card>
      </div>
    )
  }

  return (
    <div>
      <PageHeader title="Brain Training" subtitle="Six modules that train visualisation, pattern recognition, planning, judgement, memory and calculation — using real chess positions." />
      <Card className="mb-6 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2 text-sm"><Info size={16} className="text-muted" />Each session has {N_EX} exercises. Scores track your accuracy and time in these drills only.</div><Segmented value={diff} onChange={setDiff} label="Difficulty" options={[{ value: 1, label: 'Easy' }, { value: 2, label: 'Medium' }, { value: 3, label: 'Hard' }]} /></Card>
      {err && <p className="mb-4 text-sm text-bad">{err}</p>}
      {loading && <Card className="mb-4"><Spinner label="Preparing exercises…" /></Card>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {MODULES.map((m) => {
          const Icon = ICONS[m.id]; const s = stats.get(m.id)
          return (
            <button key={m.id} disabled={loading} onClick={() => start(m.id)} className="card group p-5 text-left transition hover:border-accent/50 hover:bg-surface-2 disabled:opacity-60">
              <div className="mb-3 flex items-center justify-between"><div className="grid h-11 w-11 place-items-center rounded-xl bg-accent/15 text-accent"><Icon size={22} /></div>{m.needsEngine && <Badge>uses Stockfish</Badge>}</div>
              <div className="font-medium">{m.title}</div><p className="mt-1 text-sm text-muted">{m.blurb}</p>
              <div className="mt-3 text-xs text-muted">{s ? `${s.n} session${s.n > 1 ? 's' : ''} · ${Math.round((s.correct / s.total) * 100)}% accuracy` : 'Not tried yet'}</div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
