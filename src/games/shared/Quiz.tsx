import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, CheckCircle2, XCircle } from 'lucide-react'
import { Button, Card, PageLoader, cx } from '@/components/ui'
import { ConfirmModal, GameFrame, LevelPicker, ResultModal, StatRow, TimerChip } from './ui'
import { gameSfx, useGamePrefs, useLoadedSave, usePersist, useStopwatch } from './hooks'
import { finishRun, fmtTime } from './finish'
import { mulberry32, randomSeed, seededRng, type Rng } from './rng'
import { dayKey } from '@/db/db'
import type { DailyType } from '../registry'

export interface QuizQ { prompt: string; explanation: string; options: unknown[]; answer: number }
type Lv = 'easy' | 'medium' | 'hard'
interface State<Q> { level: Lv; qs: Q[]; idx: number; picks: (number | null)[]; ms: number; done: boolean; reported: boolean; daily?: string }

interface Props<Q extends QuizQ> {
  gameId: string; dailyType: DailyType; length: (daily: boolean) => number
  makeSession: (level: Lv, count: number, rng: Rng) => Q[]
  renderQuestion: (q: Q) => ReactNode
  renderOption: (q: Q, opt: Q['options'][number], i: number) => ReactNode
  daily?: boolean
}

/** Shared multiple-choice session runner (used by Sequence Challenge and Spatial Reasoning). */
export function QuizShell<Q extends QuizQ>(p: Props<Q>) {
  const date = p.daily ? dayKey() : undefined
  const key = p.daily ? `${p.gameId}:daily:${date}` : p.gameId
  const { loading, saved } = useLoadedSave<State<Q>>(key)
  if (loading) return <PageLoader label="Loading…" />
  return <Run {...p} saveKey={key} saved={saved} date={date} />
}

function Run<Q extends QuizQ>({ gameId, dailyType, length, makeSession, renderQuestion, renderOption, saveKey, saved, date }: Props<Q> & { saveKey: string; saved: State<Q> | null; date?: string }) {
  const nav = useNavigate(); const prefs = useGamePrefs()
  const make = useCallback((level: Lv, d?: string): State<Q> => {
    const count = length(!!d)
    return { level, qs: makeSession(level, count, d ? seededRng(`${d}:${dailyType}`) : mulberry32(randomSeed())), idx: 0, picks: new Array(count).fill(null), ms: 0, done: false, reported: false, daily: d }
  }, [length, makeSession, dailyType])
  const [s, setS] = useState<State<Q>>(() => saved ?? make(date ? 'medium' : (prefs.difficulty as Lv), date))
  const [confirm, setConfirm] = useState<Lv | null>(null)
  const [result, setResult] = useState(false)
  const [newBest, setNewBest] = useState(false)
  const timer = useStopwatch(!s.done, s.ms)
  usePersist(saveKey, gameId, () => ({ ...s, ms: timer.getMs() }), [s], { enabled: true, done: s.done })
  const q = s.qs[s.idx]; const picked = s.picks[s.idx]
  const correct = s.picks.reduce<number>((a, p, i) => a + (p !== null && p === s.qs[i].answer ? 1 : 0), 0)
  const answered = s.picks.filter((x) => x !== null).length

  const pick = useCallback((i: number) => {
    setS((c) => { if (c.picks[c.idx] !== null || c.done) return c; const picks = c.picks.slice(); picks[c.idx] = i; return { ...c, picks } })
  }, [])
  useEffect(() => { if (picked === null || picked === undefined) return; gameSfx[picked === q.answer ? 'good' : 'bad']() }, [picked, q.answer])
  const next = useCallback(() => setS((c) => (c.picks[c.idx] === null ? c : c.idx + 1 >= c.qs.length ? { ...c, done: true } : { ...c, idx: c.idx + 1 })), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { const n = Number(e.key); if (n >= 1 && n <= 4) pick(n - 1); if (e.key === 'Enter') next() }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  }, [pick, next])
  useEffect(() => {
    if (!s.done || s.reported) return
    const ms = timer.getMs(); setS((c) => ({ ...c, reported: true, ms })); gameSfx.win(); setResult(true)
    void finishRun({ gameId, level: s.level, won: true, timeMs: ms, score: correct * 100, accuracy: correct / s.qs.length, daily: s.daily ? { date: s.daily, type: dailyType } : undefined })
      .then((st) => setNewBest(st.bestScore === correct * 100 && (st.byLevel[`${s.daily ? 'daily-' : ''}${s.level}`]?.completed ?? 0) > 1))
  }, [s, correct, gameId, dailyType, timer])

  const start = (level: Lv) => { timer.reset(0); setResult(false); setNewBest(false); setS(make(level)) }
  const request = (level: Lv) => (answered > 0 && !s.done ? setConfirm(level) : start(level))

  return (
    <GameFrame gameId={gameId} subtitle={s.daily ? `Daily challenge · ${s.qs.length} questions` : `${s.level} · ${s.qs.length} questions`} right={<TimerChip ms={timer.ms} />}>
      {!s.daily && <div className="mb-4"><LevelPicker label="Difficulty" value={s.level} options={[{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]} onChange={request} /></div>}
      <StatRow items={[{ label: 'Question', value: `${Math.min(s.idx + 1, s.qs.length)}/${s.qs.length}` }, { label: 'Correct', value: correct }, { label: 'Accuracy', value: answered ? `${Math.round((correct / answered) * 100)}%` : '—' }]} />
      {q && (
        <Card className="space-y-5 p-6">
          <div className="text-[17px] font-medium">{q.prompt}</div>
          <div className="flex min-h-[88px] flex-wrap items-center justify-center gap-3 rounded-2xl bg-surface-2/60 p-4" aria-label="Question">{renderQuestion(q)}</div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="group" aria-label="Answers">
            {q.options.map((o, i) => {
              const isAns = i === q.answer, isPick = picked === i
              return (
                <button key={i} disabled={picked !== null} onClick={() => pick(i)} aria-label={`Option ${i + 1}`}
                  className={cx('relative grid min-h-[84px] place-items-center rounded-2xl border p-3 transition active:scale-[.97]', picked === null ? 'border-line bg-surface-2 hover:bg-surface-3' : isAns ? 'border-good bg-good/10' : isPick ? 'border-bad bg-bad/10' : 'border-line bg-surface-2 opacity-60')}>
                  <span className="absolute left-2 top-1 text-[10px] text-muted">{i + 1}</span>
                  {renderOption(q, o as Q['options'][number], i)}
                </button>
              )
            })}
          </div>
          {picked !== null && (
            <div className={cx('rounded-2xl p-4 text-[14px] leading-relaxed', picked === q.answer ? 'bg-good/10' : 'bg-warn/10')} role="status">
              <div className="mb-1 flex items-center gap-2 font-medium">{picked === q.answer ? <><CheckCircle2 size={16} className="text-good" />Correct</> : <><XCircle size={16} className="text-bad" />Not quite</>}</div>
              {q.explanation}
            </div>
          )}
          <div className="flex justify-end"><Button variant="primary" disabled={picked === null} onClick={next} icon={<ArrowRight size={16} />}>{s.idx + 1 >= s.qs.length ? 'Finish' : 'Next'}</Button></div>
        </Card>
      )}
      <ConfirmModal open={confirm !== null} title="Start a new session?" body="Your current session is in progress and will be discarded." confirm="Discard and start" danger onClose={() => setConfirm(null)} onConfirm={() => confirm && start(confirm)} />
      <ResultModal open={result} onClose={() => setResult(false)} title="Session complete" newBest={newBest}
        stats={[{ label: 'Correct', value: `${correct}/${s.qs.length}` }, { label: 'Accuracy', value: `${Math.round((correct / s.qs.length) * 100)}%` }, { label: 'Time', value: fmtTime(s.ms) }, { label: 'Score', value: correct * 100 }]}
        explanation="Review each explanation as you go — spotting the rule quickly is a skill that improves with practice. These scores measure this exercise only."
        onHub={() => nav('/hub')} onAgain={() => { setResult(false); if (!s.daily) start(s.level) }} />
    </GameFrame>
  )
}
