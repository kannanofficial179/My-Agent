import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lightbulb, RefreshCw, Undo2 } from 'lucide-react'
import { Button, PageLoader, cx } from '@/components/ui'
import { ConfirmModal, GameFrame, LevelPicker, ResultModal, StatRow, TimerChip } from '../shared/ui'
import { gameSfx, useGamePrefs, useLoadedSave, usePersist, useStopwatch } from '../shared/hooks'
import { finishRun, fmtTime } from '../shared/finish'
import { initial, isSolved, move, optimalMoves, solve, whyIllegal, type State as H } from './logic'

interface State { disks: number; rodsN: 3 | 4; st: H; moves: number; history: H[]; ms: number; done: boolean; reported: boolean }
const fresh = (disks: number, rodsN: 3 | 4): State => ({ disks, rodsN, st: initial(disks, rodsN), moves: 0, history: [], ms: 0, done: false, reported: false })
const TONES = ['#a98a52', '#5b8667', '#6b7f99', '#a1676a', '#8a6d3b', '#7c6f8f', '#4f8a85', '#9a7b5a']

export default function Hanoi() {
  const { loading, saved } = useLoadedSave<State>('hanoi')
  if (loading) return <PageLoader label="Loading…" />
  return <Tower saved={saved} />
}

function Tower({ saved }: { saved: State | null }) {
  const nav = useNavigate(); const prefs = useGamePrefs()
  const [s, setS] = useState<State>(() => saved ?? fresh(prefs.difficulty === 'easy' ? 3 : prefs.difficulty === 'hard' ? 6 : 4, 3))
  const [from, setFrom] = useState<number | null>(null)
  const [msg, setMsg] = useState('Select a rod, then the rod to move its top disk to.')
  const [hint, setHint] = useState<[number, number] | null>(null)
  const [confirm, setConfirm] = useState<null | { d: number; r: 3 | 4 }>(null)
  const [result, setResult] = useState(false)
  const [newBest, setNewBest] = useState(false)
  const timer = useStopwatch(!s.done && s.moves > 0, s.ms)
  usePersist('hanoi', 'hanoi', () => ({ ...s, ms: timer.getMs() }), [s], { enabled: true, done: s.done })
  const optimal = useMemo(() => optimalMoves(s.disks, s.rodsN), [s.disks, s.rodsN])

  const tryMove = (a: number, b: number) => {
    const why = whyIllegal(s.st, a, b)
    if (why) { setMsg(why); gameSfx.bad(); return }
    const next = move(s.st, a, b)!
    setHint(null); setMsg(''); gameSfx.tap()
    setS((c) => ({ ...c, st: next, moves: c.moves + 1, history: [...c.history, c.st].slice(-500), done: isSolved(next) }))
  }
  const choose = (r: number) => {
    if (s.done) return
    if (from === null) { if (!s.st.rods[r].length) { setMsg('That rod has no disk to move.'); return } setFrom(r); setMsg(''); return }
    if (from === r) { setFrom(null); return }
    tryMove(from, r); setFrom(null)
  }
  const undo = () => setS((c) => { const p = c.history.at(-1); return p ? { ...c, st: p, history: c.history.slice(0, -1), moves: c.moves + 0 } : c }) // undo keeps the move count honest (it still counts)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { const n = Number(e.key); if (n >= 1 && n <= s.rodsN) choose(n - 1); if (e.key === 'Escape') setFrom(null); if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo() } }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    if (!s.done || s.reported) return
    const ms = timer.getMs(); setS((c) => ({ ...c, reported: true, ms })); gameSfx.win(); setResult(true)
    void finishRun({ gameId: 'hanoi', level: `${s.disks}d-${s.rodsN}r`, won: true, timeMs: ms, moves: s.moves, accuracy: Math.min(1, optimal / s.moves) })
      .then((st) => setNewBest((st.byLevel[`${s.disks}d-${s.rodsN}r`]?.bestMoves ?? 0) === s.moves && st.byLevel[`${s.disks}d-${s.rodsN}r`].completed > 1))
  }, [s, timer, optimal])

  const start = (d: number, r: 3 | 4) => { timer.reset(0); setFrom(null); setHint(null); setResult(false); setMsg('Select a rod, then the rod to move its top disk to.'); setS(fresh(d, r)) }
  const request = (d: number, r: 3 | 4) => (s.moves > 0 && !s.done ? setConfirm({ d, r }) : start(d, r))
  const showHint = () => { const sol = solve(s.st); if (sol[0]) { setHint(sol[0]); setMsg(`Hint: move the top disk from rod ${sol[0][0] + 1} to rod ${sol[0][1] + 1}. ${sol.length} moves remain at best.`) } }
  const eff = s.moves ? Math.round(Math.min(1, optimal / s.moves) * 100) : 100
  const w = (d: number) => 22 + (d / s.disks) * 70

  return (
    <GameFrame gameId="hanoi" subtitle={`${s.disks} disks · ${s.rodsN} rods`} right={<TimerChip ms={timer.ms} />}>
      <div className="mb-4 flex flex-wrap gap-2">
        <LevelPicker label="Disks" value={String(s.disks)} options={[3, 4, 5, 6, 7, 8].map((d) => ({ value: String(d), label: `${d} disks` }))} onChange={(v) => request(+v, s.rodsN)} />
        <LevelPicker label="Rods" value={String(s.rodsN)} options={[{ value: '3', label: '3 rods' }, { value: '4', label: '4 rods' }]} onChange={(v) => request(s.disks, +v as 3 | 4)} />
      </div>
      <StatRow items={[{ label: 'Moves', value: s.moves }, { label: 'Optimal', value: optimal }, { label: 'Efficiency', value: `${eff}%` }]} />
      <div className="card grid gap-3 p-4" style={{ gridTemplateColumns: `repeat(${s.rodsN}, 1fr)` }} role="group" aria-label="Rods">
        {s.st.rods.map((rod, r) => (
          <button key={r} onClick={() => choose(r)} aria-label={`Rod ${r + 1}, ${rod.length} disks${from === r ? ', selected' : ''}`}
            className={cx('relative flex h-64 flex-col-reverse items-center rounded-2xl px-1 pb-2 transition sm:h-72', from === r ? 'bg-accent/15 ring-2 ring-accent/50' : hint?.[1] === r ? 'bg-good/10' : 'bg-surface-2 hover:bg-surface-3')}>
            <span className="absolute bottom-2 top-6 w-1.5 rounded-full bg-surface-3" aria-hidden />
            <span className="absolute left-1/2 top-1.5 -translate-x-1/2 text-[11px] text-muted">{r + 1}</span>
            {rod.map((d, i) => (
              <span key={d} className={cx('relative z-10 mb-1 h-6 rounded-full shadow-sm transition-all sm:h-7', hint?.[0] === r && i === rod.length - 1 && 'ring-2 ring-good', from === r && i === rod.length - 1 && 'ring-2 ring-accent -translate-y-1')}
                style={{ width: `${w(d)}%`, background: TONES[(d - 1) % TONES.length] }} />
            ))}
          </button>
        ))}
      </div>
      <p className="mt-3 min-h-[22px] text-sm text-muted" role="status">{msg}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" onClick={showHint} disabled={!prefs.hints || s.done} icon={<Lightbulb size={14} />}>Hint</Button>
        <Button size="sm" onClick={undo} disabled={!s.history.length || s.done} icon={<Undo2 size={14} />}>Undo</Button>
        <Button size="sm" onClick={() => request(s.disks, s.rodsN)} icon={<RefreshCw size={14} />}>Restart</Button>
        <span className="self-center text-xs text-muted">Keys 1–{s.rodsN} pick rods</span>
      </div>
      <ConfirmModal open={confirm !== null} title="Start over?" body="You have moves in progress on this tower. Changing the setup discards them." confirm="Discard and change" danger onClose={() => setConfirm(null)} onConfirm={() => confirm && start(confirm.d, confirm.r)} />
      <ResultModal open={result} onClose={() => setResult(false)} title="Tower complete!" newBest={newBest}
        stats={[{ label: 'Moves', value: s.moves }, { label: 'Optimal', value: optimal }, { label: 'Efficiency', value: `${eff}%` }, { label: 'Time', value: fmtTime(s.ms) }]}
        explanation={<>{s.rodsN === 3 ? `With three rods the minimum is 2ⁿ − 1 = ${optimal} moves for ${s.disks} disks. The idea is recursive: move the top n−1 disks aside, move the largest disk, then move the n−1 disks on top of it.` : `With four rods the minimum is found by the Frame–Stewart method (${optimal} moves for ${s.disks} disks): park some disks on a spare rod, solve the rest with three rods, then bring the parked disks back.`} {s.moves === optimal ? 'You solved it perfectly.' : `You used ${s.moves - optimal} extra move${s.moves - optimal === 1 ? '' : 's'}.`}</>}
        onHub={() => nav('/hub')} onAgain={() => start(s.disks, s.rodsN)} />
    </GameFrame>
  )
}
