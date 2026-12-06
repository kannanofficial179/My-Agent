import { QuizShell } from '../shared/Quiz'
import { generateSession, type Display, type MatrixCell, type Question } from './logic'

function CellsSvg({ d, size = 84 }: { d: Extract<Display, { k: 'cells' }>; size?: number }) {
  if (d.size) {
    const n = d.size, u = 100 / n
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden className="rounded-lg bg-bg">
        {Array.from({ length: n * n }, (_, i) => <rect key={i} x={(i % n) * u} y={Math.floor(i / n) * u} width={u} height={u} fill="none" stroke="var(--line)" strokeWidth="0.8" />)}
        {d.cells.map(([r, c], i) => <circle key={i} cx={c * u + u / 2} cy={r * u + u / 2} r={u * 0.32} fill={d.colors?.[i] ?? 'var(--accent)'} />)}
      </svg>
    )
  }
  const h = Math.max(...d.cells.map((c) => c[0])) + 1, w = Math.max(...d.cells.map((c) => c[1])) + 1, m = Math.max(h, w, 4), u = 100 / m
  const ox = (100 - w * u) / 2, oy = (100 - h * u) / 2
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      {d.cells.map(([r, c], i) => <rect key={i} x={ox + c * u + 1} y={oy + r * u + 1} width={u - 2} height={u - 2} rx="3" fill="var(--accent)" />)}
    </svg>
  )
}

function MatrixShape({ c, size = 62 }: { c: MatrixCell; size?: number }) {
  const s = c.count === 1 ? 26 : c.count === 2 ? 17 : 11
  const fill = c.tone === 0 ? 'currentColor' : c.tone === 1 ? 'none' : 'url(#hatch)'
  const total = c.count * s + (c.count - 1) * 3
  const x0 = (40 - total) / 2
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-label={`${c.count} ${c.shape}`} className="text-accent">
      <defs><pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="4" stroke="currentColor" strokeWidth="2" /></pattern></defs>
      {Array.from({ length: c.count }, (_, k) => (
        <g key={k} transform={`translate(${x0 + k * (s + 3)} ${20 - s / 2})`}>
          {c.shape === 'circle' && <circle cx={s / 2} cy={s / 2} r={s / 2 - 1} fill={fill} stroke="currentColor" strokeWidth="2" />}
          {c.shape === 'square' && <rect x="1" y="1" width={s - 2} height={s - 2} rx="2" fill={fill} stroke="currentColor" strokeWidth="2" />}
          {c.shape === 'triangle' && <polygon points={`${s / 2},1 ${s - 1},${s - 1} 1,${s - 1}`} fill={fill} stroke="currentColor" strokeWidth="2" />}
        </g>
      ))}
    </svg>
  )
}

const D = ({ d, size }: { d: Display; size?: number }) => (d.k === 'cells' ? <CellsSvg d={d} size={size} /> : <MatrixShape c={d.cell} size={size} />)

const render = (q: Question) => q.type === 'matrix' ? (
  <div className="grid grid-cols-3 gap-2" role="img" aria-label="Pattern matrix">
    {q.matrix!.flatMap((row, r) => row.map((c, k) => (r === 2 && k === 2
      ? <span key="q" className="grid h-[62px] w-[62px] place-items-center rounded-xl border-2 border-dashed border-accent/60 text-xl text-accent">?</span>
      : <span key={`${r}${k}`} className="grid place-items-center rounded-xl bg-bg"><MatrixShape c={c} /></span>)))}
  </div>
) : q.target ? <D d={q.target} size={110} /> : null
const option = (_q: Question, o: Display) => <D d={o} size={78} />

export default function Spatial({ daily }: { daily?: boolean }) {
  return <QuizShell<Question> gameId="spatial" dailyType="spatial" daily={daily} length={(d) => (d ? 5 : 8)} makeSession={generateSession} renderQuestion={render} renderOption={option} />
}
