import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Bell, CarFront, ChevronLeft, Gauge, Info, LifeBuoy, ListMusic, MapPin, MonitorSmartphone, Palette, Power, Radar, RotateCcw, Settings2, ShieldCheck, Star, Trash2, type LucideIcon } from 'lucide-react'
import { Button, Segmented } from '@/components/ui'
import { listPlaylists } from '@/music/library'
import { MODE_LIST, modeLabel } from '@/music/mood'
import { Action, Actions, Confirm, Disclosure, EmptyState, NavRow, Row, Section, Select, Status, Toggle, fieldClass } from '@/settings/kit'
import { GOOD_ACC } from '../motion'
import { inForce, isNight, PROFILES, wayIn, type DrivePrefs, type Level, type Profile } from '../prefs'
import { clearJourneys, journeys, resetDrivePrefs, setDrivePrefs, startDrive, useDrivePrefs } from '../store'
import { Cockpit, dressed } from './Cockpit'
import { Media, STYLES } from './Dashboard'
import { useDemo } from './demo'
import { Studio } from './Studio'
import { nameOf, vehicle } from '../studio/catalogue'

const set = (p: Partial<DrivePrefs>) => void setDrivePrefs(p)
const LEVELS: { value: Level; label: string }[] = [{ value: 'low', label: 'Low' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }]
type Flags = { [K in keyof DrivePrefs]: DrivePrefs[K] extends boolean ? K : never }[keyof DrivePrefs]

/** A switch, or a choice, bound to one preference. */
const Flag = ({ k, label, desc, disabled }: { k: Flags; label: string; desc?: ReactNode; disabled?: boolean }) => { const p = useDrivePrefs(); return <Toggle label={label} desc={desc} disabled={disabled} checked={p[k]} onChange={(v) => set({ [k]: v })} /> }
function Pick<K extends keyof DrivePrefs>({ k, label, desc, of }: { k: K; label: string; desc?: ReactNode; of: { value: DrivePrefs[K] & string; label: string }[] }) {
  const p = useDrivePrefs(); return <Row label={label} desc={desc}><Segmented label={label} value={p[k] as DrivePrefs[K] & string} options={of} onChange={(v) => set({ [k]: v } as Partial<DrivePrefs>)} /></Row>
}
function Slide({ k, label, desc, min, max, by, unit }: { k: 'brightness' | 'hold' | 'cooldown'; label: string; desc?: ReactNode; min: number; max: number; by: number; unit: string }) {
  const p = useDrivePrefs(), [v, setV] = useState(p[k]); useEffect(() => setV(p[k]), [p, k])
  const save = () => { if (v !== p[k]) set({ [k]: v }) }
  return <Row label={label} desc={desc}><span className="flex items-center gap-3"><input type="range" aria-label={label} aria-valuetext={`${v} ${unit}`} min={min} max={max} step={by} value={v} onChange={(e) => setV(+e.target.value)} onPointerUp={save} onKeyUp={save} onBlur={save} className="h-11 w-36 accent-[var(--accent)]" /><span className="w-16 text-right text-[13px] tabular-nums text-muted">{v} {unit}</span></span></Row>
}

/** Demo figures for the preview: never the real speed, and always labelled. */
function Preview() {
  const raw = useDrivePrefs(), p = useMemo(() => inForce(raw), [raw]), dark = useMemo(() => matchMedia('(prefers-color-scheme: dark)').matches, [])
  const [show, setShow] = useState(true), m = useDemo(show), [forced, setForced] = useState<'' | 'day' | 'night'>('')
  const night = forced ? forced === 'night' : isNight(p, new Date(), dark)
  return (
    <section aria-label="Preview" data-testid="drive-preview">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1"><p className="text-[13px] text-muted"><b className="font-semibold text-ink">Preview with demo values.</b> These are not your speed or direction.</p>
        <span className="flex gap-2">{show && <Button size="sm" onClick={() => setForced(night ? 'day' : 'night')}>{night ? 'See it by day' : 'See it at night'}</Button>}<Button size="sm" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show preview'}</Button></span></div>
      {show && <div className="dash dash-demo" {...dressed(p, night)}><p className="dash-top !min-h-0 justify-center pb-1 text-[11px] font-bold tracking-[.14em]">DEMO</p><Cockpit motion={m} p={p} night={night} mood={null} gear="D" /></div>}
    </section>
  )
}

/** The wide cockpit in its real size, scaled down to the page. Nothing in it can be pressed. */
function WidePreview() {
  const raw = useDrivePrefs(), p = useMemo(() => inForce(raw), [raw]), m = useDemo(true), box = useRef<HTMLDivElement>(null), [by, setBy] = useState(0.42), night = isNight(p, new Date(), matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => { const o = new ResizeObserver(([e]) => setBy(Math.min(1, e.contentRect.width / 800))); o.observe(box.current!); return () => o.disconnect() }, [])
  return (
    <section aria-label="Preview" data-testid="wide-preview">
      <p className="mb-2 px-1 text-[13px] text-muted"><b className="font-semibold text-ink">Preview with demo values.</b> These are not your speed or direction.</p>
      <div ref={box} inert className="mx-auto max-w-[800px] overflow-hidden" style={{ height: 370 * by }}><div className="dash dash-frame" {...frame(p, night, by)}><p className="dash-top text-[12px] font-bold tracking-[.14em]"><span className="pl-4">DEMO</span></p><Cockpit wide motion={m} p={p} night={night} mood={null} gear="D" time={24 * 60_000} />{p.wideBar && <Media wide p={p} open={() => undefined} />}</div></div>
    </section>
  )
}
const frame = (p: DrivePrefs, night: boolean, by: number) => { const d = dressed(p, night, true); return { ...d, style: { ...d.style, transform: `scale(${by})` } } }

const SIZES: { value: Level; label: string }[] = [{ value: 'low', label: 'Small' }, { value: 'normal', label: 'Medium' }, { value: 'high', label: 'Large' }]
function Display() {
  const p = useDrivePrefs(), off = p.layout === 'upright', minimal = p.simple || p.wideStyle === 'minimal'
  return <>
    {!off && <WidePreview />}
    <Section title="Layout" icon={MonitorSmartphone}>
      <Select label="When you turn the phone" desc={{ auto: 'Upright shows the dashboard you know. On its side, the wide cockpit takes over. The journey and the music go on.', upright: 'The upright dashboard stays, whichever way you hold the phone.', wide: 'Always the wide cockpit. If the phone’s own rotation is off, it is drawn sideways.' }[p.layout]} value={p.layout} options={[{ value: 'auto', label: 'Automatic orientation layout' }, { value: 'upright', label: 'Portrait-only layout' }, { value: 'wide', label: 'Landscape cockpit' }]} onChange={(layout) => set({ layout })} />
      {!off && <Pick k="wideStyle" label="Cockpit style" desc={{ full: 'Music, speed, vehicle and steering wheel.', minimal: 'A larger speed and the road; no steering wheel or journey line.', music: 'Larger covers, with their colours glowing behind them.' }[p.wideStyle]} of={STYLES} />}
    </Section>
    {!off && <Section title="Landscape cockpit" icon={Gauge} footer="The vehicle, its colour and the steering wheel come from Vehicle & Cockpit and are the same in both layouts.">
      <Pick k="dialSize" label="Speed" of={SIZES} /><Pick k="sceneSize" label="Vehicle and road" of={SIZES} />
      {!minimal && <><Flag k="widePanel" label="Journey line" desc="Trip, time and the speed bar under the vehicle." />{p.steering ? <Pick k="helmSize" label="Steering wheel" of={SIZES} /> : <Row label="Steering wheel" desc="Switched off under Steering and road."><Status tone="muted">Off</Status></Row>}</>}
      <Flag k="wideBar" label="Music" /><Pick k="wideMotion" label="Animation" desc={{ low: 'A slower road and softer lane lights.', normal: '', high: 'Brighter lane lights.' }[p.wideMotion] || undefined} of={[{ value: 'low', label: 'Calm' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'Lively' }]} />
    </Section>}
    <Section title="Both layouts" icon={Palette}><DayNight /><Flag k="still" label="Reduce motion" desc="A slower road, and no glow with the music." /></Section>
  </>
}
const DayNight = () => { const p = useDrivePrefs(); return <Select label="Day or night" value={p.theme} options={[{ value: 'auto', label: 'By time of day' }, { value: 'day', label: 'Always day' }, { value: 'night', label: 'Always night' }, { value: 'system', label: 'Like the device' }]} onChange={(theme) => set({ theme })} /> }

type Perm = 'granted' | 'denied' | 'prompt' | 'unavailable' | 'unknown'
function usePermission(there: boolean) {
  const [state, setState] = useState<Perm>(there ? 'unknown' : 'unavailable')
  useEffect(() => { if (!there) return; let q: PermissionStatus | null = null, on = true; const read = () => { if (on && q) setState(q.state) }; navigator.permissions?.query({ name: 'geolocation' }).then((x) => { q = x; read(); x.addEventListener('change', read) }).catch(() => undefined); return () => { on = false; q?.removeEventListener('change', read) } }, [there])
  return state
}
const PERM: Record<Perm, [Parameters<typeof Status>[0]['tone'], string]> = { granted: ['good', 'Allowed'], denied: ['bad', 'Blocked'], prompt: ['warn', 'Will ask'], unavailable: ['bad', 'Not available'], unknown: ['muted', 'Can’t be checked here'] }
const PermStatus = ({ of }: { of: Perm }) => <Status tone={PERM[of][0]}>{PERM[of][1]}</Status>

function Location() {
  const there = 'geolocation' in navigator, perm = usePermission(there), [found, setFound] = useState<GeolocationCoordinates | null>(null), [problem, setProblem] = useState(''), [waiting, setWaiting] = useState(false)
  const test = () => new Promise<void>((done) => { setProblem(''); setFound(null); setWaiting(true); navigator.geolocation.getCurrentPosition((x) => { setFound(x.coords); setWaiting(false); done() }, (e) => { setProblem(e.code === e.PERMISSION_DENIED ? 'Location is blocked. Allow it for this site in your browser’s settings.' : 'No position was found. Try near a window or outdoors.'); setWaiting(false); done() }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 }) })
  const bad = found && found.accuracy > GOOD_ACC
  return <>
    <Row label="Location" desc="Your browser decides this. Hobbay can ask, but it can’t change the answer; that is done in the browser’s own site settings."><PermStatus of={perm} /></Row>
    <Actions><Action onRun={test} icon={<MapPin size={16} />} disabled={!there} busyLabel="Looking…">{perm === 'granted' ? 'Test the sensors' : 'Allow and test'}</Action></Actions>
    {(waiting || found || problem) && <div role="status" data-testid="sensor-test" className="space-y-1.5 py-3 text-[13.5px]">
      {waiting && <Status tone="warn">Waiting for GPS</Status>}{problem && <Status tone="bad">{problem}</Status>}
      {found && <><p><Status tone={bad ? 'warn' : 'good'}>{bad ? `Not accurate enough: ±${Math.round(found.accuracy)} m. Speed needs ±${GOOD_ACC} m or better.` : `Accurate to ±${Math.round(found.accuracy)} m`}</Status></p>
        <p><Status tone={found.speed === null ? 'muted' : 'good'}>{found.speed === null ? 'Speed: not given right now. It is worked out from your positions instead.' : 'Speed: given by this device'}</Status></p>
        <p><Status tone={found.heading === null || Number.isNaN(found.heading) ? 'muted' : 'good'}>{found.heading === null || Number.isNaN(found.heading) ? 'Direction: not given right now. Most devices only give it while moving.' : 'Direction: given by this device'}</Status></p></>}
    </div>}
  </>
}
function usePlaylists() { const [l, setL] = useState<Awaited<ReturnType<typeof listPlaylists>>>([]); useEffect(() => { let on = true; void listPlaylists().then((x) => { if (on) setL(x) }); return () => { on = false } }, []); return l }
/** One list for both: the person's own playlists, and the moods Bobo builds a queue for from their own songs. */
function MusicChoice({ label, desc, value, none, onPick }: { label: string; desc?: string; value: { playlist: string; mood: string }; none: string; onPick: (v: Pick2) => void }) {
  const lists = usePlaylists(), v = value.playlist ? `p:${value.playlist}` : value.mood ? `m:${value.mood}` : ''
  return <Row label={label} desc={desc}><select aria-label={label} value={v} onChange={(e) => { const [k, ...r] = e.target.value.split(':'); onPick({ playlist: k === 'p' ? r.join(':') : '', mood: (k === 'm' ? r[0] : '') as DrivePrefs['mood'] }) }} className={`${fieldClass} !w-auto max-w-full`}>
    <option value="">{none}</option>
    <optgroup label="Moods, from your own songs">{MODE_LIST.map((m) => <option key={m} value={`m:${m}`}>{modeLabel(m)}</option>)}</optgroup>
    {(lists.length > 0 || value.playlist) && <optgroup label="Your playlists">{value.playlist && !lists.some((l) => l.id === value.playlist) && <option value={v}>A playlist that is gone</option>}{lists.map((l) => <option key={l.id} value={`p:${l.id}`}>{l.name}</option>)}</optgroup>}
  </select></Row>
}
type Pick2 = { playlist: string; mood: DrivePrefs['mood'] }

function Profiles() {
  const p = useDrivePrefs(), edit = (id: (typeof PROFILES)[number]['id'], x: Partial<Profile>) => set({ profiles: { ...p.profiles, [id]: { ...p.profiles[id], ...x } } })
  return <Section title="Driving profiles" icon={CarFront} description="A profile lays its own music and look over your main settings while it is in use." footer="Music comes from your own library. Choosing a profile never starts it playing by itself.">
    <Select label="Profile in use" value={p.profile} options={[{ value: '' as const, label: 'None' }, ...PROFILES.map((x) => ({ value: x.id, label: x.label }))]} onChange={(profile) => set({ profile })} />
    {PROFILES.map(({ id, label }) => { const x = p.profiles[id]; return <Disclosure key={id} title={label} hint={[x.playlist ? 'Your playlist' : x.mood ? modeLabel(x.mood) : '', x.theme === 'night' ? 'night look' : x.theme === 'day' ? 'day look' : ''].filter(Boolean).join(' · ') || 'Same as your main settings'}>
      <div className="divide-y divide-line text-ink"><MusicChoice label={`${label}: music`} value={x} none="As in main settings" onPick={(v) => edit(id, v)} />
        <Select label={`${label}: look`} value={x.theme} options={[{ value: '', label: 'As in main settings' }, { value: 'day', label: 'Day' }, { value: 'night', label: 'Night' }, { value: 'auto', label: 'By time of day' }, { value: 'system', label: 'Like the device' }]} onChange={(theme) => edit(id, { theme })} />
        <Select label={`${label}: music glow`} value={x.ambience} options={[{ value: '', label: 'As in main settings' }, { value: 'off', label: 'Off' }, ...LEVELS]} onChange={(ambience) => edit(id, { ambience })} /></div></Disclosure> })}
  </Section>
}

function Journeys() {
  const p = useDrivePrefs(), [list, setList] = useState(journeys), [ask, setAsk] = useState(false)
  return <>
    <Flag k="keepTrip" label="Remember the trip distance" desc="So a journey goes on after a refresh or a stop. Only the distance is kept, on this device." />
    <Flag k="history" label="Keep a journey history" desc="Off unless you want it. It keeps when a journey was and how far it went, on this device only. Where you were is never kept." />
    <Row label="Location history" desc="Hobbay doesn’t keep one. Positions are used for the figures on screen and forgotten."><Status tone="good">Never kept</Status></Row>
    {(p.history || list.length > 0) && <Disclosure title="Journeys" hint={list.length ? `${list.length} kept` : 'None yet'}>{list.length ? <ul className="space-y-1.5" data-testid="journeys">{list.slice(0, 20).map((j) => <li key={j.from} className="flex justify-between gap-3"><span>{new Date(j.from).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span><span className="tabular-nums">{wayIn(j.distance, p.unit)}</span></li>)}</ul> : <EmptyState>No journeys kept yet.</EmptyState>}</Disclosure>}
    <Actions><Button className="set-btn" icon={<Trash2 size={16} />} disabled={!list.length} onClick={() => setAsk(true)}>Clear journey history</Button></Actions>
    <Confirm open={ask} title="Clear the journey history?" confirmLabel="Clear" onClose={() => setAsk(false)} onConfirm={() => { clearJourneys(); setList([]) }}>{list.length} {list.length === 1 ? 'journey' : 'journeys'} will be removed from this device.</Confirm>
  </>
}
function Reset() {
  const [ask, setAsk] = useState(false)
  return <Section title="Reset" icon={RotateCcw} description="Puts every Driving Mode setting, and the profiles, back to how they came."><Actions><Button className="set-btn" variant="danger" onClick={() => setAsk(true)}>Reset Driving Mode settings</Button></Actions>
    <Confirm open={ask} title="Reset Driving Mode settings?" confirmLabel="Reset" onClose={() => setAsk(false)} onConfirm={async () => { if (!(await resetDrivePrefs())) throw new Error('That didn’t save. Nothing was changed.') }}>Your choices and changed profiles go back to the defaults. The trip distance, the journey history and everything outside Driving Mode stay.</Confirm></Section>
}

function Activation() {
  const p = useDrivePrefs(), [ask, setAsk] = useState(false)
  return <Section title="Activation" icon={Bell} description="What happens when Hobbay thinks you’re in a car.">
    <Row label="When a car journey is noticed" desc={{ manual: 'Nothing happens. You open Driving Mode yourself.', suggest: 'A small question appears: “You’re on the move. Activate Driving Mode?”', auto: 'If Home is open, the dashboard opens after a 10-second countdown you can stop. On any other page you’re only asked.' }[p.activation]}><Segmented label="When a car journey is noticed" value={p.activation} onChange={(v) => { if (v === 'auto') setAsk(true); else set({ activation: v }) }} options={[{ value: 'manual', label: 'Nothing' }, { value: 'suggest', label: 'Suggest it' }, { value: 'auto', label: 'Open it' }]} /></Row>
    <Slide k="cooldown" label="Ask again after" desc="How long to stay quiet after “Not now”, or after a journey." min={5} max={240} by={5} unit="min" />
    <p className="py-3 text-[13px] leading-relaxed text-muted">“Open it” is experimental. A web app only notices movement while it is open and on screen, so it can’t be relied on.</p>
    <Confirm open={ask} title="Open Driving Mode automatically?" danger={false} confirmLabel="Allow it" onClose={() => setAsk(false)} onConfirm={async () => { await setDrivePrefs({ activation: 'auto' }) }}>This is experimental. While Hobbay’s Home is on screen and you seem to be in a car, the dashboard fills the screen after 10 seconds unless you stop it. A bus, a train or a bicycle can look the same. It can’t work while Hobbay is closed or in the background.</Confirm>
  </Section>
}

const PARTS: { id: string; label: string; hint: string; icon: LucideIcon; page: () => ReactNode; preview?: true }[] = [
  { id: 'general', label: 'General', hint: 'On or off, Home shortcut, asking first', icon: Power, page: () => <Section title="General" icon={Power}>
    <Flag k="enabled" label="Enable Driving Mode" desc="Off means no dashboard, no suggestion and no use of your location for it." />
    <Flag k="home" label="Show it on Home" /><Flag k="ask" label="Ask before it fills the screen" desc="A start screen comes first. After a refresh, a running journey goes straight on." /><Flag k="remember" label="Remember how I left the dashboard" desc="The chosen gear letter comes back with the next journey." /></Section> },
  { id: 'detection', label: 'Automatic detection', hint: 'How a car journey is noticed', icon: Radar, page: () => <Detection /> },
  { id: 'activation', label: 'Activation', hint: 'Only by hand, suggest it, or open it', icon: Bell, page: () => <Activation /> },
  { id: 'studio', label: 'Vehicle & Cockpit', hint: 'Choose the car, its colour, the wheel, the road', icon: CarFront, page: () => <Studio /> },
  { id: 'display', label: 'Display Customization', hint: 'Portrait, landscape cockpit, sizes', icon: MonitorSmartphone, page: () => <Display /> },
  { id: 'appearance', label: 'Dashboard appearance', hint: 'Day and night, colours, figures', icon: Palette, preview: true, page: () => <Appearance /> },
  { id: 'speed', label: 'Speedometer', hint: 'Units, ring, what is shown', icon: Gauge, preview: true, page: () => <Section title="Speedometer" icon={Gauge}>
    <Pick k="unit" label="Unit" of={[{ value: 'kmh', label: 'km/h' }, { value: 'mph', label: 'mph' }]} /><Flag k="ringMoves" label="Ring and figure glide" desc="Off: they jump to the new speed." /><Pick k="pace" label="How quickly they move" of={[{ value: 'gentle', label: 'Gently' }, { value: 'normal', label: 'Normal' }, { value: 'quick', label: 'Quickly' }]} />
    <Flag k="showGear" label="Gears" desc="A simulation you set by hand." /><Flag k="showCompass" label="Compass" /><Flag k="showTrip" label="Trip distance" /><Flag k="showAccuracy" label="GPS accuracy" /><Flag k="showLimit" label="Speed-limit sign" desc="It shows -- because there is no dependable source of limits yet." /></Section> },
  { id: 'road', label: 'Steering and road', hint: 'How the wheel and the road move', icon: LifeBuoy, preview: true, page: () => <Section title="Steering and road" icon={LifeBuoy} footer="All three follow your direction of travel from GPS. None of it is read from the car.">
    <Flag k="steering" label="Steering wheel" /><Pick k="response" label="Steering sensitivity" desc="How far the wheel turns and the road bends." of={LEVELS} /><Pick k="smoothing" label="Smoothing" desc="Higher is calmer and a little later." of={LEVELS} />
    <Flag k="road" label="Moving road" desc="Off: the road stands still but still bends." /><Pick k="roadPace" label="Road speed" of={LEVELS} /><Pick k="depth" label="How strongly the road bends" of={LEVELS} /><Flag k="still" label="Reduce motion" desc="A slower road, and no glow with the music." /></Section> },
  { id: 'music', label: 'Music', hint: 'What plays, the player, the road light', icon: ListMusic, page: () => <Music /> },
  { id: 'profiles', label: 'Driving profiles', hint: 'Morning, night, highway and more', icon: Star, page: () => <Profiles /> },
  { id: 'safety', label: 'Video and safety', hint: 'Parked-only videos, fewer distractions', icon: ShieldCheck, page: () => <Section title="Video and safety" icon={ShieldCheck} footer="These help you look at the screen less. They can’t tell whether a situation is safe.">
    <Row label="Videos only while parked" desc="During a journey videos stay hidden until you say you’re parked. A speed of 0 is never taken for parked. This can’t be switched off."><Status tone="good">Always on</Status></Row>
    <Row label="Hide videos as soon as the car moves"><Status tone="good">Always on</Status></Row>
    <Flag k="videoSound" label="Keep the sound of hidden videos" desc="For your own videos in Cloud. Online videos stop, because they can’t play unseen." /><Flag k="simple" label="Simple dashboard" desc="Only speed, direction and the essentials." /><Flag k="quiet" label="Fewer notifications" desc="During a journey only warnings pop up. The rest waits in Notifications; alarms still ring." /></Section> },
  { id: 'privacy', label: 'Privacy and permissions', hint: 'Location, journeys', icon: MapPin, page: () => <Section title="Privacy and permissions" icon={MapPin} footer="Your location is used only while Driving Mode is on, or for detection while Hobbay is open. It is never sent anywhere. To allow it for one visit only, choose that when your browser asks."><Location /><Row label="Microphone" desc="Opens only when you tap Bobo in the landscape cockpit, for one request. Your browser turns the speech into words, and may use its maker’s service for that. Listening for the name “Bobo” is set under Assistant."><Status tone="good">Only when tapped</Status></Row><Journeys /></Section> },
  { id: 'advanced', label: 'Advanced', hint: 'Where speed and direction come from', icon: Settings2, page: () => <Section title="Advanced" icon={Settings2}><Flag k="useHeading" label="Use the device’s direction" desc="Off: the direction is worked out from your positions, which is slower to react." /><Flag k="estimateSpeed" label="Work out the speed when the device gives none" desc="Off: the dashboard shows -- unless the device measures speed itself." /></Section> },
  { id: 'reset', label: 'Reset settings', hint: 'Back to the defaults', icon: RotateCcw, page: () => <Reset /> },
]
const Detection = () => { const p = useDrivePrefs(), off = !p.detect; return <Section title="Automatic detection" icon={Radar} description="Hobbay looks for the steady speed of a car. It can’t tell a car from a bus, a train or a fast bicycle, so it only ever makes a guess." footer="It works only while Hobbay is open on screen and location is already allowed. A web app can’t watch in the background.">
  <Flag k="detect" label="Notice car journeys" desc="What happens then is chosen under Activation." />
  {!off && <><Pick k="sensitivity" label="Sensitivity" desc={{ low: 'From about 32 km/h.', normal: 'From about 22 km/h.', high: 'From about 15 km/h; more false alarms.' }[p.sensitivity]} of={LEVELS} /><Slide k="hold" label="Steady movement needed" min={10} max={120} by={5} unit="s" /><Flag k="ignoreWalking" label="Ignore walking" desc="Slower than about 9 km/h doesn’t count as movement." /></>}
  <Location /></Section> }
const Appearance = () => { const p = useDrivePrefs(); return <Section title="Dashboard appearance" icon={Palette}>
  <DayNight />
  {p.theme === 'auto' && (['dayFrom', 'nightFrom'] as const).map((k) => <Row key={k} label={k === 'dayFrom' ? 'Day begins' : 'Night begins'}><input type="time" aria-label={k === 'dayFrom' ? 'Day begins' : 'Night begins'} value={p[k]} onChange={(e) => { if (e.target.value) set({ [k]: e.target.value }) }} className={`${fieldClass} !w-auto`} /></Row>)}
  <Slide k="brightness" label="Dashboard brightness" desc="Dims the dashboard only. The screen’s own brightness is set on your device." min={50} max={100} by={5} unit="%" />
  <Pick k="accent" label="Accent colour" of={[{ value: 'blue', label: 'Blue' }, { value: 'teal', label: 'Teal' }, { value: 'amber', label: 'Amber' }, { value: 'rose', label: 'Rose' }, { value: 'white', label: 'White' }]} /><Pick k="ring" label="Speed ring" of={[{ value: 'line', label: 'Fine' }, { value: 'bold', label: 'Bold' }, { value: 'dashes', label: 'Segments' }]} /><Pick k="glow" label="Light" of={[{ value: 'calm', label: 'Calm' }, { value: 'normal', label: 'Normal' }, { value: 'vivid', label: 'Vivid' }]} />
  <Pick k="background" label="Background" of={[{ value: 'navy', label: 'Navy' }, { value: 'black', label: 'Black' }, { value: 'graphite', label: 'Graphite' }]} /><Pick k="type" label="Speed figures" of={[{ value: 'strong', label: 'Strong' }, { value: 'light', label: 'Light' }, { value: 'digital', label: 'Digital' }]} /></Section> }
const Music = () => { const p = useDrivePrefs(); return <Section title="Music" icon={ListMusic}><Flag k="resume" label="Play music when a journey starts" desc="Off: nothing plays until you press Play. On: it goes on with your last song, or with the choice below." /><MusicChoice label="Music for driving" desc="Also a button in the dashboard’s music panel." value={p} none="Nothing chosen" onPick={(v) => set(v)} />
    <Flag k="player" label="Show the player on the dashboard" /><Flag k="art" label="Show cover pictures" disabled={!p.player} /><Flag k="ambience" label="Road light follows the music" desc="A soft change of light with the song’s mood." />{p.ambience && <Pick k="ambienceLevel" label="How strongly" of={LEVELS} />}</Section> }

/** Settings → Driving Mode: a list of short pages, each with the live preview where it helps. */
export function DrivingSettings() {
  const [params] = useSearchParams(), part = PARTS.find((x) => x.id === params.get('p')), p = useDrivePrefs(), nav = useNavigate()
  if (part) return <><Link to="/settings?s=driving" replace className="-mt-3 inline-flex min-h-10 items-center gap-1 text-[14px] font-medium text-accent"><ChevronLeft size={17} />Driving Mode</Link>{part.preview && <Preview />}{part.page()}</>
  const status: Record<string, string> = { display: { auto: 'Automatic', upright: 'Portrait only', wide: 'Landscape' }[p.layout], studio: nameOf(vehicle(p.vehicle)), general: p.enabled ? 'On' : 'Off', detection: p.detect ? 'On' : 'Off', activation: { manual: 'By hand', suggest: 'Suggest', auto: 'Open it' }[p.activation], speed: p.unit === 'mph' ? 'mph' : 'km/h', profiles: PROFILES.find((x) => x.id === p.profile)?.label ?? 'None' }
  return <>
    <Section title="Driving Mode" icon={CarFront} description="A car-style dashboard with GPS speed, trip distance, a simulated wheel and road, music and Bobo.">
      <Flag k="enabled" label="Enable Driving Mode" />
      <Actions><Button className="set-btn" variant="primary" disabled={!p.enabled} onClick={() => { if (!p.ask) startDrive(); nav('/drive') }}>Open Driving Mode</Button></Actions>
    </Section>
    <Section title="Settings">{PARTS.map((x) => <NavRow key={x.id} to={`/settings?s=driving&p=${x.id}`} icon={x.icon} label={x.label} desc={x.hint} status={status[x.id]} />)}</Section>
    <p className="flex gap-2 px-1 text-[12.5px] leading-relaxed text-muted"><Info size={15} className="mt-0.5 shrink-0" />Speed is an estimate from GPS. Always trust the car’s own instruments, and set things up before you drive off.</p>
  </>
}
