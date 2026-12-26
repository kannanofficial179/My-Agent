import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Microscope, FlipVertical2, Info, Bot, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Eye, AlertTriangle } from 'lucide-react'
import { Board } from '@/components/Board'
import { EvalBar } from '@/components/EvalBar'
import { QUALITY, QUALITY_ORDER, QualityDot } from '@/components/quality'
import { Badge, Button, Card, Empty, PageHeader, Progress, Segmented, PageLoader, Spinner, cx } from '@/components/ui'
import { getAnalysis, getGame, putAnalysis } from '@/db/db'
import type { GameRecord } from '@/db/types'
import { getAnalysisEngine, resetEngine } from '@/engine/browser'
import { analyzeGame, evalLabel, type GameAnalysis, type MoveAnalysis } from '@/lib/analysis'
import { explainMove, type Audience } from '@/lib/coach'
import { replay } from '@/lib/game'
import { detectOpening } from '@/data/openings'
import { reasonText } from '@/lib/chessUtils'
import { useApp } from '@/store/app'
import { XP } from '@/lib/progress'

export default function Analysis() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const { settings, award, notify } = useApp()
  const [game, setGame] = useState<GameRecord | null | undefined>(undefined)
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState('')
  const [ply, setPly] = useState(0)
  const [flip, setFlip] = useState(false)
  const [audience, setAudience] = useState<Audience>('beginner')
  const [showBest, setShowBest] = useState(true)
  const token = useRef({ cancelled: false })
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    ;(async () => {
      const g = await getGame(id!)
      if (!alive) return
      setGame(g ?? null)
      if (g) { setFlip(g.playerColor === 'b'); setPly(g.sans.length); const a = await getAnalysis(g.id); if (alive && a) setAnalysis(a) }
    })()
    return () => { alive = false }
  }, [id])

  const run = useCallback(async () => {
    if (!game) return
    setError(''); token.current = { cancelled: false }; setProgress({ done: 0, total: game.sans.length + 1 })
    try {
      const engine = await getAnalysisEngine()
      const a = await analyzeGame(engine, game.sans, { depth: settings.analysisDepth, startFen: game.startFen, signal: token.current, onProgress: (done, total) => setProgress({ done, total }) })
      await putAnalysis(game.id, a)
      const first = !game.analysis
      setAnalysis(a); setGame({ ...game, analysis: true })
      if (first) await award(XP.analysis, 'Game analysed')
      else notify({ title: 'Analysis updated', kind: 'success' })
    } catch (e) {
      if ((e as Error).message !== 'cancelled') { setError('The engine did not finish. Try a lower analysis depth in Settings.'); await resetEngine('analysis') }
    }
    setProgress(null)
  }, [game, settings.analysisDepth, award, notify])

  const autoRun = useRef(false)
  useEffect(() => { if (game && !analysis && sp.get('run') === '1' && !autoRun.current) { autoRun.current = true; void run() } }, [game, analysis, sp, run])
  useEffect(() => () => { token.current.cancelled = true }, [])

  const rep = useMemo(() => (game ? replay(game.startFen, game.sans) : null), [game])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!game) return
      if (e.key === 'ArrowLeft') setPly((p) => Math.max(0, p - 1))
      if (e.key === 'ArrowRight') setPly((p) => Math.min(game.sans.length, p + 1))
    }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  }, [game])
  useEffect(() => { const l = listRef.current; const el = l?.querySelector<HTMLElement>('[aria-current="true"]'); if (l && el) l.scrollTop = Math.max(0, el.offsetTop - l.clientHeight + el.offsetHeight + 8) }, [ply])

  if (game === undefined) return <PageLoader label="Loading game…" />
  if (game === null || !rep) return <Empty title="Game not found">It may have been deleted. <div className="mt-3"><Button onClick={() => nav('/games')}>Back to games</Button></div></Empty>

  const fen = rep.fens[Math.min(ply, rep.fens.length - 1)]
  const cur: MoveAnalysis | undefined = analysis && ply > 0 ? analysis.moves[ply - 1] : undefined
  const evalNow = analysis ? analysis.evals[Math.min(ply, analysis.evals.length - 1)] : 0
  const lastMove = ply > 0 ? { from: rep.moves[ply - 1].from, to: rep.moves[ply - 1].to } : null
  const opening = detectOpening(game.sans)
  const expl = cur ? explainMove(cur, audience) : null
  const arrows = cur && showBest && cur.bestUci && cur.bestUci !== cur.uci ? [{ from: cur.bestUci.slice(0, 2), to: cur.bestUci.slice(2, 4), color: 'rgba(74,222,128,.9)' }] : []
  const chart = analysis ? analysis.evals.map((cp, i) => ({ ply: i, cp: Math.max(-800, Math.min(800, cp)) })) : []
  const meSide = game.playerColor ?? 'w'

  const recs: { text: string; to: string }[] = []
  if (analysis) {
    const mine = meSide === 'w' ? analysis.white : analysis.black
    if (mine.phases.opening.accuracy !== null && mine.phases.opening.accuracy < 75) recs.push({ text: 'Your opening accuracy was low — review opening principles and a repertoire.', to: '/openings' })
    if (mine.phases.endgame.accuracy !== null && mine.phases.endgame.accuracy < 75) recs.push({ text: 'Endgame accuracy was low — study essential endgames.', to: '/learn' })
    if (mine.counts.blunder + mine.counts.mistake >= 2) recs.push({ text: 'Several big mistakes — train hanging-piece spotting and the blunder check.', to: '/brain' })
    if (analysis.moves.some((m) => m.color === meSide && m.missedMate)) recs.push({ text: 'You missed a forced mate — practise mate-in-N puzzles.', to: '/puzzles' })
    if (analysis.moves.some((m) => m.color === meSide && m.missedWin)) recs.push({ text: 'You let a winning position slip — practise converting an advantage in the Lessons.', to: '/learn' })
    if (!recs.length) recs.push({ text: 'Clean game! Try a stronger opponent level to keep improving.', to: '/play' })
  }

  const Summary = ({ side }: { side: 'w' | 'b' }) => {
    const s = side === 'w' ? analysis!.white : analysis!.black
    return (
      <div>
        <div className="mb-3"><div className="truncate text-[13px] text-muted">{(side === 'w' ? game.white.name : game.black.name).replace(/^Stockfish/, 'Intelligence')}</div><div className="text-[32px] font-semibold leading-tight tabular-nums">{s.accuracy === null ? '–' : `${s.accuracy.toFixed(0)}%`}<span className="ml-1.5 text-[13px] font-normal text-muted">accuracy</span></div></div>
        <div className="grid grid-cols-3 gap-1.5 text-xs">
          {QUALITY_ORDER.map((q) => <div key={q} className="flex items-center justify-between rounded-lg bg-surface-2 px-2 py-1.5"><span className="flex items-center gap-1.5"><QualityDot q={q} /></span><b className="tabular-nums">{s.counts[q]}</b></div>)}
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-xs">
          {(['opening', 'middlegame', 'endgame'] as const).map((p) => <div key={p} className="rounded-lg bg-surface-2 py-1.5"><div className="text-[11px] text-muted capitalize">{p === 'middlegame' ? 'middle' : p}</div><div className="font-medium tabular-nums">{s.phases[p].accuracy === null ? '–' : `${s.phases[p].accuracy!.toFixed(0)}%`}</div></div>)}
        </div>
        {(s.missedWins > 0 || s.missedDefenses > 0) && <div className="mt-2 flex gap-2 text-xs"><Badge tone="warn">{s.missedWins} missed win{s.missedWins !== 1 ? 's' : ''}</Badge><Badge tone="warn">{s.missedDefenses} missed defence{s.missedDefenses !== 1 ? 's' : ''}</Badge></div>}
      </div>
    )
  }

  const pairs: [number, number | null][] = []
  for (let i = 0; i < game.sans.length; i += 2) pairs.push([i, i + 1 < game.sans.length ? i + 1 : null])
  const moveBtn = (i: number) => {
    const a = analysis?.moves[i]
    return <button aria-current={ply === i + 1} onClick={() => setPly(i + 1)} className={cx('flex items-center gap-1.5 rounded-md px-2 py-1 text-left font-mono text-sm hover:bg-surface-2', ply === i + 1 && 'bg-accent/25')}>{game.sans[i]}{a && a.quality !== 'best' && a.quality !== 'good' && a.quality !== 'excellent' && <QualityDot q={a.quality} />}</button>
  }

  return (
    <div>
      <PageHeader title="Game Analysis" subtitle={<>{game.white.name.replace(/^Stockfish/, 'Intelligence')} vs {game.black.name.replace(/^Stockfish/, 'Intelligence')} · {game.status === 'finished' ? reasonText(game.reason, game.result) : 'In progress'}{opening && <> · <span className="text-accent">{opening}</span></>}</>}
        actions={<><Button onClick={() => setFlip((f) => !f)} icon={<FlipVertical2 size={15} />}>Flip</Button><Button variant="primary" disabled={!!progress} onClick={run} icon={<Microscope size={15} />}>{analysis ? 'Re-analyse' : 'Analyse with Intelligence'}</Button></>} />
      {progress && <Card className="mb-5"><div className="mb-2 flex justify-between text-sm"><Spinner label={`Intelligence is analysing (depth ${settings.analysisDepth})…`} /><span className="tabular-nums text-muted">{progress.done}/{progress.total}</span></div><Progress value={(progress.done / progress.total) * 100} /><Button size="sm" variant="ghost" className="mt-2" onClick={() => { token.current.cancelled = true }}>Cancel</Button></Card>}
      {error && <Card className="mb-5 flex items-center gap-2 border-bad/30 text-bad"><AlertTriangle size={16} />{error}</Card>}
      {!analysis && !progress && <Card className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><div className="font-medium">This game has not been analysed yet</div><p className="text-sm text-muted">Analysis runs on your device with Intelligence and works offline. A 40-move game takes about 10–30 seconds.</p></div><Button variant="primary" onClick={run} icon={<Microscope size={16} />}>Start analysis</Button></Card>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,620px)_1fr]">
        <div className="board-fit-game mx-auto w-full space-y-3">
          <div className="flex gap-3">
            {analysis && <EvalBar cp={evalNow} flipped={flip} className="shrink-0" />}
            <div className="min-w-0 flex-1"><Board fen={fen} orientation={flip ? 'black' : 'white'} lastMove={lastMove} arrows={arrows} label="Analysis board" /></div>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" aria-label="Start" onClick={() => setPly(0)} icon={<ChevronsLeft size={16} />} />
              <Button size="sm" variant="ghost" aria-label="Back" onClick={() => setPly(Math.max(0, ply - 1))} icon={<ChevronLeft size={16} />} />
              <Button size="sm" variant="ghost" aria-label="Forward" onClick={() => setPly(Math.min(game.sans.length, ply + 1))} icon={<ChevronRight size={16} />} />
              <Button size="sm" variant="ghost" aria-label="End" onClick={() => setPly(game.sans.length)} icon={<ChevronsRight size={16} />} />
            </div>
            {analysis && <div className="font-mono text-sm tabular-nums">{evalLabel(evalNow)}</div>}
          </div>
          {chart.length > 1 && (
            <Card className="p-3">
              <div className="mb-1 text-xs text-muted">Evaluation (White’s perspective, capped ±8) — click to jump</div>
              <div className="h-36">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chart} onClick={(e) => { const p = (e as unknown as { activeLabel?: number })?.activeLabel; if (typeof p === 'number') setPly(p) }} margin={{ left: 0, right: 4, top: 4, bottom: 0 }}>
                    <defs><linearGradient id="evg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#b39157" stopOpacity={0.7} /><stop offset="50%" stopColor="#b39157" stopOpacity={0.15} /><stop offset="50%" stopColor="#2f3033" stopOpacity={0.15} /><stop offset="100%" stopColor="#2f3033" stopOpacity={0.7} /></linearGradient></defs>
                    <CartesianGrid stroke="var(--line)" vertical={false} />
                    <XAxis dataKey="ply" hide /><YAxis domain={[-800, 800]} hide />
                    <ReferenceLine y={0} stroke="var(--muted)" strokeDasharray="3 3" />
                    <ReferenceLine x={ply} stroke="var(--gold)" />
                    <Tooltip formatter={(v) => evalLabel(Number(v))} labelFormatter={(l) => `Ply ${l}`} contentStyle={{ background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--ink)' }} />
                    <Area type="monotone" dataKey="cp" stroke="var(--accent)" strokeWidth={2} fill="url(#evg)" isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          {cur && expl && (
            <Card className="space-y-3 border-accent/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2"><QualityDot q={cur.quality} /><span className="font-medium">{Math.ceil(cur.ply / 2)}{cur.color === 'w' ? '.' : '…'} {cur.san}</span><Badge>{QUALITY[cur.quality].label}</Badge></div>
                <Segmented value={audience} onChange={setAudience} label="Explanation level" options={[{ value: 'beginner', label: 'Simple' }, { value: 'advanced', label: 'Advanced' }]} />
              </div>
              <div className="space-y-2 text-sm leading-relaxed">{expl.paragraphs.map((p, i) => <p key={i}>{p}</p>)}</div>
              {expl.tips.length > 0 && <div className="rounded-xl bg-gold/10 p-3 text-sm text-accent"><b>Lesson:</b> {expl.tips[0]}</div>}
              <div className="flex flex-wrap gap-2">
                {cur.bestUci && cur.bestUci !== cur.uci && <Button size="sm" onClick={() => setShowBest((s) => !s)} icon={<Eye size={14} />}>{showBest ? 'Hide' : 'Show'} better move ({cur.bestSan})</Button>}
                <Link to={`/coach?game=${game.id}&ply=${ply}`}><Button size="sm" variant="soft" icon={<Bot size={14} />}>Ask the coach</Button></Link>
              </div>
            </Card>
          )}
          {analysis && (
            <Card className="space-y-5">
              <div className="grid gap-5 sm:grid-cols-2"><Summary side="w" /><Summary side="b" /></div>
              <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-line pt-3 text-sm text-muted"><span>{Math.ceil(game.sans.length / 2)} move{Math.ceil(game.sans.length / 2) === 1 ? '' : 's'}</span><span>Duration {game.durationMs ? `${Math.max(1, Math.round(game.durationMs / 60000))} min` : '—'}</span><span>Depth {analysis.depth}</span></div>
            </Card>
          )}
          {analysis && analysis.critical.length > 0 && (
            <Card>
              <h2 className="mb-3 text-sm font-semibold">Critical positions</h2>
              <div className="space-y-1.5">
                {analysis.critical.map((i) => { const m = analysis.moves[i]; return (
                  <button key={i} onClick={() => setPly(i + 1)} className="flex w-full items-center justify-between rounded-2xl bg-surface-2 px-3 py-2 text-left text-sm hover:bg-surface-3">
                    <span className="flex items-center gap-2"><QualityDot q={m.quality} />{Math.ceil(m.ply / 2)}{m.color === 'w' ? '.' : '…'} {m.san}</span>
                    <span className="text-xs text-muted">{m.bestSan ? `better: ${m.bestSan} · ` : ''}−{m.winLoss.toFixed(0)}% win chance</span>
                  </button>) })}
              </div>
            </Card>
          )}
          {recs.length > 0 && (
            <Card><h2 className="mb-3 text-sm font-semibold">Recommended training</h2><ul className="space-y-2 text-sm">{recs.map((r, i) => <li key={i} className="flex items-center justify-between gap-3"><span>{r.text}</span><Link to={r.to} className="shrink-0 text-accent hover:underline">Open →</Link></li>)}</ul></Card>
          )}
          <Card className="p-0">
            <div className="border-b border-line px-4 py-3 text-sm font-semibold">Moves</div>
            <div ref={listRef} className="relative grid max-h-80 grid-cols-[2.5rem_1fr_1fr] content-start overflow-auto p-2">
              {pairs.map(([w, b]) => (<div key={w} className="contents"><span className="px-2 py-1 text-sm text-muted">{w / 2 + 1}.</span>{moveBtn(w)}{b !== null ? moveBtn(b) : <span />}</div>))}
            </div>
          </Card>
          <details className="card p-4 text-sm text-muted">
            <summary className="flex cursor-pointer items-center gap-2 text-ink"><Info size={15} />How are moves classified?</summary>
            <div className="mt-3 space-y-2">
              <p>Intelligence evaluates the position before and after every move. Evaluations are converted to a win probability (a logistic curve in the style of Lichess). A move’s <b>loss</b> is how many win-probability points the mover gave up compared with the engine’s best move.</p>
              <p>Best = the engine’s top move (or ≤0.5 points lost) · Excellent &lt;2 · Good &lt;5 · Inaccuracy &lt;10 · Mistake &lt;20 · Blunder ≥20. <b>Accuracy</b> averages a per-move score derived from that loss.</p>
              <p>These are engine <i>estimates</i> at a fixed search depth ({analysis?.depth ?? settings.analysisDepth}); deeper analysis may change some labels. They measure how closely moves match the engine — not intelligence or an official rating.</p>
            </div>
          </details>
        </div>
      </div>
    </div>
  )
}
