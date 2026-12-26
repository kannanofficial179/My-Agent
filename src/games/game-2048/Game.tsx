import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RefreshCw, Undo2 } from 'lucide-react'
import { Button, PageLoader, cx } from '@/components/ui'
import { ConfirmModal, GameFrame, ResultModal, StatRow } from '../shared/ui'
import { gameSfx, useLoadedSave, usePersist } from '../shared/hooks'
import { finishRun } from '../shared/finish'
import { randomSeed } from '../shared/rng'
import { getStats } from '@/db/games'
import { maxTile, move, newGame, type Dir, type State as G } from './logic'

interface State { g: G; history: G[]; reported: boolean; startedAt: number; spent: number }
const fresh = (): State => ({ g: newGame(randomSeed()), history: [], reported: false, startedAt: Date.now(), spent: 0 })
const TILE: Record<number, string> = {
  2: 'bg-[#efe9dc] text-[#5b5346]', 4: 'bg-[#e8dfc9] text-[#5b5346]', 8: 'bg-[#dcc8a0] text-white', 16: 'bg-[#d0b27f] text-white', 32: 'bg-[#c49e63] text-white',
  64: 'bg-[#b68b4d] text-white', 128: 'bg-[#a98a52] text-white', 256: 'bg-[#9c7c45] text-white', 512: 'bg-[#8f6f3b] text-white', 1024: 'bg-[#826332] text-white', 2048: 'bg-[#5b8667] text-white',
}

export default function Game2048() {
  const { loading, saved } = useLoadedSave<State>('2048')
  if (loading) return <PageLoader label="Loading…" />
  return <Board saved={saved} />
}

function Board({ saved }: { saved: State | null }) {
  const nav = useNavigate()
  const [s, setS] = useState<State>(() => saved ?? fresh())
  const [best, setBest] = useState(0)
  const [confirm, setConfirm] = useState(false)
  const [result, setResult] = useState(false)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const { g } = s
  usePersist('2048', '2048', () => ({ ...s, spent: s.spent + (Date.now() - s.startedAt), startedAt: Date.now() }), [s], { enabled: true, done: g.over })
  useEffect(() => { void getStats('2048').then((st) => setBest(st.bestScore ?? 0)) }, [])
  const shownBest = Math.max(best, g.score)

  const go = useCallback((d: Dir) => {
    setS((c) => {
      if (c.g.over) return c
      const n = move(c.g, d); if (!n) return c
      return { ...c, g: n, history: [...c.history, c.g].slice(-30) }
    })
    gameSfx.tap()
  }, [])
  const undo = () => setS((c) => { const p = c.history.at(-1); return p ? { ...c, g: p, history: c.history.slice(0, -1), reported: false } : c })

  useEffect(() => {
    const map: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right' }
    const onKey = (e: KeyboardEvent) => { const t = e.target as HTMLElement; if (t.tagName === 'INPUT') return; const d = map[e.key]; if (d) { e.preventDefault(); go(d) } }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  }, [go])

  const record = useCallback((won: boolean) => {
    setS((c) => c.reported ? c : { ...c, reported: true })
    void finishRun({ gameId: '2048', level: 'classic', won, score: g.score, timeMs: s.spent + (Date.now() - s.startedAt), moves: g.steps - 2 }).then((st) => setBest(st.bestScore ?? 0))
  }, [g.score, g.steps, s.spent, s.startedAt])
  useEffect(() => { if (g.over && !s.reported) { record(g.won); gameSfx[g.won ? 'win' : 'bad'](); setResult(true) } }, [g.over, g.won, s.reported, record])

  const start = () => { if (g.score > 0 && !s.reported && !g.over) record(g.won); setResult(false); setS(fresh()) }
  const onPointerDown = (e: React.PointerEvent) => { touch.current = { x: e.clientX, y: e.clientY } }
  const onPointerUp = (e: React.PointerEvent) => {
    const t = touch.current; touch.current = null; if (!t) return
    const dx = e.clientX - t.x, dy = e.clientY - t.y
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 28) return
    go(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up')
  }
  const pos = (r: number, c: number) => ({ left: `${c * 25}%`, top: `${r * 25}%` })

  return (
    <GameFrame gameId="2048" subtitle="Reach 2048 — then keep going" right={null}>
      <StatRow items={[{ label: 'Score', value: g.score.toLocaleString() }, { label: 'Best', value: shownBest.toLocaleString() }, { label: 'Highest tile', value: maxTile(g) }]} />
      <div className="mx-auto w-full max-w-[440px]">
        <div role="application" aria-label="2048 board. Use arrow keys or swipe." tabIndex={0} onPointerDown={onPointerDown} onPointerUp={onPointerUp} style={{ touchAction: 'none' }}
          className="card relative aspect-square w-full select-none rounded-3xl bg-surface-3 p-2 outline-none">
          <div className="relative h-full w-full">
            {Array.from({ length: 16 }, (_, i) => <div key={i} className="absolute h-1/4 w-1/4 p-1" style={pos(Math.floor(i / 4), i % 4)}><div className="h-full w-full rounded-2xl bg-bg/40" /></div>)}
            {g.ghosts.map((t) => <div key={`g${t.id}-${g.steps}`} className="tile-ghost absolute h-1/4 w-1/4 p-1" style={pos(t.r, t.c)}><div className={cx('grid h-full w-full place-items-center rounded-2xl text-xl font-semibold', TILE[t.v] ?? TILE[2048])}>{t.v}</div></div>)}
            {g.tiles.map((t) => (
              <div key={t.id} className="absolute h-1/4 w-1/4 p-1 transition-[left,top] duration-150 ease-out" style={pos(t.r, t.c)}>
                <div key={`${t.v}-${g.steps}`} className={cx('grid h-full w-full place-items-center rounded-2xl font-semibold shadow-sm', t.v >= 1024 ? 'text-xl' : t.v >= 128 ? 'text-2xl' : 'text-3xl', TILE[t.v] ?? 'bg-[#2f3033] text-white', t.fresh && 'tile-new', t.merged && 'tile-merged')}>{t.v}</div>
              </div>
            ))}
          </div>
          {g.over && <div className="absolute inset-0 grid place-items-center rounded-3xl bg-bg/70 backdrop-blur-sm"><div className="text-center"><div className="text-2xl font-semibold">Game over</div><Button className="mt-3" variant="primary" onClick={start}>Try again</Button></div></div>}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={undo} disabled={!s.history.length} icon={<Undo2 size={14} />}>Undo</Button>
          <Button size="sm" onClick={() => (g.score > 0 && !g.over ? setConfirm(true) : start())} icon={<RefreshCw size={14} />}>New game</Button>
          {g.won && !g.over && <span className="text-sm text-good">You made 2048! Keep going for a higher score.</span>}
        </div>
        <p className="mt-3 text-xs text-muted">Swipe or use arrow keys / WASD. Undo restores the board; a score you reach is saved as a best when the game ends or you start over.</p>
      </div>
      <ConfirmModal open={confirm} title="Start a new game?" body="Your current score will be recorded and the board reset." confirm="New game" onClose={() => setConfirm(false)} onConfirm={start} />
      <ResultModal open={result} onClose={() => setResult(false)} title={g.won ? 'You reached 2048!' : 'No more moves'} newBest={g.score > 0 && g.score >= best}
        stats={[{ label: 'Score', value: g.score.toLocaleString() }, { label: 'Highest tile', value: maxTile(g) }, { label: 'Moves', value: g.steps - 2 }, { label: 'Best', value: shownBest.toLocaleString() }]}
        explanation="Keep your largest tile in a corner and build a chain of descending values beside it — that keeps merges flowing in one direction."
        onHub={() => nav('/hub')} onAgain={start} />
    </GameFrame>
  )
}
