/** Every Driving Mode choice, with its default and its limits. Stored inside the app's one settings record, so it is saved, synced and restored like the rest. */
import type { Mode } from '@/music/mood'
import type { TrackerOptions } from './motion'
import { isColour, LOOK, STUDIO, type Look } from './studio/options'

export const CHOICES = {
  activation: ['manual', 'suggest', 'auto'], sensitivity: ['low', 'normal', 'high'], theme: ['auto', 'day', 'night', 'system'], accent: ['blue', 'amber', 'teal', 'rose', 'white'], ring: ['line', 'bold', 'dashes'], glow: ['calm', 'normal', 'vivid'],
  background: ['navy', 'black', 'graphite'], type: ['strong', 'light', 'digital'], unit: ['kmh', 'mph'], pace: ['gentle', 'normal', 'quick'], level: ['low', 'normal', 'high'],
  layout: ['auto', 'upright', 'wide'], wideStyle: ['full', 'minimal', 'music'],
} as const
type C = typeof CHOICES
export type Level = C['level'][number]
export type ProfileId = 'morning' | 'night' | 'highway' | 'long' | 'relaxed' | 'energetic'
/** '' means "leave it as it is in the main settings". */
export interface Profile { playlist: string; mood: '' | Mode; theme: '' | C['theme'][number]; ambience: '' | 'off' | Level }
/** A saved look of the vehicle and the cockpit. */
export interface Design { id: string; name: string; look: Look; made: number; changed: number }
export interface DrivePrefs extends Look {
  enabled: boolean; home: boolean; ask: boolean; remember: boolean
  detect: boolean; sensitivity: C['sensitivity'][number]; /** seconds */ hold: number; /** minutes */ cooldown: number; ignoreWalking: boolean; useHeading: boolean; estimateSpeed: boolean
  activation: C['activation'][number]
  theme: C['theme'][number]; dayFrom: string; nightFrom: string; /** percent */ brightness: number; accent: C['accent'][number]; ring: C['ring'][number]; glow: C['glow'][number]; background: C['background'][number]; type: C['type'][number]
  unit: C['unit'][number]; ringMoves: boolean; pace: C['pace'][number]; showGear: boolean; showCompass: boolean; showTrip: boolean; showAccuracy: boolean; showLimit: boolean
  steering: boolean; road: boolean; depth: Level; response: Level; smoothing: Level; roadPace: Level; still: boolean
  /** which way round the dashboard is: by the screen's shape, always upright, or always the wide cockpit */ layout: C['layout'][number]; wideStyle: C['wideStyle'][number]; dialSize: Level; sceneSize: Level; helmSize: Level; widePanel: boolean; wideBar: boolean; wideMotion: Level
  resume: boolean; playlist: string; mood: '' | Mode; art: boolean; player: boolean; ambience: boolean; ambienceLevel: Level
  profile: '' | ProfileId; profiles: Record<ProfileId, Profile>
  videoSound: boolean; simple: boolean; quiet: boolean
  keepTrip: boolean; history: boolean
  favourites: string[]; /** vehicles, latest first */ recent: string[]; designs: Design[]
}
const plain: Profile = { playlist: '', mood: '', theme: '', ambience: '' }
export const PROFILES: { id: ProfileId; label: string }[] = [{ id: 'morning', label: 'Morning Drive' }, { id: 'night', label: 'Night Drive' }, { id: 'highway', label: 'Highway' }, { id: 'long', label: 'Long Journey' }, { id: 'relaxed', label: 'Relaxed Drive' }, { id: 'energetic', label: 'Energetic Drive' }]
export const DRIVE: DrivePrefs = {
  enabled: true, home: true, ask: true, remember: true,
  detect: true, sensitivity: 'normal', hold: 15, cooldown: 20, ignoreWalking: true, useHeading: true, estimateSpeed: true, activation: 'suggest',
  theme: 'auto', dayFrom: '06:15', nightFrom: '18:15', brightness: 100, accent: 'blue', ring: 'line', glow: 'normal', background: 'navy', type: 'strong',
  unit: 'kmh', ringMoves: true, pace: 'normal', showGear: true, showCompass: true, showTrip: true, showAccuracy: true, showLimit: true,
  steering: true, road: true, depth: 'normal', response: 'normal', smoothing: 'normal', roadPace: 'normal', still: false,
  layout: 'auto', wideStyle: 'full', dialSize: 'normal', sceneSize: 'normal', helmSize: 'normal', widePanel: true, wideBar: true, wideMotion: 'normal',
  resume: false, playlist: '', mood: '', art: true, player: true, ambience: true, ambienceLevel: 'normal',
  profile: '', profiles: { morning: { ...plain, mood: 'feelgood', theme: 'day' }, night: { ...plain, mood: 'melody', theme: 'night', ambience: 'low' }, highway: { ...plain, mood: 'travel' }, long: { ...plain, ambience: 'low' }, relaxed: { ...plain, mood: 'relax', ambience: 'low' }, energetic: { ...plain, mood: 'mass', ambience: 'high' } },
  videoSound: true, simple: false, quiet: true, keepTrip: true, history: false,
  ...LOOK, favourites: [], recent: [], designs: [],
}
const OF: Partial<Record<keyof DrivePrefs, readonly string[]>> = { ...STUDIO, activation: CHOICES.activation, sensitivity: CHOICES.sensitivity, theme: CHOICES.theme, accent: CHOICES.accent, ring: CHOICES.ring, glow: CHOICES.glow, background: CHOICES.background, type: CHOICES.type, unit: CHOICES.unit, pace: CHOICES.pace, depth: CHOICES.level, response: CHOICES.level, smoothing: CHOICES.level, roadPace: CHOICES.level, ambienceLevel: CHOICES.level, layout: CHOICES.layout, wideStyle: CHOICES.wideStyle, dialSize: CHOICES.level, sceneSize: CHOICES.level, helmSize: CHOICES.level, wideMotion: CHOICES.level }
const BETWEEN: Partial<Record<keyof DrivePrefs, [number, number]>> = { hold: [10, 120], cooldown: [5, 240], brightness: [50, 100] }

const LOOKS = Object.keys(LOOK) as (keyof Look)[]
/** Just the look, out of everything chosen. */
export const lookOf = (p: DrivePrefs): Look => Object.fromEntries(LOOKS.map((k) => [k, p[k]])) as unknown as Look
const words = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 60) : [])
const designs = (v: unknown): Design[] => (Array.isArray(v) ? v : []).filter((d: Partial<Design>) => d && typeof d.id === 'string' && typeof d.name === 'string').slice(0, 40).map((d: Design) => ({ id: d.id, name: d.name.slice(0, 40), look: lookOf(cleanPrefs({ ...d.look })), made: +d.made || 0, changed: +d.changed || 0 }))
/** What was stored may be old, partial or damaged: anything that isn't valid becomes its default. */
export function cleanPrefs(raw: unknown): DrivePrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, out = { ...DRIVE } as Record<string, unknown>
  for (const k of Object.keys(DRIVE) as (keyof DrivePrefs)[]) {
    const v = r[k]; if (v === undefined || typeof v !== typeof DRIVE[k]) continue
    if (k === 'designs') { out[k] = designs(v); continue }
    if (k === 'favourites' || k === 'recent') { out[k] = words(v); continue }
    if ((k === 'colour' || k === 'roof') && !isColour(v as string)) continue
    if (k === 'profiles') { out[k] = Object.fromEntries(PROFILES.map(({ id }) => { const p = (v as Record<string, Partial<Profile>> | null)?.[id]; return [id, { ...DRIVE.profiles[id], ...(p && typeof p === 'object' ? Object.fromEntries(Object.entries(p).filter(([n, x]) => n in plain && typeof x === 'string')) : {}) }] })); continue }
    if (k === 'profile' && v !== '' && !PROFILES.some((p) => p.id === v)) continue
    if (OF[k] && !OF[k].includes(v as string)) continue
    if ((k === 'dayFrom' || k === 'nightFrom') && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v as string)) continue
    const b = BETWEEN[k]; out[k] = b ? (Number.isFinite(v) ? Math.min(b[1], Math.max(b[0], v as number)) : DRIVE[k]) : v
  }
  return out as unknown as DrivePrefs
}
/** The choices in force: the main ones, with the chosen profile's laid over them. */
export function inForce(p: DrivePrefs): DrivePrefs {
  const x = p.profile ? p.profiles[p.profile] : null; if (!x) return p
  return { ...p, ...(x.playlist || x.mood ? { playlist: x.playlist, mood: x.mood } : {}), ...(x.theme ? { theme: x.theme } : {}), ...(x.ambience === 'off' ? { ambience: false } : x.ambience ? { ambience: true, ambienceLevel: x.ambience } : {}) }
}

const mins = (s: string) => +s.slice(0, 2) * 60 + +s.slice(3)
export function isNight(p: Pick<DrivePrefs, 'theme' | 'dayFrom' | 'nightFrom'>, now: Date, systemDark: boolean): boolean {
  if (p.theme !== 'auto') return p.theme === 'system' ? systemDark : p.theme === 'night'
  const t = now.getHours() * 60 + now.getMinutes(), day = mins(p.dayFrom), night = mins(p.nightFrom)
  return day === night ? false : day < night ? t < day || t >= night : t >= night && t < day
}
/** What the choices mean for the movement logic. */
export const trackerOptions = (p: DrivePrefs): TrackerOptions => ({ useHeading: p.useHeading, estimateSpeed: p.estimateSpeed, fast: { low: 32, normal: 22, high: 15 }[p.sensitivity], hold: p.hold * 1000, walk: p.ignoreWalking ? 9 : 4, soft: { low: 0.8, normal: 1.6, high: 3.2 }[p.smoothing] })
/** How long a journey has been going, in words: "4 min", "1 h 05". */
export const lasted = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60_000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` }
export const inUnit = (kmh: number, u: DrivePrefs['unit']) => (u === 'mph' ? kmh / 1.609344 : kmh)
export const UNIT = { kmh: 'km/h', mph: 'mph' } as const
export const wayIn = (metres: number, u: DrivePrefs['unit']) => { const d = metres / (u === 'mph' ? 1609.344 : 1000); return `${d < 10 ? d.toFixed(2) : d.toFixed(1)} ${u === 'mph' ? 'mi' : 'km'}` }
