import { QuizShell } from '../shared/Quiz'
import { generateSession, sessionLength, type Item, type Question, type Shape } from './logic'

function ShapeSvg({ shape, rot, fill, size = 28 }: { shape: Shape; rot: number; fill: boolean; size?: number }) {
  const common = { fill: fill ? 'currentColor' : 'none', stroke: 'currentColor', strokeWidth: 2.5 }
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden style={{ transform: `rotate(${rot}deg)` }} className="text-accent">
      {shape === 'circle' && <circle cx="20" cy="20" r="14" {...common} />}
      {shape === 'square' && <rect x="7" y="7" width="26" height="26" rx="3" {...common} />}
      {shape === 'triangle' && <polygon points="20,6 35,33 5,33" {...common} />}
      {shape === 'diamond' && <polygon points="20,4 36,20 20,36 4,20" {...common} />}
    </svg>
  )
}

export function ItemView({ it, big }: { it: Item; big?: boolean }) {
  if (it.k === 'blank') return <span className="grid h-12 min-w-12 place-items-center rounded-xl border-2 border-dashed border-accent/60 px-3 text-lg text-accent">?</span>
  if (it.k === 'vis') {
    const sz = it.n > 2 ? 18 : it.n === 2 ? 22 : 34
    return (
      <span className={`flex flex-wrap items-center justify-center gap-0.5 ${big ? 'h-14 w-14' : 'h-12 w-12'}`} aria-label={`${it.n} ${it.fill ? 'filled' : 'outlined'} ${it.shape}`}>
        {Array.from({ length: it.n }, (_, i) => <ShapeSvg key={i} shape={it.shape} rot={it.rot} fill={it.fill} size={sz} />)}
      </span>
    )
  }
  return <span className="grid h-12 min-w-12 place-items-center rounded-xl bg-bg px-3 text-xl font-semibold tabular-nums shadow-sm">{it.k === 'num' ? (it.v < 0 ? `−${-it.v}` : it.v) : it.v}</span>
}

const render = (q: Question) => <>{q.items.map((it, i) => <ItemView key={i} it={it} big />)}</>
const option = (_q: Question, o: Item) => <ItemView it={o} />

export default function Sequence({ daily }: { daily?: boolean }) {
  return <QuizShell<Question> gameId="sequence" dailyType="logic" daily={daily} length={sessionLength} makeSession={generateSession} renderQuestion={render} renderOption={option} />
}
