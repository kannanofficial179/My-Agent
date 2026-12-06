import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { Chess } from 'chess.js'
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Play, Upload, CheckCircle2, BookOpen, Target, AlertTriangle, Swords, FlipVertical2, GraduationCap } from 'lucide-react'
import { Board, type MoveInput } from '@/components/Board'
import { Badge, Button, Card, PageHeader, Segmented, cx } from '@/components/ui'
import { OPENINGS, detectOpening, type Line, type Opening } from '@/data/openings'
import { listOpeningProgress, putOpeningProgress } from '@/db/db'
import type { OpeningProgress } from '@/db/types'
import { useApp } from '@/store/app'
import { XP } from '@/lib/progress'
import { sfx } from '@/lib/sound'

type Tab = 'overview' | 'lines' | 'traps' | 'practice' | 'pgn'

function useLine(moves: string[]) {
  return useMemo(() => {
    const c = new Chess(); const fens = [c.fen()]; const hist: { from: string; to: string }[] = []
    for (const m of moves) { try { const mv = c.move(m); fens.push(c.fen()); hist.push({ from: mv.from, to: mv.to }) } catch { break } }
    return { fens, hist }
  }, [moves])
}

function LineViewer({ moves, title, note, flip }: { moves: string[]; title: string; note?: string; flip?: boolean }) {
  const [ply, setPly] = useState(moves.length)
  const [auto, setAuto] = useState(false)
  const { fens, hist } = useLine(moves)
  useEffect(() => { setPly(moves.length); setAuto(false) }, [moves])
  useEffect(() => {
    if (!auto) return
    if (ply >= moves.length) { setAuto(false); return }
    const id = setTimeout(() => setPly((p) => p + 1), 800)
    return () => clearTimeout(id)
  }, [auto, ply, moves.length])
  const [f, setF] = useState(false)
  const orientation = (flip ?? false) !== f ? 'black' : 'white'
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,420px)_1fr]">
      <div className="space-y-2">
        <Board fen={fens[Math.min(ply, fens.length - 1)]} orientation={orientation} lastMove={ply > 0 ? hist[ply - 1] : null} label={title} />
        <div className="flex items-center justify-center gap-1">
          <Button size="sm" variant="ghost" aria-label="Start" onClick={() => setPly(0)} icon={<ChevronsLeft size={16} />} />
          <Button size="sm" variant="ghost" aria-label="Back" onClick={() => setPly(Math.max(0, ply - 1))} icon={<ChevronLeft size={16} />} />
          <Button size="sm" variant={auto ? 'primary' : 'soft'} onClick={() => { if (ply >= moves.length) setPly(0); setAuto(!auto) }} icon={<Play size={14} />}>{auto ? 'Playing' : 'Play'}</Button>
          <Button size="sm" variant="ghost" aria-label="Forward" onClick={() => setPly(Math.min(moves.length, ply + 1))} icon={<ChevronRight size={16} />} />
          <Button size="sm" variant="ghost" aria-label="End" onClick={() => setPly(moves.length)} icon={<ChevronsRight size={16} />} />
          <Button size="sm" variant="ghost" aria-label="Flip" onClick={() => setF(!f)} icon={<FlipVertical2 size={15} />} />
        </div>
      </div>
      <div>
        <h3 className="text-lg font-semibold">{title}</h3>
        {note && <p className="mt-1 text-sm text-muted">{note}</p>}
        <div className="mt-3 flex flex-wrap gap-1 font-mono text-sm">
          {moves.map((m, i) => (
            <button key={i} onClick={() => setPly(i + 1)} className={cx('rounded-md px-2 py-1 hover:bg-surface-2', ply === i + 1 && 'bg-accent/25')}>{i % 2 === 0 && <span className="mr-1 text-muted">{i / 2 + 1}.</span>}{m}</button>
          ))}
        </div>
      </div>
    </div>
  )
}

function Practice({ opening, line, onDone }: { opening: Opening; line: Line | null; onDone: (score: number, mistakes: number) => void }) {
  const moves = useMemo(() => (line ? line.moves : opening.moves).split(' '), [opening, line])
  const chess = useRef(new Chess())
  const [fen, setFen] = useState(chess.current.fen())
  const [i, setI] = useState(0)
  const [mistakes, setMistakes] = useState(0)
  const [correct, setCorrect] = useState(0)
  const [msg, setMsg] = useState('')
  const [done, setDone] = useState(false)
  const [last, setLast] = useState<{ from: string; to: string } | null>(null)
  const [missed, setMissed] = useState(false)
  const [reveal, setReveal] = useState<string | null>(null)
  const mySide = opening.side
  const reported = useRef(false)

  const reset = useCallback(() => { chess.current = new Chess(); setFen(chess.current.fen()); setI(0); setMistakes(0); setCorrect(0); setMsg(''); setDone(false); setLast(null); setMissed(false); setReveal(null); reported.current = false }, [])
  useEffect(reset, [moves, reset])

  const advance = useCallback((idx: number) => {
    // auto-play opponent moves until it is the user's turn or line ends
    let k = idx
    const step = () => {
      if (k >= moves.length) { setDone(true); setMsg('Line complete!'); return }
      const turn = chess.current.turn()
      if (turn === mySide) { setI(k); return }
      setTimeout(() => {
        const mv = chess.current.move(moves[k])
        setFen(chess.current.fen()); setLast({ from: mv.from, to: mv.to }); sfx.move(); k++
        step()
      }, 450)
    }
    step()
  }, [moves, mySide])
  useEffect(() => { advance(0) }, [advance])
  useEffect(() => { if (done && !reported.current) { reported.current = true; onDone(correct, mistakes) } }, [done, correct, mistakes, onDone])

  const onMove = (m: MoveInput) => {
    if (done) return
    const expected = moves[i]
    const probe = new Chess(chess.current.fen())
    const mv = probe.move({ from: m.from, to: m.to, promotion: m.promotion })
    if (mv.san === expected) {
      chess.current.move(expected); setFen(chess.current.fen()); setLast({ from: mv.from, to: mv.to }); sfx.correct()
      if (!missed) setCorrect((c) => c + 1)
      setMissed(false); setMsg('Correct!'); setReveal(null)
      advance(i + 1)
    } else {
      sfx.wrong(); setMistakes((x) => x + 1); setMissed(true)
      setMsg(`${mv.san} is a legal move but not the book move here. Try again.`)
      if (mistakes >= 1 && !reveal) setReveal(expected)
    }
  }

  const total = moves.filter((_, k) => (k % 2 === 0) === (mySide === 'w')).length
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,420px)_1fr]">
      <Board fen={fen} orientation={mySide === 'w' ? 'white' : 'black'} movable={done ? false : mySide} onMove={onMove} lastMove={last} label="Opening practice board" />
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2"><Badge tone="accent">You play {mySide === 'w' ? 'White' : 'Black'}</Badge><Badge>{correct}/{total} first-try</Badge><Badge tone={mistakes ? 'warn' : 'good'}>{mistakes} mistake{mistakes === 1 ? '' : 's'}</Badge></div>
        <div className={cx('rounded-xl px-4 py-3 text-sm', done ? 'bg-good/10 text-good' : missed ? 'bg-warn/10 text-warn' : 'bg-surface-2')} role="status">{msg || 'Play the book moves for your side. The computer answers with the opponent’s moves.'}</div>
        {reveal && <div className="rounded-xl border border-gold/30 bg-gold/10 px-4 py-3 text-sm">Book move: <b className="font-mono">{reveal}</b></div>}
        <Button onClick={reset}>Restart line</Button>
      </div>
    </div>
  )
}

export default function Openings() {
  const [sel, setSel] = useState<Opening>(OPENINGS[0])
  const [tab, setTab] = useState<Tab>('overview')
  const [line, setLine] = useState<Line | null>(null)
  const [progress, setProgress] = useState<Map<string, OpeningProgress>>(new Map())
  const [pgn, setPgn] = useState('')
  const [pgnErr, setPgnErr] = useState('')
  const [pgnMoves, setPgnMoves] = useState<string[] | null>(null)
  const { award, checkAchievements } = useApp()
  const prog = progress.get(sel.id)

  useEffect(() => { void listOpeningProgress().then((r) => setProgress(new Map(r.map((x) => [x.id, x])))) }, [])
  useEffect(() => { setLine(null) }, [sel])

  const done = useCallback(async (correct: number, mistakes: number) => {
    const prev = progress.get(sel.id)
    const total = (line ? line.moves : sel.moves).split(' ').filter((_, k) => (k % 2 === 0) === (sel.side === 'w')).length
    const score = Math.round((correct / Math.max(1, total)) * 100)
    const learned = (prev?.learned ?? false) || (mistakes <= 2 && score >= 70)
    const row: OpeningProgress = { id: sel.id, learned, practiceRuns: (prev?.practiceRuns ?? 0) + 1, bestScore: Math.max(prev?.bestScore ?? 0, score), lastAt: Date.now() }
    await putOpeningProgress(row)
    setProgress((m) => new Map(m).set(row.id, row))
    await award(learned && !prev?.learned ? XP.openingLearned : 5, learned && !prev?.learned ? `${sel.name} learned!` : undefined, 60000)
    await checkAchievements()
  }, [progress, sel, line, award, checkAchievements])

  const importPgn = () => {
    try {
      const c = new Chess(); c.loadPgn(pgn); const h = c.history()
      if (!h.length) throw new Error('No moves')
      setPgnMoves(h); setPgnErr('')
    } catch { setPgnErr('Could not read that PGN. Paste standard PGN or a plain move list.'); setPgnMoves(null) }
  }

  const tabs: { id: Tab; label: string }[] = [{ id: 'overview', label: 'Overview' }, { id: 'lines', label: 'Variations' }, { id: 'traps', label: 'Traps' }, { id: 'practice', label: 'Practice' }, { id: 'pgn', label: 'PGN explorer' }]
  const mainMoves = useMemo(() => sel.moves.split(' '), [sel])

  return (
    <div>
      <PageHeader title="Opening Explorer" subtitle="Ten essential openings: ideas, plans, traps and an interactive practice mode. All lines are legality-checked and stored offline." />
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 lg:self-start">
          {OPENINGS.map((o) => {
            const p = progress.get(o.id)
            return (
              <button key={o.id} onClick={() => { setSel(o); setTab('overview') }} aria-pressed={sel.id === o.id} className={cx('flex items-center justify-between rounded-xl border p-3 text-left transition', sel.id === o.id ? 'border-accent bg-accent/10' : 'border-line bg-surface hover:bg-surface-2')}>
                <div><div className="text-sm font-medium">{o.name}</div><div className="text-xs text-muted">{o.eco} · {o.side === 'w' ? 'White' : 'Black'}</div></div>
                {p?.learned ? <CheckCircle2 size={18} className="text-good" aria-label="Learned" /> : p ? <Badge>{p.bestScore}%</Badge> : null}
              </button>
            )
          })}
        </div>

        <Card>
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="font-semibold tracking-tight text-2xl">{sel.name}</h2><p className="text-sm text-muted">{sel.tagline}</p></div>
            <div className="flex gap-2"><Badge tone="gold">{sel.eco}</Badge>{prog?.learned && <Badge tone="good"><CheckCircle2 size={12} />Learned</Badge>}</div>
          </div>
          <div className="mb-5 overflow-x-auto"><Segmented value={tab} onChange={setTab} label="Opening sections" options={tabs.map((t) => ({ value: t.id, label: t.label }))} /></div>

          {tab === 'overview' && (
            <div className="space-y-6">
              <LineViewer moves={mainMoves} title="Main line" note={`Typical play: ${sel.moves}`} flip={sel.side === 'b'} />
              <div className="grid gap-4 md:grid-cols-3">
                {[{ t: 'Key ideas', i: <BookOpen size={16} />, l: sel.ideas }, { t: 'Typical plans', i: <Target size={16} />, l: sel.plans }, { t: 'Common mistakes', i: <AlertTriangle size={16} />, l: sel.mistakes }].map((b) => (
                  <div key={b.t} className="rounded-2xl bg-surface-2 p-4"><div className="mb-2 flex items-center gap-2 text-sm font-semibold">{b.i}{b.t}</div><ul className="space-y-1.5 text-sm text-muted">{b.l.map((x) => <li key={x}>• {x}</li>)}</ul></div>
                ))}
              </div>
            </div>
          )}
          {tab === 'lines' && (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-1.5">
                <button onClick={() => setLine(null)} className={cx('rounded-full px-3 py-1.5 text-xs', !line ? 'bg-accent text-white' : 'bg-surface-2 text-muted')}>Main line</button>
                {sel.variations.map((v) => <button key={v.name} onClick={() => setLine(v)} className={cx('rounded-full px-3 py-1.5 text-xs', line?.name === v.name ? 'bg-accent text-white' : 'bg-surface-2 text-muted hover:text-ink')}>{v.name}</button>)}
              </div>
              <LineViewer moves={(line ? line.moves : sel.moves).split(' ')} title={line?.name ?? 'Main line'} note={line?.note} flip={sel.side === 'b'} />
            </div>
          )}
          {tab === 'traps' && (
            sel.traps.length ? <div className="space-y-8">{sel.traps.map((t) => <LineViewer key={t.name} moves={t.moves.split(' ')} title={t.name} note={t.note} flip={sel.side === 'b'} />)}</div>
              : <div className="rounded-2xl bg-surface-2 p-5 text-sm text-muted">No verified named trap is bundled for this opening yet. Typical tactical motifs: {sel.mistakes[0]?.toLowerCase()} Watch the ideas in the Overview — most traps in this opening come from them.</div>
          )}
          {tab === 'practice' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm text-muted">Line:</span>
                <button onClick={() => setLine(null)} className={cx('rounded-full px-3 py-1.5 text-xs', !line ? 'bg-accent text-white' : 'bg-surface-2 text-muted')}>Main line</button>
                {sel.variations.map((v) => <button key={v.name} onClick={() => setLine(v)} className={cx('rounded-full px-3 py-1.5 text-xs', line?.name === v.name ? 'bg-accent text-white' : 'bg-surface-2 text-muted hover:text-ink')}>{v.name}</button>)}
              </div>
              <Practice key={(line?.name ?? 'main') + sel.id} opening={sel} line={line} onDone={done} />
              {prog && <p className="text-xs text-muted">Practice runs: {prog.practiceRuns} · best score {prog.bestScore}%. Score ≥ 70% with ≤ 2 mistakes marks the opening as learned.</p>}
            </div>
          )}
          {tab === 'pgn' && (
            <div className="space-y-4">
              <p className="text-sm text-muted">Paste a PGN (or a move list like <span className="font-mono">1. e4 c5 2. Nf3</span>) to step through it and see which opening it belongs to.</p>
              <textarea value={pgn} onChange={(e) => setPgn(e.target.value)} rows={4} aria-label="PGN" className="w-full rounded-xl border border-line bg-surface-2 p-3 font-mono text-xs outline-none focus:border-accent" placeholder="1. e4 e5 2. Nf3 Nc6 3. Bb5 a6" />
              <div className="flex items-center gap-3"><Button variant="primary" onClick={importPgn} icon={<Upload size={15} />} disabled={!pgn.trim()}>Explore</Button>{pgnErr && <span className="text-sm text-bad">{pgnErr}</span>}</div>
              {pgnMoves && <><div className="flex items-center gap-2 text-sm"><GraduationCap size={16} className="text-accent" />Detected opening: <b>{detectOpening(pgnMoves) ?? 'not in the bundled book'}</b></div><LineViewer moves={pgnMoves} title="Imported line" /></>}
            </div>
          )}
        </Card>
      </div>
      <p className="mt-4 flex items-center gap-2 text-xs text-muted"><Swords size={13} />Practice rewards learning: completing a line earns XP even if you win no game.</p>
    </div>
  )
}
