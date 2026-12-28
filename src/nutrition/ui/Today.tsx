import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { CalendarDays, Camera, ChevronLeft, ChevronRight, Coffee, Cookie, Copy, Droplets, Lightbulb, MessageCircle, Moon, Pencil, Plus, Sun, Sunrise, Sunset, Trash2 } from 'lucide-react'
import { Button, Modal, cx } from '@/components/ui'
import { askConfirm } from '@/components/Dialogs'
import { fieldClass } from '@/settings/kit'
import { dayTotals, mealAt, shiftDay, total, type DayTotals } from '../calc'
import { dayStory, motivation, streaks, suggest } from '../coach'
import { addEntry, removeEntry, removePhoto, repeatEntry } from '../store'
import { tooMuchWater, type Targets } from '../targets'
import { MEALS, NUTRIENTS, NUTRIENT_INFO, type LogEntry, type Nutrient, type Profile } from '../types'
import { FavouriteButton, type Opening } from './AddFood'
import { COLOUR, Count, Meter, Notice, Panel, Photo, Ring, amount, cap, dayName, energy, errorOf, n0, timeOf, useCalm, useCatalogue, useDiary, useName, useToday } from './parts'
import { Tumbler, Vessel } from './Tumbler'

export function Today({ add, say, plan }: { add: (o: Opening) => void; say: (text: string, undo?: () => void) => void; plan: () => void }) {
  const s = useDiary(), today = useToday(), [date, setDate] = useState(today), day = date > today ? today : date, isToday = day === today, { profile, t } = s
  const entries = useMemo(() => s.logs.filter((e) => e.date === day).sort((a, b) => a.at - b.at), [s.logs, day]), d = useMemo(() => dayTotals(entries), [entries])
  const openAt = (o: Opening) => add(isToday ? o : { ...o, date: day })
  return <div className="space-y-4">
    <div className="flex items-center justify-between gap-2"><button type="button" aria-label="Day before" onClick={() => setDate(shiftDay(day, -1))} className="grid h-11 w-11 place-items-center rounded-full bg-surface-2"><ChevronLeft size={18} /></button><h2 className="text-center text-[15px] font-semibold" aria-live="polite">{dayName(day, today)}</h2><button type="button" aria-label="Day after" disabled={isToday} onClick={() => setDate(shiftDay(day, 1))} className="grid h-11 w-11 place-items-center rounded-full bg-surface-2 disabled:opacity-30"><ChevronRight size={18} /></button></div>
    {isToday && <button type="button" data-testid="capture" onClick={() => add({ way: 'camera' })} className="relative flex min-h-[112px] w-full items-center justify-between gap-4 overflow-hidden rounded-[28px] bg-gradient-to-br from-[#f6d9c0] via-[#f3ccaa] to-[#e2b98a] p-5 text-left text-[#3a2a17] transition active:scale-[.99]"><span><span className="block text-[20px] font-semibold tracking-tight">Capture your meal</span><span className="mt-1 block max-w-[32ch] text-[13px] opacity-80">Take a photo, check what’s on the plate, then save.</span></span><span className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-[#3a2a17] text-[#fbeedd]"><Camera size={26} /></span></button>}
    <div className="grid items-start gap-4 lg:grid-cols-[1.35fr_1fr]">
      <div className="space-y-4"><Numbers d={d} t={t} p={profile} set={s.set} />{isToday && <Meals entries={entries} add={openAt} p={profile} />}<Timeline entries={entries} p={profile} add={openAt} say={say} isToday={isToday} /></div>
      <div className="space-y-4"><Water entries={entries} d={d} t={t} say={say} isToday={isToday} day={day} />{isToday && <Next d={d} t={t} p={profile} plan={plan} logs={s.logs} />}<Story d={d} t={t} p={profile} isToday={isToday} /></div>
    </div>
  </div>
}

function Numbers({ d, t, p, set }: { d: DayTotals; t: Targets; p: Profile; set: boolean }) {
  const [more, setMore] = useState(false), hide = p.hideCalories, part = hide ? (d.protein ?? 0) / Math.max(1, t.protein.low ?? t.protein.goal) : t.kcal ? (d.kcal ?? 0) / t.kcal.goal : 0
  return <Panel data-testid="today-numbers">
    <div className="flex items-center gap-5 max-sm:flex-col"><Ring part={part} size={168} slices={hide || !d.kcal ? undefined : [['protein', 4], ['carbs', 4], ['fat', 9]].map(([k, e]) => ({ colour: COLOUR[k as 'protein'], n: (d[k as 'protein'] ?? 0) * (e as number) }))} label={hide ? `Protein ${n0(d.protein ?? 0)} grams` : `${n0(d.kcal ?? 0)} kilocalories logged${t.kcal ? ` of about ${n0(t.kcal.goal)}` : ''}`}>
      <span className="text-[38px] font-semibold leading-none tracking-[-.035em]"><Count value={hide ? d.protein ?? 0 : d.kcal ?? 0} /></span><span className="mt-1.5 text-[12.5px] text-muted">{hide ? 'g protein' : t.kcal ? `of ${n0(t.kcal.goal)} kcal` : 'kcal logged'}</span></Ring>
      <div className="w-full min-w-0 flex-1 space-y-3">{(['protein', 'carbs', 'fat', 'fibre'] as const).map((k) => <Meter key={k} k={k} value={d[k]} target={t[k]} missing={d.missing[k]} />)}</div></div>
    {t.kcal && !hide && <p className="mt-4 text-[14px]">{(d.kcal ?? 0) < t.kcal.goal ? <><b className="font-semibold">{n0(t.kcal.goal - (d.kcal ?? 0))} kcal</b> <span className="text-muted">left in today’s guide</span></> : <span className="text-muted">You’ve had about a full day’s energy. If you’re hungry, eat.</span>}</p>}
    {!t.kcal && !hide && <p className="mt-3 text-[12.5px] text-muted">{t.careful.length ? t.notes[0] : set ? 'Add your age, height and weight in your profile to see a daily guide.' : 'Set up your profile to see guides made for you.'}</p>}
    <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="mt-3 min-h-10 text-[13px] font-medium text-accent">{more ? 'Show less' : 'Sodium, vitamins and minerals'}</button>
    {more && <div className="mt-2 space-y-3"><Meter k="sodium" value={d.sodium} target={t.sodium} missing={d.missing.sodium} /><Meter k="satfat" value={d.satfat} target={t.satfat} missing={d.missing.satfat} />
      <dl className="grid grid-cols-2 gap-x-5 gap-y-1.5 text-[13px]">{NUTRIENTS.filter((k) => ['sugar', 'calcium', 'iron', 'potassium', 'vitA', 'vitC', 'b12', 'folate'].includes(k)).map((k) => { const g = k === 'sugar' ? null : t[k as 'iron']; return <div key={k} className="flex justify-between gap-2"><dt className="text-muted">{NUTRIENT_INFO[k].label}</dt><dd className="text-right font-medium">{d[k] === null ? 'not known' : `${d[k]!.toFixed(NUTRIENT_INFO[k].digits)}${d.missing[k as Nutrient] ? '+' : ''} ${NUTRIENT_INFO[k].unit}`}{g && <span className="font-normal text-muted"> / {n0(g.goal)}</span>}</dd></div> })}</dl>
      <p className="text-[12px] text-muted">A plus sign means some foods have no value in the source, so the real figure is higher. Sugar includes the natural sugar in fruit and milk.</p></div>}
  </Panel>
}
const GLYPH = { breakfast: Sunrise, 'morning snack': Coffee, lunch: Sun, 'evening snack': Cookie, dinner: Sunset, 'late-night snack': Moon } as const
function Meals({ entries, add, p }: { entries: LogEntry[]; add: (o: Opening) => void; p: Profile }) {
  const now = mealAt(Date.now())
  return <Panel title="Meals"><ul className="-my-1 divide-y divide-line">{MEALS.map((m) => { const l = entries.filter((e) => e.meal === m && e.type !== 'WATER'), pic = l.flatMap((e) => e.photos)[0], k = total(l.flatMap((e) => e.items)).kcal, Icon = GLYPH[m], on = m === now
    return <li key={m} className="flex min-h-[68px] items-center gap-3 py-2">{pic ? <Photo id={pic} className="h-11 w-11 shrink-0 rounded-2xl" /> : <span aria-hidden className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-2xl', l.length ? 'bg-accent text-white' : on ? 'bg-[#f3ccaa] text-[#3a2a17]' : 'bg-surface-2 text-muted')}><Icon size={19} strokeWidth={1.75} /></span>}
      <div className="min-w-0 flex-1"><p className="text-[14.5px] font-semibold leading-tight">{cap(m)}</p><p className="mt-0.5 truncate text-[12.5px] text-muted">{l.length ? l.flatMap((e) => e.items.map((i) => i.name)).join(', ') : on ? 'About now' : 'Nothing yet'}</p></div>
      {k !== null && l.length > 0 && !p.hideCalories && <span className="shrink-0 text-[13px] tabular-nums text-muted"><b className="text-[15px] font-semibold text-ink">{n0(k)}</b> kcal</span>}
      <span className="flex shrink-0"><button type="button" aria-label={`Capture photo for ${m}`} onClick={() => add({ way: 'camera', meal: m })} className="grid h-11 w-10 place-items-center rounded-full text-accent transition hover:bg-surface-2 active:scale-90"><Camera size={19} strokeWidth={1.75} /></button><button type="button" aria-label={`Add food for ${m}`} onClick={() => add({ way: 'search', meal: m })} className="grid h-11 w-10 place-items-center rounded-full transition hover:bg-surface-2 active:scale-90"><Plus size={20} strokeWidth={1.75} /></button></span></li> })}</ul></Panel>
}

export function Water({ entries, d, t, say, isToday, day }: { entries: LogEntry[]; d: DayTotals; t: Targets; say: (x: string, undo?: () => void) => void; isToday: boolean; day: string }) {
  const [ml, setMl] = useState(''), [drops, setDrops] = useState(0), [busy, setBusy] = useState(false), [err, setErr] = useState(''), drunk = entries.filter((e) => e.type === 'WATER')
  const hour = isToday ? drunk.filter((e) => Date.now() - e.at < 3_600_000).reduce((n, e) => n + (e.ml ?? 0), 0) : 0, warn = tooMuchWater(d.water, hour, t.water.goal)
  const add = async (n: number) => { if (busy) return; setBusy(true); setErr(''); try { const { entry } = await addEntry({ ml: n, method: 'manual', ...(isToday ? {} : { at: +new Date(`${day}T12:00:00`) }) }); setMl(''); setDrops((x) => x + 1); say(`${n0(n)} ml of water added.`, () => void removeEntry(entry.id)) } catch (x) { setErr(errorOf(x)) } finally { setBusy(false) } }
  const left = t.water.goal - d.water
  return <Panel title="Water" data-testid="water">
    <div className="flex items-center gap-4 sm:gap-7"><Tumbler ml={d.water} goal={t.water.goal} drops={drops} label={`${n0(d.water)} of ${n0(t.water.goal)} millilitres of water`} />
      <div className="min-w-0"><p className="text-[40px] font-semibold leading-none tracking-[-.035em] sm:text-[46px]"><Count value={d.water} /><span className="ml-1 text-[17px] font-medium tracking-normal text-muted">ml</span></p><p className="mt-2 text-[14px] text-muted">of {n0(t.water.goal)} ml</p>
        <p className="mt-4 text-[14px] font-medium leading-snug">{left <= 0 ? 'You’ve reached your guide for the day.' : d.water ? `${n0(left)} ml to go` : isToday ? 'Start with a glass.' : 'No water logged.'}</p></div></div>
    <div className="mt-5 grid grid-cols-5 overflow-hidden rounded-2xl border border-line bg-surface-2">{[100, 200, 250, 500, 750].map((n) => <button key={n} type="button" disabled={busy} aria-label={`Add ${n} ml of water`} onClick={() => void add(n)} className="quick-water flex min-h-[74px] flex-col items-center justify-end gap-1.5 border-r border-line pb-2.5 text-[13px] font-semibold tabular-nums last:border-r-0"><Vessel ml={n} />{n}</button>)}</div>
    <form className="mt-2.5 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (+ml) void add(+ml) }}><input inputMode="numeric" aria-label="Other amount in ml" placeholder="Another amount, in ml" className={fieldClass} value={ml} onChange={(e) => setMl(e.target.value.replace(/\D/g, '').slice(0, 4))} /><Button type="submit" className="h-11 shrink-0" disabled={busy || !+ml}>Add</Button></form>
    {err && <Notice tone="bad" className="mt-3">{err}</Notice>}{warn && <Notice tone="warn" className="mt-3">{warn}</Notice>}
    {d.drinks > 0 && <p className="mt-3 text-[12.5px] text-muted">Other drinks: {n0(d.drinks)} ml, counted apart from plain water.</p>}
    {drunk.length > 0 && <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Water today">{drunk.map((e) => <li key={e.id} className="inline-flex items-center gap-1 rounded-full bg-surface-2 py-1 pl-3 pr-1 text-[12.5px]">{timeOf(e.at, e.tz)} · {e.ml} ml<button type="button" aria-label={`Remove ${e.ml} ml at ${timeOf(e.at, e.tz)}`} onClick={() => void removeEntry(e.id).then(() => say('Water entry removed.'))} className="grid h-8 w-8 place-items-center rounded-full text-muted hover:text-bad"><Trash2 size={13} /></button></li>)}</ul>}
    <p className="mt-3 text-[12px] text-muted">{t.water.note}</p>
  </Panel>
}

function Timeline({ entries, p, add, say, isToday }: { entries: LogEntry[]; p: Profile; add: (o: Opening) => void; say: (x: string, undo?: () => void) => void; isToday: boolean }) {
  const calm = useCalm(), name = useName(), [big, setBig] = useState<{ e: LogEntry; id: string } | null>(null), [err, setErr] = useState(''), run = (f: () => Promise<unknown>, ok: string) => { setErr(''); f().then(() => say(ok), (x) => setErr(errorOf(x))) }
  return <Panel title="Timeline" data-testid="timeline" aside={<Button size="sm" className="h-10" icon={<Plus size={15} />} onClick={() => add({ way: 'home' })}>Add food</Button>}>
    {err && <Notice tone="bad" className="mb-3">{err}</Notice>}
    {!entries.length ? <p className="py-4 text-[14px] text-muted">{isToday ? 'Nothing logged yet today. Whatever you have next is a good place to start.' : 'Nothing was logged on this day.'}</p> : <ol className="space-y-3"><AnimatePresence initial={false}>{entries.map((e) => { const s = total(e.items)
      return <motion.li key={e.id} layout={!calm} initial={calm ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={calm ? undefined : { opacity: 0, height: 0 }} className="flex gap-3"><time className="w-[58px] shrink-0 pt-3 text-right text-[12px] tabular-nums text-muted">{timeOf(e.at, e.tz)}</time>
        {e.type === 'WATER' ? <div className="flex min-h-11 flex-1 items-center gap-2 rounded-2xl bg-surface-2 px-3.5 text-[14px]"><Droplets size={16} style={{ color: COLOUR.water }} />{e.ml} ml water</div>
          : <article className="min-w-0 flex-1 rounded-2xl bg-surface-2 p-3.5">
            {e.photos.length > 0 && <div className="mb-2.5 flex gap-2 overflow-x-auto">{e.photos.map((id) => <button key={id} type="button" aria-label="Open the photo" onClick={() => setBig({ e, id })} className="shrink-0 overflow-hidden rounded-xl"><Photo id={id} className="h-20 w-20" /></button>)}</div>}
            <ul className="space-y-1">{e.items.map((i, n) => <li key={n} className="flex flex-wrap items-baseline justify-between gap-x-3 text-[14px]"><span className="min-w-0 break-words font-medium">{name(i)}</span><span className="text-[12.5px] text-muted">{amount(i)}{!p.hideCalories && ` · ${energy(i)}`}</span></li>)}</ul>
            <p className="mt-1.5 text-[12.5px] text-muted">{[e.meal && cap(e.meal), s.protein !== null && `${n0(s.protein)} g protein`, s.fibre !== null && `${n0(s.fibre)} g fibre`].filter(Boolean).join(' · ')}</p>{e.note && <p className="mt-1 text-[13px]">{e.note}</p>}
            <div className="-mb-1.5 -ml-2 mt-1.5 flex flex-wrap items-center"><button type="button" aria-label={`Edit ${e.items[0]?.name}`} onClick={() => add({ way: 'home', edit: e })} className="grid h-10 w-10 place-items-center rounded-full text-muted hover:bg-surface-3"><Pencil size={16} /></button><button type="button" aria-label={`Log ${e.items[0]?.name} again`} onClick={() => run(() => repeatEntry(e), 'Added again, just now.')} className="grid h-10 w-10 place-items-center rounded-full text-muted hover:bg-surface-3"><Copy size={16} /></button><FavouriteButton e={e} />
              <button type="button" aria-label={`Delete ${e.items[0]?.name}`} onClick={async () => { if (await askConfirm('Delete this entry?', { body: `${e.items.map((i) => i.name).join(', ')}${e.photos.length ? '. Its photos are deleted too.' : ''}`, yes: 'Delete', danger: true })) run(() => removeEntry(e.id), 'Entry deleted.') }} className="grid h-10 w-10 place-items-center rounded-full text-muted hover:bg-surface-3 hover:text-bad"><Trash2 size={16} /></button></div>
          </article>}</motion.li> })}</AnimatePresence></ol>}
    {big && <Modal open title={big.e.items.map((i) => i.name).join(', ')} onClose={() => setBig(null)} wide><Photo id={big.id} full className="max-h-[60dvh] w-full rounded-2xl object-contain" /><div className="mt-4 flex flex-wrap gap-2"><Button variant="danger" icon={<Trash2 size={16} />} onClick={() => { const { id } = big; setBig(null); run(() => removePhoto(id), 'Photo deleted. The meal is still in your diary.') }}>Delete the photo, keep the meal</Button></div></Modal>}
  </Panel>
}
function Next({ d, t, p, plan, logs }: { d: DayTotals; t: Targets; p: Profile; plan: () => void; logs: LogEntry[] }) {
  const { cat } = useCatalogue(), name = useName(), l = useMemo(() => (cat ? suggest(cat, p, t, d, { recent: logs.slice(-12).flatMap((e) => e.items.map((i) => i.foodId)) }) : []), [cat, p, t, d, logs])
  return <Panel title="Ideas for now" aside={<Lightbulb size={18} className="text-accent" />}><ul className="space-y-3">{l.map((x) => <li key={x.food.id}><p className="text-[14.5px] font-medium">{name(x.food)}</p><p className="text-[12.5px] text-muted">{x.why}</p></li>)}</ul>
    <div className="mt-4 flex flex-wrap gap-2"><Button size="sm" className="h-10" icon={<MessageCircle size={15} />} onClick={() => window.dispatchEvent(new Event('open-assistant'))}>Ask Bobo</Button><Button size="sm" className="h-10" icon={<CalendarDays size={15} />} onClick={plan}>View diet plan</Button></div>
    {p.allergies.length > 0 && <p className="mt-3 text-[12px] text-muted">Checked against your allergies: {p.allergies.join(', ')}. Please still read packets and ask when eating out.</p>}</Panel>
}
function Story({ d, t, p, isToday }: { d: DayTotals; t: Targets; p: Profile; isToday: boolean }) {
  const s = dayStory(p, t, d, isToday ? 'today' : 'past'), { logs } = useDiary(), k = streaks(logs, t); if (!d.entries && !isToday) return null
  return <Panel title={isToday ? 'Your day' : 'That day'}>{isToday && <p className="mb-3 text-[14px] font-medium">{motivation(logs, t)}</p>}<ul className="space-y-1.5 text-[13.5px] text-muted">{s.facts.map((f) => <li key={f}>{f}</li>)}</ul>{s.caution.map((c) => <Notice key={c} tone="warn" className="mt-3">{c}</Notice>)}{s.tomorrow && (!isToday || new Date().getHours() >= 19) && <p className="mt-3 text-[13.5px]">{s.tomorrow}</p>}
    {isToday && (k.food.now > 1 || k.water.now > 1) && <p className={cx('mt-3 text-[12.5px] text-muted')}>{[k.food.now > 1 && `${k.food.now} days with food logged in a row`, k.water.now > 1 && `${k.water.now} days at your water goal`].filter(Boolean).join(' · ')}</p>}</Panel>
}
