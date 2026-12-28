import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { cx } from '@/components/ui'
import { CURRENCIES } from '../types'
import { toMajor } from '../logic'
import { CountUp } from './CountUp'

/** Checked for colour-blind readers on both backgrounds; always used with a name beside it. */
export const HUES = ['var(--b1)', 'var(--b2)', 'var(--b3)', 'var(--b4)', 'var(--b5)', 'var(--b6)'] as const
export const REST = 'var(--b0)'
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0 }
export const hueOf = (id: string) => HUES[hash(id) % HUES.length]
/** A colour belongs to a category, not to its place in the list: filtering never repaints what is left. */
export const paint = (names: string[]) => { const m = new Map(names.slice(0, 6).map((n, i) => [n.toLowerCase(), HUES[i] as string])); return (n: string) => m.get(n.toLowerCase()) ?? REST }

/** The fine engraved line-work of a banknote. Each budget has its own, worked out from its id, so it can be known at a glance. */
export const Rosette = memo(function Rosette({ seed, size = 120, draw, className, lines = 9 }: { seed: string; size?: number; draw?: boolean; className?: string; lines?: number }) {
  const calm = useReducedMotion(), paths = useMemo(() => {
    const h = hash(seed), petals = 5 + (h % 8), inner = 3 + ((h >> 4) % 5), depth = 0.17 + ((h >> 8) % 10) / 90, twist = 1 + ((h >> 12) % 3)
    const ring = (r0: number, n: number, amp: number, k: number, of: number) => { let d = ''; for (let i = 0; i <= 200; i++) { const a = (i / 200) * Math.PI * 2, r = r0 + amp * Math.sin(n * a + (k / of) * Math.PI * 2) * Math.cos((twist * k) / of); d += `${i ? 'L' : 'M'}${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}` } return `${d}Z` }
    return [...Array.from({ length: lines }, (_, k) => ring(36, petals, Math.min(12.5, 36 * depth * 1.25), k, lines)), ...Array.from({ length: Math.ceil(lines / 2) }, (_, k) => ring(17, inner * 2, 6.5, k, Math.ceil(lines / 2)))]
  }, [seed, lines])
  return <svg viewBox="0 0 100 100" width={size} height={size} className={cx('pointer-events-none shrink-0', className)} aria-hidden fill="none" stroke="currentColor" strokeWidth={size > 160 ? 0.32 : 0.55}>
    {paths.map((d, i) => (draw && !calm ? <motion.path key={i} d={d} initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: 1.6, delay: i * 0.05, ease: [0.22, 1, 0.36, 1] }} /> : <path key={i} d={d} />))}</svg>
})

const initials = (n: string) => { const w = n.trim().split(/\s+/); return ((w[0]?.[0] ?? '?') + (w.length > 1 ? w[w.length - 1][0] : w[0]?.[1] ?? '')).toUpperCase() }
export const Avatar = ({ name, id, size = 36, className }: { name: string; id: string; size?: number; className?: string }) => <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-full font-semibold', className)} style={{ width: size, height: size, fontSize: size * 0.36, color: `color-mix(in srgb, ${hueOf(id)} 78%, var(--ink))`, background: `color-mix(in srgb, ${hueOf(id)} 20%, var(--glass-strong))` }}>{initials(name)}</span>
export const Stack = ({ people, max = 4, size = 28 }: { people: { id: string; name: string }[]; max?: number; size?: number }) => people.length ? <span className="flex items-center" role="img" aria-label={`${people.length} ${people.length === 1 ? 'person' : 'people'}: ${people.map((p) => p.name).join(', ')}`}>{people.slice(0, max).map((p, i) => <Avatar key={p.id} name={p.name} id={p.id} size={size} className={cx('ring-2 ring-[var(--bg)]', i > 0 && '-ml-2')} />)}{people.length > max && <span className="ml-1.5 text-[12.5px] text-muted">+{people.length - max}</span>}</span> : null

export const Glass = ({ title, aside, children, className, ...rest }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string } & Omit<React.HTMLAttributes<HTMLElement>, 'title'>) => <section className={cx('b-glass p-4 sm:p-5', className)} {...rest}>{(title || aside) && <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="text-[16px] font-semibold">{title}</h3>{aside}</div>}{children}</section>
export const Pill = ({ on, children, className, ...rest }: { on?: boolean; children: ReactNode; className?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" className={cx('min-h-10 shrink-0 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium transition active:scale-[.97]', on ? 'bg-ink text-bg' : 'b-pill text-ink', className)} {...rest}>{children}</button>
export function Pills<T extends string>({ value, options, onChange, label, className }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label: string; className?: string }) {
  return <div className={cx('b-scroll -mx-1 flex gap-1.5 overflow-x-auto px-1 py-0.5', className)} role="radiogroup" aria-label={label}>{options.map((o) => <Pill key={o.value} role="radio" aria-checked={o.value === value} on={o.value === value} onClick={() => onChange(o.value)}>{o.label}</Pill>)}</div>
}
export const Tag = ({ tone, children }: { tone: 'good' | 'warn' | 'muted' | 'bad'; children: ReactNode }) => <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium', tone === 'good' ? 'bg-good/12 text-good' : tone === 'warn' ? 'bg-warn/14 text-warn' : tone === 'bad' ? 'bg-bad/12 text-bad' : 'bg-surface-3/60 text-muted')}><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />{children}</span>
/** A thin bar that fills to its part. Past the end it turns and says so in words beside it. */
export const Bar = ({ part, colour = 'var(--b1)', label, className }: { part: number; colour?: string; label: string; className?: string }) => <div className={cx('h-2 overflow-hidden rounded-full bg-surface-3/70', className)} role="img" aria-label={label}><motion.div className="h-full rounded-full" style={{ background: part > 1 ? 'var(--bad)' : colour }} initial={{ width: 0 }} animate={{ width: `${Math.max(part > 0 ? 2 : 0, Math.min(100, part * 100))}%` }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} /></div>
export const Money = ({ value, currency, className }: { value: number; currency: string; className?: string }) => <CountUp value={value} currency={currency} className={cx('tabular-nums', className)} />

/** ₹950, ₹1.5k, ₹2.4L: for chart axes, where the full figure is in the tooltip and the table. */
export function short(minor: number, currency: string) { const v = toMajor(minor, currency), s = (CURRENCIES[currency] ?? CURRENCIES.INR).symbol, a = Math.abs(v), f = (n: number) => String(+n.toFixed(1)), sign = v < 0 ? '−' : ''
  return sign + s + (currency === 'INR' ? (a >= 1e7 ? `${f(a / 1e7)}Cr` : a >= 1e5 ? `${f(a / 1e5)}L` : a >= 1000 ? `${f(a / 1000)}k` : f(a)) : a >= 1e6 ? `${f(a / 1e6)}M` : a >= 1000 ? `${f(a / 1000)}k` : f(a)) }
export function useWidth(first = 560) { const ref = useRef<HTMLDivElement>(null), [w, set] = useState(first); useEffect(() => { const el = ref.current; if (!el || typeof ResizeObserver === 'undefined') return; const o = new ResizeObserver(([e]) => { if (e.contentRect.width) set(Math.round(e.contentRect.width)) }); o.observe(el); return () => o.disconnect() }, []); return [ref, w] as const }
export const dayLabel = (d: string, today: string) => (d === today ? 'Today' : new Date(`${d}T12:00:00`).toLocaleDateString(undefined, d.slice(0, 4) === today.slice(0, 4) ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }))
export const errorOf = (e: unknown) => (e instanceof Error && e.message ? e.message : 'That did not work. Nothing was changed.')
/** Cards of a screen arrive one after another, once. */
export const rise = (i: number) => ({ initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.42, delay: Math.min(i, 8) * 0.045, ease: [0.22, 1, 0.36, 1] as const } })
export function Skeleton() { return <div role="status" aria-label="Opening your budgets" className="space-y-4"><div className="b-wait h-52 rounded-[28px]" /><div className="grid gap-4 sm:grid-cols-2"><div className="b-wait h-40 rounded-3xl" /><div className="b-wait h-40 rounded-3xl" /></div></div> }
