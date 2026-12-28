import { useMemo, useState } from 'react'
import { Award, Check } from 'lucide-react'
import { Segmented, cx } from '@/components/ui'
import { daysBack, mondayOf, period, shiftDay } from '../calc'
import { badges, consistency, insights, streaks } from '../coach'
import { NUTRIENT_INFO } from '../types'
import { COLOUR, Notice, Panel, Photo, Ring, dayName, n0, useDiary, useToday, useWidth } from './parts'

type Metric = 'kcal' | 'protein' | 'fibre' | 'water'
/** One measure, one axis. Days without records are left open and named, never drawn as zero. */
export function Bars({ rows, goal, goalName, unit, colour, label }: { rows: { date: string; v: number | null }[]; goal?: number; goalName: string; unit: string; colour: string; label: string }) {
  const [at, setAt] = useState<number | null>(null), [table, setTable] = useState(false), today = useToday(), [box, W] = useWidth(), H = W < 480 ? 190 : 210, L = 40, B = 24, T = 14, max = Math.max(goal ?? 0, ...rows.map((r) => r.v ?? 0), 1), step = [1, 2, 5].flatMap((m) => [0.1, 1, 10, 100, 1000].map((p) => m * p)).sort((a, b) => a - b).find((s) => max * 1.12 / s <= 4) ?? 5000, top = Math.ceil(max * 1.12 / step) * step, y = (v: number) => T + (H - T - B) * (1 - v / top), slot = (W - L - 6) / rows.length, w = Math.min(24, slot * 0.62), hover = at === null ? null : rows[at]
  return <figure ref={box}>
    <div className="relative"><svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${label} for ${rows.length} days. ${rows.filter((r) => r.v !== null).length} have records.`} onMouseLeave={() => setAt(null)}>
      {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => <g key={v}><line x1={L} x2={W - 6} y1={y(v)} y2={y(v)} stroke="var(--line)" /><text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11.5" fill="var(--muted)">{v >= 1 || !v ? n0(v) : v}</text></g>)}
      {rows.map((r, i) => { const x = L + slot * i + (slot - w) / 2, h = r.v === null ? 0 : Math.max(2, y(0) - y(r.v)), c = Math.min(4, w / 2, h); return <g key={r.date}>
        {r.v !== null && r.v > 0 && <path d={`M${x} ${y(0)}v${-(h - c)}q0 ${-c} ${c} ${-c}h${w - 2 * c}q${c} 0 ${c} ${c}v${h - c}z`} fill={colour} opacity={at === null || at === i ? 1 : 0.45} />}
        {r.v === null && <line x1={x + w / 2 - 3} x2={x + w / 2 + 3} y1={y(0) - 5} y2={y(0) - 5} stroke="var(--muted)" strokeWidth="1.5" />}
        {(i === rows.length - 1 || (rows.length - 1 - i) % Math.max(1, Math.ceil(48 / slot)) === 0) && <text x={x + w / 2} y={H - 7} textAnchor="middle" fontSize="11.5" fill="var(--muted)">{r.date === today ? 'Today' : dayName(r.date, '', 'short')}</text>}
        <rect x={L + slot * i} y={T} width={slot} height={H - T} fill="transparent" onMouseEnter={() => setAt(i)} onClick={() => setAt(at === i ? null : i)} /></g> })}
      {!!goal && <g><line x1={L} x2={W - 6} y1={y(goal)} y2={y(goal)} stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="5 4" opacity=".6" /><text x={W - 8} y={y(goal) - 5} textAnchor="end" fontSize="11.5" fill="var(--ink)">{goalName} {n0(goal)} {unit}</text></g>}
    </svg>{hover && <div role="status" className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-xl border border-line bg-bg px-2.5 py-1.5 text-[12px] shadow-sm" style={{ left: `${Math.min(86, Math.max(16, (L + slot * (at! + 0.5)) / W * 100))}%` }}><b>{hover.v === null ? 'No record' : `${n0(hover.v)} ${unit}`}</b><span className="block text-muted">{dayName(hover.date, today)}</span></div>}</div>
    <button type="button" onClick={() => setTable(!table)} aria-expanded={table} className="min-h-10 text-[13px] font-medium text-accent">{table ? 'Hide the numbers' : 'Show as a table'}</button>
    {table && <table className="w-full text-[13px]"><thead><tr className="text-left text-muted"><th className="py-1 font-medium">Day</th><th className="py-1 text-right font-medium">{label}</th></tr></thead><tbody>{rows.map((r) => <tr key={r.date} className="border-t border-line"><td className="py-1.5">{dayName(r.date, today)}</td><td className="py-1.5 text-right tabular-nums">{r.v === null ? 'no record' : `${n0(r.v)} ${unit}`}</td></tr>)}</tbody></table>}
  </figure>
}

export function Reports() {
  const s = useDiary(), today = useToday(), [span, setSpan] = useState<'week' | '7' | '30'>('7'), dates = useMemo(() => (span === 'week' ? Array.from({ length: 7 }, (_, i) => shiftDay(mondayOf(today), i)).filter((d) => d <= today) : daysBack(+span, today)), [span, today]), r = useMemo(() => period(s.logs, dates), [s.logs, dates]), p = s.profile, t = s.t
  const list = (p.hideCalories ? ['protein', 'fibre', 'water'] : ['kcal', 'protein', 'fibre', 'water']) as Metric[], [pick, setPick] = useState<Metric>('protein'), metric = list.includes(pick) ? pick : 'protein', score = consistency(s.logs, t, today), k = streaks(s.logs, t, today), got = badges(s.logs, t, s.plans.flatMap((x) => x.days.flatMap((d) => d.meals)).filter((m) => m.state === 'done').length)
  const rows = r.days.map((d) => ({ date: d.date, v: !d.t ? null : metric === 'water' ? d.t.water || null : d.t.items ? d.t[metric] : null })), goal = metric === 'water' ? t.water.goal : metric === 'kcal' ? t.kcal?.goal : t[metric].low ?? t[metric].goal, pics = [...s.logs].reverse().flatMap((e) => e.photos.map((id) => ({ id, e }))).slice(0, 24)
  return <div className="space-y-4">
    <Segmented label="Period" value={span} options={[{ value: '7', label: 'Last 7 days' }, { value: 'week', label: 'This week' }, { value: '30', label: 'Last 30 days' }]} onChange={setSpan} />
    <div className="grid items-start gap-4 lg:grid-cols-[1.5fr_1fr]"><div className="space-y-4">
      <Panel title="Day by day" data-testid="chart" aside={<Segmented label="What to show" value={metric} options={list.map((m) => ({ value: m, label: m === 'kcal' ? 'Energy' : m === 'water' ? 'Water' : NUTRIENT_INFO[m].label }))} onChange={setPick} />}>
        {rows.some((x) => x.v !== null) ? <Bars rows={rows} goal={goal} goalName={metric === 'protein' && t.protein.low ? 'From' : 'Guide'} unit={metric === 'water' ? 'ml' : metric === 'kcal' ? 'kcal' : 'g'} label={metric === 'water' ? 'Plain water' : NUTRIENT_INFO[metric].label} colour={metric === 'water' ? COLOUR.water : metric === 'protein' ? COLOUR.protein : metric === 'fibre' ? 'var(--good)' : 'var(--accent)'} /> : <p className="py-8 text-center text-[14px] text-muted">Nothing is logged in this period, so there is nothing to draw.</p>}
        {r.missing.length > 0 && r.logged > 0 && <p className="mt-2 text-[12.5px] text-muted">No food logged on {r.missing.length === 1 ? dayName(r.missing[0], today) : `${r.missing.length} days`}. {r.missing.length === 1 ? 'It is' : 'They are'} left out of the averages.</p>}</Panel>
      <Panel title="What it shows"><ul className="space-y-2 text-[14px]">{insights(s.logs, t, dates, p).map((x) => <li key={x}>{x}</li>)}</ul></Panel>
      {pics.length > 0 && <Panel title="Meal photos"><ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">{pics.map(({ id, e }) => <li key={id} title={`${dayName(e.date, today)}: ${e.items.map((i) => i.name).join(', ')}`}><Photo id={id} alt={e.items.map((i) => i.name).join(', ')} className="aspect-square w-full rounded-xl" /></li>)}</ul></Panel>}
    </div><div className="space-y-4">
      <Panel title="Consistency">{score ? <><div className="flex items-center gap-4"><Ring part={score.score / 100} size={86} label={`${score.score} of 100`}><span className="text-[20px] font-semibold">{score.score}</span></Ring><p className="text-[13px] text-muted">Out of 100, for the last 7 days. It counts noticing, variety, water and protein. It never counts weight or eating less.</p></div><ul className="mt-3 space-y-1.5 text-[13px]">{score.parts.map((x) => <li key={x.label} className="flex justify-between gap-3"><span className="text-muted">{x.label} ({x.how})</span><b className="font-semibold tabular-nums">{x.got} of {x.of}</b></li>)}</ul></> : <p className="text-[13.5px] text-muted">Log something this week to see it.</p>}
        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3 text-[13px]"><div><dt className="text-muted">Food streak</dt><dd className="text-[17px] font-semibold">{k.food.now} {k.food.now === 1 ? 'day' : 'days'}</dd><dd className="text-muted">best {k.food.best}</dd></div><div><dt className="text-muted">Water streak</dt><dd className="text-[17px] font-semibold">{k.water.now} {k.water.now === 1 ? 'day' : 'days'}</dd><dd className="text-muted">best {k.water.best}</dd></div></dl></Panel>
      <Panel title="Badges"><ul className="space-y-2.5">{got.map((b) => { const done = b.got >= b.of; return <li key={b.id} className="flex items-center gap-3"><span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-full', done ? 'bg-accent text-white' : 'bg-surface-2 text-muted')}>{done ? <Check size={18} /> : <Award size={18} />}</span><span className="min-w-0 flex-1 text-[13.5px]"><b className="font-semibold">{b.title}</b><span className="block text-[12.5px] text-muted">{b.how}</span></span><span className="text-[12.5px] tabular-nums text-muted">{done ? 'Earned' : `${b.got} of ${b.of}`}</span></li> })}</ul></Panel>
    </div></div>
    {!s.logs.length && <Notice>Reports are made only from what you log. They fill up as you go.</Notice>}
  </div>
}
