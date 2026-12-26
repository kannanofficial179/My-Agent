import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lightbulb, RefreshCw, Undo2 } from 'lucide-react'
import { Button, PageLoader, cx } from '@/components/ui'
import { ConfirmModal, GameFrame, LevelPicker, ResultModal, StatRow, TimerChip } from '../shared/ui'
import { gameSfx, useGamePrefs, useLoadedSave, usePersist, useStopwatch } from '../shared/hooks'
import { finishRun, fmtTime } from '../shared/finish'
import { mulberry32, randomSeed } from '../shared/rng'
import { isSolved, press, scramble, solve } from './logic'

type N = 3 | 4 | 5 | 6
interface State { n: N; cells: boolean[]; start: boolean[]; moves: number; history: boolean[][]; optimal: number; ms: number; started: boolean; done: boolean; reported: boolean; hints: number }
const PRESSES: Record<N, number> = { 3: 5, 4: 8, 5: 12, 6: 16 }
function fresh(n: N): State {
  const cells = scramble(n, PRESSES[n], mulberry32(randomSeed()))
  return { n, cells, start: cells, moves: 0, history: [], optimal: solve(n, cells)!.length, ms: 0, started: false, done: false, reported: false, hints: 0 }
}

export default function LightsOut() {
  const { loading, saved } = useLoadedSave<State>('lights-out')
  if (loading) return <PageLoader label="Loading…" />
  return <Grid saved={saved} />
}

function Grid({ saved }: { saved: State | null }) {
  const nav = useNavigate(); const prefs = useGamePrefs()
  const [s, setS] = useState<State>(() => saved ?? fresh(5))
  const [hint, setHint] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<N | null>(null)
  const [result, setResult] = useState(false)
  const [newBest, setNewBest] = useState(false)
  const timer = useStopwatch(s.started && !s.done, s.ms)
  usePersist('lights-out', 'lights-out', () => ({ ...s, ms: timer.getMs() }), [s], { enabled: true, done: s.done })

  const tap = (i: number) => {
    if (s.done) return
    const cells = press(s.n, s.cells, i); gameSfx.tap(); setHint(null)
    const done = isSolved(cells)
    setS((c) => ({ ...c, cells, moves: c.moves + 1, history: [...c.history, c.cells], started: true, done }))
    if (done && !s.reported) {
      const ms = timer.getMs(); const moves = s.moves + 1
      setS((c) => ({ ...c, reported: true, ms })); gameSfx.win(); setResult(true)
      void finishRun({ gameId: 'lights-out', level: `${s.n}x${s.n}`, won: true, timeMs: ms, moves, accuracy: Math.min(1, s.optimal / moves) }).then((st) => setNewBest(st.byLevel[`${s.n}x${s.n}`]?.bestMoves === moves && st.byLevel[`${s.n}x${s.n}`].completed > 1))
    }
  }
  const undo = () => setS((c) => { const p = c.history.at(-1); return p ? { ...c, cells: p, history: c.history.slice(0, -1), moves: c.moves + 1 } : c })
  const doHint = () => { const sol = solve(s.n, s.cells); if (sol?.length) { setHint(sol[0]); setS((c) => ({ ...c, hints: c.hints + 1 })) } }
  const start = (n: N) => { timer.reset(0); setHint(null); setResult(false); setNewBest(false); setS(fresh(n)) }
  const request = (n: N) => (s.moves > 0 && !s.done ? setConfirm(n) : start(n))
  const remaining = useMemo(() => solve(s.n, s.cells)?.length ?? 0, [s.n, s.cells])

  return (
    <GameFrame gameId="lights-out" subtitle={`${s.n}×${s.n}`} right={<TimerChip ms={timer.ms} />}>
      <div className="mb-4"><LevelPicker label="Grid size" value={String(s.n)} options={[3, 4, 5, 6].map((n) => ({ value: String(n), label: `${n}×${n}` }))} onChange={(v) => request(+v as N)} /></div>
      <StatRow items={[{ label: 'Moves', value: s.moves }, { label: 'Fewest possible (from start)', value: s.optimal }, { label: 'Lights on', value: s.cells.filter(Boolean).length }]} />
      <div role="grid" aria-label="Lights" className="card mx-auto grid aspect-square w-full max-w-[460px] gap-2 p-3" style={{ gridTemplateColumns: `repeat(${s.n}, 1fr)` }}>
        {s.cells.map((on, i) => (
          <button key={i} role="gridcell" aria-label={`Row ${Math.floor(i / s.n) + 1}, column ${(i % s.n) + 1}, light ${on ? 'on' : 'off'}`} aria-pressed={on} onClick={() => tap(i)}
            className={cx('rounded-2xl transition duration-200 active:scale-95', on ? 'bg-[#e9d59f] shadow-[0_0_0_1px_rgba(169,138,82,.5)_inset]' : 'bg-surface-3', hint === i && 'ring-2 ring-good')} />
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={doHint} disabled={!prefs.hints || s.done} icon={<Lightbulb size={14} />}>Hint</Button>
        <Button size="sm" onClick={undo} disabled={!s.history.length || s.done} icon={<Undo2 size={14} />}>Undo</Button>
        <Button size="sm" onClick={() => request(s.n)} icon={<RefreshCw size={14} />}>New puzzle</Button>
        <span className="text-xs text-muted">From here, at least {remaining} press{remaining === 1 ? '' : 'es'} are needed</span>
      </div>
      <ConfirmModal open={confirm !== null} title="Start a new puzzle?" body="Your current puzzle is unfinished and will be discarded." confirm="Discard and start" danger onClose={() => setConfirm(null)} onConfirm={() => confirm && start(confirm)} />
      <ResultModal open={result} onClose={() => setResult(false)} title="All lights out!" newBest={newBest}
        stats={[{ label: 'Moves', value: s.moves }, { label: 'Fewest possible', value: s.optimal }, { label: 'Time', value: fmtTime(s.ms) }, { label: 'Hints', value: s.hints }]}
        explanation="Pressing a cell twice cancels out, and the order of presses never matters — so every solution is just a set of cells to press once. The hint solves the grid exactly using linear algebra over two values (on/off)."
        onHub={() => nav('/hub')} onAgain={() => start(s.n)} />
    </GameFrame>
  )
}
