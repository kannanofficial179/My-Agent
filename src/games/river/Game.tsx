import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lightbulb, RefreshCw, Undo2, Ship, Eye } from 'lucide-react'
import { Button, Card, PageLoader, cx } from '@/components/ui'
import { ConfirmModal, GameFrame, LevelPicker, ResultModal, StatRow, TimerChip } from '../shared/ui'
import { gameSfx, useGamePrefs, useLoadedSave, usePersist, useStopwatch } from '../shared/hooks'
import { finishRun, fmtTime } from '../shared/finish'
import { SCENARIOS, hintText, initialState, isWon, scenarioOf, solve, tryCross, type ScenarioId, type State as R } from './logic'

interface State { id: ScenarioId; st: R; load: number[]; history: R[]; ms: number; started: boolean; done: boolean; reported: boolean; hints: number }
const fresh = (id: ScenarioId): State => ({ id, st: initialState(scenarioOf(id)), load: [], history: [], ms: 0, started: false, done: false, reported: false, hints: 0 })
const mono = (label: string) => label.split(' · ')[0].split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()
const SHORT: Record<ScenarioId, string> = { 'wolf-goat-cabbage': 'Wolf & Goat', missionaries: 'Missionaries', 'jealous-husbands': 'Husbands', 'bridge-torch': 'Bridge & Torch' }

export default function River() {
  const { loading, saved } = useLoadedSave<State>('river')
  if (loading) return <PageLoader label="Loading…" />
  return <Crossing saved={saved} />
}

function Crossing({ saved }: { saved: State | null }) {
  const nav = useNavigate(); const prefs = useGamePrefs()
  const [s, setS] = useState<State>(() => saved ?? fresh('wolf-goat-cabbage'))
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)
  const [confirm, setConfirm] = useState<ScenarioId | null>(null)
  const [result, setResult] = useState(false)
  const [solution, setSolution] = useState(false)
  const sc = scenarioOf(s.id)
  const timer = useStopwatch(s.started && !s.done, s.ms)
  usePersist('river', 'river', () => ({ ...s, ms: timer.getMs() }), [s], { enabled: true, done: s.done })
  const optimal = useMemo(() => solve(sc, initialState(sc)), [sc])
  const bridge = sc.id === 'bridge-torch'

  const toggle = (i: number) => {
    if (s.done) return
    if (s.st.side[i] !== s.st.boat) { setMsg({ text: `That one is on the other side — the ${sc.boat} is not here.`, bad: true }); return }
    setS((c) => ({ ...c, load: c.load.includes(i) ? c.load.filter((x) => x !== i) : [...c.load, i] })); setMsg(null); gameSfx.tap()
  }
  const cross = () => {
    const r = tryCross(sc, s.st, s.load)
    if (!r.ok) { setMsg({ text: r.reason, bad: true }); gameSfx.bad(); return }
    gameSfx.good(); setMsg(null)
    setS((c) => ({ ...c, st: r.state, load: [], history: [...c.history, c.st], started: true, done: isWon(r.state) }))
  }
  const undo = () => setS((c) => { const p = c.history.at(-1); return p ? { ...c, st: p, load: [], history: c.history.slice(0, -1) } : c })

  useEffect(() => {
    if (!s.done || s.reported) return
    const ms = timer.getMs(); setS((c) => ({ ...c, reported: true, ms })); gameSfx.win(); setResult(true)
    const best = optimal?.cost ?? 1
    void finishRun({ gameId: 'river', level: s.id, won: true, timeMs: ms, moves: s.st.crossings, accuracy: Math.min(1, best / (bridge ? s.st.elapsed : s.st.crossings)) })
  }, [s, bridge, optimal, timer])

  const start = (id: ScenarioId) => { timer.reset(0); setMsg(null); setResult(false); setSolution(false); setS(fresh(id)) }
  const request = (id: ScenarioId) => (s.history.length > 0 && !s.done ? setConfirm(id) : start(id))
  const hint = () => { setMsg({ text: hintText(sc, s.st) }); setS((c) => ({ ...c, hints: c.hints + 1 })) }
  const chip = (i: number) => {
    const e = sc.entities[i]; const inBoat = s.load.includes(i), here = s.st.side[i] === s.st.boat
    return (
      <button key={e.id} onClick={() => toggle(i)} aria-pressed={inBoat} aria-label={`${e.label}${inBoat ? ', in boat' : ''}`}
        className={cx('flex items-center gap-2 rounded-2xl px-3 py-2 text-left text-sm transition active:scale-95', inBoat ? 'bg-accent/15 ring-2 ring-accent/50' : here ? 'bg-surface-2 hover:bg-surface-3' : 'bg-surface-2/60 opacity-70')}>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-bg text-xs font-semibold text-accent shadow-sm">{mono(e.label)}</span><span className="leading-tight">{e.label}</span>
      </button>
    )
  }
  const left = sc.entities.map((_, i) => i).filter((i) => s.st.side[i] === 0 && !s.load.includes(i))
  const right = sc.entities.map((_, i) => i).filter((i) => s.st.side[i] === 1 && !s.load.includes(i))

  return (
    <GameFrame gameId="river" subtitle={sc.name} right={<TimerChip ms={timer.ms} />}>
      <div className="mb-4"><LevelPicker label="Scenario" value={s.id} options={SCENARIOS.map((x) => ({ value: x.id, label: SHORT[x.id] }))} onChange={request} /></div>
      <Card className="mb-4 p-4 text-sm text-muted"><p>{sc.story}</p><ul className="mt-2 list-disc pl-5">{sc.rules.map((r) => <li key={r}>{r}</li>)}</ul></Card>
      <StatRow items={[{ label: 'Crossings', value: s.st.crossings }, ...(bridge ? [{ label: 'Minutes used', value: `${s.st.elapsed} / ${sc.limit}` }] : []), { label: bridge ? 'Fastest possible' : 'Fewest possible', value: optimal ? (bridge ? `${optimal.cost} min` : optimal.cost) : '—' }]} />
      <div className="card grid gap-3 p-4 sm:grid-cols-[1fr_auto_1fr]">
        <div><div className="mb-2 text-xs text-muted">Starting side {s.st.boat === 0 && <b className="text-accent">· {sc.boat} here</b>}</div><div className="flex flex-wrap gap-2">{left.map(chip)}</div></div>
        <div className="grid min-w-[150px] place-items-center gap-2 rounded-2xl bg-surface-2 p-3 text-center">
          <Ship size={22} className={cx('text-accent transition-transform duration-500', s.st.boat === 1 && '-scale-x-100')} />
          <div className="flex min-h-[42px] flex-wrap justify-center gap-1.5" aria-label={`Passengers on the ${sc.boat}`}>{s.load.length ? s.load.map(chip) : <span className="text-xs text-muted">Tap people to load the {sc.boat} (max {sc.capacity})</span>}</div>
          <Button size="sm" variant="primary" onClick={cross} disabled={s.done || !s.load.length}>Cross →</Button>
        </div>
        <div><div className="mb-2 text-xs text-muted">Far side {s.st.boat === 1 && <b className="text-accent">· {sc.boat} here</b>}</div><div className="flex flex-wrap gap-2">{right.map(chip)}</div></div>
      </div>
      <p className={cx('mt-3 min-h-[24px] text-sm', msg?.bad ? 'text-bad' : 'text-muted')} role="status">{msg?.text}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" onClick={hint} disabled={!prefs.hints || s.done} icon={<Lightbulb size={14} />}>Hint</Button>
        <Button size="sm" onClick={undo} disabled={!s.history.length || s.done} icon={<Undo2 size={14} />}>Undo</Button>
        <Button size="sm" onClick={() => request(s.id)} icon={<RefreshCw size={14} />}>Restart</Button>
        <Button size="sm" variant="ghost" onClick={() => setSolution(true)} icon={<Eye size={14} />}>Show solution</Button>
      </div>
      <ConfirmModal open={confirm !== null} title="Restart this puzzle?" body="Your crossings so far will be discarded." confirm="Discard and restart" danger onClose={() => setConfirm(null)} onConfirm={() => confirm && start(confirm)} />
      <ConfirmModal open={solution} title="Optimal solution" body={<ol className="list-decimal space-y-1 pl-5">{optimal?.groups.map((g, k) => <li key={k}>{g.map((i) => sc.entities[i].label.split(' · ')[0]).join(' + ')} {k % 2 === 0 ? 'cross' : 'return'}</li>)}</ol>} confirm="Close" onClose={() => setSolution(false)} onConfirm={() => undefined} />
      <ResultModal open={result} onClose={() => setResult(false)} title="Everyone is across!"
        stats={[{ label: 'Crossings', value: s.st.crossings }, ...(bridge ? [{ label: 'Minutes', value: s.st.elapsed }] : []), { label: 'Fewest possible', value: optimal?.cost ?? '—' }, { label: 'Hints', value: s.hints }, { label: 'Time', value: fmtTime(s.ms) }]}
        explanation={bridge ? 'The trick: send the two fastest first, bring the lantern back with the fastest, send the two slowest together (so their slow times overlap), then return the lantern and cross the last pair — 2 + 1 + 10 + 2 + 2 = 17 minutes.' : 'These puzzles are solved by searching all legal states. The key idea is often to bring someone back across the river: a step that feels backwards is what makes the rest possible.'}
        onHub={() => nav('/hub')} onAgain={() => start(s.id)} />
    </GameFrame>
  )
}
