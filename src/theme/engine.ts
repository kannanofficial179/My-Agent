/**
 * The one theme engine. A person's choices become design tokens (CSS variables) and a few attributes on the page, so
 * every module follows them without knowing about them. With nothing chosen it sets nothing: the app looks as designed.
 * The stylesheet half is at the end of index.css.
 */
export type ThemeMode = 'light' | 'dark' | 'system'
export type Mode = 'light' | 'dark'
export type AccentId = 'hobbay' | 'ocean' | 'lavender' | 'emerald' | 'rose' | 'sunset' | 'graphite' | 'gold' | 'custom'
export interface Personalization {
  accent: AccentId
  /** Used when `accent` is 'custom'. */
  custom: string
  surface: 'hobbay' | 'neutral' | 'tinted' | 'pure'
  primary: 'ink' | 'accent'
  buttons: 'pill' | 'rounded' | 'square'
  style: 'glass' | 'flat' | 'outline'
  /** Multiplies every corner radius of cards, fields and sheets. */
  corners: number
  iconStyle: 'outline' | 'light' | 'bold' | 'filled'
  iconShape: 'hobbay' | 'circle' | 'rounded' | 'square'
}

export const DEFAULT_PERSONAL: Personalization = { accent: 'hobbay', custom: '#3366cc', surface: 'hobbay', primary: 'ink', buttons: 'pill', style: 'glass', corners: 1, iconStyle: 'outline', iconShape: 'hobbay' }

/** A colour for each theme; `hobbay` is the champagne already in the stylesheet. */
export const ACCENTS: { id: Exclude<AccentId, 'custom'>; name: string; light: string; dark: string }[] = [
  { id: 'hobbay', name: 'Hobbay', light: '#8a6d3b', dark: '#cdb27e' },
  { id: 'ocean', name: 'Ocean Blue', light: '#1d6fa5', dark: '#7cc0ee' },
  { id: 'lavender', name: 'Lavender', light: '#6f5bb5', dark: '#bcaaf0' },
  { id: 'emerald', name: 'Emerald', light: '#23795a', dark: '#7fd1ae' },
  { id: 'rose', name: 'Rose Pink', light: '#b03a6b', dark: '#f0a0c0' },
  { id: 'sunset', name: 'Sunset Orange', light: '#b4531c', dark: '#f5a56b' },
  { id: 'graphite', name: 'Graphite', light: '#4a4d55', dark: '#c3c6ce' },
  { id: 'gold', name: 'Gold', light: '#8c6a12', dark: '#e6c35c' },
]

export const SURFACES: { id: Personalization['surface']; name: string }[] = [
  { id: 'hobbay', name: 'Ivory & graphite' }, { id: 'neutral', name: 'Neutral' }, { id: 'tinted', name: 'Tinted' }, { id: 'pure', name: 'White & black' },
]

// ------------------------------------------------------------ colour arithmetic
type Rgb = [number, number, number]
export const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s)
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
export const mix = (a: string, b: string, share: number) => { const x = rgb(a); const y = rgb(b); return hex(x.map((v, i) => v * share + y[i] * (1 - share)) as Rgb) }
const luminance = (c: string) => { const [r, g, b] = rgb(c).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
/** WCAG contrast ratio, 1–21. */
export const contrast = (a: string, b: string) => { const x = luminance(a); const y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
/** The colour, moved towards black or white only as far as it takes to be readable as text on `bg`. */
export function readable(colour: string, bg: string, min = 4.5) {
  const to = luminance(bg) > 0.4 ? '#000000' : '#ffffff'
  let c = colour
  for (let keep = 0.94; keep >= 0 && contrast(c, bg) < min; keep -= 0.06) c = mix(colour, to, keep)
  return contrast(c, bg) < min ? to : c
}
const INK_DARK = '#17181a'
export const onColour = (c: string) => (contrast('#ffffff', c) >= contrast(INK_DARK, c) ? '#ffffff' : INK_DARK)

// ------------------------------------------------------------ choices → tokens
/** Whatever was stored, turned into a complete and valid set of choices. */
export function clean(p: unknown): Personalization {
  const s = (p && typeof p === 'object' ? p : {}) as Partial<Personalization>
  const one = <T,>(v: unknown, all: readonly T[], d: T) => (all.includes(v as T) ? (v as T) : d)
  const d = DEFAULT_PERSONAL
  return {
    accent: one(s.accent, [...ACCENTS.map((a) => a.id), 'custom'] as AccentId[], d.accent),
    custom: isHex(s.custom) ? s.custom : d.custom,
    surface: one(s.surface, SURFACES.map((x) => x.id), d.surface),
    primary: one(s.primary, ['ink', 'accent'] as const, d.primary),
    buttons: one(s.buttons, ['pill', 'rounded', 'square'] as const, d.buttons),
    style: one(s.style, ['glass', 'flat', 'outline'] as const, d.style),
    corners: typeof s.corners === 'number' && Number.isFinite(s.corners) ? Math.min(1.6, Math.max(0, s.corners)) : d.corners,
    iconStyle: one(s.iconStyle, ['outline', 'light', 'bold', 'filled'] as const, d.iconStyle),
    iconShape: one(s.iconShape, ['hobbay', 'circle', 'rounded', 'square'] as const, d.iconShape),
  }
}
export const isDefault = (p: Personalization) => (Object.keys(DEFAULT_PERSONAL) as (keyof Personalization)[]).every((k) => k === 'custom' || p[k] === DEFAULT_PERSONAL[k])

const prefersDark = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches
export const resolveTheme = (t: ThemeMode): Mode => (t === 'system' ? (prefersDark() ? 'dark' : 'light') : t)

/** The stylesheet's own colours, needed to keep what is chosen readable against them. */
const BASE = {
  light: { bg: '#f6f3ea', s2: '#efeee8', s3: '#e5e3da', muted: '#777a80' },
  dark: { bg: '#17181a', s2: '#2a2b2e', s3: '#35363a', muted: '#9c9ea4' },
}
const SURFACE = {
  neutral: { light: { bg: '#f5f5f7', s2: '#ececef', s3: '#e0e0e5' }, dark: { bg: '#141416', s2: '#26262a', s3: '#333338' } },
  pure: { light: { bg: '#ffffff', s2: '#f2f2f2', s3: '#e6e6e6' }, dark: { bg: '#000000', s2: '#18181a', s3: '#262629' } },
}

export interface Tokens { mode: Mode; vars: Record<string, string>; attrs: Record<string, string>; bg: string; accent: string; onAccent: string }
export function tokens(choice: Personalization, mode: Mode): Tokens {
  const p = clean(choice)
  const vars: Record<string, string> = {}; const attrs: Record<string, string> = {}
  const preset = ACCENTS.find((a) => a.id === p.accent)
  const raw = preset ? preset[mode] : p.custom

  let { bg, s2, s3, muted } = BASE[mode]
  if (p.surface !== 'hobbay') {
    const dark = mode === 'dark'
    ;({ bg, s2, s3 } = p.surface === 'tinted'
      ? { bg: mix(raw, dark ? '#151517' : '#fbfbfc', 0.07), s2: mix(raw, dark ? '#242427' : '#f1f1f3', 0.11), s3: mix(raw, dark ? '#333337' : '#e6e6ea', 0.15) }
      : SURFACE[p.surface][mode])
    muted = readable(muted, s2, 4)
    const card = dark ? mix('#ffffff', bg, 0.06) : '#ffffff'
    Object.assign(vars, { '--bg': bg, '--surface-2': s2, '--surface-3': s3, '--muted': muted, '--surface': card, '--glass': `${card}cc`, '--glass-strong': `${card}f2` })
    attrs.surface = p.surface
  }

  // the champagne is already in the stylesheet; anything else is nudged until it reads on this background
  const accent = p.accent === 'hobbay' ? raw : readable(raw, bg)
  if (p.accent !== 'hobbay') {
    Object.assign(vars, { '--accent': accent, '--accent-2': mix(accent, mode === 'dark' ? '#ffffff' : '#000000', 0.85), '--gold': accent, '--on-accent': onColour(accent) })
    attrs.accent = p.accent
  }
  if (p.corners !== 1) vars['--corner'] = String(p.corners)
  if (p.buttons !== 'pill') { vars['--r-btn'] = p.buttons === 'rounded' ? '12px' : '4px'; attrs.buttons = p.buttons }
  if (p.style !== 'glass') attrs.style = p.style
  if (p.primary !== 'ink') attrs.primary = p.primary
  if (p.iconStyle !== 'outline') attrs.iconStyle = p.iconStyle
  if (p.iconShape !== 'hobbay') { vars['--r-icon'] = p.iconShape === 'circle' ? '999px' : p.iconShape === 'rounded' ? '30%' : '6px'; attrs.icons = p.iconShape }
  return { mode, vars, attrs, bg, accent, onAccent: onColour(accent) }
}

/**
 * Every colour a preview needs, so it shows the draft and not what is already applied around it. The values not chosen
 * are the stylesheet's own (see `:root` and `[data-theme="dark"]` in index.css).
 */
export function previewVars(t: Tokens): Record<string, string> {
  const { bg, s2, s3, muted } = BASE[t.mode]; const dark = t.mode === 'dark'
  return {
    '--bg': bg, '--surface-2': s2, '--surface-3': s3, '--muted': muted, '--ink': dark ? '#f2f1ed' : '#202124', '--line': dark ? 'rgba(255,255,255,0.09)' : 'rgba(32,33,36,0.09)',
    '--surface': dark ? 'rgba(38,39,42,0.72)' : 'rgba(255,255,255,0.74)', '--glass-strong': dark ? 'rgba(34,35,38,0.95)' : 'rgba(255,255,255,0.95)',
    ...t.vars, '--accent': t.accent, '--on-accent': t.onAccent,
  }
}

// ------------------------------------------------------------ onto the page
const VARS = ['--bg', '--surface', '--surface-2', '--surface-3', '--muted', '--glass', '--glass-strong', '--accent', '--accent-2', '--gold', '--on-accent', '--corner', '--r-btn', '--r-icon']
const ATTRS = ['surface', 'accent', 'buttons', 'style', 'primary', 'iconStyle', 'icons']
let fading: ReturnType<typeof setTimeout> | undefined
let shown = ''

export function applyAppearance(theme: ThemeMode, choice: Personalization | undefined, reducedMotion = false) {
  const root = document.documentElement
  const t = tokens(choice ?? DEFAULT_PERSONAL, resolveTheme(theme))
  const next = JSON.stringify([t.mode, t.vars, t.attrs])
  if (next === shown && root.dataset.theme === t.mode) return
  // a change while the app is open fades across; the first paint does not
  if (shown && !reducedMotion) { clearTimeout(fading); root.classList.add('theme-fade'); fading = setTimeout(() => root.classList.remove('theme-fade'), 450) }
  shown = next
  root.dataset.theme = t.mode
  for (const v of VARS) root.style.removeProperty(v)
  for (const a of ATTRS) delete root.dataset[a]
  for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(k, v)
  for (const [k, v] of Object.entries(t.attrs)) root.dataset[k] = v
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', t.bg))
}

/** While "System" is chosen, follow the device when it switches. */
export function watchSystemTheme(onChange: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', onChange)
}
