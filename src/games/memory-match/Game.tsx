import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RefreshCw, Star, Heart, Moon, Sun, Cloud, Leaf, Flame, Gem, Anchor, Bell, Bird, Coffee, Compass, Crown, Feather, Key, Music, Snowflake, Umbrella } from 'lucide-react'
import { Button, Card, PageLoader, cx } from '@/components/ui'
import { ConfirmModal, GameFrame, LevelPicker, ResultModal, StatRow, TimerChip } from '../shared/ui'
import { gameSfx, useLoadedSave, usePersist, useStopwatch } from '../shared/hooks'
import { finishRun, fmtTime } from '../shared/finish'
import { mulberry32, randomSeed, seededRng } from '../shared/rng'
import { dayKey } from '@/db/db'
import { SIZES, accuracy, flip, newGame, resolve, score, type Level, type State as M } from './logic'

const ICONS = [Star, Heart, Moon, Sun, Cloud, Leaf, Flame, Gem, Anchor, Bell, Bird, Coffee, Compass, Crown, Feather, Key, Music, Snowflake, Umbrella]
interface State { g: M; ms: number; started: boolean; reported: boolean; daily?: string }

export default function Memory({ daily }: { daily?: boolean }) {
  const date = daily ? dayKey() : undefined
  const key = daily ? `memory-match:daily:${date}` : 'memory-match'
  const { loading, saved } = useLoadedSave<State>(key)
  if (loading) return <PageLoader label="Loading…" />
  return <Cards saveKey={key} saved={saved && saved.g ? { ...saved, g: resolve(saved.g) } : null} date={date} />
}

function Cards({ saveKey, saved, date }: { saveKey: string; saved: State | null; date?: string }) {
  const nav = useNavigate()
  const make = (level: Level, d?: string): State => ({ g: newGame(level, d ? seededRng(`${d}:memory`) : mulberry32(randomSeed())), ms: 0, started: false, reported: false, daily: d })
  const [s, setS] = useState<State>(() => saved ?? make(date ? 'medium' : 'small', date))
  const [confirm, setConfirm] = useState<Level | null>(null)
  const [result, setResult] = useState(false)
  const [newBest, setNewBest] = useState(false)
  const g = s.g
  const timer = useStopwatch(s.started && !g.done, s.ms)
  usePersist(saveKey, 'memory-match', () => ({ ...s, ms: timer.getMs() }), [s], { enabled: true, done: g.done })

  // mismatched cards flip back after a short look
  useEffect(() => { if (g.flipped.length !== 2) return; const t = setTimeout(() => setS((c) => ({ ...c, g: resolve(c.g) })), 850); return () => clearTimeout(t) }, [g.flipped])

  const tap = (i: number) => {
    setS((c) => { const n = flip(c.g, i); return n === c.g ? c : { ...c, g: n, started: true } })
    gameSfx.tap()
  }
  useEffect(() => {
    if (!g.done || s.reported) return
    const ms = timer.getMs(); setS((c) => ({ ...c, reported: true, ms })); gameSfx.win(); setResult(true)
    void finishRun({ gameId: 'memory-match', level: g.level, won: true, timeMs: ms, moves: g.moves, score: score(g, ms), accuracy: accuracy(g), daily: s.daily ? { date: s.daily, type: 'memory' } : undefined })
      .then((st) => setNewBest(st.byLevel[`${s.daily ? 'daily-' : ''}${g.level}`]?.bestMoves === g.moves && st.byLevel[`${s.daily ? 'daily-' : ''}${g.level}`].completed > 1))
  }, [g, s.reported, s.daily, timer])

  const start = (level: Level) => { timer.reset(0); setResult(false); setNewBest(false); setS(make(level)) }
  const request = (level: Level) => (s.started && !g.done ? setConfirm(level) : start(level))
  const cols = SIZES[g.level].cols
  const pts = useMemo(() => score(g, timer.ms), [g, timer.ms])

  return (
    <GameFrame gameId="memory-match" subtitle={s.daily ? 'Daily challenge · 8 pairs' : `${SIZES[g.level].pairs} pairs`} right={<TimerChip ms={timer.ms} />}>
      {!s.daily && <div className="mb-4"><LevelPicker label="Board size" value={g.level} options={(Object.keys(SIZES) as Level[]).map((l) => ({ value: l, label: `${SIZES[l].pairs * 2} cards` }))} onChange={request} /></div>}
      <StatRow items={[{ label: 'Moves', value: g.moves }, { label: 'Pairs', value: `${g.matches}/${SIZES[g.level].pairs}` }, { label: 'Accuracy', value: `${Math.round(accuracy(g) * 100)}%` }, { label: 'Score', value: pts }]} />
      <div role="grid" aria-label="Memory cards" className="mx-auto grid w-full max-w-[560px] gap-2.5" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
        {g.cards.map((sym, i) => {
          const up = g.matched[i] || g.flipped.includes(i); const Icon = ICONS[sym % ICONS.length]
          return (
            <button key={i} role="gridcell" aria-label={up ? `Card ${i + 1}, symbol ${sym + 1}` : `Card ${i + 1}, face down`} onClick={() => tap(i)} disabled={g.matched[i]}
              className={cx('relative aspect-square rounded-2xl transition-all duration-300 [perspective:600px] active:scale-95', up ? 'bg-surface-2' : 'bg-ink/90 hover:bg-ink', g.matched[i] && 'bg-good/15 ring-1 ring-good/40')}>
              {up ? <Icon className={cx('absolute inset-0 m-auto h-[46%] w-[46%]', g.matched[i] ? 'text-good' : 'text-accent')} strokeWidth={1.6} /> : <span className="absolute inset-0 m-auto h-2 w-2 rounded-full bg-bg/25" />}
            </button>
          )
        })}
      </div>
      <Card className="mx-auto mt-5 grid max-w-[560px] grid-cols-3 gap-3 p-4 text-center text-sm"><div><div className="text-muted">Misses</div><b>{g.misses}</b></div><div><div className="text-muted">Best streak</div><b>{g.bestStreak}</b></div><div><div className="text-muted">Current streak</div><b>{g.streak}</b></div></Card>
      {!s.daily && <div className="mt-4"><Button size="sm" onClick={() => request(g.level)} icon={<RefreshCw size={14} />}>New game</Button></div>}
      <ConfirmModal open={confirm !== null} title="Start a new game?" body="Your current board is in progress and will be discarded." confirm="Discard and start" danger onClose={() => setConfirm(null)} onConfirm={() => confirm && start(confirm)} />
      <ResultModal open={result} onClose={() => setResult(false)} title="All pairs found!" newBest={newBest}
        stats={[{ label: 'Moves', value: `${g.moves} (best possible ${SIZES[g.level].pairs})` }, { label: 'Accuracy', value: `${Math.round(accuracy(g) * 100)}%` }, { label: 'Time', value: fmtTime(s.ms) }, { label: 'Score', value: score(g, s.ms) }]}
        explanation={`Memory tip: scan the board in a fixed order and say each symbol’s location out loud in your head. You had a best streak of ${g.bestStreak} match${g.bestStreak === 1 ? '' : 'es'} in a row.`}
        onHub={() => nav('/hub')} onAgain={() => { setResult(false); if (!s.daily) start(g.level) }} />
    </GameFrame>
  )
}
