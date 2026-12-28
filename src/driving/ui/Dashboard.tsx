import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronUp, Clock, Heart, ListMusic, Moon, Pause, Play, Settings2, SkipBack, SkipForward, Sun, Volume2, WifiOff, X, Satellite } from 'lucide-react'
import { SongRing } from '@/components/Loader'
import { getTrack, listPlaylists, toggleFavourite } from '@/music/library'
import { classifyMood, modeLabel } from '@/music/mood'
import { usePlayer } from '@/music/player'
import { Artwork, useOnline } from '@/music/ui/parts'
import { startMusic } from '../music'
import { inForce, isNight, PROFILES, wayIn, type DrivePrefs, type ProfileId } from '../prefs'
import { newJourney, setDrivePrefs, setGear, setLook, setParked, startDrive, stayAwake, stopDrive, useDrive, useDrivePrefs } from '../store'
import { Cockpit, dressed } from './Cockpit'
import { Talk } from './Talk'

/** The test drive exists in development only; the published app doesn't even contain it. */
const SimPanel = import.meta.env.DEV ? lazy(() => import('./SimPanel')) : null
export const STYLES: { value: DrivePrefs['wideStyle']; label: string }[] = [{ value: 'full', label: 'Full Cockpit' }, { value: 'minimal', label: 'Minimal Drive' }, { value: 'music', label: 'Music Atmosphere' }]
const LOOKS: [DrivePrefs['theme'], string][] = [['day', 'Day'], ['auto', 'By time'], ['night', 'Night'], ['system', 'Like device']]
const MOOD = { mass: 'lively', kuthu: 'lively', party: 'lively', workout: 'lively', motivation: 'lively', melody: 'gentle', romantic: 'gentle', sad: 'gentle', relax: 'soft', sleep: 'soft', devotional: 'soft', focus: 'still', instrumental: 'still' } as const

export function useSystemDark() {
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => { const q = matchMedia('(prefers-color-scheme: dark)'), on = () => setDark(q.matches); q.addEventListener('change', on); return () => q.removeEventListener('change', on) }, [])
  return dark
}

/** Which way round the dashboard goes: by the screen's shape, unless one is chosen. Nothing locks the phone's own rotation; "always wide" on an upright phone is drawn sideways. */
export function useWide(layout: DrivePrefs['layout']) {
  const read = () => ({ broad: matchMedia('(min-aspect-ratio: 5/4)').matches, tall: matchMedia('(orientation: portrait)').matches }), [s, set] = useState(read)
  useEffect(() => { const l = [matchMedia('(min-aspect-ratio: 5/4)'), matchMedia('(orientation: portrait)')], on = () => set(read()); on(); l.forEach((q) => q.addEventListener('change', on)); return () => l.forEach((q) => q.removeEventListener('change', on)) }, [])
  return { wide: layout === 'wide' || (layout === 'auto' && s.broad), turned: layout === 'wide' && s.tall }
}

export function Dashboard() {
  const { active, access, motion: m, gear, parked, simulated, since } = useDrive(), raw = useDrivePrefs(), p = useMemo(() => inForce(raw), [raw]), online = useOnline(), nav = useNavigate(), [sheet, setSheet] = useState<'' | 'music' | 'more'>(''), [now, setNow] = useState(() => new Date()), [test, setTest] = useState(false)
  const track = usePlayer((s) => s.queue[s.index] ?? null), status = usePlayer((s) => s.status), night = isNight(p, now, useSystemDark()), { wide, turned } = useWide(p.layout), bar = wide ? p.wideBar : p.player
  const mood = useMemo(() => (track && status === 'playing' ? MOOD[classifyMood(track)[0]?.mode as keyof typeof MOOD] ?? null : null), [track, status])
  // a music video on screen is put away; music only starts if the person switched that on in Settings
  useEffect(() => { const began = startDrive(), pl = usePlayer.getState(); if (pl.fullscreen) pl.setFullscreen(false); if (pl.showVideo) pl.setShowVideo(false); if (began && p.resume) void startMusic(p) }, [])
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 5000); return () => clearInterval(t) }, [])
  useEffect(() => { const on = () => void stayAwake(!document.hidden); on(); document.addEventListener('visibilitychange', on); return () => { document.removeEventListener('visibilitychange', on); void stayAwake(false) } }, [])
  const exit = useCallback(() => { stopDrive(); nav('/', { replace: true }) }, [nav])
  // Bobo, or anything else, ended the journey
  const was = useRef(false); useEffect(() => { if (active) was.current = true; else if (was.current) nav('/', { replace: true }) }, [active, nav])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && sheet) setSheet('') }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [sheet])

  const off = !simulated && (access === 'denied' || access === 'unsupported')
  const gps = simulated ? 'SIMULATION' : off ? 'Location off' : m.signal === 'good' ? 'GPS' : m.signal === 'poor' ? 'Weak GPS' : access === 'asking' ? 'Waiting for GPS' : 'No GPS'
  // day → night → by time of day, one press each
  const next = p.theme === 'day' ? 'night' : p.theme === 'night' ? 'auto' : 'day', look = p.theme === 'day' ? 'Day look' : p.theme === 'night' ? 'Night look' : p.theme === 'auto' ? 'Look by time of day' : 'Look like the device'
  return createPortal(
    <div className="dash" role="dialog" aria-modal="true" aria-label="Driving Mode" data-testid="dash" data-signal={m.signal} data-turned={turned || undefined} {...dressed(p, night, wide)}>
      <header className="dash-top">
        <span className="shrink-0 whitespace-nowrap text-[17px] font-semibold tabular-nums max-[380px]:text-[15px] text-[var(--d-ink)]" data-testid="dash-time">{now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
        <span className="flex min-w-0 items-center gap-1.5" role="status" data-testid="dash-gps"><Satellite size={15} className={`shrink-0 ${m.signal === 'good' && !simulated ? 'text-[var(--d-lit)]' : 'text-[var(--d-warn)]'}`} /><span className={`truncate ${simulated ? 'font-bold text-[var(--d-warn)]' : ''}`}>{gps}{p.showAccuracy && !simulated && m.signal !== 'none' && m.accuracy !== null ? ` ±${Math.round(m.accuracy)} m` : ''}</span></span>
        {!online && <span role="img" aria-label="Offline"><WifiOff size={16} className="text-[var(--d-warn)]" /></span>}
        {wide && <span className="relative"><Talk /></span>}
        {wide && raw.profile && <span className="wide-profile">{PROFILES.find((x) => x.id === raw.profile)?.label}</span>}
        <button onClick={() => void setLook(next)} aria-label={`${look}. Change`} data-testid="dash-look" className={`dash-round !h-11 !w-11 text-[var(--d-ink)] ${wide ? '' : 'ml-auto'}`}>{p.theme === 'day' ? <Sun size={19} /> : p.theme === 'night' ? <Moon size={19} /> : <span className="relative">{night ? <Moon size={19} /> : <Sun size={19} />}<Clock size={10} strokeWidth={3} className="absolute -bottom-1 -right-1.5" /></span>}</button>
        <button onClick={() => setSheet('more')} aria-label="Driving options" className="dash-round -ml-1.5 !h-11 !w-11 text-[var(--d-ink)]"><Settings2 size={19} /></button>
        <button onClick={exit} className="h-11 shrink-0 rounded-full bg-[var(--d-card)] px-4 font-medium text-[var(--d-ink)]" aria-label="Exit Driving Mode">Exit</button>
      </header>
      <Cockpit motion={m} p={p} night={night} mood={mood} gear={gear} onGear={setGear} off={off} wide={wide} time={since === null ? null : now.getTime() - since} />
      {off && <div role="alert" className="absolute inset-x-4 bottom-[96px] z-[4] mx-auto max-w-sm rounded-2xl bg-[#1d2436] p-4 text-center text-[14px] shadow-2xl"><p>{access === 'denied' ? 'Location is switched off for Hobbay, so there is no speed or distance. Allow it in your browser’s site settings, then try again.' : 'This browser can’t share its location, so there is no speed or distance.'}</p>{access === 'denied' && <button onClick={() => { was.current = false; stopDrive(); startDrive() }} className="mt-3 h-11 rounded-full bg-white/15 px-5 font-medium">Try again</button>}</div>}

      {bar && <Media p={p} wide={wide} open={() => setSheet('music')} />}
      {sheet && <div className="absolute inset-0 z-[9] bg-black/45" onClick={() => setSheet('')} />}
      {sheet === 'music' && <MusicSheet p={p} close={() => setSheet('')} />}
      {sheet === 'more' && <div className="dash-sheet" role="dialog" aria-label="Driving options">
        <SheetHead title="Journey" close={() => setSheet('')} />
        <p className="text-[14px] text-[var(--d-dim)]"><b className="text-[22px] font-semibold text-[var(--d-ink)]">{wayIn(m.distance, p.unit)}</b> on this journey, worked out from GPS. Tunnels and weak signal are left out{m.gaps > 0 ? `: ${m.gaps} ${m.gaps === 1 ? 'stretch is' : 'stretches are'} missing so far` : ''}. It is not the car’s own counter.</p>
        <button onClick={newJourney} className="mt-3 h-12 w-full rounded-2xl bg-[var(--d-card)] text-[15px] font-medium">Start a new journey from 0</button>
        <h3 className="mb-2 mt-4 text-[13px] text-[var(--d-dim)]">Look</h3>
        <div role="radiogroup" aria-label="Dashboard look" className="flex flex-wrap gap-2">{LOOKS.map(([id, label]) => <Chip key={id} on={p.theme === id} pick={() => void setLook(id)}>{label}</Chip>)}</div>
        {wide && <><h3 className="mb-2 mt-4 text-[13px] text-[var(--d-dim)]">Cockpit</h3><div role="radiogroup" aria-label="Cockpit style" className="flex flex-wrap gap-2">{STYLES.map(({ value, label }) => <Chip key={value} on={p.wideStyle === value} pick={() => void setDrivePrefs({ wideStyle: value })}>{label}</Chip>)}</div></>}
        <h3 className="mb-2 mt-4 text-[13px] text-[var(--d-dim)]">Driving profile</h3>
        <ProfileChips value={raw.profile} />
        <div className="mt-4 rounded-2xl bg-[var(--d-card)] p-4"><p className="text-[15px] font-medium">Videos</p><p className="mt-1 text-[13.5px] text-[var(--d-dim)]">{parked ? 'Allowed until the car moves again.' : 'Videos stay hidden during a journey. A speed of 0 doesn’t mean parked, so Hobbay asks you.'}</p>
          <button disabled={(m.speed ?? 0) > 3} onClick={() => { if (parked) setParked(false); else { setParked(true); nav('/streaming') } }} className="mt-3 h-12 w-full rounded-2xl border border-[var(--d-faint)] text-[15px] font-medium disabled:opacity-40">{(m.speed ?? 0) > 3 ? 'Not while moving' : parked ? 'Hide videos again' : 'I’m safely parked. Open videos'}</button></div>
        <Link to="/settings?s=driving" className="mt-4 flex h-12 items-center justify-center rounded-2xl bg-[var(--d-card)] text-[15px] font-medium">All Driving Mode settings</Link>
        <p className="mt-4 text-[12.5px] leading-relaxed text-[var(--d-dim)]">Speed is an estimate from GPS; trust the car’s own instruments. The gears are a simulation. The steering wheel, the road and the car follow your direction of travel, not the real wheel. There is no speed-limit source, so none is shown.</p>
        {SimPanel && <button onClick={() => { setTest(!test); setSheet('') }} className="mt-4 h-12 w-full rounded-2xl border border-dashed border-[var(--d-warn)] text-[14px] text-[var(--d-warn)]">{test ? 'End the test drive' : 'Test drive (development only, made-up data)'}</button>}
      </div>}
      {SimPanel && test && <div className="absolute inset-x-3 top-[52px] z-[5]"><Suspense fallback={null}><SimPanel /></Suspense></div>}
    </div>, document.body)
}

const Chip = ({ on, pick, children }: { on: boolean; pick: () => void; children: React.ReactNode }) => <button role="radio" aria-checked={on} onClick={pick} className={`h-11 rounded-full px-4 text-[14px] font-medium ${on ? 'bg-[var(--d-hue)] text-white' : 'bg-[var(--d-card)]'}`}>{children}</button>
export const ProfileChips = ({ value }: { value: '' | ProfileId }) => <div role="radiogroup" aria-label="Driving profile" className="flex flex-wrap gap-2"><Chip on={!value} pick={() => void setDrivePrefs({ profile: '' })}>None</Chip>{PROFILES.map((x) => <Chip key={x.id} on={value === x.id} pick={() => void setDrivePrefs({ profile: x.id })}>{x.label}</Chip>)}</div>

/** Before the first journey: nothing starts, and the location isn't asked for, until this is answered. */
export function StartScreen({ go, leave }: { go: () => void; leave: () => void }) {
  const p = useDrivePrefs(), night = isNight(inForce(p), new Date(), useSystemDark())
  return createPortal(<div className="dash !block" role="dialog" aria-modal="true" aria-label="Start Driving Mode" {...dressed(inForce(p), night)}>
    <div className="mx-auto flex h-full max-w-sm flex-col justify-center gap-5 text-center [@media(max-height:420px)]:max-w-xl [@media(max-height:420px)]:gap-2.5">
      <h1 className="text-[28px] font-semibold tracking-tight">Start Driving Mode?</h1>
      <p className="text-[15px] leading-relaxed text-[var(--d-dim)]">It fills the screen and uses your location to show speed, distance and direction. Your location stays on this device.</p>
      <div><p className="mb-2 text-[13px] text-[var(--d-dim)]">Driving profile</p><div className="[&>div]:justify-center"><ProfileChips value={p.profile} /></div></div>
      <button onClick={go} className="h-14 rounded-full bg-[var(--d-hue)] text-[17px] font-semibold text-white">Start</button>
      <button onClick={leave} className="-mt-2 h-12 rounded-full text-[15px] text-[var(--d-dim)]">Not now</button>
    </div></div>, document.body)
}

const SheetHead = ({ title, close }: { title: string; close: () => void }) => <div className="mb-2 flex items-center justify-between"><h2 className="text-[18px] font-semibold">{title}</h2><button className="dash-round" aria-label="Close" onClick={close}><X size={20} /></button></div>

/** ms as m:ss */
const clock = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
/** The app's one player, seen from the road. The wide cockpit shows it as a stack of covers. */
export function Media({ open, p: d, wide = false }: { open: () => void; p: DrivePrefs; wide?: boolean }) {
  const p = usePlayer(), t = p.queue[p.index] ?? null, playing = p.status === 'playing', done = p.duration > 0 ? Math.min(1, p.position / p.duration) : 0
  if (wide) return (
    <section className="dash-media wide-music" aria-label="Music" data-testid="dash-media">
      <button onClick={open} className="wide-open" aria-label="Open the music panel">
        {d.art && <span className="wide-covers" data-testid="wide-covers">{([-1, 1] as const).map((by) => { const x = t && p.queue[p.index + by]; return <span key={by} className="wide-beside" data-side={by < 0 ? 'l' : 'r'}>{x ? <Artwork track={x} className="h-full w-full" rounded="rounded-[10px]" /> : <i />}</span> })}
          {t ? <Artwork track={t} hd className="wide-art" rounded="rounded-[12px]" /> : <span className="wide-art wide-none"><ListMusic size={34} strokeWidth={1.5} /></span>}</span>}
        <span className="wide-title">{t?.title ?? 'No music chosen'}</span><span className="wide-artist">{t ? t.artist || 'Unknown artist' : 'Tap to pick a mood'}</span>
      </button>
      <div className="wide-line" data-empty={!t || undefined}><span>{t ? clock(p.position) : ''}</span><div role="progressbar" aria-label="Song" aria-valuenow={Math.round(done * 100)}><i style={{ width: `${done * 100}%` }} /></div><span>{t && p.duration > 0 ? clock(p.duration) : ''}</span></div>
      <div className="wide-keys">
        <button className="dash-round" aria-label="Previous song" disabled={!t} onClick={() => void p.prev()}><SkipBack size={21} fill="currentColor" /></button>
        <button className="dash-round" aria-label={playing ? 'Pause' : 'Play'} disabled={!t} onClick={() => void p.toggle()}>{p.status === 'loading' ? <SongRing size={25} /> : playing ? <Pause size={25} fill="currentColor" /> : <Play size={25} fill="currentColor" />}</button>
        <button className="dash-round" aria-label="Next song" disabled={!t} onClick={() => void p.next()}><SkipForward size={21} fill="currentColor" /></button>
      </div>
    </section>
  )
  return (
    <section className="dash-media rounded-[22px] bg-[var(--d-card)] p-1.5" aria-label="Music" data-testid="dash-media">
      <div className="flex items-center gap-1">
        <button onClick={open} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl p-1 text-left" aria-label="Open the music panel">
          {!d.art ? null : t ? <Artwork track={t} className="h-11 w-11 shrink-0" rounded="rounded-xl" /> : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[var(--d-card)]"><ListMusic size={19} /></span>}
          <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium">{t?.title ?? 'No music chosen'}</span><span className="block truncate text-[12px] text-[var(--d-dim)]">{t ? t.artist || 'Unknown artist' : 'Pick a mood'}</span></span><ChevronUp size={16} className="shrink-0 text-[var(--d-dim)] max-sm:hidden" /></button>
        {!d.simple && <button className="dash-round" aria-label="Previous song" disabled={!t} onClick={() => void p.prev()}><SkipBack size={20} fill="currentColor" /></button>}
        <button className="dash-round" aria-label={playing ? 'Pause' : 'Play'} disabled={!t} onClick={() => void p.toggle()}>{p.status === 'loading' ? <SongRing size={23} /> : playing ? <Pause size={23} fill="currentColor" /> : <Play size={23} fill="currentColor" />}</button>
        <button className="dash-round" aria-label="Next song" disabled={!t} onClick={() => void p.next()}><SkipForward size={20} fill="currentColor" /></button>
      </div>
      <div className="mx-2 mb-0.5 mt-1 h-[3px] overflow-hidden rounded-full bg-[var(--d-faint)]" role="progressbar" aria-label="Song" aria-valuenow={Math.round(done * 100)}><div className="h-full rounded-full bg-[var(--d-hue)]" style={{ width: `${done * 100}%` }} /></div>
    </section>
  )
}

function MusicSheet({ close, p: d }: { close: () => void; p: DrivePrefs }) {
  const [mine, setMine] = useState(''); useEffect(() => { let on = true; if (d.playlist) void listPlaylists().then((l) => { if (on) setMine(l.find((x) => x.id === d.playlist)?.name ?? '') }); else setMine(d.mood ? modeLabel(d.mood) : ''); return () => { on = false } }, [d.playlist, d.mood])
  const p = usePlayer(), t = p.queue[p.index] ?? null, [loved, setLoved] = useState(!!t?.favourite), [busy, setBusy] = useState(''), [error, setError] = useState('')
  useEffect(() => { let on = true; setLoved(!!t?.favourite); if (t) void getTrack(t.id).then((x) => { if (on && x) setLoved(!!x.favourite) }); return () => { on = false } }, [t])
  const play = async (mode: string) => { setBusy(mode); setError(''); try { const e = await startMusic(mode === 'mine' ? d : { playlist: '', mood: mode as DrivePrefs['mood'] }, true); if (e) setError(e) } catch { setError('That didn’t work. Please try again.') } finally { setBusy('') } }
  return (
    <div className="dash-sheet" role="dialog" aria-label="Music panel">
      <SheetHead title="Music" close={close} />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Play a mood">{mine && <button disabled={!!busy} onClick={() => void play('mine')} className="flex h-12 items-center gap-2 rounded-full bg-[var(--d-hue)] px-5 text-[15px] font-medium text-white">{busy === 'mine' && <SongRing size={16} plain />}My choice: {mine}</button>}{([['mass', 'Mass'], ['melody', 'Melody'], ['relax', 'Relax'], ['focus', 'Focus']] as const).map(([id, label]) => <button key={id} disabled={!!busy} onClick={() => void play(id)} className="flex h-12 items-center gap-2 rounded-full bg-[var(--d-card)] px-5 text-[15px] font-medium">{busy === id && <SongRing size={15} />}{label}</button>)}</div>
      {error && <p role="alert" className="mt-2 text-[13.5px] text-[var(--d-warn)]">{error}</p>}
      <div className="mt-4 flex items-center gap-3"><Volume2 size={20} className="shrink-0" /><input type="range" min={0} max={100} value={Math.round(p.volume * 100)} onChange={(e) => p.setVolume(+e.target.value / 100)} aria-label="Volume" className="h-11 flex-1 accent-[var(--d-hue)]" /><button className="dash-round" aria-label={loved ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={loved} disabled={!t} onClick={() => { if (t) void toggleFavourite(t.id, !loved).then((x) => { if (x) { setLoved(!!x.favourite); usePlayer.getState().patchTrack(x) } }) }}><Heart size={21} fill={loved ? 'currentColor' : 'none'} /></button></div>
      <h3 className="mb-1 mt-3 text-[13px] text-[var(--d-dim)]">Queue</h3>
      {p.queue.length ? <ul>{p.queue.slice(Math.max(0, p.index), p.index + 12).map((x, i) => <li key={`${x.id}-${i}`}><button onClick={() => void p.jumpTo(p.index + i)} aria-current={i === 0 || undefined} className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-1 text-left"><Artwork track={x} className="h-10 w-10 shrink-0" rounded="rounded-lg" /><span className="min-w-0"><span className={`block truncate text-[14.5px] ${i ? '' : 'font-semibold text-[var(--d-lit)]'}`}>{x.title}</span><span className="block truncate text-[12px] text-[var(--d-dim)]">{x.artist}</span></span></button></li>)}</ul> : <p className="text-[14px] text-[var(--d-dim)]">Nothing is queued. Pick a mood above, or ask Bobo.</p>}
    </div>
  )
}
