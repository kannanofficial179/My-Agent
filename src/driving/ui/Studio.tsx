import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CarFront, Check, Copy, Gauge, LifeBuoy, Mountain, Paintbrush, Pencil, RotateCcw, Save, Search, SlidersHorizontal, Star, Trash2, type LucideIcon } from 'lucide-react'
import { Loader } from '@/components/Loader'
import { Button, cx } from '@/components/ui'
import { Action, Confirm, Disclosure, EmptyState, fieldClass, Section } from '@/settings/kit'
import { findPictures, mayLook } from '@/visual/sources'
import type { Picture } from '@/visual/types'
import { inForce, isNight, lookOf, type Design, type DrivePrefs } from '../prefs'
import { createScene, type Input as Fed, type Scene } from '../scene'
import { drivePrefs, setDrivePrefs, useDrivePrefs } from '../store'
import { canPaint, CATEGORIES, findVehicles, nameOf, place, ready, vehicle, VEHICLES, type Category, type Vehicle as Model } from '../studio/catalogue'
import { CLUSTERS, colourName, COLOURS, LEATHER, LOOK, ROADS, STITCH, TRIM, WHEELS, type Look } from '../studio/options'
import { Car } from './Car'
import { Cockpit, dressed } from './Cockpit'
import { useDemo } from './demo'
import { Road } from './Road'
import { Vehicle, type Shown } from './Vehicle'
import { Wheel } from './Wheel'

const set = (p: Partial<DrivePrefs>) => void setDrivePrefs(p)
const choose = (v: Model) => set({ vehicle: v.id, recent: [v.id, ...drivePrefs().recent.filter((x) => x !== v.id)].slice(0, 8), ...(canPaint(v) ? {} : { colour: '' }) })

/** A choice shown as what it looks like, not as a word in a form. */
function Tile({ on, pick, label, children, className }: { on: boolean; pick: () => void; label: string; children: ReactNode; className?: string }) {
  return <button type="button" role="radio" aria-checked={on} aria-label={label} onClick={pick} className={cx('relative min-w-0 scroll-mb-28 scroll-mt-[38vh] rounded-2xl p-2 text-left transition', on ? 'bg-accent/10 ring-2 ring-accent' : 'bg-surface-2 hover:ring-1 hover:ring-[var(--line)]', className)}>{children}{on && <span aria-hidden className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-accent text-white"><Check size={13} strokeWidth={3} /></span>}</button>
}
const Swatch = ({ on, pick, label, fill, wide }: { on: boolean; pick: () => void; label: string; fill: string; wide?: boolean }) => <button type="button" role="radio" aria-checked={on} aria-label={label} title={label} onClick={pick} className="flex w-[68px] scroll-mb-28 scroll-mt-[38vh] flex-col items-center gap-1.5 text-center"><span className={cx('block rounded-full border border-line shadow-[inset_0_-6px_12px_rgb(0_0_0/.28),inset_0_5px_8px_rgb(255_255_255/.38)] transition', wide ? 'h-11 w-16 rounded-xl' : 'size-12', on && 'outline outline-[3px] outline-offset-2 outline-accent')} style={{ background: fill }} /><span className="text-[11.5px] leading-tight text-muted">{label}</span></button>
const Group = ({ title, note, children, label }: { title: string; note?: string; children: ReactNode; label?: string }) => <div className="py-4"><h3 className="text-[14px] font-medium">{title}</h3>{note && <p className="mt-0.5 text-[12.5px] text-muted">{note}</p>}<div role="radiogroup" aria-label={label ?? title} className="mt-3 flex flex-wrap gap-3">{children}</div></div>
const Words = <T extends string>({ title, note, value, of, pick }: { title: string; note?: string; value: T; of: Record<string, string>; pick: (v: T) => void }) => <Group title={title} note={note}>{Object.entries(of).map(([v, l]) => <Tile key={v} on={value === v} pick={() => pick(v as T)} label={l} className="!px-4 !py-2.5 !pr-9"><span className="text-[13.5px] font-medium">{l}</span></Tile>)}</Group>

/** One frame loop for a small demonstration, fed with made-up motion. */
function useScene(feed: Fed, p: DrivePrefs) {
  const now = useRef({ feed, p }), [scene, setScene] = useState<Scene | null>(null); now.current = { feed, p }
  useEffect(() => { const s = createScene(() => now.current.feed, () => now.current.p, () => now.current.p.still); setScene(s); return () => s.stop() }, [])
  useEffect(() => scene?.wake(), [scene, feed, p]); return scene
}

type View = 'car' | 'wheel' | 'dash'
function Stage({ view, setView }: { view: View; setView: (v: View) => void }) {
  const raw = useDrivePrefs(), p = useMemo(() => inForce(raw), [raw]), look = useMemo(() => lookOf(p), [p]), m = useDemo(true), scene = useScene(m, p), [forced, setForced] = useState<'' | 'day' | 'night'>(''), [shown, setShown] = useState<Shown>('drawing')
  const night = forced ? forced === 'night' : isNight(p, new Date(), matchMedia('(prefers-color-scheme: dark)').matches), dark = night || p.env === 'nightway', v = vehicle(p.vehicle), tell = useCallback((s: Shown) => setShown(s), [])
  const car = useMemo(() => <Vehicle look={look} night={dark} tell={tell} />, [look, dark, tell]), dress = dressed(p, night)
  return (
    <>
      <section aria-label="Preview" data-testid="studio-stage" data-view={view} data-shown={shown} className={cx('z-20 overflow-hidden rounded-[28px] shadow-xl', view !== 'dash' && 'sticky top-2')}>
        {view === 'dash' ? <div className="bg-[#0b101d]"><div className="dash dash-demo" {...dress}><p className="dash-top !min-h-0 justify-center pb-1 text-[11px] font-bold tracking-[.14em]">DEMO</p><Cockpit motion={m} p={p} night={night} mood={null} gear="D" tell={tell} /></div></div>
          : <div className="dash dash-demo dash-stage" {...dress}>
            {view === 'car' && scene && <Road scene={scene} night={night} mood={null} p={p}>{car}</Road>}
            {view === 'wheel' && <Wheel scene={scene} dress={look} label={`${WHEELS.find((w) => w.id === p.wheel)?.label} steering wheel, turning as a demonstration`} />}
            <span className="absolute left-4 top-3 z-[2] text-[11px] font-bold tracking-[.14em] text-white/70">DEMO</span>
          </div>}
      </section>
      <div className="!mt-2 flex flex-wrap items-center gap-2"><div role="radiogroup" aria-label="View" className="flex gap-1">{([['car', v.asset ? v.asset.view : 'Rear'], ['wheel', 'Steering wheel'], ['dash', 'Dashboard']] as const).map(([id, l]) => <button key={id} role="radio" aria-checked={view === id} onClick={() => setView(id)} className={cx('min-h-10 rounded-full px-3.5 text-[13px] font-medium', view === id ? 'bg-ink text-bg' : 'text-muted')}>{l}</button>)}</div>
        <button onClick={() => setForced(night ? 'day' : 'night')} className="ml-auto min-h-10 px-2 text-[13px] font-medium text-accent">{night ? 'By day' : 'At night'}</button></div>
      {view === 'car' && <p role="status" data-testid="studio-note" className="!mt-1 px-1 text-[12.5px] text-muted">{shown === 'loading' ? 'Loading the picture…' : shown === 'failed' ? `The picture of the ${nameOf(v)} couldn’t be loaded, so a drawing stands in for it.` : v.drawn ? 'An original Hobbay drawing.' : !v.asset ? `There is no checked picture of the ${nameOf(v)} yet. A drawing stands in for it; it isn’t that car.` : `${nameOf(v)}, ${v.asset.generation}. Only this angle has a checked picture.`}</p>}
    </>
  )
}

function Vehicles() {
  const p = useDrivePrefs(), [text, setText] = useState(''), [category, setCategory] = useState<Category | ''>(''), [only, setOnly] = useState<'' | 'favourites' | 'recent' | 'popular' | 'ready'>('')
  const list = findVehicles({ text, category, only, favourites: p.favourites, recent: p.recent }), chip = (on: boolean, l: string, f: () => void) => <button key={l} type="button" aria-pressed={on} onClick={f} className={cx('min-h-10 shrink-0 rounded-full px-3.5 text-[13px] font-medium', on ? 'bg-ink text-bg' : 'bg-surface-2 text-muted')}>{l}</button>
  return <>
    <Section title="Choose a vehicle" icon={CarFront} footer="Real cars are shown with checked photos under free licences. The names and badges belong to their makers; Hobbay isn’t connected with them.">
      <div className="space-y-3 py-4">
        <label className="relative block"><Search size={17} aria-hidden className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input type="search" aria-label="Search brand or model" placeholder="Search brand or model" value={text} onChange={(e) => setText(e.target.value)} className={cx(fieldClass, '!pl-10')} /></label>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Category">{chip(!category, 'All', () => setCategory(''))}{Object.entries(CATEGORIES).map(([id, l]) => chip(category === id, l, () => setCategory(category === id ? '' : id as Category)))}</div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Show">{([['ready', 'With pictures'], ['popular', 'Popular'], ['recent', 'Recent'], ['favourites', 'Favourites']] as const).map(([id, l]) => chip(only === id, l, () => setOnly(only === id ? '' : id)))}</div>
        <div role="radiogroup" aria-label="Vehicle" className="grid grid-cols-2 gap-3 sm:grid-cols-3">{list.map((v) => { const loved = p.favourites.includes(v.id); return <div key={v.id} className="relative"><Tile on={p.vehicle === v.id} pick={() => choose(v)} label={nameOf(v)} className="h-full w-full">
          <span className="grid h-28 place-items-center overflow-hidden rounded-xl bg-gradient-to-b from-[#232c45] to-[#0f1424] p-2">{v.asset ? <img src={place(v.asset.thumb)} alt="" loading="lazy" className="max-h-full max-w-full object-contain" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} /> : v.drawn ? <span className="block w-28"><Car night={false} body={v.body} look={LOOK} /></span> : <span className="px-2 text-center text-[12px] text-white/70">Picture not ready yet</span>}</span>
          <span className="mt-2 block px-1 text-[12px] text-muted">{v.brand}</span><span className="block truncate px-1 pr-9 text-[14.5px] font-semibold">{v.model}</span><span className="block pb-1 pl-1 pr-9 text-[11.5px] leading-snug text-muted">{v.categories.map((c) => CATEGORIES[c]).join(' · ')}<br />{ready(v) ? `${v.asset ? v.asset.view : 'Rear'} · ${canPaint(v) ? 'any colour' : 'one colour'}` : 'A drawing stands in'}</span></Tile>
          <button type="button" aria-label={`${loved ? 'Remove' : 'Add'} ${nameOf(v)} ${loved ? 'from' : 'to'} favourites`} aria-pressed={loved} onClick={() => set({ favourites: loved ? p.favourites.filter((x) => x !== v.id) : [...p.favourites, v.id] })} className="absolute bottom-3 right-1 grid size-10 place-items-center text-muted"><Star size={17} fill={loved ? 'currentColor' : 'none'} className={loved ? 'text-accent' : ''} /></button></div> })}</div>
        {!list.length && <EmptyState>{text ? `“${text}” isn’t in the list. You can look for pictures of it below.` : 'Nothing here yet.'}</EmptyState>}
      </div>
    </Section>
    <Discover hint={list.length ? '' : text} /><Credits />
  </>
}

/** Looks for freely licensed pictures of any car. They are shown with where they come from; none goes on the road without being cut out and checked. */
function Discover({ hint }: { hint: string }) {
  const [q, setQ] = useState(''), [found, setFound] = useState<Picture[] | null>(null), [note, setNote] = useState(''), text = q || hint
  const look = async () => { setNote(''); setFound(null); if (!mayLook()) { setNote('Pictures can be looked for once you’re online and online search is allowed under Assistant.'); return } const l = await findPictures(`${text.trim()} car`, 8), more = l.length ? l : await findPictures(text.trim(), 8); setFound(more); if (!more.length) setNote('No freely licensed picture of that was found.') }
  return <Section title="Look for another car" icon={Search} description="Searches Wikimedia Commons, where every picture states its author and licence." footer="These pictures are for looking. A car can go on the road once its picture has been cut out, checked and added to the list.">
    <form className="flex gap-2 py-4" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void look() }}><input aria-label="Car to look for" placeholder="For example Maruti Jimny" value={text} onChange={(e) => setQ(e.target.value)} className={fieldClass} /><Action type="button" onRun={look} disabled={!text.trim()} busyLabel="Looking…">Look</Action></form>
    {note && <p role="status" className="py-3 text-[13px] text-muted">{note}</p>}
    {!!found?.length && <ul className="grid grid-cols-2 gap-3 py-4 sm:grid-cols-3" data-testid="found-cars">{found.map((x) => <li key={x.url}><a href={x.source?.url} target="_blank" rel="noreferrer" className="block"><img src={x.url} alt={x.alt} loading="lazy" referrerPolicy="no-referrer" className="h-28 w-full rounded-xl bg-surface-2 object-cover" /><span className="mt-1.5 line-clamp-2 text-[12.5px] font-medium">{x.source?.title}</span><span className="block text-[11.5px] text-muted">{x.source?.author ?? 'Author on the source page'} · {x.source?.license}</span></a></li>)}</ul>}
  </Section>
}
function Credits() {
  return <Section title="Where the pictures come from"><Disclosure title="Photo credits" hint={`${VEHICLES.filter((v) => v.asset).length} photos`}><ul className="space-y-3" data-testid="credits">{VEHICLES.filter((v) => v.asset).map((v) => { const a = v.asset!; return <li key={v.id}><b className="font-medium text-ink">{nameOf(v)}</b>, {a.generation}<br />“{a.title}” by {a.author}, <a className="text-accent" href={a.licenceUrl || a.source} target="_blank" rel="noreferrer">{a.licence}</a>, <a className="text-accent" href={a.source} target="_blank" rel="noreferrer">source</a>. {a.changes}. {a.w} × {a.h}, {Math.round(a.bytes / 1024)} KB. Checked {a.checked}.</li> })}</ul></Disclosure></Section>
}

function ColourGroup({ k, title, note, none }: { k: 'colour' | 'roof'; title: string; note?: string; none: string }) {
  const p = useDrivePrefs(), v = p[k], own = !!v && !COLOURS.some((c) => c.hex === v), later = useRef<ReturnType<typeof setTimeout>>(undefined), [draft, setDraft] = useState(v || '#7a5cff'); useEffect(() => { if (v) setDraft(v) }, [v]); useEffect(() => () => clearTimeout(later.current), [])
  return <Group title={title} note={note}><Swatch on={!v} label={none} pick={() => set({ [k]: '' })} fill="conic-gradient(#e8ebf0 0 50%, #aab3c2 0)" />{COLOURS.map((c) => <Swatch key={c.id} on={v === c.hex} label={c.label} pick={() => set({ [k]: c.hex })} fill={c.hex} />)}
    <label className="flex w-[68px] cursor-pointer flex-col items-center gap-1.5 text-center"><span className={cx('relative block size-12 overflow-hidden rounded-full border border-line', own && 'outline outline-[3px] outline-offset-2 outline-accent')} style={{ background: own ? v : 'conic-gradient(#f43f5e,#f59e0b,#84cc16,#06b6d4,#6366f1,#d946ef,#f43f5e)' }}><input type="color" aria-label={`${title}: your own`} value={draft} onChange={(e) => { const x = e.target.value; setDraft(x); clearTimeout(later.current); later.current = setTimeout(() => set({ [k]: x }), 160) }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" /></span><span className="text-[11.5px] leading-tight text-muted">Your own</span></label></Group>
}
function Colour() {
  const p = useDrivePrefs(), v = vehicle(p.vehicle)
  return <Section title="Body colour" icon={Paintbrush} description={`${nameOf(v)}${p.colour ? ` in ${colourName(p.colour)}` : ''}`} footer={v.asset?.mask ? 'Only the paint changes. Glass, lamps, tyres and badges stay as they are in the photo.' : undefined}>
    {canPaint(v) ? <ColourGroup k="colour" title="Paint" none={v.asset ? 'As in the photo' : 'Pearl'} /> : <p className="py-4 text-[13.5px] text-muted">The paint of this picture can’t be changed cleanly, so it stays as it is.</p>}
  </Section>
}
function Appearance() {
  const p = useDrivePrefs(), v = vehicle(p.vehicle)
  if (v.asset) return <Section title="Details" icon={SlidersHorizontal}><p className="py-4 text-[13.5px] leading-relaxed text-muted">The {nameOf(v)} is a photo of the real car, so only its paint can be changed. Roof colour, glass, lamps and roof load can be chosen for Hobbay’s own drawings.</p><div className="py-3"><Button className="set-btn" onClick={() => choose(vehicle(v.body === 'suv' ? 'hobbay-suv' : v.body === 'hatch' ? 'hobbay-hatch' : 'hobbay-saloon'))}>Use a Hobbay drawing instead</Button></div></Section>
  return <Section title="Details" icon={SlidersHorizontal} footer="Wheels can’t be chosen, because from behind only the tyres are seen.">
    <ColourGroup k="roof" title="Roof colour" none="Like the body" />
    <Words title="Window tint" value={p.tint} of={{ low: 'Light', normal: 'Normal', high: 'Dark' }} pick={(tint) => set({ tint })} /><Words title="Trim" value={p.trim} of={{ dark: 'Dark', chrome: 'Chrome', body: 'Body colour' }} pick={(trim) => set({ trim })} />
    <Words title="Rear lamps" value={p.lamps} of={{ bar: 'Full-width bar', pair: 'Two lamps', thin: 'Thin line' }} pick={(lamps) => set({ lamps })} /><Words title="On the roof" value={p.rack} of={{ none: 'Nothing', rails: 'Rails', box: 'Rails and box' }} pick={(rack) => set({ rack })} /></Section>
}
function SteeringStudio() {
  const p = useDrivePrefs(), look = lookOf(p), leathers: [Look['leather'], string][] = [['black', 'Black leather'], ['brown', 'Brown leather'], ['light', 'Light leather'], ['carbon', 'Carbon look']]
  return <Section title="Steering Wheel Studio" icon={LifeBuoy} footer="All wheels are Hobbay’s own designs, not any maker’s. Each one turns with your direction of travel, exactly as before.">
    <div className="py-4"><h3 className="text-[14px] font-medium">Design</h3><div role="radiogroup" aria-label="Wheel design" className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{WHEELS.map((w) => <Tile key={w.id} on={p.wheel === w.id} label={w.label} pick={() => set({ wheel: w.id, hub: '', spokes: '' })}><span className="dash-swatch grid place-items-center rounded-xl p-3"><Wheel label="" dress={{ ...look, wheel: w.id, hub: '', spokes: '' }} /></span><span className="mt-2 block px-1 text-[13.5px] font-semibold">{w.label}</span><span className="block px-1 pb-1 text-[11.5px] text-muted">{w.about}</span></Tile>)}</div></div>
    <Group title="Material">{leathers.map(([id, l]) => <Swatch key={id} wide on={p.leather === id} label={l} pick={() => set({ leather: id })} fill={id === 'carbon' ? 'repeating-linear-gradient(45deg,#2a2f38 0 5px,#0d0f13 5px 10px)' : `linear-gradient(${LEATHER[id][3]}, ${LEATHER[id][1]})`} />)}</Group>
    <Group title="Stitching">{([['grey', 'Grey'], ['red', 'Red'], ['blue', 'Blue'], ['yellow', 'Yellow'], ['none', 'None']] as const).map(([id, l]) => <Swatch key={id} on={p.stitch === id} label={l} pick={() => set({ stitch: id })} fill={STITCH[id] || 'repeating-linear-gradient(45deg,#5b6270 0 2px,#23262d 2px 9px)'} />)}</Group>
    <Group title="Metal and accents">{([['silver', 'Silver'], ['gold', 'Champagne'], ['black', 'Black'], ['accent', 'Dashboard accent']] as const).map(([id, l]) => <Swatch key={id} on={p.metal === id} label={l} pick={() => set({ metal: id })} fill={id === 'accent' ? 'linear-gradient(#fff,#3c7bff 45%,#7fb6ff)' : `linear-gradient(${TRIM[id].join(',')})`} />)}</Group>
    <Words title="Centre" value={p.hub} of={{ '': 'As designed', shield: 'Shield', round: 'Round', wide: 'Wide' }} pick={(hub) => set({ hub })} /><Words title="Spokes" value={p.spokes} of={{ '': 'As designed', wing: 'Winged', three: 'Three', four: 'Four', bars: 'Bars', slots: 'Slotted', two: 'Two' }} pick={(spokes) => set({ spokes })} /><Words title="Rim" value={p.grip} of={{ thin: 'Slim', normal: 'Normal', thick: 'Thick' }} pick={(grip) => set({ grip })} /></Section>
}
const DIAL = { classic: 'var(--d-hue)', minimal: 'var(--d-hue)', sport: 'var(--d-hue)', luxury: '#d9bd87' }
function Instruments() {
  const p = useDrivePrefs()
  return <Section title="Instrument cluster" icon={Gauge} footer="Units, brightness, day and night times are under Dashboard appearance and Speedometer.">
    <div className="py-4"><h3 className="text-[14px] font-medium">Style</h3><div role="radiogroup" aria-label="Cluster" className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">{(Object.entries(CLUSTERS) as [Look['cluster'], string][]).map(([id, l]) => <Tile key={id} on={p.cluster === id} label={l} pick={() => set({ cluster: id })}><span className="dash-swatch grid h-24 place-items-center rounded-xl"><svg viewBox="0 0 100 86" className="h-20" aria-hidden><g transform="rotate(135 50 50)" fill="none" strokeLinecap="round"><circle cx="50" cy="50" r="42" pathLength="100" strokeDasharray="75 100" stroke="#2c3654" strokeWidth={id === 'sport' ? 6 : id === 'classic' ? 4 : 1.5} /><circle cx="50" cy="50" r="42" pathLength="100" strokeDasharray="40 100" stroke={DIAL[id]} strokeWidth={id === 'sport' ? 6 : id === 'classic' ? 4 : 2} />{(id === 'sport' || id === 'luxury') && <circle cx="50" cy="50" r="34" pathLength="100" strokeDasharray=".6 4.400" stroke="#9aa7c4" strokeWidth="4" strokeLinecap="butt" />}</g><text x="50" y="59" textAnchor="middle" fill="#fff" fontSize="27" fontWeight={id === 'sport' ? 800 : id === 'classic' ? 700 : 300} fontStyle={id === 'sport' ? 'italic' : undefined}>86</text></svg></span><span className="mt-2 block px-1 text-[13.5px] font-semibold">{l}</span></Tile>)}</div></div>
    <Group title="Accent">{([['blue', 'Blue', '#3c7bff'], ['teal', 'Teal', '#14b2aa'], ['amber', 'Amber', '#f09628'], ['rose', 'Rose', '#ec487a'], ['white', 'White', '#c4d0e8']] as const).map(([id, l, c]) => <Swatch key={id} on={p.accent === id} label={l} pick={() => set({ accent: id })} fill={c} />)}</Group>
    <Words title="Speed figures" value={p.type} of={{ strong: 'Strong', light: 'Light', digital: 'Digital' }} pick={(type) => set({ type })} /><Words title="Speed ring" value={p.ring} of={{ line: 'Fine', bold: 'Bold', dashes: 'Segments' }} pick={(ring) => set({ ring })} /><Words title="Compass" value={p.compassLook} of={{ needle: 'Needle', letters: 'Letters only', tape: 'Sliding strip' }} pick={(compassLook) => set({ compassLook })} /><Words title="Gears" note="Always a simulation you set by hand." value={p.gearLook} of={{ list: 'All four', one: 'Only the chosen one' }} pick={(gearLook) => set({ gearLook })} />
    <Words title="Background" value={p.background} of={{ navy: 'Navy', black: 'Black', graphite: 'Graphite' }} pick={(background) => set({ background })} /><Words title="Day or night" value={p.theme} of={{ auto: 'By time of day', day: 'Day', night: 'Night', system: 'Like the device' }} pick={(theme) => set({ theme })} /></Section>
}
const VIEW: Record<Look['env'], string> = { highway: 'linear-gradient(#24386b,#16203a 45%,#2c3548 46%,#1e2431)', city: 'linear-gradient(#1b2745,#2b3c66 45%,#2c3548 46%,#1e2431)', mountain: 'linear-gradient(#46608a,#2b3c58 45%,#24322f 46%,#1e2431)', nightway: 'linear-gradient(#05070f,#0f1a33 45%,#171c28 46%,#10131b)', sunset: 'linear-gradient(#5a3560,#ff9a5a 45%,#352f3e 46%,#1b202b)', minimal: 'linear-gradient(#0f1526,#131b30 45%,#1b2233 46%,#141a28)', rain: 'linear-gradient(#5a6b84,#3a475c 45%,#29313f 46%,#1b202b)' }
function Roads() { const p = useDrivePrefs(); return <Section title="Road and surroundings" icon={Mountain} footer="Whatever you choose, it only moves while GPS shows that you do. The surroundings are drawings, not the place you’re in."><div role="radiogroup" aria-label="Road" className="grid grid-cols-2 gap-3 py-4 sm:grid-cols-3">{(Object.entries(ROADS) as [Look['env'], string][]).map(([id, l]) => <Tile key={id} on={p.env === id} label={l} pick={() => set({ env: id })}><span className="relative block h-20 overflow-hidden rounded-xl" style={{ background: VIEW[id] }}><span className="absolute inset-x-[30%] bottom-0 top-[46%]" style={{ background: 'repeating-linear-gradient(rgb(255 255 255 / .7) 0 6px, transparent 6px 14px)', clipPath: 'polygon(49% 0,51% 0,56% 100%,44% 100%)' }} /></span><span className="mt-2 block px-1 pb-1 text-[13.5px] font-semibold">{l}</span></Tile>)}</div></Section> }

function Saved() {
  const p = useDrivePrefs(), now = lookOf(p), [name, setName] = useState(''), [edit, setEdit] = useState<{ id: string; name: string } | null>(null), [gone, setGone] = useState<Design | null>(null), [ask, setAsk] = useState(false), v = vehicle(p.vehicle)
  const put = (designs: Design[]) => setDrivePrefs({ designs }), id = () => crypto.randomUUID(), same = (d: Design) => JSON.stringify(d.look) === JSON.stringify(now), free = (n: string) => { let x = n, i = 2; while (p.designs.some((d) => d.name === x)) x = `${n} ${i++}`; return x.slice(0, 40) }
  const save = async () => { const n = free(name.trim() || `My ${v.drawn ? 'cockpit' : v.model}`), at = Date.now(); if (await put([{ id: id(), name: n, look: now, made: at, changed: at }, ...p.designs])) setName('') }
  return <Section title="Saved designs" icon={Save} description="The vehicle, its colour, the wheel, the instruments and the road, together under one name.">
    <form className="flex gap-2 py-4" onSubmit={(e) => { e.preventDefault(); void save() }}><input aria-label="Name of this design" maxLength={40} placeholder={`My ${v.drawn ? 'cockpit' : v.model}`} value={name} onChange={(e) => setName(e.target.value)} className={fieldClass} /><Button type="submit" variant="primary" className="set-btn shrink-0" disabled={p.designs.length >= 40}>Save this design</Button></form>
    {p.designs.length ? <ul data-testid="designs">{p.designs.map((d) => <li key={d.id} className="flex flex-wrap items-center gap-3 border-b border-line py-3 last:border-0">
      <span className="grid h-14 w-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-gradient-to-b from-[#232c45] to-[#0f1424] p-1.5">{vehicle(d.look.vehicle).asset ? <img src={place(vehicle(d.look.vehicle).asset!.thumb)} alt="" loading="lazy" className="max-h-full" /> : <Car night={false} body={vehicle(d.look.vehicle).body} look={d.look} />}</span>
      {edit?.id === d.id ? <form className="flex min-w-0 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); const n = edit.name.trim(); if (n) void put(p.designs.map((x) => (x.id === d.id ? { ...x, name: n, changed: Date.now() } : x))); setEdit(null) }}><input autoFocus aria-label="New name" maxLength={40} value={edit.name} onChange={(e) => setEdit({ id: d.id, name: e.target.value })} className={fieldClass} /><Button type="submit" size="sm" className="set-btn shrink-0">Save</Button></form>
        : <span className="min-w-0 flex-1 basis-[170px]"><span className="block truncate text-[14.5px] font-semibold">{d.name}</span><span className="block text-[12px] text-muted">{nameOf(vehicle(d.look.vehicle))}{d.look.colour && `, ${colourName(d.look.colour)}`} · {ROADS[d.look.env]} · {new Date(d.changed).toLocaleDateString()}</span></span>}
      {edit?.id !== d.id && <span className="ml-auto flex items-center"><Button size="sm" className="set-btn" variant={same(d) ? 'ghost' : 'soft'} disabled={same(d)} onClick={() => set({ ...d.look })}>{same(d) ? 'In use' : 'Apply'}</Button>
        <button aria-label={`Rename ${d.name}`} onClick={() => setEdit({ id: d.id, name: d.name })} className="grid size-10 place-items-center text-muted"><Pencil size={16} /></button><button aria-label={`Duplicate ${d.name}`} onClick={() => void put([{ ...d, id: id(), name: free(`${d.name.slice(0, 32)} copy`), made: Date.now(), changed: Date.now() }, ...p.designs])} className="grid size-10 place-items-center text-muted"><Copy size={16} /></button><button aria-label={`Delete ${d.name}`} onClick={() => setGone(d)} className="grid size-10 place-items-center text-muted"><Trash2 size={16} /></button></span>}</li>)}</ul> : <EmptyState>Nothing saved yet. Your current design is kept anyway; saving gives it a name to come back to.</EmptyState>}
    <div className="py-3"><Button className="set-btn" icon={<RotateCcw size={15} />} onClick={() => setAsk(true)}>Back to the default design</Button></div>
    <Confirm open={!!gone} title={`Delete “${gone?.name}”?`} confirmLabel="Delete" onClose={() => setGone(null)} onConfirm={() => put(p.designs.filter((x) => x.id !== gone?.id))}>The saved design is removed. What you’re using now stays as it is.</Confirm>
    <Confirm open={ask} title="Go back to the default design?" confirmLabel="Reset" onClose={() => setAsk(false)} onConfirm={() => setDrivePrefs({ ...LOOK, accent: 'blue', type: 'strong', ring: 'line', background: 'navy' })}>The vehicle, wheel, instruments and road go back to how they came. Saved designs stay.</Confirm>
  </Section>
}

const TABS: { id: string; label: string; icon: LucideIcon; view: View; page: () => ReactNode }[] = [
  { id: 'vehicle', label: 'Vehicle', icon: CarFront, view: 'car', page: () => <Vehicles /> }, { id: 'colour', label: 'Colour', icon: Paintbrush, view: 'car', page: () => <Colour /> }, { id: 'details', label: 'Details', icon: SlidersHorizontal, view: 'car', page: () => <Appearance /> },
  { id: 'wheel', label: 'Steering', icon: LifeBuoy, view: 'wheel', page: () => <SteeringStudio /> }, { id: 'cluster', label: 'Instruments', icon: Gauge, view: 'dash', page: () => <Instruments /> }, { id: 'road', label: 'Road', icon: Mountain, view: 'car', page: () => <Roads /> }, { id: 'saved', label: 'Saved', icon: Save, view: 'dash', page: () => <Saved /> },
]
/** Settings → Driving Mode → Vehicle & Cockpit. Everything chosen here is what the dashboard itself shows. */
export function Studio() {
  const [params, setParams] = useSearchParams(), tab = TABS.find((t) => t.id === params.get('t')) ?? TABS[0], [view, setView] = useState<View>(tab.view); useEffect(() => setView(tab.view), [tab])
  return <>
    <Stage view={view} setView={setView} />
    <nav aria-label="Studio" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">{TABS.map((t) => <button key={t.id} aria-current={t === tab ? 'page' : undefined} onClick={() => setParams({ s: 'driving', p: 'studio', t: t.id }, { replace: true, preventScrollReset: true })} className={cx('flex min-h-[58px] min-w-[76px] flex-1 flex-col items-center justify-center gap-1 rounded-2xl text-[12px] font-medium transition', t === tab ? 'bg-accent/10 text-accent' : 'text-muted hover:bg-surface-2')}><t.icon size={19} strokeWidth={1.75} />{t.label}</button>)}</nav>
    {tab.page()}
  </>
}
export const StudioLoading = () => <div className="grid min-h-60 place-items-center"><Loader size={44} /></div>
