import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Eraser, Lightbulb, Pencil, Redo2, Undo2, RefreshCw, Flag, Eye } from 'lucide-react'
import { Button, Card, PageLoader, cx } from '@/components/ui'
import { ConfirmModal, GameFrame, LevelPicker, ResultModal, TimerChip } from '../shared/ui'
import { gameSfx, useGamePrefs, useLoadedSave, usePersist, useStopwatch } from '../shared/hooks'
import { finishRun, fmtTime } from '../shared/finish'
import { randomSeed, seededRng, mulberry32 } from '../shared/rng'
import { dayKey } from '@/db/db'
import { consumeGameRequest, registerSudoku, type GameRequest } from '@/agent/bridges'
import { SPECS, LEVELS, conflicts, explainSolution, findHint, generate, mistakesVs, row, col, emptyNotes, type Level } from './logic'

interface Act { i: number; v0: number; n0: number; v1: number; n1: number }
interface State {
  n: 4 | 6 | 9; level: Level; puzzle: number[]; solution: number[]; grid: number[]; notes: number[]
  undo: Act[]; redo: Act[]; ms: number; hints: number; mistakes: number; done: boolean; gaveUp: boolean; daily?: string
}

function fresh(n: 4 | 6 | 9, level: Level, daily?: string): State {
  const rng = daily ? seededRng(`${daily}:sudoku`) : mulberry32(randomSeed())
  const p = generate(n, level, rng)
  return { n, level, puzzle: p.puzzle, solution: p.solution, grid: p.puzzle.slice(), notes: emptyNotes(p.spec), undo: [], redo: [], ms: 0, hints: 0, mistakes: 0, done: false, gaveUp: false, daily }
}

export default function Sudoku({ daily }: { daily?: boolean }) {
  const date = daily ? dayKey() : undefined
  const saveKey = daily ? `sudoku:daily:${date}` : 'sudoku'
  const { loading, saved } = useLoadedSave<State>(saveKey)
  if (loading) return <PageLoader label="Loading…" />
  return <Board saveKey={saveKey} saved={saved} date={date} />
}

function Board({ saveKey, saved, date }: { saveKey: string; saved: State | null; date?: string }) {
  const nav = useNavigate()
  const prefs = useGamePrefs()
  const defLevel = (['easy', 'medium', 'hard'] as const).includes(prefs.difficulty as never) ? (prefs.difficulty as Level) : 'medium'
  // A request from the assistant ("give me another hard puzzle") is consumed exactly once.
  const reqRef = useRef<GameRequest | null | undefined>(undefined)
  if (reqRef.current === undefined) reqRef.current = date ? null : consumeGameRequest('sudoku')
  const [s, setS] = useState<State>(() => { const q = reqRef.current; if (q?.fresh) return fresh(([4, 6, 9].includes(q.size ?? 0) ? q.size : 9) as 4 | 6 | 9, (LEVELS.includes(q.level as Level) ? q.level : defLevel) as Level); return saved ?? (date ? fresh(6, 'medium', date) : fresh(9, defLevel)) })
  const [sel, setSel] = useState<number | null>(null)
  const [notesMode, setNotesMode] = useState(false)
  const [showMistakes, setShowMistakes] = useState(true)
  const [info, setInfo] = useState('')
  const [confirm, setConfirm] = useState<null | { n: 4 | 6 | 9; level: Level } | 'giveup'>(null)
  const [result, setResult] = useState(false)
  const [newBest, setNewBest] = useState(false)
  const timer = useStopwatch(!s.done, s.ms)
  const spec = SPECS[s.n]
  const reported = useRef(s.done)
  usePersist(saveKey, 'sudoku', () => ({ ...s, ms: timer.getMs() }), [s], { enabled: true, done: s.done })

  const bad = useMemo(() => conflicts(spec, s.grid), [spec, s.grid])
  const wrong = useMemo(() => new Set(mistakesVs(s.grid, s.solution)), [s.grid, s.solution])
  const filled = s.grid.every((v) => v > 0)
  const solved = filled && wrong.size === 0
  const progress = s.undo.length > 0 || s.grid.some((v, i) => v !== s.puzzle[i])

  const apply = useCallback((i: number, v1: number, n1: number) => {
    setS((cur) => {
      if (cur.done || cur.puzzle[i]) return cur
      const v0 = cur.grid[i], n0 = cur.notes[i]
      if (v0 === v1 && n0 === n1) return cur
      const grid = cur.grid.slice(), notes = cur.notes.slice(); grid[i] = v1; notes[i] = n1
      const mistakes = cur.mistakes + (v1 && v1 !== v0 && v1 !== cur.solution[i] ? 1 : 0)
      return { ...cur, grid, notes, mistakes, undo: [...cur.undo, { i, v0, n0, v1, n1 }].slice(-300), redo: [] }
    })
  }, [])

  const enter = useCallback((v: number) => {
    if (sel === null || s.puzzle[sel] || s.done) return
    if (notesMode && !s.grid[sel]) { const m = s.notes[sel] ^ (1 << (v - 1)); apply(sel, 0, m); gameSfx.tap(); return }
    apply(sel, s.grid[sel] === v ? 0 : v, 0)
    gameSfx[v === s.solution[sel] ? 'tap' : 'bad']()
  }, [sel, s, notesMode, apply])
  const erase = useCallback(() => { if (sel !== null && !s.puzzle[sel]) apply(sel, 0, 0) }, [sel, s.puzzle, apply])
  const undo = useCallback(() => setS((c) => { const a = c.undo.at(-1); if (!a || c.done) return c; const grid = c.grid.slice(), notes = c.notes.slice(); grid[a.i] = a.v0; notes[a.i] = a.n0; return { ...c, grid, notes, undo: c.undo.slice(0, -1), redo: [...c.redo, a] } }), [])
  const redo = useCallback(() => setS((c) => { const a = c.redo.at(-1); if (!a || c.done) return c; const grid = c.grid.slice(), notes = c.notes.slice(); grid[a.i] = a.v1; notes[a.i] = a.n1; return { ...c, grid, notes, redo: c.redo.slice(0, -1), undo: [...c.undo, a] } }), [])

  const hint = () => {
    const h = findHint(spec, s.grid, s.solution)
    if (!h) return
    setSel(h.idx); setInfo(h.explanation)
    setS((c) => { const grid = c.grid.slice(), notes = c.notes.slice(); const a: Act = { i: h.idx, v0: grid[h.idx], n0: notes[h.idx], v1: h.value, n1: 0 }; grid[h.idx] = h.value; notes[h.idx] = 0; return { ...c, grid, notes, hints: c.hints + 1, undo: [...c.undo, a], redo: [] } })
    gameSfx.good()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return }
      if (/^[1-9]$/.test(e.key) && +e.key <= s.n) { enter(+e.key); return }
      if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') { erase(); return }
      if (e.key.toLowerCase() === 'n') { setNotesMode((m) => !m); return }
      const d: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
      if (d[e.key]) { e.preventDefault(); setSel((cur) => { const c0 = cur ?? 0; const r = Math.min(s.n - 1, Math.max(0, row(spec, c0) + d[e.key][0])), c = Math.min(s.n - 1, Math.max(0, col(spec, c0) + d[e.key][1])); return r * s.n + c }) }
    }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  }, [enter, erase, undo, redo, s.n, spec])

  // completion
  useEffect(() => {
    if (!solved || s.done || reported.current) return
    reported.current = true
    const ms = timer.getMs(); const empties = s.puzzle.filter((v) => !v).length
    setS((c) => ({ ...c, done: true, ms }))
    gameSfx.win(); setResult(true)
    void finishRun({ gameId: 'sudoku', level: `${s.n}x${s.n}-${s.level}`, won: true, timeMs: ms, moves: s.undo.length, accuracy: Math.max(0, 1 - s.mistakes / Math.max(1, empties)), daily: s.daily ? { date: s.daily, type: 'sudoku' } : undefined })
      .then((st) => setNewBest(st.byLevel[`${s.daily ? 'daily-' : ''}${s.n}x${s.n}-${s.level}`]?.bestTimeMs === ms && st.byLevel[`${s.daily ? 'daily-' : ''}${s.n}x${s.n}-${s.level}`].completed > 1))
  }, [solved, s, timer])

  const start = (n: 4 | 6 | 9, level: Level) => { reported.current = false; timer.reset(0); setSel(null); setInfo(''); setNewBest(false); setResult(false); setS(fresh(n, level)) }
  const request = (n: 4 | 6 | 9, level: Level) => (progress && !s.done ? setConfirm({ n, level }) : start(n, level))
  const giveUp = () => {
    reported.current = true
    const ms = timer.getMs()
    setS((c) => ({ ...c, grid: c.solution.slice(), notes: emptyNotes(spec), done: true, gaveUp: true, ms }))
    void finishRun({ gameId: 'sudoku', level: `${s.n}x${s.n}-${s.level}`, won: false, timeMs: ms, daily: undefined })
    setResult(true)
  }
  // ---- bridge: the assistant can check, hint and generate puzzles on this live board ----
  const live = useRef({ s, hint, start })
  live.current = { s, hint, start }
  useEffect(() => registerSudoku({
    getState: () => { const x = live.current.s; return { n: x.n, level: x.level, puzzle: x.puzzle, solution: x.solution, grid: x.grid, done: x.done } },
    hint: () => { const x = live.current.s; const h = findHint(SPECS[x.n], x.grid, x.solution); if (!h) return null; live.current.hint(); return { explanation: h.explanation, idx: h.idx, value: h.value } },
    newPuzzle: (n, level) => live.current.start(n, level),
  }), [])
  const report = useMemo(() => explainSolution({ spec, level: s.level, puzzle: s.puzzle, solution: s.solution }), [spec, s.level, s.puzzle, s.solution])
  const selVal = sel !== null ? s.grid[sel] : 0
  const countOf = (v: number) => s.grid.filter((x) => x === v).length

  return (
    <GameFrame gameId="sudoku" subtitle={s.daily ? `Daily challenge · ${s.n}×${s.n} ${s.level}` : `${s.n}×${s.n} · ${s.level}`} right={<TimerChip ms={timer.ms} />}>
      {!s.daily && (
        <div className="mb-5 flex flex-wrap gap-2">
          <LevelPicker label="Grid size" value={String(s.n)} options={[{ value: '4', label: '4×4' }, { value: '6', label: '6×6' }, { value: '9', label: '9×9' }]} onChange={(v) => request(+v as 4 | 6 | 9, s.level)} />
          <LevelPicker label="Difficulty" value={s.level} options={LEVELS.map((l) => ({ value: l, label: l[0].toUpperCase() + l.slice(1) }))} onChange={(l) => request(s.n, l)} />
        </div>
      )}
      <div className="grid gap-5 md:grid-cols-[minmax(0,480px)_1fr]">
        <div>
          <div role="grid" aria-label="Sudoku grid" className="mx-auto grid aspect-square w-full max-w-[480px] overflow-hidden rounded-2xl border-2 border-ink/70 bg-surface" style={{ gridTemplateColumns: `repeat(${s.n}, 1fr)` }}>
            {s.grid.map((v, i) => {
              const r = row(spec, i), c = col(spec, i), given = !!s.puzzle[i]
              const isSel = sel === i
              const peer = sel !== null && (row(spec, sel) === r || col(spec, sel) === c)
              const same = selVal > 0 && v === selVal
              const err = (showMistakes && wrong.has(i) && !given) || bad.has(i)
              return (
                <button key={i} role="gridcell" aria-label={`Row ${r + 1} column ${c + 1}${v ? `, ${v}` : ', empty'}${given ? ', given' : ''}`} aria-selected={isSel}
                  onClick={() => setSel(i)}
                  className={cx('relative grid place-items-center border-line text-[clamp(16px,5.5vw,28px)] font-medium transition-colors', 'border-r border-b',
                    (c + 1) % spec.bc === 0 && c < s.n - 1 && 'border-r-2 border-r-ink/60', (r + 1) % spec.br === 0 && r < s.n - 1 && 'border-b-2 border-b-ink/60',
                    isSel ? 'bg-accent/25' : same ? 'bg-accent/15' : peer ? 'bg-surface-2' : 'bg-transparent',
                    given ? 'text-ink' : 'text-accent', err && 'bg-bad/20 text-bad')}>
                  {v ? v : s.notes[i] ? (
                    <span className="grid h-full w-full p-0.5 text-[clamp(7px,1.8vw,11px)] leading-none text-muted" style={{ gridTemplateColumns: `repeat(${spec.bc}, 1fr)` }}>
                      {Array.from({ length: s.n }, (_, k) => <span key={k} className="grid place-items-center">{s.notes[i] & (1 << k) ? k + 1 : ''}</span>)}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>
        <div className="space-y-4">
          <div className="grid grid-cols-5 gap-2" role="group" aria-label="Number pad">
            {Array.from({ length: s.n }, (_, k) => k + 1).map((v) => {
              const left = s.n - countOf(v)
              return <button key={v} onClick={() => enter(v)} disabled={s.done || left <= 0 && selVal !== v} className="relative h-12 rounded-2xl bg-surface-2 text-lg font-medium transition hover:bg-surface-3 active:scale-95 disabled:opacity-35">{v}<span className="absolute bottom-0.5 right-1.5 text-[9px] text-muted">{Math.max(0, left)}</span></button>
            })}
            <button onClick={erase} aria-label="Erase" className="grid h-12 place-items-center rounded-2xl bg-surface-2 hover:bg-surface-3"><Eraser size={18} /></button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={notesMode ? 'primary' : 'soft'} onClick={() => setNotesMode((m) => !m)} icon={<Pencil size={14} />} aria-pressed={notesMode}>Notes {notesMode ? 'on' : 'off'}</Button>
            <Button size="sm" onClick={undo} disabled={!s.undo.length || s.done} icon={<Undo2 size={14} />}>Undo</Button>
            <Button size="sm" onClick={redo} disabled={!s.redo.length || s.done} icon={<Redo2 size={14} />}>Redo</Button>
            <Button size="sm" onClick={hint} disabled={!prefs.hints || s.done} icon={<Lightbulb size={14} />}>Hint</Button>
          </div>
          <Card className="space-y-2 p-4 text-sm">
            <label className="flex cursor-pointer items-center justify-between"><span>Highlight mistakes</span><input type="checkbox" checked={showMistakes} onChange={(e) => setShowMistakes(e.target.checked)} className="accent-[var(--accent)]" /></label>
            <div className="flex justify-between text-muted"><span>Mistakes {s.mistakes}</span><span>Hints {s.hints}</span></div>
            {info && <p className="rounded-xl bg-surface-2 p-3 text-[13px] leading-relaxed" role="status">{info}</p>}
          </Card>
          <div className="flex flex-wrap gap-2">
            {!s.daily && <Button size="sm" onClick={() => request(s.n, s.level)} icon={<RefreshCw size={14} />}>New puzzle</Button>}
            {!s.done && <Button size="sm" variant="ghost" onClick={() => setConfirm('giveup')} icon={<Flag size={14} />}>Show solution</Button>}
            {s.done && <Button size="sm" onClick={() => setResult(true)} icon={<Eye size={14} />}>Explanation</Button>}
          </div>
        </div>
      </div>

      <ConfirmModal open={confirm !== null && confirm !== 'giveup'} title="Start a new puzzle?" body="Your current puzzle is unfinished. Starting a new one will discard it." confirm="Discard and start" danger onClose={() => setConfirm(null)} onConfirm={() => confirm && confirm !== 'giveup' && start(confirm.n, confirm.level)} />
      <ConfirmModal open={confirm === 'giveup'} title="Show the solution?" body="The puzzle will be revealed and counted as not completed." confirm="Show solution" onClose={() => setConfirm(null)} onConfirm={giveUp} />
      <ResultModal open={result} onClose={() => setResult(false)} title={s.gaveUp ? 'Solution revealed' : 'Solved!'} newBest={newBest}
        stats={[{ label: 'Time', value: fmtTime(s.ms) }, { label: 'Mistakes', value: s.mistakes }, { label: 'Hints used', value: s.hints }, { label: 'Moves', value: s.undo.length }]}
        explanation={<><b className="text-ink">How it’s solved.</b> {report.text}</>}
        onHub={() => nav('/hub')} onAgain={() => { setResult(false); if (!s.daily) start(s.n, s.level) }} />
    </GameFrame>
  )
}
