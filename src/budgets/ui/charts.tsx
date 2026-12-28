import { useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { cx } from '@/components/ui'
import { fmt } from '../logic'
import type { Slice } from '../insight'
import { REST, short, useWidth } from './bits'

const EASE = [0.22, 1, 0.36, 1] as const
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  const [open, set] = useState(false)
  return <><button type="button" onClick={() => set(!open)} aria-expanded={open} className="mt-1 min-h-10 text-[13px] font-medium text-accent">{open ? 'Hide the numbers' : 'Show as a table'}</button>
    {open && <div className="max-h-72 overflow-auto"><table className="w-full text-[13px]"><thead><tr className="text-left text-muted">{head.map((h, i) => <th key={h} className={cx('py-1 font-medium', i > 0 && 'text-right')}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className={cx('py-1.5', j > 0 && 'text-right tabular-nums')}>{c}</td>)}</tr>)}</tbody></table></div>}</>
}

/** Where the money went. A slice, or its name, opens the records behind it. */
export function Donut({ slices, colour, currency, onPick, centre = 'spent' }: { slices: Slice[]; colour: (n: string) => string; currency: string; onPick?: (s: Slice[]) => void; centre?: string }) {
  const calm = useReducedMotion(), [at, setAt] = useState<string | null>(null), total = slices.reduce((n, s) => n + s.amount, 0); if (!total) return null
  // small ones and any without a colour of their own are one grey slice
  const lead = slices.filter((s) => colour(s.name) !== REST).slice(0, 6), rest = slices.filter((s) => !lead.includes(s)), parts = [...lead.map((s) => ({ id: s.id, name: s.name, amount: s.amount, count: s.count, colour: colour(s.name), of: [s] })), ...(rest.length ? [{ id: '·rest', name: rest.length === 1 ? rest[0].name : `${rest.length} others`, amount: rest.reduce((n, s) => n + s.amount, 0), count: rest.reduce((n, s) => n + s.count, 0), colour: REST as string, of: rest }] : [])]
  const R = 56, W = 17, C = 2 * Math.PI * R, gap = parts.length > 1 ? 3 : 0, hot = parts.find((p) => p.id === at); let from = 0
  return <div className="flex flex-wrap items-center justify-center gap-x-7 gap-y-4">
    <div className="relative shrink-0"><svg width="172" height="172" viewBox="0 0 150 150" className="-rotate-90" role="img" aria-label={parts.map((p) => `${p.name} ${fmt(p.amount, currency)}`).join(', ')}>
      {parts.map((p, i) => { const len = (p.amount / total) * C, off = from; from += len; const d = Math.max(1, len - gap); return <motion.circle key={p.id} cx="75" cy="75" r={R} fill="none" stroke={p.colour} strokeWidth={at === p.id ? W + 5 : W} strokeDashoffset={-off} initial={calm ? false : { strokeDasharray: `0 ${C}` }} animate={{ strokeDasharray: `${d} ${C - d}` }} transition={{ duration: calm ? 0 : 0.8, delay: calm ? 0 : i * 0.06, ease: EASE }} opacity={at && at !== p.id ? 0.35 : 1} style={{ cursor: onPick ? 'pointer' : undefined, transition: 'opacity .2s, stroke-width .2s' }} onMouseEnter={() => setAt(p.id)} onMouseLeave={() => setAt(null)} onClick={() => onPick?.(p.of)} /> })}</svg>
      <div className="pointer-events-none absolute inset-0 grid place-content-center text-center"><span className="text-[17px] font-semibold tabular-nums">{fmt(hot?.amount ?? total, currency)}</span><span className="max-w-24 truncate text-[12px] text-muted">{hot ? `${Math.round((hot.amount / total) * 100)}% ${hot.name}` : centre}</span></div></div>
    <ul className="min-w-0 flex-1 basis-60 space-y-0.5">{parts.map((p) => <li key={p.id}><button type="button" disabled={!onPick} onClick={() => onPick?.(p.of)} onMouseEnter={() => setAt(p.id)} onMouseLeave={() => setAt(null)} onFocus={() => setAt(p.id)} onBlur={() => setAt(null)} className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2 text-left text-[13.5px] transition hover:bg-surface-2/70"><span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.colour }} /><span className="min-w-0 flex-1 truncate">{p.name}</span><span className="text-[12.5px] text-muted tabular-nums">{Math.round((p.amount / total) * 100)}%</span><span className="min-w-16 text-right font-medium tabular-nums">{fmt(p.amount, currency)}</span></button></li>)}</ul>
  </div>
}

export interface Column { key: string; label: string; title: string; values: number[] }
/** Bars over time, one or two measures in the same money on the same axis. Tapping a column opens its records. */
export function Columns({ rows, series, currency, onPick, height = 200, label }: { rows: Column[]; series: { name: string; colour: string }[]; currency: string; onPick?: (key: string) => void; height?: number; label: string }) {
  const calm = useReducedMotion(), [box, W] = useWidth(), [at, setAt] = useState<number | null>(null), L = 44, B = 24, T = 10, max = Math.max(1, ...rows.flatMap((r) => r.values)), step = nice(max / 3), top = Math.ceil(max / step) * step, y = (v: number) => T + (height - T - B) * (1 - v / top), slot = (W - L - 4) / rows.length, k = series.length, bw = Math.min(k > 1 ? 16 : 24, Math.max(2, slot * (k > 1 ? 0.34 : 0.62))), every = Math.max(1, Math.ceil(46 / slot)), hot = at === null ? null : rows[at]
  return <figure ref={box}>
    {k > 1 && <ul className="mb-1 flex flex-wrap gap-4 text-[12.5px] text-muted">{series.map((s) => <li key={s.name} className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: s.colour }} />{s.name}</li>)}</ul>}
    <div className="relative" onMouseLeave={() => setAt(null)}><svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} className="block max-w-full" role="img" aria-label={`${label}. Highest ${fmt(max > 1 ? max : 0, currency)}.`}>
      {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => <g key={v}><line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke="var(--line)" /><text x={L - 7} y={y(v) + 4} textAnchor="end" fontSize="11.5" fill="var(--muted)">{short(v, currency)}</text></g>)}
      {rows.map((r, i) => <g key={r.key} opacity={at === null || at === i ? 1 : 0.4} style={{ transition: 'opacity .15s' }}>{r.values.map((v, j) => { if (v <= 0) return null; const x = L + slot * i + slot / 2 + (j - k / 2) * bw + (k > 1 ? (j ? 1 : -1) : 0), h = Math.max(2, y(0) - y(v)), c = Math.min(4, bw / 2, h); return <motion.path key={j} fill={series[j].colour} d={`M${x} ${y(0)}v${-(h - c)}q0 ${-c} ${c} ${-c}h${bw - 2 * c}q${c} 0 ${c} ${c}v${h - c}z`} style={{ originY: 1, transformBox: 'fill-box' }} initial={calm ? false : { scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.55, delay: calm ? 0 : Math.min(i * 0.015, 0.4), ease: EASE }} /> })}
        {(rows.length - 1 - i) % every === 0 && <text x={L + slot * (i + 0.5)} y={height - 6} textAnchor={i === rows.length - 1 && slot < 40 ? 'end' : 'middle'} dx={i === rows.length - 1 && slot < 40 ? slot / 2 : 0} fontSize="11.5" fill="var(--muted)">{r.label}</text>}
        <rect x={L + slot * i} y={0} width={slot} height={height} fill="transparent" style={{ cursor: onPick && r.values.some(Boolean) ? 'pointer' : undefined }} onMouseEnter={() => setAt(i)} onClick={() => { setAt(i); if (r.values.some(Boolean)) onPick?.(r.key) }} /></g>)}
    </svg>{hot && <div className="b-tip" style={{ left: `${Math.min(84, Math.max(18, ((L + slot * (at! + 0.5)) / W) * 100))}%` }}><span className="text-muted">{hot.title}</span>{series.map((s, j) => <span key={s.name} className="block whitespace-nowrap font-semibold tabular-nums">{fmt(hot.values[j], currency)}{k > 1 && <span className="font-normal text-muted"> {s.name.toLowerCase()}</span>}</span>)}</div>}</div>
    <Table head={['When', ...series.map((s) => s.name)]} rows={rows.filter((r) => rows.length <= 12 || r.values.some(Boolean)).map((r) => [r.title, ...r.values.map((v) => fmt(v, currency))])} />
  </figure>
}
function nice(v: number) { const p = 10 ** Math.floor(Math.log10(Math.max(1, v))); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= v) ?? 10 * p }

/** What was left at the end of each month. Can go below zero. */
export function Trend({ rows, currency, label }: { rows: { key: string; label: string; title: string; value: number }[]; currency: string; label: string }) {
  const calm = useReducedMotion(), [box, W] = useWidth(), [at, setAt] = useState<number | null>(null), H = 180, L = 48, R = 14, T = 14, B = 24, hi = Math.max(0, ...rows.map((r) => r.value)), lo = Math.min(0, ...rows.map((r) => r.value)), step = nice(Math.max(1, hi - lo) / 3), top = Math.ceil(hi / step) * step || (lo < 0 ? 0 : step), low = Math.floor(lo / step) * step, x = (i: number) => L + ((W - L - R) * i) / Math.max(1, rows.length - 1), y = (v: number) => T + (H - T - B) * (1 - (v - low) / (top - low)), d = rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(r.value).toFixed(1)}`).join('')
  return <figure ref={box}><div className="relative" onMouseLeave={() => setAt(null)}><svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full" role="img" aria-label={label}>
    {Array.from({ length: Math.round((top - low) / step) + 1 }, (_, i) => low + i * step).map((v) => <g key={v}><line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--muted)' : 'var(--line)'} strokeOpacity={v === 0 ? 0.6 : 1} /><text x={L - 7} y={y(v) + 4} textAnchor="end" fontSize="11.5" fill="var(--muted)">{short(v, currency)}</text></g>)}
    <path d={`${d}L${x(rows.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} fill="var(--b3)" opacity=".12" /><motion.path d={d} fill="none" stroke="var(--b3)" strokeWidth="2" strokeLinejoin="round" initial={calm ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: EASE }} />
    {rows.map((r, i) => <g key={r.key}><circle cx={x(i)} cy={y(r.value)} r={at === i ? 6 : 4.5} fill="var(--b3)" stroke="var(--bg)" strokeWidth="2" /><text x={x(i)} y={H - 6} textAnchor={i === rows.length - 1 ? 'end' : i ? 'middle' : 'start'} fontSize="11.5" fill="var(--muted)">{r.label}</text><rect x={x(i) - 24} y={0} width={48} height={H} fill="transparent" onMouseEnter={() => setAt(i)} onClick={() => setAt(i)} /></g>)}</svg>
    {at !== null && <div className="b-tip" style={{ left: `${Math.min(84, Math.max(18, (x(at) / W) * 100))}%` }}><span className="text-muted">{rows[at].title}</span><span className="block whitespace-nowrap font-semibold tabular-nums">{fmt(rows[at].value, currency)}</span></div>}</div>
    <Table head={['Month', 'Left over']} rows={rows.map((r) => [r.title, fmt(r.value, currency)])} /></figure>
}

/** For each person: what they paid, next to what was really theirs. The gap between the two is what gets settled. */
export function PaidShare({ rows, currency, onPick }: { rows: { id: string; name: string; paid: number; share: number }[]; currency: string; onPick?: (id: string) => void }) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.paid, r.share])), line = (v: number, colour: string, word: string) => <span className="flex items-center gap-2.5"><span className="h-2 min-w-0 flex-1"><motion.span className="block h-full rounded-r-[4px]" style={{ background: colour }} initial={{ width: 0 }} animate={{ width: `${Math.max(v ? 1 : 0, (v / max) * 100)}%` }} transition={{ duration: 0.7, ease: EASE }} /></span><span className="w-32 shrink-0 text-right text-[12.5px] tabular-nums"><b className="font-semibold">{fmt(v, currency)}</b> <span className="text-muted">{word}</span></span></span>
  return <ul className="space-y-1">{rows.map((r) => <li key={r.id}><button type="button" disabled={!onPick} onClick={() => onPick?.(r.id)} className="w-full space-y-1 rounded-xl px-2 py-2 text-left transition hover:bg-surface-2/70"><span className="block text-[13.5px] font-medium">{r.name}</span>{line(r.paid, 'var(--b1)', 'paid')}{line(r.share, 'var(--b2)', 'own share')}</button></li>)}</ul>
}
