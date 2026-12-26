/** Everything the Vehicle & Cockpit studio offers. A new choice is one line here; the dashboard, the preview and the settings all read these lists. */
export const COLOURS: { id: string; label: string; hex: string }[] = [
  { id: 'black', label: 'Gloss Black', hex: '#15171b' }, { id: 'white', label: 'Pearl White', hex: '#f3f4f6' }, { id: 'silver', label: 'Metallic Silver', hex: '#b9bfc8' }, { id: 'grey', label: 'Gunmetal Grey', hex: '#50565f' }, { id: 'blue', label: 'Deep Blue', hex: '#173f8f' },
  { id: 'red', label: 'Racing Red', hex: '#c8141c' }, { id: 'maroon', label: 'Maroon', hex: '#5e1420' }, { id: 'bronze', label: 'Bronze', hex: '#8a5a33' }, { id: 'green', label: 'Forest Green', hex: '#1f4a34' }, { id: 'sand', label: 'Sand Beige', hex: '#c9b48f' },
]
export const colourName = (hex: string) => COLOURS.find((c) => c.hex === hex)?.label ?? (hex ? 'Your own colour' : '')

export type Shape = 'round' | 'flat' | 'yoke' | 'soft'
export type Spokes = 'wing' | 'three' | 'four' | 'bars' | 'slots' | 'two'
export type Hub = 'shield' | 'round' | 'wide'
export interface WheelDesign { id: string; label: string; about: string; shape: Shape; spokes: Spokes; hub: Hub; /** thickness of the rim */ rim: number; mark?: boolean; holes?: boolean }
/** Original Hobbay drawings. None is any maker's wheel. */
export const WHEELS: WheelDesign[] = [
  { id: 'hobbay', label: 'Hobbay', about: 'Perforated grips, metal-edged spokes', shape: 'round', spokes: 'wing', hub: 'shield', rim: 44, mark: true, holes: true },
  { id: 'classic', label: 'Classic Round', about: 'Slim rim, bright bars', shape: 'round', spokes: 'bars', hub: 'round', rim: 28 },
  { id: 'sport', label: 'Three-Spoke Sport', about: 'Thick rim, narrow spokes', shape: 'round', spokes: 'three', hub: 'round', rim: 48, mark: true, holes: true },
  { id: 'suv', label: 'Premium SUV', about: 'Four spokes, broad centre', shape: 'round', spokes: 'four', hub: 'wide', rim: 44 },
  { id: 'luxury', label: 'Luxury Leather', about: 'Smooth rim, wide centre', shape: 'round', spokes: 'wing', hub: 'wide', rim: 38 },
  { id: 'flat', label: 'Flat-Bottom Sport', about: 'Level lower edge', shape: 'flat', spokes: 'three', hub: 'shield', rim: 46, mark: true, holes: true },
  { id: 'minimal', label: 'Modern Minimal', about: 'Soft square, two spokes', shape: 'soft', spokes: 'two', hub: 'wide', rim: 34 },
  { id: 'yoke', label: 'Futuristic Yoke', about: 'Open at the top', shape: 'yoke', spokes: 'two', hub: 'shield', rim: 44, holes: true },
  { id: 'offroad', label: 'Off-Road', about: 'Extra thick, slotted metal', shape: 'round', spokes: 'slots', hub: 'round', rim: 54, holes: true },
]
/** From the dark edge of the rim to its lit crown. */
export const LEATHER = { black: ['#07080b', '#181b22', '#2b303a', '#444b58'], brown: ['#1b0e07', '#4a2a16', '#77482a', '#a06a42'], light: ['#4b463f', '#a89f90', '#cfc6b6', '#efe8db'], carbon: ['#050608', '#14171c', '#22262e', '#4a5160'] } as const
export const STITCH = { grey: '#aeb9cd', red: '#e23b3b', blue: '#4b8bff', yellow: '#e8b93a', none: '' } as const
export const TRIM = { silver: ['#f0f4fb', '#8e97a8', '#dfe5ef', '#545c6b'], gold: ['#fff0cf', '#b18a48', '#f0d59c', '#6b4e1f'], black: ['#565e6c', '#1b1f26', '#3a404b', '#0a0c10'], accent: ['#ffffff', 'var(--d-hue)', 'var(--d-lit)', 'var(--d-hue)'] } as const

export const ROADS = { highway: 'Highway', city: 'City', mountain: 'Mountain', nightway: 'Night highway', sunset: 'Sunset', minimal: 'Minimal', rain: 'Rain' } as const
export const CLUSTERS = { classic: 'Classic', minimal: 'Minimal', sport: 'Sport', luxury: 'Luxury' } as const

export const STUDIO = {
  tint: ['low', 'normal', 'high'], trim: ['dark', 'chrome', 'body'], rack: ['none', 'rails', 'box'], lamps: ['bar', 'pair', 'thin'],
  wheel: WHEELS.map((w) => w.id), leather: Object.keys(LEATHER) as (keyof typeof LEATHER)[], stitch: Object.keys(STITCH) as (keyof typeof STITCH)[], metal: Object.keys(TRIM) as (keyof typeof TRIM)[], hub: ['', 'shield', 'round', 'wide'], spokes: ['', 'wing', 'three', 'four', 'bars', 'slots', 'two'], grip: ['thin', 'normal', 'thick'],
  env: Object.keys(ROADS) as (keyof typeof ROADS)[], cluster: Object.keys(CLUSTERS) as (keyof typeof CLUSTERS)[], compassLook: ['needle', 'letters', 'tape'], gearLook: ['list', 'one'],
} as const
type S = typeof STUDIO
/** What a saved design holds: the vehicle, its looks, the wheel, the instruments and the road. */
export interface Look {
  vehicle: string; /** '' = as the picture is, or Pearl White for a drawing */ colour: string; /** '' = like the body */ roof: string; tint: S['tint'][number]; trim: S['trim'][number]; rack: S['rack'][number]; lamps: S['lamps'][number]
  wheel: string; leather: S['leather'][number]; stitch: S['stitch'][number]; metal: S['metal'][number]; hub: S['hub'][number]; spokes: S['spokes'][number]; grip: S['grip'][number]
  env: S['env'][number]; cluster: S['cluster'][number]; compassLook: S['compassLook'][number]; gearLook: S['gearLook'][number]
}
export const LOOK: Look = { vehicle: 'hobbay-saloon', colour: '', roof: '', tint: 'normal', trim: 'dark', rack: 'none', lamps: 'bar', wheel: 'hobbay', leather: 'black', stitch: 'grey', metal: 'silver', hub: '', spokes: '', grip: 'normal', env: 'highway', cluster: 'classic', compassLook: 'needle', gearLook: 'list' }
export const isColour = (x: string) => x === '' || /^#[0-9a-f]{6}$/i.test(x)

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const mix = (hex: string, to: number, by: number) => `rgb(${rgb(hex).map((v) => Math.round(v + (to - v) * by)).join(' ')})`
export const lightness = (hex: string) => { const [r, g, b] = rgb(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255 }
/** Five tones of one paint, from its brightest reflection to its deepest shade. */
export function tones(hex: string): [string, string, string, string, string] { const l = lightness(hex); return [mix(hex, 255, l > 0.85 ? 0.9 : 0.62), mix(hex, 255, l > 0.85 ? 0.3 : 0.2), mix(hex, 0, l > 0.85 ? 0.14 : 0.1), mix(hex, 0, 0.4), mix(hex, 0, 0.62)] }
