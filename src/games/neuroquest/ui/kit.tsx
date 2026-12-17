import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Shape } from '../types'
import { describe } from '../gen-pattern'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export function useReduced(): boolean {
  const [r, setR] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const m = window.matchMedia?.('(prefers-reduced-motion: reduce)'); if (!m) return
    const f = () => setR(m.matches); m.addEventListener?.('change', f); return () => m.removeEventListener?.('change', f)
  }, [])
  return r
}

/**
 * Time the player has actually spent on a round: stops while paused or while the tab is hidden.
 * `limitMs` (timed mode) fires `onExpire` once when the allowance is used up.
 */
export function useRoundTimer({ active, limitMs, onExpire }: { active: boolean; limitMs: number | null; onExpire?: () => void }) {
  const base = useRef(0), began = useRef<number | null>(null), fired = useRef(false)
  const [ms, setMs] = useState(0)
  const expire = useRef(onExpire); expire.current = onExpire
  const read = useCallback(() => base.current + (began.current !== null ? performance.now() - began.current : 0), [])
  useEffect(() => {
    const bank = () => { if (began.current !== null) { base.current += performance.now() - began.current; began.current = null } }
    const begin = () => { if (began.current === null && !document.hidden) began.current = performance.now() }
    if (!active) { bank(); setMs(base.current); return }
    begin()
    const id = setInterval(() => {
      const t = read(); setMs(t)
      if (limitMs !== null && t >= limitMs && !fired.current) { fired.current = true; bank(); setMs(limitMs); expire.current?.() }
    }, 80)
    const vis = () => (document.hidden ? bank() : begin())
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis); bank() }
  }, [active, limitMs, read])
  return { ms, read, frac: limitMs ? Math.max(0, 1 - ms / limitMs) : 1 }
}

/** The thin bar that shows time left. It is only drawn when a round really has a time allowance. */
export function TimeBar({ frac, label }: { frac: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(frac * 100)} className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
      <div className="h-full rounded-full transition-[width] duration-100 ease-linear" style={{ width: `${frac * 100}%`, background: frac < 0.25 ? '#c4553f' : 'linear-gradient(90deg,#e9b98a,#c9a24b)' }} />
    </div>
  )
}

/** A small burst of dots for a right answer. Skipped entirely when the player prefers reduced motion. */
export function Burst({ at }: { at: number }) {
  const reduced = useReduced()
  const dots = useMemo(() => Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; return { dx: Math.cos(a) * 44, dy: Math.sin(a) * 44, c: ['#e9b98a', '#c9a24b', '#f2cfa8', '#e48a4a'][i % 4] } }), [])
  if (reduced || !at) return null
  return <span key={at} aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">{dots.map((d, i) => <i key={i} className="nq-dot absolute h-2 w-2 rounded-full" style={{ background: d.c, ['--dx' as string]: `${d.dx}px`, ['--dy' as string]: `${d.dy}px` }} />)}</span>
}

export const SHAPE_COLORS = ['#d9695a', '#d8a93b', '#3f8f86', '#7a4f8c']
const SHAPE_PATHS = [
  'M50 14 L86 82 L14 82 Z',
  'M50 10 L88 52 L64 52 L64 90 L36 90 L36 52 L12 52 Z',
  'M18 84 L18 22 A62 62 0 0 1 80 84 Z',
  'M16 14 L46 14 L46 54 L86 54 L86 86 L16 86 Z',
]
const SIZES = [0.55, 0.78, 1]
export function ShapeGlyph({ s, className }: { s: Shape; className?: string }) {
  const k = SIZES[s.size]
  return (
    <svg viewBox="0 0 100 100" role="img" aria-label={describe(s)} className={className}>
      <g transform={`translate(50 50) rotate(${s.rot * 90}) scale(${k}) translate(-50 -50)`}><path d={SHAPE_PATHS[s.shape]} fill={SHAPE_COLORS[s.color]} stroke="rgba(0,0,0,.12)" strokeWidth={2} strokeLinejoin="round" /></g>
    </svg>
  )
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('rounded-3xl border border-[#f1c9a5]/45 bg-gradient-to-br from-[#fffaf2]/95 to-[#fdeedd]/70 p-4 shadow-[0_10px_34px_-20px_rgba(200,120,60,.5)] dark:border-[#e9b98a]/20 dark:from-[#3a3027]/70 dark:to-[#2d241b]/60', className)}>{children}</div>
}
