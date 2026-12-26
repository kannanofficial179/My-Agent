/**
 * Optional personal background for the app. Small preferences live in localStorage (read instantly, no flash);
 * a picture you upload is shrunk once and kept in its own device-only store, so it is never in backups or the cloud copy.
 * The built-in pictures are drawn here as small SVGs, so nothing is downloaded and nothing is duplicated.
 */
import { create } from 'zustand'
import { getDb } from '@/db/db'

export interface BackgroundPrefs { source: 'none' | 'builtin' | 'custom'; id: string; opacity: number; blur: number; brightness: number; position: 'center' | 'top' | 'bottom' | 'left' | 'right'; fit: 'cover' | 'contain'; pages: string[] }
export const DEFAULT_BG: BackgroundPrefs = { source: 'none', id: '', opacity: 0.55, blur: 0, brightness: 100, position: 'center', fit: 'cover', pages: [] }
export const BG_PAGES: { id: string; label: string; match: RegExp }[] = [
  { id: 'home', label: 'Home', match: /^\/$/ }, { id: 'notes', label: 'Notes', match: /^\/notes/ }, { id: 'tasks', label: 'Tasks', match: /^\/tasks/ },
  { id: 'calendar', label: 'Calendar', match: /^\/calendar/ }, { id: 'progress', label: 'Progress', match: /^\/progress/ },
  { id: 'games', label: 'Games and chess', match: /^\/(hub|training|g\/|play|versus|puzzles|openings|learn|coach|games|analysis|leaderboard|achievements)/ },
  { id: 'brain', label: 'Brain training', match: /^\/brain/ }, { id: 'music', label: 'Music', match: /^\/music/ }, { id: 'cloud', label: 'Cloud', match: /^\/cloud/ }, { id: 'videos', label: 'Videos', match: /^\/streaming/ },
  { id: 'profile', label: 'Profile', match: /^\/profile/ }, { id: 'workflows', label: 'Workflows', match: /^\/workflows/ }, { id: 'settings', label: 'Settings', match: /^\/settings/ },
]
/** Empty list = every page. */
export const showsOn = (p: BackgroundPrefs, path: string) => !p.pages?.length || BG_PAGES.some((g) => p.pages.includes(g.id) && g.match.test(path))
const KEY = 'gm-bg'
const CUSTOM_ID = 'custom'

const svg = (body: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 1000' preserveAspectRatio='xMidYMid slice'>${body}</svg>`)}")`
const grad = (id: string, a: string, b: string, c?: string) => `<defs><linearGradient id='${id}' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${a}'/>${c ? `<stop offset='.55' stop-color='${b}'/><stop offset='1' stop-color='${c}'/>` : `<stop offset='1' stop-color='${b}'/>`}</linearGradient></defs>`
export interface Scene { id: string; label: string; group: 'Nature' | 'Mountains' | 'Ocean' | 'Abstract' | 'Space' | 'Landscape' | 'Gradient'; css: string }
export const SCENES: Scene[] = [
  { id: 'forest', label: 'Forest dawn', group: 'Nature', css: svg(`${grad('g', '#f6e7c8', '#cfe3c4', '#7fa98a')}<rect width='1600' height='1000' fill='url(#g)'/><g fill='#5d8c6c' opacity='.55'>${[100, 300, 520, 760, 980, 1230, 1450].map((x, i) => `<path d='M${x} 1000 L${x + 90} ${520 + (i % 3) * 60} L${x + 180} 1000Z'/>`).join('')}</g><g fill='#3f6f55' opacity='.7'>${[0, 220, 430, 690, 900, 1120, 1340].map((x, i) => `<path d='M${x} 1000 L${x + 110} ${600 + (i % 2) * 80} L${x + 220} 1000Z'/>`).join('')}</g>`) },
  { id: 'peaks', label: 'Misty peaks', group: 'Mountains', css: svg(`${grad('g', '#f4ecdc', '#dfe6ee', '#b7c6d6')}<rect width='1600' height='1000' fill='url(#g)'/><path d='M0 760 L260 380 L430 560 L700 240 L960 560 L1180 400 L1600 780 L1600 1000 L0 1000Z' fill='#a8b8cb' opacity='.7'/><path d='M0 860 L300 560 L520 720 L820 460 L1100 740 L1350 600 L1600 840 L1600 1000 L0 1000Z' fill='#7d93ac' opacity='.75'/><path d='M0 940 L400 760 L760 900 L1120 740 L1600 930 L1600 1000 L0 1000Z' fill='#5b7390'/>`) },
  { id: 'sea', label: 'Quiet sea', group: 'Ocean', css: svg(`${grad('g', '#fbeed4', '#cfe5ea', '#8fbccb')}<rect width='1600' height='1000' fill='url(#g)'/><circle cx='1180' cy='360' r='90' fill='#fff6df' opacity='.9'/><rect y='520' width='1600' height='480' fill='#6fa6b8' opacity='.55'/>${[580, 660, 740, 830, 920].map((y, i) => `<path d='M0 ${y} Q 200 ${y - 22} 400 ${y} T 800 ${y} T 1200 ${y} T 1600 ${y}' fill='none' stroke='#fff' stroke-opacity='${0.5 - i * 0.07}' stroke-width='${3 + i}'/>`).join('')}`) },
  { id: 'abstract', label: 'Soft shapes', group: 'Abstract', css: svg(`<rect width='1600' height='1000' fill='#f3ead8'/><circle cx='320' cy='300' r='360' fill='#e9d4a4' opacity='.55'/><circle cx='1250' cy='260' r='300' fill='#b9c9e6' opacity='.5'/><circle cx='980' cy='800' r='380' fill='#c9dcc4' opacity='.55'/><circle cx='300' cy='900' r='240' fill='#e6bfc6' opacity='.45'/>`) },
  { id: 'space', label: 'Night sky', group: 'Space', css: svg(`${grad('g', '#10142b', '#1d2347', '#3a3260')}<rect width='1600' height='1000' fill='url(#g)'/>${Array.from({ length: 90 }, (_, i) => { const x = (i * 211) % 1600, y = (i * 389) % 1000; return `<circle cx='${x}' cy='${y}' r='${1 + (i % 4) * 0.6}' fill='#fff' opacity='${0.35 + (i % 5) * 0.12}'/>` }).join('')}<circle cx='1260' cy='240' r='120' fill='#e8dcc2' opacity='.9'/><circle cx='1300' cy='220' r='110' fill='#1d2347'/>`) },
  { id: 'hills', label: 'Calm hills', group: 'Landscape', css: svg(`${grad('g', '#fdf1d6', '#f1e3c0', '#dfe9c8')}<rect width='1600' height='1000' fill='url(#g)'/><path d='M0 700 Q 400 520 800 660 T 1600 600 L1600 1000 L0 1000Z' fill='#bcd3a4' opacity='.8'/><path d='M0 820 Q 450 680 900 800 T 1600 760 L1600 1000 L0 1000Z' fill='#93b88a'/>`) },
  { id: 'dusk', label: 'Dusk gradient', group: 'Gradient', css: 'linear-gradient(160deg,#f5dfc4 0%,#e9c3c0 45%,#b9b4d8 100%)' },
  { id: 'mist', label: 'Mist gradient', group: 'Gradient', css: 'linear-gradient(160deg,#f6f1e4 0%,#dbe6e3 55%,#c3d3df 100%)' },
]

export function readPrefs(): BackgroundPrefs {
  try { return { ...DEFAULT_BG, ...(JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<BackgroundPrefs> | null) } } catch { return DEFAULT_BG }
}
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo))
export const clean = (p: BackgroundPrefs): BackgroundPrefs => ({ ...p, opacity: clamp(p.opacity, 0.1, 1), blur: clamp(p.blur, 0, 24), brightness: clamp(p.brightness, 60, 140), pages: Array.isArray(p.pages) ? p.pages.filter((x) => BG_PAGES.some((g) => g.id === x)) : [] })

interface BgState { prefs: BackgroundPrefs; customUrl: string | null; hasCustom: boolean; set: (p: Partial<BackgroundPrefs>) => void; reset: () => void; loadCustom: () => Promise<void>; saveUpload: (file: File) => Promise<void>; removeCustom: () => Promise<void> }
export const useBackground = create<BgState>((set, get) => ({
  prefs: readPrefs(), customUrl: null, hasCustom: false,
  set(p) { const prefs = clean({ ...get().prefs, ...p }); try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch { /* storage full or private */ } set({ prefs }) },
  reset() { try { localStorage.removeItem(KEY) } catch { /* ignore */ } set({ prefs: DEFAULT_BG }) },
  async loadCustom() {
    const row = await (await getDb()).get('backgroundImages', CUSTOM_ID)
    const old = get().customUrl; if (old) URL.revokeObjectURL(old)
    set({ customUrl: row ? URL.createObjectURL(row.blob) : null, hasCustom: !!row })
  },
  async saveUpload(file) {
    const blob = await shrink(file)
    await (await getDb()).put('backgroundImages', { id: CUSTOM_ID, blob, name: file.name.slice(0, 80), addedAt: Date.now() })   // one slot: a new picture replaces the old one
    await get().loadCustom(); get().set({ source: 'custom', id: CUSTOM_ID })
  },
  async removeCustom() {
    await (await getDb()).delete('backgroundImages', CUSTOM_ID); await get().loadCustom()
    if (get().prefs.source === 'custom') get().set({ source: 'none', id: '' })
  },
}))

/** Keeps a picture's proportions and stores at most 1920 px on the long side, as JPEG. */
async function shrink(file: File): Promise<Blob> {
  if (!/^image\/(png|jpe?g|webp|gif|avif)$/.test(file.type)) throw new Error('Choose a PNG, JPEG, WebP or GIF picture.')
  if (file.size > 25 * 1024 * 1024) throw new Error('That picture is larger than 25 MB.')
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('That picture could not be read.') })
  const k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close()
  return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('That picture could not be saved.'))), 'image/jpeg', 0.86))
}

/** The CSS `background-image` for the current choice, or null when there is none. */
export function imageCss(p: BackgroundPrefs, customUrl: string | null): string | null {
  if (p.source === 'builtin') return SCENES.find((s) => s.id === p.id)?.css ?? null
  if (p.source === 'custom' && customUrl) return `url("${customUrl}")`
  return null
}
/** Style for the background layer. A readability veil is always kept on top, stronger the more opaque the picture. */
export function layerStyle(p: BackgroundPrefs, image: string | null) {
  if (!image) return null
  const veil = Math.round(30 + p.opacity * 30)   // 33–60 % of the page colour over the picture, so text keeps its contrast
  return {
    image: { backgroundImage: image, backgroundSize: p.fit, backgroundPosition: p.position, backgroundRepeat: 'no-repeat', opacity: p.opacity, filter: `blur(${p.blur}px) brightness(${p.brightness}%)`, transform: p.blur ? `scale(${1 + p.blur / 100})` : undefined },
    veil: { background: `color-mix(in srgb, var(--bg) ${veil}%, transparent)` },
  }
}
