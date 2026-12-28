import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Button, Segmented } from '@/components/ui'
import { askConfirm } from '@/components/Dialogs'
import { fieldClass } from '@/settings/kit'
import { daysBack } from '../calc'
import { addBody, removeRow } from '../store'
import { BASIS } from '../targets'
import { Bars } from './Reports'
import { COLOUR, Chip, Notice, Panel, dayName, errorOf, n0, useDiary, useToday, useWidth } from './parts'
import { fromKg, toKg, fromCm, toCm } from './units'

const FEEL = ['Very low', 'Low', 'Okay', 'Good', 'Great'] as const
type Field = 'weight' | 'waist' | 'exerciseMin' | 'walkMin' | 'sleepH'
export function BodyTab({ say }: { say: (x: string) => void }) {
  const s = useDiary(), today = useToday(), imp = s.profile.units === 'imperial', W = imp ? 'lb' : 'kg', L = imp ? 'in' : 'cm', [v, setV] = useState<Partial<Record<Field, string>>>({}), [feel, setFeel] = useState<number | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), t = s.t
  const num = (k: Field) => (v[k]?.trim() ? +v[k]! : undefined), days = useMemo(() => daysBack(14, today), [today])
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true); const w = num('weight'), c = num('waist')
    try { await addBody({ weightKg: w === undefined ? undefined : toKg(w, imp), waistCm: c === undefined ? undefined : toCm(c, imp), exerciseMin: num('exerciseMin'), walkMin: num('walkMin'), sleepH: num('sleepH'), energy: (feel ?? undefined) as 1 | undefined }); setV({}); setFeel(null); say('Saved.') } catch (x) { setErr(errorOf(x)) } finally { setBusy(false) }
  }
  const field = (k: Field, label: string, unit: string) => <label className="block text-[13px] text-muted">{label} ({unit})<input inputMode="decimal" className={`${fieldClass} mt-1 text-ink`} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value.replace(',', '.').replace(/[^\d.]/g, '').slice(0, 6) })} /></label>
  const sum = (k: 'exerciseMin' | 'walkMin' | 'sleepH') => days.map((date) => { const l = s.body.filter((b) => b.date === date && b[k] !== undefined); return { date, v: l.length ? (k === 'sleepH' ? l[l.length - 1][k]! : l.reduce((n, b) => n + b[k]!, 0)) : null } })
  const [move, setMove] = useState<'exerciseMin' | 'walkMin' | 'sleepH'>('walkMin'), rows = sum(move)
  return <div className="grid items-start gap-4 lg:grid-cols-2"><div className="space-y-4">
    <Panel title="Add today’s numbers" data-testid="body-form"><form onSubmit={save}><div className="grid grid-cols-2 gap-3">{field('weight', 'Weight', W)}{field('waist', 'Waist', L)}{field('exerciseMin', 'Exercise', 'minutes')}{field('walkMin', 'Walking', 'minutes')}{field('sleepH', 'Sleep', 'hours')}</div>
      <fieldset className="mt-3"><legend className="mb-1.5 text-[13px] text-muted">Energy today</legend><div className="flex flex-wrap gap-2">{FEEL.map((f, i) => <Chip key={f} on={feel === i + 1} onClick={() => setFeel(feel === i + 1 ? null : i + 1)}>{f}</Chip>)}</div></fieldset>
      {err && <Notice tone="bad" className="mt-3">{err}</Notice>}<Button type="submit" size="lg" variant="primary" className="mt-4 w-full" disabled={busy}>Save</Button></form><p className="mt-2 text-[12px] text-muted">Fill in only what you want to. Body fat is never guessed from photos.</p></Panel>
    <Panel title="History">{s.body.length ? <ul className="divide-y divide-line">{[...s.body].reverse().slice(0, 30).map((b) => <li key={b.id} className="flex items-center justify-between gap-3 py-2 text-[13.5px]"><span><b className="font-semibold">{dayName(b.date, today)}</b><span className="block text-muted">{[b.weightKg && `${fromKg(b.weightKg, imp)} ${W}`, b.waistCm && `waist ${fromCm(b.waistCm, imp)} ${L}`, b.exerciseMin !== undefined && `exercise ${b.exerciseMin} min`, b.walkMin !== undefined && `walking ${b.walkMin} min`, b.sleepH !== undefined && `sleep ${b.sleepH} h`, b.energy && `energy ${FEEL[b.energy - 1].toLowerCase()}`].filter(Boolean).join(', ')}</span></span><button type="button" aria-label={`Delete the entry of ${dayName(b.date, today)}`} onClick={async () => { if (await askConfirm('Delete this entry?', { yes: 'Delete', danger: true })) { await removeRow(b.id); say('Entry deleted.') } }} className="grid h-10 w-10 shrink-0 place-items-center text-muted hover:text-bad"><Trash2 size={15} /></button></li>)}</ul> : <p className="text-[14px] text-muted">Nothing recorded yet.</p>}</Panel>
  </div><div className="space-y-4">
    <Panel title="Weight" data-testid="weight"><Trend points={s.body.filter((b) => b.weightKg).map((b) => ({ at: b.at, date: b.date, v: fromKg(b.weightKg!, imp) }))} unit={W} today={today} /><p className="mt-2 text-[12.5px] text-muted">Weight moves a kilogram or two from day to day with water and salt. The direction over weeks says more.</p></Panel>
    <Panel title="Movement and sleep" aside={<Segmented label="What to show" value={move} options={[{ value: 'walkMin', label: 'Walking' }, { value: 'exerciseMin', label: 'Exercise' }, { value: 'sleepH', label: 'Sleep' }]} onChange={setMove} />}>{rows.some((r) => r.v !== null) ? <Bars rows={rows} goalName="" unit={move === 'sleepH' ? 'h' : 'min'} label={move === 'sleepH' ? 'Sleep' : move === 'walkMin' ? 'Walking' : 'Exercise'} colour={COLOUR.carbs} /> : <p className="py-6 text-center text-[14px] text-muted">Nothing recorded in the last 14 days.</p>}</Panel>
    <Panel title="What your numbers mean"><dl className="space-y-3 text-[13.5px]"><div><dt className="flex justify-between font-medium"><span>BMI</span><span>{t.bmi ?? 'not known'}</span></dt><dd className="text-muted">{t.bmiNote}</dd></div>{t.bmr && <div><dt className="flex justify-between font-medium"><span>Energy at rest</span><span>about {n0(t.bmr.goal)} kcal</span></dt><dd className="text-muted">{BASIS[t.bmr.basis]}. {t.bmr.note}</dd></div>}{t.tdee && <div><dt className="flex justify-between font-medium"><span>Energy on a usual day</span><span>{n0(t.tdee.low!)}–{n0(t.tdee.high!)} kcal</span></dt><dd className="text-muted">{BASIS[t.tdee.basis]}. {t.tdee.note}</dd></div>}</dl></Panel>
  </div></div>
}
function Trend({ points, unit, today }: { points: { at: number; date: string; v: number }[]; unit: string; today: string }) {
  const [on, setOn] = useState<number | null>(null), p = points.slice(-60); if (!p.length) return <p className="py-6 text-center text-[14px] text-muted">Add your weight to see it over time.</p>
  if (p.length === 1) return <p className="text-[15px]"><b className="text-[24px] font-semibold">{p[0].v}</b> {unit} on {dayName(p[0].date, today)}. A line appears after the second entry.</p>
  return <Line p={p} on={on} setOn={setOn} unit={unit} today={today} />
}
function Line({ p, on, setOn, unit, today }: { p: { at: number; date: string; v: number }[]; on: number | null; setOn: (i: number | null) => void; unit: string; today: string }) {
  const [box, w] = useWidth(), h = 180, l = 44, b = 24, lo = Math.floor(Math.min(...p.map((x) => x.v)) - 1), hi = Math.ceil(Math.max(...p.map((x) => x.v)) + 1), a = p[0].at, z = p[p.length - 1].at, X = (t: number) => l + (w - l - 14) * (z === a ? 0.5 : (t - a) / (z - a)), Y = (v: number) => 10 + (h - 10 - b) * (1 - (v - lo) / (hi - lo)), at = on === null ? p.length - 1 : on, near = (e: React.MouseEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * w; setOn(p.reduce((m, q, i) => (Math.abs(X(q.at) - x) < Math.abs(X(p[m].at) - x) ? i : m), 0)) }
  return <figure ref={box}><p className="mb-1 text-[13px] text-muted" role="status"><b className="text-[20px] font-semibold text-ink">{p[at].v}</b> {unit}, {dayName(p[at].date, today)}</p><svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full" role="img" aria-label={`Weight from ${p[0].v} to ${p[p.length - 1].v} ${unit} over ${p.length} entries`} onMouseMove={near} onClick={near} onMouseLeave={() => setOn(null)}>
    {[lo, (lo + hi) / 2, hi].map((v) => <g key={v}><line x1={l} x2={w - 6} y1={Y(v)} y2={Y(v)} stroke="var(--line)" /><text x={l - 6} y={Y(v) + 4} textAnchor="end" fontSize="11.5" fill="var(--muted)">{v}</text></g>)}
    {on !== null && <line x1={X(p[at].at)} x2={X(p[at].at)} y1={10} y2={h - b} stroke="var(--muted)" />}<polyline fill="none" stroke={COLOUR.carbs} strokeWidth="2" strokeLinejoin="round" points={p.map((q) => `${X(q.at)},${Y(q.v)}`).join(' ')} /><circle cx={X(p[at].at)} cy={Y(p[at].v)} r="5" fill={COLOUR.carbs} stroke="var(--bg)" strokeWidth="2" />
    <text x={l} y={h - 6} fontSize="11.5" fill="var(--muted)">{dayName(p[0].date, today, 'short')}</text><text x={w - 8} y={h - 6} textAnchor="end" fontSize="11.5" fill="var(--muted)">{dayName(p[p.length - 1].date, today, 'short')}</text></svg></figure>
}
