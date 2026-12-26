import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lightbulb, RefreshCw } from 'lucide-react'
import { Button, PageLoader, cx } from '@/components/ui'
import { ConfirmModal, GameFrame, LevelPicker, ResultModal, StatRow, TimerChip } from '../shared/ui'
import { gameSfx, useGamePrefs, useLoadedSave, usePersist, useStopwatch } from '../shared/hooks'
import { finishRun, fmtTime } from '../shared/finish'
import { mulberry32, randomSeed } from '../shared/rng'
import { hint as getHint, isSolved, shuffled, slide, adjacent } from './logic'

interface State { n: 3 | 4 | 5; tiles: number[]; moves: number; ms: number; started: boolean; done: boolean; reported: boolean; hints: number }
const SHUFFLE = { 3: 60, 4: 120, 5: 220 }
const fresh = (n: 3 | 4 | 5): State => ({ n, tiles: shuffled(n, SHUFFLE[n], mulberry32(randomSeed())), moves: 0, ms: 0, started: false, done: false, reported: false, hints: 0 })

export default function Sliding() {
  const { loading, saved } = useLoadedSave<State>('sliding')
  if (loading) return <PageLoader label="Loading…" />
  return <Puzzle saved={saved} />
}

function Puzzle({ saved }: { saved: State | null }) {
  const nav = useNavigate(); const prefs = useGamePrefs()
  const [s, setS] = useState<State>(() => saved ?? fresh(3))
  const [hint, setHint] = useState<{ index: number; exact: boolean } | null>(null)
  const [confirm, setConfirm] = useState<3 | 4 | 5 | null>(null)
  const [result, setResult] = useState(false)
  const [newBest, setNewBest] = useState(false)
  const timer = useStopwatch(s.started && !s.done, s.ms)
  usePersist('sliding', 'sliding', () => ({ ...s, ms: timer.getMs() }), [s], { enabled: true, done: s.done })

  const tap = (i: number) => {
    if (s.done) return
    const t = slide(s.n, s.tiles, i); if (!t) { gameSfx.bad(); return }
    gameSfx.tap(); setHint(null)
    setS((c) => ({ ...c, tiles: t, moves: c.moves + 1, started: true, done: isSolved(t) }))
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const d: Record<string, number> = { ArrowUp: s.n, ArrowDown: -s.n, ArrowLeft: 1, ArrowRight: -1 }   // tile moves in the arrow's direction
      if (!(e.key in d)) return
      e.preventDefault(); const z = s.tiles.indexOf(0); const i = z + d[e.key]
      if (i >= 0 && i < s.tiles.length && adjacent(s.n, i, z)) tap(i)
    }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  })
  useEffect(() => {
    if (!s.done || s.reported) return
    const ms = timer.getMs(); setS((c) => ({ ...c, reported: true, ms })); gameSfx.win(); setResult(true)
    void finishRun({ gameId: 'sliding', level: `${s.n}x${s.n}`, won: true, timeMs: ms, moves: s.moves }).then((st) => setNewBest(st.byLevel[`${s.n}x${s.n}`]?.bestTimeMs === ms && st.byLevel[`${s.n}x${s.n}`].completed > 1))
  }, [s, timer])

  const start = (n: 3 | 4 | 5) => { timer.reset(0); setHint(null); setResult(false); setS(fresh(n)) }
  const request = (n: 3 | 4 | 5) => (s.moves > 0 && !s.done ? setConfirm(n) : start(n))
  const doHint = () => { const h = getHint(s.n, s.tiles); if (h) { setHint(h); setS((c) => ({ ...c, hints: c.hints + 1 })) } }
  const size = s.n

  return (
    <GameFrame gameId="sliding" subtitle={`${size}×${size}`} right={<TimerChip ms={timer.ms} />}>
      <div className="mb-4"><LevelPicker label="Size" value={String(s.n)} options={[{ value: '3', label: '3×3' }, { value: '4', label: '4×4' }, { value: '5', label: '5×5' }]} onChange={(v) => request(+v as 3 | 4 | 5)} /></div>
      <StatRow items={[{ label: 'Moves', value: s.moves }, { label: 'Hints', value: s.hints }]} />
      <div role="grid" aria-label="Sliding puzzle" className="card mx-auto grid aspect-square w-full max-w-[460px] gap-1.5 p-2" style={{ gridTemplateColumns: `repeat(${size}, 1fr)` }}>
        {s.tiles.map((v, i) => v === 0 ? <div key="gap" className="rounded-2xl bg-surface-3/40" aria-label="Empty space" /> : (
          <button key={v} role="gridcell" onClick={() => tap(i)} aria-label={`Tile ${v}`}
            className={cx('rounded-2xl text-[clamp(18px,6vw,32px)] font-semibold shadow-sm transition active:scale-95', v === i + 1 ? 'bg-surface-2 text-accent' : 'bg-surface-2 text-ink', hint?.index === i && 'ring-2 ring-good')}>{v}</button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={doHint} disabled={!prefs.hints || s.done} icon={<Lightbulb size={14} />}>Hint</Button>
        <Button size="sm" onClick={() => request(s.n)} icon={<RefreshCw size={14} />}>New shuffle</Button>
        <span className="text-xs text-muted">Arrow keys slide a tile into the gap{hint ? ` · hint is ${hint.exact ? 'optimal' : 'a suggestion'}` : ''}</span>
      </div>
      <ConfirmModal open={confirm !== null} title="Start a new shuffle?" body="Your current puzzle is unfinished and will be discarded." confirm="Discard and shuffle" danger onClose={() => setConfirm(null)} onConfirm={() => confirm && start(confirm)} />
      <ResultModal open={result} onClose={() => setResult(false)} title="Solved!" newBest={newBest}
        stats={[{ label: 'Moves', value: s.moves }, { label: 'Time', value: fmtTime(s.ms) }, { label: 'Size', value: `${size}×${size}` }, { label: 'Hints used', value: s.hints }]}
        explanation="Every shuffle here is built from legal moves, so it is always solvable. (Half of all random tile arrangements are impossible — the parity of tile inversions never changes with legal moves.) Solve row by row, leaving the last two rows for last."
        onHub={() => nav('/hub')} onAgain={() => start(s.n)} />
    </GameFrame>
  )
}
