import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronDown, CircleHelp, Plus, Search, Trash2 } from 'lucide-react'
import { Button, Segmented, cx } from '@/components/ui'
import { fieldClass } from '@/settings/kit'
import { makeItem, total } from '../calc'
import { gramsFor, hasStyle, kindsOf, STYLE, unitOf, unitsOf, type Catalogue } from '../foods'
import { mySizes, rememberSize, useNutrition } from '../store'
import { MEALS, SOURCE_NAME, type Food, type Item, type Meal, type Style } from '../types'
import type { Guess } from '../vision'
import { Chip, Count, Meter, Notice, cap, energy, errorOf, n0, useCalm, useName } from './parts'
import { contains } from '../plan'
import type { Targets } from '../targets'
import type { Profile } from '../types'

/** One food on the way to being saved. */
export interface Draft { key: string; food: Food | null; qty: number | ''; unit: string; style?: Style; options: Food[]; unsure?: boolean; seen?: string; confidence?: number; corrected?: boolean; guessed?: boolean; low?: number; high?: number }
let k = 0
export const draftOf = (food: Food, o: Partial<Draft> = {}): Draft => ({ key: `d${++k}`, food, qty: 1, unit: food.portions[0]?.unit ?? (food.liquid ? 'ml' : 'g'), options: [], ...(food.portions[0] ? {} : { qty: food.usual }), ...o })
export const draftOfGuess = (g: Guess): Draft => ({ key: `d${++k}`, food: g.food, qty: g.qty ?? (g.grams ?? ''), unit: g.unit ? unitOf(g.unit) : 'g', options: g.options, unsure: g.unsure, seen: g.seen, confidence: g.confidence, guessed: true, low: g.low, high: g.high })
export const draftOfItem = (i: Item, food: Food | null): Draft => ({ key: `d${++k}`, food, qty: i.qty, unit: i.unit, style: i.style, options: [], confidence: i.confidence, corrected: i.corrected })
export function itemOf(cat: Catalogue, d: Draft): Item | null {
  if (!d.food || d.qty === '') return null
  return makeItem(cat, d.food, { qty: d.qty, unit: d.unit, style: d.style, mine: mySizes(), guessed: d.guessed && !d.corrected, ...(d.confidence !== undefined ? { confidence: d.confidence } : {}), corrected: d.corrected })
}

/** Keeps what is being typed ("1.") while the number follows it. */
export function Qty({ value, onChange, label }: { value: number | ''; onChange: (v: number | '') => void; label: string }) {
  const [text, set] = useState(String(value)); useEffect(() => { set((t) => (t !== '' && +t === value ? t : String(value))) }, [value])
  return <input inputMode="decimal" aria-label={label} className={fieldClass} value={text} onChange={(e) => { const v = e.target.value.replace(',', '.').replace(/[^\d.]/g, ''); set(v); onChange(+v > 0 ? Math.min(5000, +v) : '') }} />
}
function Line({ cat, d, profile, set, remove, swap }: { cat: Catalogue; d: Draft; profile: Profile; set: (p: Partial<Draft>) => void; remove: () => void; swap: () => void }) {
  const name = useName(), calm = useCalm(), [open, setOpen] = useState(false), sizes = useNutrition((s) => s.servings), item = useMemo(() => itemOf(cat, d), [cat, d, sizes]), [err, setErr] = useState('') // eslint-disable-line react-hooks/exhaustive-deps
  const f = d.food, units = f ? unitsOf(f) : [{ unit: 'g', grams: 1 }], kinds = f ? kindsOf(cat, f.id) : [], one = f ? gramsFor(f, 1, d.unit, mySizes(sizes)) : null, weighed = d.unit === 'g' || d.unit === 'ml', no = f ? contains(cat, f, [...profile.allergies, ...profile.avoid]) : null, allergy = no && profile.allergies.includes(no)
  const choose = (x: Food) => set({ food: x, unsure: false, corrected: true, options: [], ...(gramsFor(x, 1, d.unit) ? {} : { unit: x.portions[0]?.unit ?? 'g', qty: x.portions[0] ? 1 : x.usual }) })
  return (
    <motion.li layout={!calm} initial={calm ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={calm ? undefined : { opacity: 0, scale: 0.97 }} className={cx('rounded-2xl border p-3.5', d.unsure ? 'border-warn/50 bg-warn/5' : 'border-line bg-surface')} data-testid="review-food">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><p className="break-words text-[15px] font-semibold">{f ? name(f) : `“${d.seen}”`}</p>
          <p className="mt-0.5 text-[12.5px] text-muted">{item ? <>{energyText(item, profile)}{d.confidence !== undefined && !d.corrected ? ` · recognised with ${d.confidence >= 0.8 ? 'good' : d.confidence >= 0.6 ? 'fair' : 'low'} confidence` : ''}</> : f ? 'Enter how much there was' : 'Not in the food list yet. Choose what it is.'}</p></div>
        <button type="button" aria-label={`Remove ${f?.name ?? d.seen}`} onClick={remove} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-bad"><Trash2 size={17} /></button>
      </div>
      {no && <Notice tone="warn" className="mt-2">{allergy ? <>This may contain <b>{no}</b>, which is on your allergy list.</> : <>You asked to avoid <b>{no}</b>.</>}</Notice>}
      {d.unsure && <div className="mt-3"><p className="flex items-center gap-1.5 text-[13px] font-medium"><CircleHelp size={15} className="text-warn" />{f ? 'Is this right? It could also be:' : 'Which one is it?'}</p>
        <div className="mt-2 flex flex-wrap gap-2">{f && <Chip on onClick={() => set({ unsure: false })}><span className="inline-flex items-center gap-1"><Check size={14} />Yes, {f.name}</span></Chip>}{d.options.map((o) => <Chip key={o.id} onClick={() => choose(o)}>{name(o)}</Chip>)}<Chip onClick={swap}><span className="inline-flex items-center gap-1"><Search size={14} />Something else</span></Chip></div></div>}
      {f && <div className="mt-3 flex items-stretch gap-2">
        <label className="w-24 shrink-0"><span className="sr-only">Amount of {f.name}</span><Qty label={`Amount of ${f.name}`} value={d.qty} onChange={(qty) => set({ qty, corrected: true })} /></label>
        <label className="min-w-0 flex-1"><span className="sr-only">Unit for {f.name}</span><select aria-label={`Unit for ${f.name}`} className={fieldClass} value={d.unit} onChange={(e) => set({ unit: e.target.value, corrected: true, ...(['g', 'ml'].includes(e.target.value) !== weighed ? { qty: ['g', 'ml'].includes(e.target.value) ? Math.round(item?.grams ?? f.usual) : 1 } : {}) })}>{!units.some((u) => u.unit === d.unit) && <option value={d.unit}>{d.unit}</option>}{units.map((u) => <option key={u.unit} value={u.unit}>{u.unit === 'g' ? 'grams' : u.unit === 'ml' ? 'ml' : `${u.unit} (${n0(gramsFor(f, 1, u.unit, mySizes(sizes)) ?? u.grams)} g)`}</option>)}</select></label>
        <button type="button" aria-expanded={open} aria-label={`More about ${f.name}`} onClick={() => setOpen(!open)} className="grid w-11 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted"><ChevronDown size={18} className={cx('transition', open && 'rotate-180')} /></button></div>}
      {f && hasStyle(cat, f.id) && <div className="mt-3"><p className="mb-1.5 text-[12.5px] text-muted">How was it made? Oil, ghee, coconut and sugar can’t be seen in a photo.</p><Segmented label={`How ${f.name} was made`} value={d.style ?? 'unsure'} options={[{ value: 'unsure', label: 'Not sure' }, ...(Object.keys(STYLE) as Style[]).map((s) => ({ value: s, label: s === 'light' ? 'Light' : s === 'usual' ? 'Home style' : 'Rich, hotel' }))]} onChange={(v) => set({ style: v === 'unsure' ? undefined : (v as Style) })} /></div>}
      {f && open && <div className="mt-3 space-y-3 border-t border-line pt-3">
        {!weighed && one && <label className="flex flex-wrap items-center gap-2 text-[13px]">At my home, 1 {d.unit} is <input aria-label={`Grams in one ${d.unit} of ${f.name}`} inputMode="numeric" defaultValue={Math.round(one)} className="h-10 w-20 rounded-xl border border-line bg-bg px-2.5" onBlur={(e) => { const g = +e.target.value; if (g && Math.round(g) !== Math.round(one)) rememberSize(f.id, unitOf(d.unit), g).then(() => { setErr(''); set({}) }, (x) => setErr(errorOf(x))) }} /> g</label>}
        {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
        {!d.unsure && kinds.length > 0 && <div><p className="mb-1.5 text-[12.5px] text-muted">Was it another kind?</p><div className="flex flex-wrap gap-2">{kinds.slice(0, 7).map((x) => <Chip key={x.id} onClick={() => choose(x)}>{name(x)}</Chip>)}</div></div>}
        {item && <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-3">{(['protein', 'carbs', 'fat', 'fibre', 'sugar', 'sodium'] as const).map((n) => <div key={n} className="flex justify-between gap-2"><dt className="text-muted">{n === 'carbs' ? 'Carbs' : cap(n)}</dt><dd className="font-medium">{item.n[n] === null ? 'not known' : `${item.n[n]! < 10 ? Math.round(item.n[n]! * 10) / 10 : n0(item.n[n]!)} ${n === 'sodium' ? 'mg' : 'g'}`}</dd></div>)}</dl>}
        <p className="text-[12px] text-muted">Source: {SOURCE_NAME[f.source]}.{f.ingredients && ` Made with ${f.ingredients.slice(0, 7).map((i) => i.name.toLowerCase()).join(', ')}.`}</p>
        <Button size="sm" onClick={swap} icon={<Search size={14} />}>Choose a different food</Button></div>}
    </motion.li>
  )
}
const energyText = (i: Item, p: Profile) => (p.hideCalories ? `${n0(i.grams)} g` : `${energy(i)} · ${n0(i.grams)} g`)

/** The last step for everything: photo, search, barcode or label. What is shown here is exactly what is saved. */
export function Review({ cat, profile, t, drafts, setDrafts, meal, setMeal, at, setAt, note, setNote, onMore, onSwap, onSave, saveLabel = 'Save to diary', busy, error, extra }: { cat: Catalogue; profile: Profile; t: Targets; drafts: Draft[]; setDrafts: (f: (d: Draft[]) => Draft[]) => void; meal?: Meal; setMeal: (m?: Meal) => void; at: string; setAt: (v: string) => void; note: string; setNote: (v: string) => void; onMore: () => void; onSwap: (key: string) => void; onSave: () => void; saveLabel?: string; busy?: boolean; error?: string; extra?: React.ReactNode }) {
  const sizes = useNutrition((s) => s.servings), items = useMemo(() => drafts.map((d) => itemOf(cat, d)).filter((i): i is Item => !!i), [cat, drafts, sizes]), sum = total(items), open = drafts.filter((d) => d.unsure || !d.food).length, blank = drafts.filter((d) => d.food && !itemOf(cat, d)).length // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div data-testid="review">
      <ul className="space-y-2.5"><AnimatePresence initial={false}>{drafts.map((d) => <Line key={d.key} cat={cat} d={d} profile={profile} set={(p) => setDrafts((l) => l.map((x) => (x.key === d.key ? { ...x, ...p } : x)))} remove={() => setDrafts((l) => l.filter((x) => x.key !== d.key))} swap={() => onSwap(d.key)} />)}</AnimatePresence></ul>
      <Button className="mt-3 w-full" size="lg" onClick={onMore} icon={<Plus size={17} />}>Add another food</Button>
      {items.length > 0 && <div className="mt-4 rounded-2xl bg-surface-2 p-4" aria-live="polite"><div className="mb-3 flex items-baseline justify-between"><p className="text-[14px] font-semibold">This meal</p>{!profile.hideCalories && sum.kcal !== null && <p className="text-[14px]"><b><Count value={sum.kcal} /></b> kcal{sum.high > sum.low * 1.1 && <span className="text-muted"> (likely {n0(sum.low)}–{n0(sum.high)})</span>}</p>}</div>
        <div className="grid gap-3 sm:grid-cols-2">{(['protein', 'carbs', 'fat', 'fibre'] as const).map((k) => <Meter key={k} k={k} value={sum[k]} target={t[k]} missing={sum.missing[k]} />)}</div><p className="mt-3 text-[12px] text-muted">Bars show the share of a whole day’s guide. Home recipes differ, so treat these as estimates.</p></div>}
      <fieldset className="mt-4"><legend className="mb-2 text-[13px] text-muted">Meal (optional)</legend><div className="flex flex-wrap gap-2">{MEALS.map((m) => <Chip key={m} on={meal === m} onClick={() => setMeal(meal === m ? undefined : m)}>{cap(m)}</Chip>)}</div></fieldset>
      <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-[13px] text-muted">When<input type="datetime-local" className={`${fieldClass} mt-1 text-ink`} value={at} onChange={(e) => setAt(e.target.value)} /></label><label className="text-[13px] text-muted">Note (optional)<input className={`${fieldClass} mt-1 text-ink`} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></label></div>
      {extra}
      {error && <Notice tone="bad" className="mt-3">{error}</Notice>}
      {(open > 0 || blank > 0) && <p className="mt-3 text-[13px] text-muted">{open > 0 ? `Confirm ${open === 1 ? 'the food' : `the ${open} foods`} marked with a question first.` : 'Enter an amount for every food, or remove it.'}</p>}
      <Button className="mt-4 w-full" size="lg" variant="primary" disabled={busy || !items.length || open > 0 || blank > 0} onClick={onSave}>{busy ? 'Saving…' : saveLabel}</Button>
    </div>
  )
}
