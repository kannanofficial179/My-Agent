import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Flag, RefreshCw, Bomb, Trophy } from 'lucide-react'
import { Button, Card, PageLoader, cx } from '@/components/ui'
import { ConfirmModal, GameFrame, LevelPicker, ResultModal, StatRow, TimerChip } from '../shared/ui'
import { gameSfx, useLoadedSave, usePersist, useStopwatch } from '../shared/hooks'
import { finishRun, fmtTime } from '../shared/finish'
import { mulberry32, randomSeed } from '../shared/rng'
import { getStats } from '@/db/games'
import type { GameStats } from '@/db/types'
import { CONFIGS, FLAGGED, HIDDEN, REVEALED, adjacentMines, chord, flagsUsed, newBoard, reveal, toggleFlag, type Board, type Level } from './logic'

interface State { level: Level; board: Board; seed: number; ms: number; reported: boolean }
const fresh = (level: Level): State => ({ level, board: newBoard(level), seed: randomSeed(), ms: 0, reported: false })
const NUM_COLOR = ['', '#4c6a8c', '#5b8667', '#b5524a', '#3b4c6b', '#8a4a3f', '#4f8a85', '#202124', '#777a80']

export default function Minesweeper() {
  const { loading, saved } = useLoadedSave<State>('minesweeper')
  if (loading) return <PageLoader label="Loading…" />
  return <Field saved={saved} />
}

function Field({ saved }: { saved: State | null }) {
  const nav = useNavigate()
  const [s, setS] = useState<State>(() => saved ?? fresh('beginner'))
  const [flagMode, setFlagMode] = useState(false)
  const [confirm, setConfirm] = useState<Level | null>(null)
  const [result, setResult] = useState(false)
  const [stats, setStats] = useState<GameStats | null>(null)
  const [newBest, setNewBest] = useState(false)
  const playing = s.board.status === 'playing'
  const over = s.board.status === 'won' || s.board.status === 'lost'
  const timer = useStopwatch(playing, s.ms)
  const press = useRef<{ t: ReturnType<typeof setTimeout> | null; long: boolean }>({ t: null, long: false })
  usePersist('minesweeper', 'minesweeper', () => ({ ...s, ms: timer.getMs() }), [s], { enabled: true, done: over })
  useEffect(() => { void getStats('minesweeper').then(setStats) }, [result])

  const rng = useCallback((step: number) => mulberry32(s.seed + step), [s.seed])
  const act = useCallback((fn: (b: Board) => Board) => setS((c) => { const b = fn(c.board); return b === c.board ? c : { ...c, board: b } }), [])
  const doReveal = (i: number) => { const b = s.board; if (b.state[i] === REVEALED) { act((x) => chord(x, i, rng(1))); return } act((x) => reveal(x, i, rng(0))); gameSfx.tap() }
  const doFlag = (i: number) => { act((x) => toggleFlag(x, i)); gameSfx.tap() }

  useEffect(() => {
    if (!over || s.reported) return
    const ms = timer.getMs(); const won = s.board.status === 'won'
    setS((c) => ({ ...c, reported: true, ms }))
    gameSfx[won ? 'win' : 'bad'](); setResult(true)
    void finishRun({ gameId: 'minesweeper', level: s.level, won, timeMs: ms }).then((st) => { setStats(st); setNewBest(won && st.byLevel[s.level]?.bestTimeMs === ms && st.byLevel[s.level].completed > 1) })
  }, [over, s, timer])

  const start = (level: Level) => { timer.reset(0); setResult(false); setNewBest(false); setS(fresh(level)) }
  const request = (level: Level) => (playing ? setConfirm(level) : start(level))
  const cfg = CONFIGS[s.level]
  const left = cfg.mines - flagsUsed(s.board)
  const top = stats?.top[s.level] ?? []

  const onPointerDown = (i: number, e: React.PointerEvent) => {
    if (e.button === 2) return
    press.current.long = false
    if (e.pointerType === 'touch' || e.pointerType === 'pen') press.current.t = setTimeout(() => { press.current.long = true; doFlag(i); navigator.vibrate?.(15) }, 420)
  }
  // the browser took the touch for scrolling: that is not a long-press
  const onPointerCancel = () => { if (press.current.t) { clearTimeout(press.current.t); press.current.t = null } press.current.long = false }
  // Android fires contextmenu for the same long-press the timer handles; flagging twice would undo the flag
  const onMenu = (i: number) => {
    if (press.current.long) return
    if (press.current.t) { clearTimeout(press.current.t); press.current.t = null; press.current.long = true }
    doFlag(i)
  }
  const onPointerUp = (i: number, e: React.PointerEvent) => {
    if (press.current.t) { clearTimeout(press.current.t); press.current.t = null }
    if (e.button === 2 || press.current.long) { press.current.long = false; return }
    if (flagMode && s.board.state[i] !== REVEALED) doFlag(i); else if (s.board.state[i] !== FLAGGED) doReveal(i)
  }

  return (
    <GameFrame gameId="minesweeper" subtitle={`${s.level} · ${cfg.w}×${cfg.h} · ${cfg.mines} mines`} right={<TimerChip ms={timer.ms} />}>
      <div className="mb-4"><LevelPicker label="Difficulty" value={s.level} options={[{ value: 'beginner', label: 'Beginner' }, { value: 'intermediate', label: 'Intermediate' }, { value: 'expert', label: 'Expert' }]} onChange={request} /></div>
      <StatRow items={[{ label: 'Mines left', value: left }, { label: 'Status', value: s.board.status === 'ready' ? 'Ready' : s.board.status === 'playing' ? 'Playing' : s.board.status === 'won' ? 'Cleared' : 'Boom' }]} />
      <div className="mb-3 flex flex-wrap gap-2">
        <Button size="sm" variant={flagMode ? 'primary' : 'soft'} aria-pressed={flagMode} onClick={() => setFlagMode((m) => !m)} icon={<Flag size={14} />}>Flag mode {flagMode ? 'on' : 'off'}</Button>
        <Button size="sm" onClick={() => request(s.level)} icon={<RefreshCw size={14} />}>New game</Button>
        <span className="self-center text-xs text-muted">Right-click or long-press to flag · click a number to chord</span>
      </div>
      <div className="overflow-x-auto rounded-2xl pb-2">
        <div role="grid" aria-label="Minefield" className="mx-auto grid w-max select-none gap-[2px] rounded-2xl bg-surface-3 p-[6px]" style={{ gridTemplateColumns: `repeat(${cfg.w}, 28px)`, touchAction: 'manipulation' }} onContextMenu={(e) => e.preventDefault()}>
          {s.board.state.map((st, i) => {
            const mine = s.board.mine?.[i]; const n = st === REVEALED && !mine ? adjacentMines(s.board, i) : 0
            const lostHit = s.board.hit === i
            return (
              <button key={i} role="gridcell" aria-label={`Cell ${(i % cfg.w) + 1}, ${Math.floor(i / cfg.w) + 1}: ${st === FLAGGED ? 'flagged' : st === HIDDEN ? 'hidden' : mine ? 'mine' : n || 'empty'}`}
                onPointerDown={(e) => onPointerDown(i, e)} onPointerUp={(e) => onPointerUp(i, e)} onPointerCancel={onPointerCancel} onContextMenu={(e) => { e.preventDefault(); onMenu(i) }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flagMode ? doFlag(i) : doReveal(i) } else if (e.key.toLowerCase() === 'f') doFlag(i) }}
                className={cx('grid h-7 w-7 place-items-center rounded-[7px] text-[14px] font-semibold transition-colors', st === HIDDEN || st === FLAGGED ? 'bg-surface hover:bg-bg' : 'bg-bg/70', lostHit && 'bg-bad/40')}>
                {st === FLAGGED ? <Flag size={14} className={cx('text-accent', s.board.status === 'lost' && !mine && 'text-bad')} /> : st === REVEALED ? (mine ? <Bomb size={14} className="text-bad" /> : n ? <span style={{ color: NUM_COLOR[n] }}>{n}</span> : null) : null}
              </button>
            )
          })}
        </div>
      </div>
      <Card className="mt-5 p-5"><div className="mb-3 flex items-center gap-2 font-medium"><Trophy size={16} className="text-accent" />Fastest clears · {s.level}</div>
        {top.length ? <ol className="space-y-1.5 text-sm">{top.map((t, k) => <li key={k} className="flex justify-between rounded-xl bg-surface-2 px-3 py-2"><span className="text-muted">#{k + 1} · {new Date(t.at).toLocaleDateString()}</span><b className="tabular-nums">{fmtTime(t.timeMs)}</b></li>)}</ol> : <p className="text-sm text-muted">Clear a board to set your first record. Records stay on this device.</p>}
      </Card>
      <ConfirmModal open={confirm !== null} title="Start a new game?" body="Your current game is in progress and will be discarded." confirm="Discard and start" danger onClose={() => setConfirm(null)} onConfirm={() => confirm && start(confirm)} />
      <ResultModal open={result} onClose={() => setResult(false)} title={s.board.status === 'won' ? 'Field cleared!' : 'You hit a mine'} newBest={newBest}
        stats={[{ label: 'Time', value: fmtTime(s.ms) }, { label: 'Level', value: s.level }, { label: 'Flags placed', value: flagsUsed(s.board) }, { label: 'Safe cells opened', value: s.board.revealed }]}
        explanation={s.board.status === 'won' ? 'Every safe square is open. Tip: when a number equals the flags around it, click it to open all remaining neighbours at once.' : 'Mines are exposed. Remember that your first click is always safe, and use numbers as constraints: a “1” touching one flag makes all its other neighbours safe.'}
        onHub={() => nav('/hub')} onAgain={() => start(s.level)} />
    </GameFrame>
  )
}
