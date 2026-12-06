import { useEffect, useMemo, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, Lightbulb, GraduationCap, Lock } from 'lucide-react'
import { Board, type MoveInput } from '@/components/Board'
import { Badge, Button, Card, PageHeader, Progress, cx } from '@/components/ui'
import { LESSONS, type Lesson, type Step } from '@/data/lessons'
import { listLessonProgress, putLessonProgress, bumpDaily } from '@/db/db'
import type { LessonProgress } from '@/db/types'
import { useApp } from '@/store/app'
import { XP } from '@/lib/progress'
import { sfx } from '@/lib/sound'

function StepView({ step, onAdvance }: { step: Step; onAdvance: () => void }) {
  const [state, setState] = useState<'idle' | 'right' | 'wrong'>('idle')
  const [picked, setPicked] = useState<number | null>(null)
  const [hint, setHint] = useState(false)
  const [fen, setFen] = useState(step.type === 'quiz' || step.type === 'board' ? step.fen : '')
  useEffect(() => { setState('idle'); setPicked(null); setHint(false); setFen(step.type === 'quiz' || step.type === 'board' ? step.fen : '') }, [step])

  if (step.type === 'text') return <div className="rounded-2xl bg-surface-2 p-6"><h3 className="text-xl font-semibold">{step.title}</h3><p className="mt-3 whitespace-pre-line leading-relaxed text-muted">{step.body}</p></div>

  if (step.type === 'board') return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,420px)_1fr]"><Board fen={step.fen} arrows={(step.arrows ?? []).map(([from, to]) => ({ from, to }))} marks={step.marks} label="Lesson board" /><p className="self-center rounded-2xl bg-surface-2 p-5 leading-relaxed">{step.caption}</p></div>
  )

  if (step.type === 'mc') return (
    <div className="space-y-3"><h3 className="text-xl font-semibold">{step.question}</h3>
      {step.options.map((o, i) => (
        <button key={i} disabled={state === 'right'} onClick={() => { setPicked(i); if (i === step.correct) { setState('right'); sfx.correct() } else { setState('wrong'); sfx.wrong() } }}
          className={cx('block w-full rounded-xl border px-4 py-3 text-left text-sm transition', picked === i ? (i === step.correct ? 'border-good bg-good/10' : 'border-bad bg-bad/10') : 'border-line bg-surface-2 hover:bg-surface-3', state === 'right' && i === step.correct && 'border-good bg-good/10')}>{o}</button>
      ))}
      {state !== 'idle' && <p className={cx('rounded-xl p-4 text-sm', state === 'right' ? 'bg-good/10' : 'bg-warn/10')}>{state === 'right' ? '✓ ' : 'Not quite. '}{step.explanation}</p>}
      {state === 'right' && <Button variant="primary" onClick={onAdvance} icon={<ArrowRight size={16} />}>Continue</Button>}
    </div>
  )

  // quiz
  const c = new Chess(step.fen)
  const check = (m: MoveInput) => {
    const uci = m.from + m.to + (m.promotion ?? '')
    let ok = step.answers.includes(uci)
    if (!ok && step.accept === 'check') { const t = new Chess(step.fen); t.move({ from: m.from, to: m.to, promotion: m.promotion }); ok = t.isCheck() }
    if (ok) { const t = new Chess(step.fen); t.move({ from: m.from, to: m.to, promotion: m.promotion }); setFen(t.fen()); setState('right'); sfx.correct() }
    else { setState('wrong'); sfx.wrong() }
  }
  const hl = hint && step.answers[0] ? { [step.answers[0].slice(0, 2) as Square]: 'rgba(74,222,128,.55)' } : undefined
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,420px)_1fr]">
      <Board fen={fen} orientation={c.turn() === 'w' ? 'white' : 'black'} movable={state === 'right' ? false : c.turn()} onMove={check} highlights={hl} label="Lesson exercise" />
      <div className="space-y-3 self-center">
        <div className="rounded-2xl bg-surface-2 p-5"><div className="text-xs text-accent">Your turn · {c.turn() === 'w' ? 'White' : 'Black'} to move</div><p className="mt-1 text-lg">{step.prompt}</p></div>
        {state === 'wrong' && <p className="rounded-xl bg-warn/10 p-4 text-sm">Not quite — try another move. {step.hint && hint ? '' : 'Use the hint if you are stuck.'}</p>}
        {hint && step.hint && <p className="rounded-xl bg-gold/10 p-4 text-sm text-accent">{step.hint}</p>}
        {state === 'right' && <p className="rounded-xl bg-good/10 p-4 text-sm">✓ {step.explanation}</p>}
        <div className="flex gap-2">
          {state !== 'right' && <Button size="sm" onClick={() => setHint(true)} icon={<Lightbulb size={14} />}>Hint</Button>}
          {state === 'right' && <Button variant="primary" onClick={onAdvance} icon={<ArrowRight size={16} />}>Continue</Button>}
        </div>
      </div>
    </div>
  )
}

function Player({ lesson, onClose, onComplete }: { lesson: Lesson; onClose: () => void; onComplete: () => void }) {
  const [i, setI] = useState(0)
  const step = lesson.steps[i]
  const last = i === lesson.steps.length - 1
  return (
    <div>
      <div className="mb-5 flex items-center justify-between gap-3"><Button variant="ghost" onClick={onClose} icon={<ArrowLeft size={16} />}>All lessons</Button><div className="flex-1 sm:max-w-xs"><Progress value={((i + 1) / lesson.steps.length) * 100} /></div><span className="text-xs text-muted">{i + 1}/{lesson.steps.length}</span></div>
      <Card className="space-y-5"><div><Badge tone="accent">{lesson.level}</Badge><h2 className="mt-2 font-semibold tracking-tight text-2xl">{lesson.title}</h2></div>
        <StepView step={step} onAdvance={() => (last ? onComplete() : setI(i + 1))} />
        {(step.type === 'text' || step.type === 'board') && <div className="flex justify-between"><Button disabled={i === 0} onClick={() => setI(i - 1)} icon={<ArrowLeft size={16} />}>Back</Button><Button variant="primary" onClick={() => (last ? onComplete() : setI(i + 1))} icon={last ? <CheckCircle2 size={16} /> : <ArrowRight size={16} />}>{last ? 'Finish lesson' : 'Next'}</Button></div>}
      </Card>
    </div>
  )
}

export default function Learn() {
  const { award } = useApp()
  const [prog, setProg] = useState<Map<string, LessonProgress>>(new Map())
  const [open, setOpen] = useState<Lesson | null>(null)
  useEffect(() => { void listLessonProgress().then((r) => setProg(new Map(r.map((x) => [x.id, x])))) }, [])
  const doneCount = prog.size

  const complete = async (l: Lesson) => {
    const first = !prog.has(l.id)
    const row: LessonProgress = { id: l.id, completedAt: Date.now(), stepsDone: l.steps.length }
    await putLessonProgress(row); setProg((m) => new Map(m).set(l.id, row))
    await bumpDaily({ lessons: 1, practiceMs: l.minutes * 60000 })
    await award(first ? XP.lesson : 5, first ? `Lesson complete: ${l.title}` : undefined, 0)
    setOpen(null)
  }

  const groups = useMemo(() => (['Beginner', 'Intermediate', 'Advanced'] as const).map((lv) => ({ lv, items: LESSONS.filter((l) => l.level === lv) })), [])
  if (open) return <Player lesson={open} onClose={() => setOpen(null)} onComplete={() => complete(open)} />

  return (
    <div>
      <PageHeader title="Learning Center" subtitle="Short interactive lessons that go from the rules to endgames. Every exercise is checked by the chess rules engine." />
      <Card className="mb-6 flex items-center gap-4"><GraduationCap className="text-accent" size={28} /><div className="flex-1"><div className="flex justify-between text-sm"><span>Course progress</span><span className="tabular-nums text-muted">{doneCount}/{LESSONS.length}</span></div><Progress tone="gold" className="mt-2" value={(doneCount / LESSONS.length) * 100} /></div></Card>
      {groups.map(({ lv, items }) => (
        <section key={lv} className="mb-8"><h2 className="mb-3 text-sm font-semibold text-muted">{lv}</h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {items.map((l) => { const done = prog.has(l.id); return (
              <button key={l.id} onClick={() => setOpen(l)} className="card group p-5 text-left transition hover:border-accent/50 hover:bg-surface-2">
                <div className="mb-2 flex items-center justify-between"><Badge tone={done ? 'good' : 'muted'}>{done ? <><CheckCircle2 size={12} />Done</> : <><Clock size={12} />{l.minutes} min</>}</Badge><span className="text-xs text-muted">{l.steps.length} steps</span></div>
                <div className="font-medium">{l.title}</div><p className="mt-1 text-sm text-muted">{l.summary}</p>
              </button>) })}
          </div></section>
      ))}
      <p className="flex items-center gap-2 text-xs text-muted"><Lock size={12} />Lessons are stored in the app; no connection is needed.</p>
    </div>
  )
}
