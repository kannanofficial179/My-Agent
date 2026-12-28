import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { animate, motion, useReducedMotion } from 'framer-motion'
import { cx } from '@/components/ui'
import { dateIn } from '../calc'
import { catalogue, displayName, type Catalogue } from '../foods'
import { useNutritionPrefs } from '../prefs'
import { loadNutrition, newProfile, photo, useNutrition } from '../store'
import { targets, type Target } from '../targets'
import { NUTRIENT_INFO, type Item } from '../types'

/** Checked for colour-blind readers on both backgrounds. */
export const COLOUR = { protein: '#c9622f', carbs: '#4a7fc4', fat: '#a08410', water: '#4a7fc4' } as const
export const n0 = (v: number) => Math.round(v).toLocaleString('en-IN')
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
export const useCalm = () => { const r = useReducedMotion(), p = useNutritionPrefs(); return !!r || !p.animate }

let held: Catalogue | null = null
export function useCatalogue() {
  const [cat, set] = useState(held), [failed, setFailed] = useState(false), [n, again] = useState(0)
  useEffect(() => { if (held) return; let on = true; setFailed(false); catalogue().then((c) => { held = c; if (on) set(c) }, () => on && setFailed(true)); return () => { on = false } }, [n])
  return { cat, failed, retry: () => again((x) => x + 1) }
}
export function useDiary() {
  const s = useNutrition(); useEffect(() => { void loadNutrition() }, [])
  const profile = useMemo(() => s.profile ?? newProfile(), [s.profile]), t = useMemo(() => targets(profile), [profile])
  return { ...s, set: !!s.profile, profile, t }
}
/** The real width of a chart, so its text keeps its size on a phone. */
export function useWidth(first = 640) { const ref = useRef<HTMLElement>(null), [w, set] = useState(first); useEffect(() => { const el = ref.current; if (!el || typeof ResizeObserver === 'undefined') return; const o = new ResizeObserver(([e]) => { if (e.contentRect.width) set(Math.round(e.contentRect.width)) }); o.observe(el); return () => o.disconnect() }, []); return [ref, w] as const }
/** Today, and again after midnight. */
export function useToday() { const [d, set] = useState(() => dateIn(Date.now())); useEffect(() => { const i = setInterval(() => set(dateIn(Date.now())), 30_000); return () => clearInterval(i) }, []); return d }
export const useName = () => { const lang = useNutrition((s) => s.profile?.foodLanguage ?? 'both'); return (f: { name: string; ta?: string }) => displayName(f, lang) }

/** Counts to a new value when a record really changes it. */
export function Count({ value, digits = 0 }: { value: number; digits?: number }) {
  const calm = useCalm(), [shown, set] = useState(value), from = useRef(value)
  useEffect(() => { const a = from.current; from.current = value; if (calm || a === value) { set(value); return } const c = animate(a, value, { duration: 0.6, ease: [0.22, 1, 0.36, 1], onUpdate: set }); return () => c.stop() }, [value, calm])
  return <span className="tabular-nums">{shown.toLocaleString('en-IN', { maximumFractionDigits: digits, minimumFractionDigits: 0 })}</span>
}
/** With `slices` the filled part is coloured by where it came from, in true proportion. */
export function Ring({ part, size = 132, colour = 'var(--accent)', label, slices, children }: { part: number; size?: number; colour?: string; label: string; slices?: { colour: string; n: number }[]; children?: ReactNode }) {
  const calm = useCalm(), w = size > 150 ? 13 : size > 90 ? 9 : 6, r = (size - w) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, part)), sum = slices?.reduce((n, s) => n + s.n, 0) ?? 0, gap = w + 3; let from = 0
  const arcs = sum && p > 0 ? slices!.filter((s) => s.n > 0).map((s) => { const len = s.n / sum * p * c, a = { colour: s.colour, at: from, len }; from += len; return a }) : p > 0 ? [{ colour, at: 0, len: p * c }] : [], split = arcs.length > 1
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} className="-rotate-90 overflow-visible" aria-hidden><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeOpacity=".75" strokeWidth={w} />
        {arcs.map((a, i) => { const len = split ? Math.max(0.1, a.len - gap) : a.len, off = split ? gap / 2 : 0; return <motion.circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={a.colour} strokeWidth={w} strokeLinecap="round" strokeDashoffset={-(a.at + off)} initial={calm ? false : { strokeDasharray: `0.1 ${c}` }} animate={{ strokeDasharray: `${len} ${c}` }} transition={{ duration: calm ? 0 : 0.9, ease: [0.22, 1, 0.36, 1] }} /> })}</svg>
      <div className="absolute inset-0 grid place-content-center text-center">{children}</div>
    </div>
  )
}
/** One nutrient against its guide. Going past a guide is not shown as an alarm; only limits are marked. */
export function Meter({ k, value, target, missing }: { k: 'protein' | 'carbs' | 'fat' | 'fibre' | 'sodium' | 'satfat' | 'sugar'; value: number | null; target: Target | null; missing?: number }) {
  const calm = useCalm(), i = NUTRIENT_INFO[k], goal = target ? target.low ?? target.goal : null, part = value === null || !goal ? 0 : Math.min(1, value / goal), over = !!target?.limit && value !== null && value > target.goal, colour = over ? 'var(--warn)' : k in COLOUR ? COLOUR[k as 'protein'] : 'var(--good)'
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[13px]"><span className="flex items-center gap-1.5"><span aria-hidden className="h-2 w-2 rounded-full" style={{ background: colour }} />{i.label}</span>
        <span className="text-muted"><b className="font-semibold text-ink">{value === null ? 'Not known' : <><Count value={value} digits={i.digits} /> {i.unit}</>}</b>{target && <> {target.limit ? 'of at most' : 'of'} {target.low && target.high ? `${n0(target.low)}–${n0(target.high)}` : n0(target.goal)}</>}</span></div>
      {target && <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3/75" role="img" aria-label={`${i.label}: ${value === null ? 'not known' : `${n0(value)} ${i.unit}`}${target ? `, ${target.limit ? 'limit' : 'guide'} ${n0(target.goal)}` : ''}`}><motion.div className="h-full rounded-full" style={{ background: colour }} initial={calm ? false : { width: 0 }} animate={{ width: `${part * 100}%` }} transition={{ duration: calm ? 0 : 0.6 }} /></div>}
      {!!missing && <p className="mt-1 text-[11.5px] text-muted">{missing} {missing === 1 ? 'food has' : 'foods have'} no value for this, so the real figure is higher.</p>}
    </div>
  )
}
export function Photo({ id, full, className, alt = 'Photo of the meal' }: { id: string; full?: boolean; className?: string; alt?: string }) {
  const [url, set] = useState<string | null>(null), [gone, setGone] = useState(false)
  useEffect(() => { let u = '', on = true; void photo(id).then((p) => { if (!on) return; if (!p) return setGone(true); u = URL.createObjectURL(full ? p.blob : p.thumb); set(u) }); return () => { on = false; if (u) URL.revokeObjectURL(u) } }, [id, full])
  return gone ? <div className={cx('grid place-items-center bg-surface-2 p-1 text-center text-[11px] text-muted', className)}>Not on this device</div> : url ? <img src={url} alt={alt} className={cx('object-cover', className)} /> : <div className={cx('bg-surface-2', className)} />
}
export const Chip = ({ on, children, onClick, className, ...rest }: { on?: boolean; children: ReactNode; onClick: () => void; className?: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>) => <button type="button" aria-pressed={on} onClick={onClick} className={cx('min-h-10 rounded-full border px-3.5 text-[13px] font-medium transition active:scale-[.97]', on ? 'border-transparent bg-ink text-bg' : 'border-line bg-surface text-ink hover:bg-surface-2', className)} {...rest}>{children}</button>
export const Panel = ({ title, aside, children, className, ...rest }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string } & Omit<React.HTMLAttributes<HTMLElement>, 'title'>) => <section className={cx('card p-4 sm:p-5', className)} {...rest}>{(title || aside) && <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-[16px] font-semibold">{title}</h2>{aside}</div>}{children}</section>
export const amount = (i: Pick<Item, 'qty' | 'unit' | 'grams'>) => `${i.qty % 1 ? +i.qty.toFixed(2) : i.qty} ${i.unit}${i.unit === 'g' || i.unit === 'ml' ? '' : ` (${n0(i.grams)} g)`}`
export const energy = (i: Item) => (i.n.kcal === null ? 'energy not known' : i.low && i.high && i.high > i.low * 1.1 ? `${n0(i.low)}–${n0(i.high)} kcal` : `${n0(i.n.kcal)} kcal`)
export const timeOf = (at: number, tz?: string) => { try { return new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: tz }) } catch { return new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) } }
export const dayName = (d: string, today: string, style: 'long' | 'short' = 'long') => (d === today ? 'Today' : new Date(`${d}T12:00:00`).toLocaleDateString([], style === 'long' ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric' }))
export const Notice = ({ children, tone = 'info', className, ...rest }: { children: ReactNode; tone?: 'info' | 'warn' | 'bad' } & React.HTMLAttributes<HTMLDivElement>) => <div role={tone === 'info' ? undefined : 'alert'} className={cx('rounded-2xl px-3.5 py-3 text-[13px] leading-relaxed', tone === 'info' ? 'bg-surface-2 text-muted' : tone === 'warn' ? 'bg-warn/10 text-ink' : 'bg-bad/10 text-bad', className)} {...rest}>{children}</div>
export const errorOf = (e: unknown) => (e instanceof Error && e.message ? e.message : 'That didn’t work. Nothing was changed.')
