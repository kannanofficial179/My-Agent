import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lightbulb, RefreshCw, Square, X, Eye } from 'lucide-react'
import { Button, Card, PageLoader, cx } from '@/components/ui'
import { ConfirmModal, GameFrame, LevelPicker, ResultModal, StatRow, TimerChip } from '../shared/ui'
import { gameSfx, useGamePrefs, useLoadedSave, usePersist, useStopwatch } from '../shared/hooks'
import { finishRun, fmtTime } from '../shared/finish'
import { mulberry32, randomSeed } from '../shared/rng'
import { clueOf, colsOf, generate, isComplete, nextHint, rowsOf, wrongCells, FILLED } from './logic'

interface State { n: number; solution: number[]; rows: number[][]; cols: number[][]; order: number[]; marks: number[]; ms: number; started: boolean; done: boolean; reported: boolean; hints: number }
const fresh = (n: number): State => { const p = generate(n, mulberry32(randomSeed())); return { n, solution: p.solution, rows: p.rows, cols: p.cols, order: p.order, marks: new Array(n * n).fill(0), ms: 0, started: false, done: false, reported: false, hints: 0 } }

export default function Nonogram() {
  const { loading, saved } = useLoadedSave<State>('nonogram')
  if (loading) return <PageLoader label="Loading…" />
  return <Picross saved={saved} />
}

function Picross({ saved }: { saved: State | null }) {
  const nav = useNavigate(); const prefs = useGamePrefs()
  const [s, setS] = useState<State>(() => saved ?? fresh(5))
  const [mode, setMode] = useState<1 | 2>(1)
  const [showWrong, setShowWrong] = useState(false)
  const [confirm, setConfirm] = useState<number | null>(null)
  const [result, setResult] = useState(false)
  const [newBest, setNewBest] = useState(false)
  const paint = useRef<number | null>(null)
  const timer = useStopwatch(s.started && !s.done, s.ms)
  usePersist('nonogram', 'nonogram', () => ({ ...s, ms: timer.getMs() }), [s], { enabled: true, done: s.done })
  const { n } = s

  const wrong = useMemo(() => new Set(wrongCells(s.marks, s.solution)), [s.marks, s.solution])
  const filledGrid = useMemo(() => s.marks.map((m) => (m === 1 ? FILLED : 0)), [s.marks])
  const rowDone = useMemo(() => rowsOf(filledGrid, n).map((r, i) => JSON.stringify(clueOf(r)) === JSON.stringify(s.rows[i])), [filledGrid, s.rows, n])
  const colDone = useMemo(() => colsOf(filledGrid, n).map((c, i) => JSON.stringify(clueOf(c)) === JSON.stringify(s.cols[i])), [filledGrid, s.cols, n])
  const rowSlots = Math.max(...s.rows.map((r) => r.length)), colSlots = Math.max(...s.cols.map((c) => c.length))

  const setCell = (i: number, v: number) => setS((c) => (c.done || c.marks[i] === v ? c : { ...c, marks: c.marks.map((m, k) => (k === i ? v : m)), started: true }))
  const cellAt = (x: number, y: number) => { const el = document.elementFromPoint(x, y) as HTMLElement | null; const i = el?.closest('[data-i]')?.getAttribute('data-i'); return i == null ? null : Number(i) }
  const down = (i: number, e: React.PointerEvent) => {
    if (s.done) return
    e.preventDefault()
    const m = e.button === 2 ? 2 : mode
    const v = s.marks[i] === m ? 0 : m
    paint.current = v; setCell(i, v); gameSfx.tap()
  }
  const move = (e: React.PointerEvent) => { if (paint.current === null) return; const i = cellAt(e.clientX, e.clientY); if (i !== null) setCell(i, paint.current) }
  useEffect(() => {
    const up = () => { paint.current = null }
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
    return () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
  }, [])

  useEffect(() => {
    if (s.done || s.reported || !isComplete(n, s.marks, s.rows, s.cols)) return
    const ms = timer.getMs(); setS((c) => ({ ...c, done: true, reported: true, ms })); gameSfx.win(); setResult(true)
    void finishRun({ gameId: 'nonogram', level: `${n}x${n}`, won: true, timeMs: ms, accuracy: Math.max(0, 1 - s.hints / (n * n)) })
      .then((st) => setNewBest(st.byLevel[`${n}x${n}`]?.bestTimeMs === ms && st.byLevel[`${n}x${n}`].completed > 1))
  }, [s, n, timer])

  const hint = () => {
    const h = nextHint({ n, solution: s.solution, rows: s.rows, cols: s.cols, order: s.order }, s.marks)
    if (h) { setCell(h.index, h.value); setS((c) => ({ ...c, hints: c.hints + 1 })); gameSfx.good() }
  }
  const start = (size: number) => { timer.reset(0); setResult(false); setNewBest(false); setS(fresh(size)) }
  const request = (size: number) => (s.started && !s.done ? setConfirm(size) : start(size))
  const reveal = () => setS((c) => ({ ...c, marks: c.solution.map((v) => (v === FILLED ? 1 : 2)) }))
  const cellPx = `min(${Math.floor(560 / (n + rowSlots * 0.6))}px, calc((100vw - 64px) / ${n + rowSlots * 0.6}))`

  return (
    <GameFrame gameId="nonogram" subtitle={`${n}×${n} · solvable by logic`} right={<TimerChip ms={timer.ms} />}>
      <div className="mb-4"><LevelPicker label="Grid size" value={String(n)} options={[5, 8, 10, 15].map((k) => ({ value: String(k), label: `${k}×${k}` }))} onChange={(v) => request(+v)} /></div>
      <StatRow items={[{ label: 'Filled', value: s.marks.filter((m) => m === 1).length }, { label: 'Hints', value: s.hints }]} />
      <div className="overflow-x-auto"><div className="mx-auto w-max">
        <div className="grid select-none gap-px rounded-2xl bg-line p-px" style={{ gridTemplateColumns: `calc(${cellPx} * ${rowSlots * 0.6}) repeat(${n}, ${cellPx})` }}
          onPointerMove={move} onContextMenu={(e) => e.preventDefault()} role="grid" aria-label="Nonogram">
          <div className="bg-surface" />
          {s.cols.map((cl, c) => (
            <div key={c} className={cx('flex flex-col items-center justify-end gap-0.5 bg-surface pb-1 pt-1 text-[11px] font-medium leading-none', colDone[c] ? 'text-muted/60 line-through' : 'text-ink')} style={{ minHeight: `calc(${cellPx} * ${colSlots * 0.55})` }}>
              {cl.map((v, k) => <span key={k}>{v}</span>)}
            </div>
          ))}
          {Array.from({ length: n }, (_, r) => (
            <div key={r} className="contents">
              <div className={cx('flex items-center justify-end gap-1 bg-surface pr-1.5 text-[11px] font-medium', rowDone[r] ? 'text-muted/60 line-through' : 'text-ink')}>{s.rows[r].map((v, k) => <span key={k}>{v}</span>)}</div>
              {Array.from({ length: n }, (_, c) => {
                const i = r * n + c, m = s.marks[i]
                return (
                  <button key={c} data-i={i} role="gridcell" aria-label={`Row ${r + 1} column ${c + 1}: ${m === 1 ? 'filled' : m === 2 ? 'crossed' : 'unknown'}`}
                    onPointerDown={(e) => down(i, e)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setCell(i, s.marks[i] === mode ? 0 : mode) } else if (e.key.toLowerCase() === 'x') setCell(i, s.marks[i] === 2 ? 0 : 2) }}
                    className={cx('grid place-items-center bg-surface transition-colors', (c + 1) % 5 === 0 && c < n - 1 && 'border-r border-r-ink/25', (r + 1) % 5 === 0 && r < n - 1 && 'border-b border-b-ink/25', m === 1 && 'bg-ink', showWrong && wrong.has(i) && 'bg-bad/50')}
                    style={{ height: cellPx, touchAction: 'none' }}>
                    {m === 2 && <X size={12} className="text-muted" />}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div></div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-full bg-surface-2 p-1" role="radiogroup" aria-label="Tool">
          <button role="radio" aria-checked={mode === 1} onClick={() => setMode(1)} className={cx('inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium', mode === 1 ? 'bg-bg shadow-sm ring-1 ring-[var(--line)]' : 'text-muted')}><Square size={13} className="fill-current" />Fill</button>
          <button role="radio" aria-checked={mode === 2} onClick={() => setMode(2)} className={cx('inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium', mode === 2 ? 'bg-bg shadow-sm ring-1 ring-[var(--line)]' : 'text-muted')}><X size={13} />Cross</button>
        </div>
        <Button size="sm" onClick={hint} disabled={!prefs.hints || s.done} icon={<Lightbulb size={14} />}>Hint</Button>
        <Button size="sm" variant={showWrong ? 'primary' : 'soft'} onClick={() => setShowWrong((v) => !v)} aria-pressed={showWrong} icon={<Eye size={14} />}>Check mistakes</Button>
        <Button size="sm" onClick={() => request(n)} icon={<RefreshCw size={14} />}>New puzzle</Button>
        {!s.done && <Button size="sm" variant="ghost" onClick={reveal}>Reveal</Button>}
      </div>
      <Card className="mt-4 p-4 text-xs text-muted">Drag to paint several cells. Right-click, or switch to Cross, to mark cells that are empty. Clues turn grey once a line matches.</Card>
      <ConfirmModal open={confirm !== null} title="Start a new puzzle?" body="Your current puzzle is unfinished and will be discarded." confirm="Discard and start" danger onClose={() => setConfirm(null)} onConfirm={() => confirm && start(confirm)} />
      <ResultModal open={result} onClose={() => setResult(false)} title="Picture revealed!" newBest={newBest}
        stats={[{ label: 'Size', value: `${n}×${n}` }, { label: 'Time', value: fmtTime(s.ms) }, { label: 'Hints', value: s.hints }, { label: 'Filled', value: s.marks.filter((m) => m === 1).length }]}
        explanation="Every puzzle here is solved by line logic alone: look for rows or columns where the clue plus the gaps leaves only one arrangement (e.g. a 4 in a 5-cell row), then keep intersecting rows and columns."
        onHub={() => nav('/hub')} onAgain={() => start(n)} />
    </GameFrame>
  )
}
