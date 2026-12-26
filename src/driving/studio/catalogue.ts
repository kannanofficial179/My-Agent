/**
 * The vehicles. Pictures and everything known about where they come from are in assets.json, so a model is added by preparing its picture and adding
 * an entry there; nothing in the dashboard changes. A model without a prepared picture is listed too, says so, and a drawing stands in for it.
 */
import data from './assets.json'

export type Body = 'saloon' | 'hatch' | 'suv'
export const CATEGORIES = { suv: 'SUVs', sedan: 'Sedans', hatch: 'Hatchbacks', luxury: 'Luxury', sports: 'Sports', electric: 'Electric', pickup: 'Pickups' } as const
export type Category = keyof typeof CATEGORIES
export interface Asset {
  view: 'Rear' | 'Rear three-quarter'; type: 'photo'; /** the year or generation, as the source states it */ generation: string
  file: string; /** which parts are paint; without it the colour can't be changed */ mask?: string; thumb: string; w: number; h: number; bytes: number
  /** centres of the rear lights, as parts of the width and height, for the glow at night */ lights: [number, number][]
  title: string; source: string; author: string; licence: string; licenceUrl: string; changes: string; checked: string; status: 'verified'
}
export interface Vehicle { id: string; brand: string; model: string; categories: Category[]; popular?: boolean; body: Body; /** drawn by Hobbay rather than photographed */ drawn?: boolean; asset?: Asset }

const m = (id: string, brand: string, model: string, categories: Category[], body: Body, popular = false): Vehicle => ({ id, brand, model, categories, body, popular })
const ASSETS = data as unknown as Record<string, Asset>
export const VEHICLES: Vehicle[] = [
  { ...m('hobbay-saloon', 'Hobbay', 'Saloon', ['sedan', 'electric'], 'saloon', true), drawn: true }, { ...m('hobbay-suv', 'Hobbay', 'SUV', ['suv'], 'suv', true), drawn: true }, { ...m('hobbay-hatch', 'Hobbay', 'Hatchback', ['hatch'], 'hatch'), drawn: true },
  m('toyota-fortuner', 'Toyota', 'Fortuner', ['suv'], 'suv', true), m('toyota-land-cruiser', 'Toyota', 'Land Cruiser', ['suv', 'luxury'], 'suv', true), m('mahindra-thar', 'Mahindra', 'Thar', ['suv'], 'suv', true), m('mahindra-scorpio-n', 'Mahindra', 'Scorpio-N', ['suv'], 'suv'), m('mahindra-xuv700', 'Mahindra', 'XUV700', ['suv'], 'suv', true),
  m('tata-safari', 'Tata', 'Safari', ['suv'], 'suv'), m('hyundai-creta', 'Hyundai', 'Creta', ['suv'], 'suv', true), m('kia-seltos', 'Kia', 'Seltos', ['suv'], 'suv'), m('mg-hector', 'MG', 'Hector', ['suv'], 'suv'), m('jeep-wrangler', 'Jeep', 'Wrangler', ['suv'], 'suv'),
  m('bmw-3-series', 'BMW', '3 Series', ['sedan', 'luxury'], 'saloon', true), m('mercedes-c-class', 'Mercedes-Benz', 'C-Class', ['sedan', 'luxury'], 'saloon'), m('audi-a4', 'Audi', 'A4', ['sedan', 'luxury'], 'saloon'), m('honda-city', 'Honda', 'City', ['sedan'], 'saloon'), m('hyundai-verna', 'Hyundai', 'Verna', ['sedan'], 'saloon'),
  m('porsche-911', 'Porsche', '911', ['sports', 'luxury'], 'saloon', true), m('bmw-m4', 'BMW', 'M4', ['sports', 'luxury'], 'saloon'), m('mercedes-amg-gt', 'Mercedes-AMG', 'GT', ['sports', 'luxury'], 'saloon'), m('lamborghini-huracan', 'Lamborghini', 'Huracán', ['sports', 'luxury'], 'saloon'),
  m('tata-nexon-ev', 'Tata', 'Nexon EV', ['electric', 'suv'], 'suv'), m('mahindra-be-6', 'Mahindra', 'BE 6', ['electric', 'suv'], 'suv'), m('hyundai-ioniq-5', 'Hyundai', 'IONIQ 5', ['electric', 'hatch'], 'hatch'), m('tesla-model-3', 'Tesla', 'Model 3', ['electric', 'sedan'], 'saloon', true),
  m('toyota-hilux', 'Toyota', 'Hilux', ['pickup'], 'suv'), m('ford-ranger', 'Ford', 'Ranger', ['pickup'], 'suv'), m('maruti-swift', 'Maruti Suzuki', 'Swift', ['hatch'], 'hatch', true), m('volkswagen-golf', 'Volkswagen', 'Golf', ['hatch'], 'hatch'),
].map((v) => (ASSETS[v.id] ? { ...v, asset: ASSETS[v.id] } : v))
/** An id that isn't known (any more) falls back to the first drawing instead of an empty road. */
export const vehicle = (id: string): Vehicle => VEHICLES.find((v) => v.id === id) ?? VEHICLES[0]
export const nameOf = (v: Vehicle) => `${v.brand} ${v.model}`
export const ready = (v: Vehicle) => !!v.drawn || !!v.asset
export const canPaint = (v: Vehicle) => !v.asset || !!v.asset.mask
export const place = (file: string) => `${import.meta.env.BASE_URL}vehicles/${file}`

/** Real cars with a picture first, then Hobbay's drawings, then those still waiting for a picture. */
const rank = (v: Vehicle) => (v.asset ? 2 : v.drawn ? 1 : 0)
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
export function findVehicles(o: { text?: string; category?: Category | ''; only?: '' | 'favourites' | 'recent' | 'popular' | 'ready'; favourites?: string[]; recent?: string[] }): Vehicle[] {
  const words = plain(o.text ?? '').split(' ').filter(Boolean), fits = (v: Vehicle) => { const t = plain(`${nameOf(v)} ${v.categories.map((c) => CATEGORIES[c]).join(' ')}`), tight = t.replace(/ /g, ''); return words.every((w) => t.includes(w) || tight.includes(w)) }
  const l = VEHICLES.filter((v) => fits(v) && (!o.category || v.categories.includes(o.category)) && (o.only === 'favourites' ? o.favourites?.includes(v.id) : o.only === 'recent' ? o.recent?.includes(v.id) : o.only === 'popular' ? v.popular : o.only === 'ready' ? ready(v) : true))
  return o.only === 'recent' ? l.sort((a, b) => o.recent!.indexOf(a.id) - o.recent!.indexOf(b.id)) : l.sort((a, b) => rank(b) - rank(a))
}
