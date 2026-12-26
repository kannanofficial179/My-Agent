/**
 * Driving Mode's one controller. A journey runs from Start to Exit: it holds the only location watch, the trip, the screen's wake lock and the
 * choices, and lets go of all of them on Exit. Pages only read from it. Positions are used in memory and thrown away; what is kept, on this
 * device only, is how far the journey went. Nothing about it is sent anywhere.
 */
import { create } from 'zustand'
import { useAuth } from '@/lib/auth'
import { useApp } from '@/store/app'
import { saveSettings } from '@/settings/save'
import { createTracker, type Fix, type Motion, type Tracker } from './motion'
import { cleanPrefs, DRIVE, inForce, trackerOptions, type DrivePrefs } from './prefs'

export type Gear = 'P' | 'R' | 'N' | 'D'
export type Access = 'unknown' | 'asking' | 'allowed' | 'denied' | 'unsupported'
interface State {
  active: boolean; access: Access; motion: Motion; startedAt: number | null
  /** The journey's time on the road counts from here: breaks between two stretches are left out. */ since: number | null
  /** Only ever chosen by hand: a web page can't know the gearbox. */ gear: Gear | null
  /** "I'm parked", said by the person for this stop. Movement takes it back. */ parked: boolean
  suggested: boolean
  /** Development only: a made-up drive is running, and the dashboard says so. */ simulated: boolean
}
const EMPTY: Motion = createTracker().look(0)
const TRIP = 'hobbay-drive-trip', HISTORY = 'hobbay-drive-history', LAST = 'hobbay-drive-last'
const read = <T,>(k: string): Partial<T> => { try { return JSON.parse(localStorage.getItem(k) ?? '{}') as Partial<T> } catch { return {} } }
const write = (k: string, v: unknown) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)) } catch { /* storage unavailable: the journey still works, it just isn't remembered */ } }
const who = () => useAuth.getState().user?.uid ?? 'device', mine = () => `${TRIP}:${who()}`

// the choices live in the app's settings; the last cleaned copy is reused while they haven't changed
let rawPrefs: unknown, cleaned: DrivePrefs = DRIVE
const prefsOf = (raw: unknown) => { if (raw !== rawPrefs) { rawPrefs = raw; cleaned = cleanPrefs(raw) } return cleaned }
export const drivePrefs = () => prefsOf(useApp.getState().settings.drive)
export const useDrivePrefs = () => useApp((s) => prefsOf(s.settings.drive))
export const setDrivePrefs = (p: Partial<DrivePrefs>) => saveSettings({ drive: { ...drivePrefs(), ...p } })
export const resetDrivePrefs = () => saveSettings({ drive: {} })

export const useDrive = create<State>(() => ({ active: false, access: 'unknown', motion: EMPTY, startedAt: null, since: null, gear: null, parked: false, suggested: false, simulated: false }))
const get = useDrive.getState, set = useDrive.setState

interface Trip { distance: number; gaps: number; startedAt: number; /** ms on the road */ spent: number; /** the journey was left without Exit, by a refresh or a closed page */ open: boolean }
export const savedTrip = (): Trip | null => { const t = read<Trip>(mine()); return typeof t.distance === 'number' && t.distance >= 0 && typeof t.startedAt === 'number' ? { distance: t.distance, gaps: t.gaps ?? 0, startedAt: t.startedAt, spent: Number.isFinite(t.spent) ? Math.max(0, t.spent!) : 0, open: !!t.open } : null }

const options = () => trackerOptions(inForce(drivePrefs()))
/** This stretch of driving, for the history: a journey can go on over several. */
let legAt = 0, legFrom = 0
let tracker: Tracker = createTracker(), watch: number | null = null, clock: ReturnType<typeof setInterval> | undefined, lock: { release(): Promise<void> } | null = null, kept = 0
const keep = (open = true) => { const s = get(); if (s.simulated) return; if (!drivePrefs().keepTrip) write(mine(), null); else if (s.startedAt) write(mine(), { distance: Math.round(s.motion.distance), gaps: s.motion.gaps, startedAt: s.startedAt, spent: s.since === null ? 0 : Date.now() - s.since, open } satisfies Trip) }

function show(m: Motion) {
  const moving = m.detection === 'LIKELY_DRIVING' || (m.speed !== null && m.speed > 6)
  set({ motion: m, ...(moving && get().parked ? { parked: false } : {}) })
  if (get().active && Date.now() - kept > 10_000) { kept = Date.now(); keep() }
}
const toFix = (p: GeolocationPosition): Fix => ({ at: p.timestamp, lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed, heading: p.coords.heading })
function listen(o: PositionOptions) {
  hush()
  watch = navigator.geolocation.watchPosition((p) => { if (get().access !== 'allowed') set({ access: 'allowed' }); show(tracker.push(toFix(p))) },
    (e) => { if (e.code === e.PERMISSION_DENIED) { hush(); set({ access: 'denied', motion: { ...tracker.look(Date.now()), signal: 'none', speed: null } }) } }, o)
  clock = setInterval(() => { const m = tracker.look(Date.now()), was = get().motion; if (m.signal !== was.signal || m.speed !== was.speed || m.turn !== was.turn || m.detection !== was.detection) show(m) }, 1000)
}
function hush() { if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; clearInterval(clock) }

/** Keeps the screen on while the dashboard is in front. The browser takes it back whenever the page is hidden. */
export async function stayAwake(on: boolean) {
  if (!on) { const l = lock; lock = null; await l?.release().catch(() => undefined); return }
  if (lock || document.hidden) return
  try { lock = await (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null } catch { /* battery saver, or not supported */ }
}
/** The chosen look, by hand: it holds for the profile in use too, if that has a look of its own. */
export const setLook = (theme: DrivePrefs['theme']) => { const p = drivePrefs(), x = p.profile && p.profiles[p.profile].theme ? p.profile : ''; return setDrivePrefs({ theme, ...(x ? { profiles: { ...p.profiles, [x]: { ...p.profiles[x], theme } } } : {}) }) }
/** Starts, or goes on with, a journey. The browser asks for the location here, and only here. True if it began now. */
export function startDrive(): boolean {
  if (get().active || !drivePrefs().enabled) return false
  const old = savedTrip(); hush(); tracker = createTracker(old ?? {}, options)
  set({ active: true, suggested: false, parked: false, gear: drivePrefs().remember ? read<{ gear: Gear }>(LAST).gear ?? null : null, startedAt: old?.startedAt ?? Date.now(), since: Date.now() - (old?.spent ?? 0), motion: tracker.look(Date.now()) })
  if (!('geolocation' in navigator)) { set({ access: 'unsupported' }); return true }
  legAt = Date.now(); legFrom = old?.distance ?? 0; set({ access: 'asking' }); listen({ enableHighAccuracy: true, maximumAge: 1000, timeout: 20_000 }); keep(); return true
}
export function stopDrive() {
  if (!get().active) return
  const s = get(), begun = legAt; keep(false); if (drivePrefs().history && !s.simulated && s.startedAt && s.motion.distance - legFrom >= 100) write(`${HISTORY}:${who()}`, { list: [{ from: begun, to: Date.now(), distance: Math.round(s.motion.distance - legFrom) }, ...journeys()].slice(0, 100) })
  if (drivePrefs().remember) write(LAST, { gear: s.gear }); hush(); void stayAwake(false); tracker = createTracker()
  set({ active: false, motion: EMPTY, startedAt: null, since: null, gear: null, parked: false, simulated: false, access: get().access === 'asking' ? 'unknown' : get().access }); snooze = Date.now() + drivePrefs().cooldown * 60_000; void lookOut()
}
/** Development only: made-up fixes instead of the phone's. The saved trip and the history are left alone. */
export function simulate(next: (() => Fix | null) | null) {
  hush(); tracker = createTracker({}, options); set({ simulated: !!next, motion: tracker.look(Date.now()) })
  if (next) clock = setInterval(() => { const f = next(); show(f ? tracker.push({ ...f, at: Date.now() }) : tracker.look(Date.now())) }, 1000)
}
/** The only thing that sets the trip to zero. */
export function newJourney() { legAt = Date.now(); legFrom = 0; const m = tracker.newJourney(); set({ startedAt: Date.now(), since: Date.now(), motion: { ...get().motion, distance: m.distance, gaps: m.gaps } }); keep() }
/** Journeys kept only when that is switched on: when, and how far. Never where. */
export interface Journey { from: number; to: number; distance: number }
export const journeys = (): Journey[] => (read<{ list: Journey[] }>(`${HISTORY}:${who()}`).list ?? []).filter((j) => Number.isFinite(j?.from) && Number.isFinite(j?.distance))
export const clearJourneys = () => write(`${HISTORY}:${who()}`, null)
export const setGear = (gear: Gear | null) => set({ gear })
export const setParked = (parked: boolean) => set({ parked })

// ---------------------------------------------------------------- noticing a journey

let snooze = 0, out = 0
const looking = () => { const p = drivePrefs(); return p.enabled && p.detect && p.activation !== 'manual' }
/** While the app is open, and only where the location was already allowed: a slow, low-power look at whether this is a car journey. It never asks and never opens anything. */
export async function lookOut() {
  const my = ++out; if (get().active) return
  hush(); set({ suggested: false }); if (!looking() || !('geolocation' in navigator) || document.hidden) return
  try { if ((await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return } catch { return }
  if (my !== out || get().active) return
  tracker = createTracker({}, options); listen({ enableHighAccuracy: false, maximumAge: 10_000, timeout: 60_000 })
}
export const dismissSuggestion = () => { snooze = Date.now() + drivePrefs().cooldown * 60_000; set({ suggested: false }) }
useDrive.subscribe((s, p) => { if (!s.active && s.motion !== p.motion && s.motion.detection === 'LIKELY_DRIVING' && !s.suggested && Date.now() > snooze && looking()) set({ suggested: true }) })

/** Started once by the app. */
export function startDriveWatch(): () => void {
  const vis = () => { if (get().active) { if (document.hidden) keep() } else if (document.hidden) { out++; hush() } else void lookOut() }
  const bye = () => { if (get().active) keep() }
  document.addEventListener('visibilitychange', vis); window.addEventListener('pagehide', bye); void lookOut()
  let was = looking(); const off = useApp.subscribe(() => { const now = looking(); if (now !== was) { was = now; if (!get().active) void lookOut() } if (get().active && !drivePrefs().enabled) stopDrive() })
  return () => { off(); document.removeEventListener('visibilitychange', vis); window.removeEventListener('pagehide', bye); out++; if (!get().active) hush() }
}

// ---------------------------------------------------------------- what the rest of the app asks

/**
 * May a video be on screen? Not while a journey is on, unless the person said they are parked, and not while this looks like driving.
 * Speed 0 alone never counts as parked: a red light looks the same.
 */
export const videoAllowed = (s: Pick<State, 'active' | 'parked' | 'motion'>) => (s.active ? s.parked : s.motion.detection !== 'LIKELY_DRIVING')

useAuth.subscribe((s, p) => { if (s.user?.uid !== p.user?.uid && p.user) stopDrive() })
