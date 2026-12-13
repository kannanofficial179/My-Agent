import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Square } from 'lucide-react'
import { Badge, Button, Card, Progress } from '@/components/ui'
import { BRAIN_GAMES } from '../engine'
import { SESSION_LEN, gameName, useBrain, type BrainSession } from '../store'

/** Adaptive mind games. They share one store with Bobo, so a game started in chat can be finished here and the other way round. */
export function BrainPractice() {
  const { active, sessions, loaded } = useBrain(); const B = useBrain.getState()
  const [val, setVal] = useState(''); const [fb, setFb] = useState(''); const [done, setDone] = useState<BrainSession | null>(null); const [err, setErr] = useState(''); const [hidden, setHidden] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!loaded) void B.load() }, [loaded, B])
  const q = active?.q
  useEffect(() => { if (!q?.show) { setHidden(false); return } setHidden(false); const t = setTimeout(() => setHidden(true), q.showMs ?? 2000); return () => clearTimeout(t) }, [q])
  useEffect(() => { if (active) input.current?.focus() }, [active?.asked, active])
  const submit = async () => {
    if (!val.trim()) return; setErr('')
    try { const r = await B.answer(val.trim()); setVal(''); setFb(r.correct ? 'Correct.' : `Not quite. The answer was ${r.expected}.`); if (r.done) setDone(r.done) } catch (e) { setErr(e instanceof Error ? e.message : 'That could not be saved.') }
  }
  if (done && !active) return (
    <Card className="mb-6 space-y-3 p-5"><h3 className="font-medium">{gameName(done.game)} complete</h3>
      <p className="text-sm">{done.correct} of {done.total} right · about {(done.avgMs / 1000).toFixed(1)} s each · difficulty {done.levelStart} → {done.levelEnd}</p>
      <p className="text-xs text-muted">Practice feedback only. It is not an intelligence score.</p>
      <div className="flex flex-wrap gap-2"><Button variant="primary" onClick={() => { setDone(null); setFb(''); B.start(done.game) }}>Play again</Button><Button onClick={() => { setDone(null); setFb('') }}>Done</Button></div></Card>
  )
  if (active && q) return (
    <Card className="mb-6 space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">{gameName(active.game)}</h3><Badge tone="accent">Level {active.level}</Badge></div>
      <Progress value={(active.asked / SESSION_LEN) * 100} />
      <p className="text-xs text-muted">Question {active.asked + 1} of {SESSION_LEN}</p>
      {fb && <p role="status" className={`text-sm ${fb.startsWith('Correct') ? 'text-good' : 'text-bad'}`}>{fb}</p>}
      <div className="break-words text-2xl font-semibold tracking-tight tabular-nums">{q.show ? (hidden ? '• • •' : q.show) : q.prompt}</div>
      {q.show && <p className="text-sm text-muted">{hidden ? q.prompt : 'Memorise the digits…'}</p>}
      <form onSubmit={(e) => { e.preventDefault(); void submit() }} className="flex gap-2"><input ref={input} value={val} onChange={(e) => setVal(e.target.value)} inputMode="numeric" autoComplete="off" aria-label="Your answer" disabled={!!q.show && !hidden} className="h-11 min-w-0 flex-1 rounded-full border border-line bg-surface px-4 text-sm outline-none focus:border-accent disabled:opacity-50" /><Button variant="primary" type="submit" disabled={!val.trim() || (!!q.show && !hidden)}>Answer</Button></form>
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}
      <div className="flex flex-wrap gap-2"><Button size="sm" icon={<ArrowUp size={14} />} onClick={() => { B.shift(1); setFb('') }}>Harder</Button><Button size="sm" icon={<ArrowDown size={14} />} onClick={() => { B.shift(-1); setFb('') }}>Easier</Button><Button size="sm" variant="ghost" icon={<Square size={14} />} onClick={() => { B.quit(); setFb('') }}>Stop (not saved)</Button></div>
    </Card>
  )
  return (
    <div className="mb-6 space-y-3"><h3 className="font-medium">Mind games</h3>
      <div className="grid gap-3 sm:grid-cols-2">{BRAIN_GAMES.map((g) => { const s = sessions.filter((x) => x.game === g.id); return (
        <button key={g.id} className="card p-4 text-left transition hover:border-accent/50 hover:bg-surface-2" onClick={() => { setFb(''); setDone(null); B.start(g.id) }}>
          <div className="flex items-center justify-between gap-2"><div className="min-w-0 break-words font-medium">{g.name}</div><Badge>Level {B.levelFor(g.id)}</Badge></div>
          <p className="mt-1 text-sm text-muted">{g.blurb}</p><div className="mt-2 text-xs text-muted">{s.length ? `${s.length} session${s.length === 1 ? '' : 's'} · ${Math.round(s.reduce((t, x) => t + x.correct, 0) / s.reduce((t, x) => t + x.total, 0) * 100)}% right` : 'Not tried yet'}</div></button>) })}</div>
      <p className="text-xs text-muted">Difficulty adapts: two right in a row goes up, a miss goes down. Say “play mental math” to Bobo to start one in chat.</p></div>
  )
}
