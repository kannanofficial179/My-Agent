/** The person's own records. IndexedDB is the truth; this store mirrors it and only changes after the database has confirmed. */
import { create } from 'zustand'
import { getDb } from '@/db/db'
import { ownerNow } from '@/files/storage'
import { newId } from '@/lib/game'
import { dateIn, isDrink, zone } from './calc'
import { DEFAULT_CUISINES } from './foods'
import type { BodyEntry, EntryType, Favourite, Food, Item, LogEntry, Meal, MealPhoto, NutritionRow, OwnFood, Plan, Profile, Serving } from './types'

export const owner = () => ownerNow() ?? 'device'
interface State { owner: string | null; ready: boolean; profile: Profile | null; logs: LogEntry[]; body: BodyEntry[]; foods: OwnFood[]; favourites: Favourite[]; servings: Serving[]; plans: Plan[] }
const EMPTY_STATE: State = { owner: null, ready: false, profile: null, logs: [], body: [], foods: [], favourites: [], servings: [], plans: [] }
export const useNutrition = create<State>(() => EMPTY_STATE)

const changed = new Set<() => void>()
/** Called after something was written here (not when it arrives from the account's copy). */
export const onNutritionChange = (fn: () => void) => { changed.add(fn); return () => { changed.delete(fn) } }

let loading: Promise<void> | null = null
/** Loads the records of whoever is using the app now. Switching accounts never shows the previous person's. */
export async function loadNutrition(force = false): Promise<void> {
  const me = owner(), s = useNutrition.getState(); if (!force && s.ready && s.owner === me) return
  if (loading && s.owner === me && !force) return loading
  if (s.owner !== me) useNutrition.setState({ ...EMPTY_STATE, owner: me })
  loading = (async () => {
    const rows = (await (await getDb()).getAllFromIndex('nutrition', 'byOwner', me)).filter((r) => !r.gone); if (owner() !== me) return
    const of = <K extends NutritionRow['kind']>(k: K) => rows.filter((r): r is Extract<NutritionRow, { kind: K }> => r.kind === k)
    useNutrition.setState({ owner: me, ready: true, profile: of('profile')[0] ?? null, logs: of('log').sort((a, b) => a.at - b.at), body: of('body').sort((a, b) => a.at - b.at), foods: of('food'), favourites: of('favourite'), servings: of('serving'), plans: of('plan').sort((a, b) => b.createdAt - a.createdAt) })
  })().finally(() => { loading = null })
  return loading
}
/** Writes, reads back, and only then shows it. */
async function put<T extends NutritionRow>(row: T): Promise<T> {
  await (await getDb()).put('nutrition', row)
  const kept = (await (await getDb()).get('nutrition', row.id)) as T | undefined; if (!kept || kept.updatedAt !== row.updatedAt) throw new Error('It wasn’t saved. Please try again.')
  await loadNutrition(true); changed.forEach((f) => f()); return kept
}
async function drop(id: string): Promise<void> {
  const db = await getDb(), row = await db.get('nutrition', id); if (!row || row.owner !== owner()) return
  // With the account copy on, other devices must learn it was deleted; only the bare fact is kept.
  if (useNutrition.getState().profile?.cloud) await db.put('nutrition', { id, owner: row.owner, kind: row.kind, gone: true, updatedAt: Date.now() } as NutritionRow); else await db.delete('nutrition', id)
  await loadNutrition(true); changed.forEach((f) => f())
}
const mine = async <T extends NutritionRow>(id: string) => { const r = await (await getDb()).get('nutrition', id); return r && r.owner === owner() && !r.gone ? (r as T) : undefined }

// ------------------------------------------------------------ profile
export const newProfile = (): Profile => ({ id: `profile:${owner()}`, kind: 'profile', owner: owner(), createdAt: Date.now(), updatedAt: Date.now(), country: 'India', units: 'metric', diet: 'vegetarian', activity: 'light', likes: [], allergies: [], avoid: [], goals: [], conditions: [], own: {}, hideCalories: false, cuisines: [...DEFAULT_CUISINES], foodLanguage: 'both', cooking: 'home', ingredients: [], budget: 'medium', keepPhotos: false })
export const profileOr = () => useNutrition.getState().profile ?? newProfile()
export async function saveProfile(patch: Partial<Profile>): Promise<Profile> {
  await loadNutrition(); const now = profileOr(), next: Profile = { ...now, ...patch, id: now.id, owner: now.owner, kind: 'profile', updatedAt: Date.now() }
  if (patch.eatingHistory && !now.eatingHistory && patch.hideCalories === undefined) next.hideCalories = true
  const saved = await put(next)
  // A new weight in the profile is also a measurement.
  if (patch.weightKg && patch.weightKg !== now.weightKg) await addBody({ weightKg: patch.weightKg, ...(patch.waistCm ? { waistCm: patch.waistCm } : {}) }, false)
  return saved
}

// ------------------------------------------------------------ food diary
export interface NewEntry { type?: EntryType; items?: Item[]; ml?: number; meal?: Meal; at?: number; photos?: string[]; note?: string; method: LogEntry['method']; /** The same key saves once, however often it is pressed. */ key?: string }
export const typeOf = (items: Item[], foods: Map<string, Food>): EntryType => items.length && items.every((i) => { const f = foods.get(i.foodId); return f ? isDrink(f) : false }) ? 'DRINK' : items.some((i) => i.source === 'custom') && items.length === 1 ? 'CUSTOM_MEAL' : 'FOOD'
export async function addEntry(e: NewEntry): Promise<{ entry: LogEntry; already: boolean }> {
  await loadNutrition(); const now = Date.now(), at = e.at ?? now, tz = zone(), key = e.key ?? newId(), id = `log:${owner()}:${key}`
  if (!e.items?.length && !(e.ml && e.ml > 0)) throw new Error('There is nothing to save yet.')
  if (e.ml !== undefined && (!Number.isFinite(e.ml) || e.ml <= 0 || e.ml > 5000)) throw new Error('Enter an amount of water between 1 ml and 5 litres.')
  if (at > now + 5 * 60_000) throw new Error('That time is in the future.')
  const had = await mine<LogEntry>(id); if (had) return { entry: had, already: true }
  const entry = await put<LogEntry>({ id, owner: owner(), kind: 'log', type: e.type ?? (e.ml ? 'WATER' : 'FOOD'), at, date: dateIn(at, tz), tz, ...(e.meal ? { meal: e.meal } : {}), items: e.items ?? [], ...(e.ml ? { ml: Math.round(e.ml) } : {}), photos: e.photos ?? [], ...(e.note?.trim() ? { note: e.note.trim().slice(0, 500) } : {}), method: e.method, key, createdAt: now, updatedAt: now })
  return { entry, already: false }
}
export async function changeEntry(id: string, patch: Partial<Pick<LogEntry, 'items' | 'ml' | 'meal' | 'at' | 'note' | 'photos' | 'type'>>): Promise<LogEntry> {
  const e = await mine<LogEntry>(id); if (!e) throw new Error('That entry isn’t in your diary any more.')
  if (patch.items && !patch.items.length && !e.ml) throw new Error('Keep at least one food, or delete the entry.')
  const at = patch.at ?? e.at; if (at > Date.now() + 5 * 60_000) throw new Error('That time is in the future.')
  return put({ ...e, ...patch, at, date: patch.at ? dateIn(at, e.tz) : e.date, updatedAt: Math.max(Date.now(), e.updatedAt + 1) })
}
export async function removeEntry(id: string, photosToo = true): Promise<LogEntry | null> {
  const e = await mine<LogEntry>(id); if (!e) return null
  await drop(id); if (photosToo) for (const p of e.photos) await removePhoto(p, false)
  return e
}
/** Eaten again: a new entry now, with a copy of the numbers. */
export const repeatEntry = (e: LogEntry, key?: string) => addEntry({ type: e.type, items: e.items, ml: e.ml, meal: e.meal, method: 'again', key })

// ------------------------------------------------------------ body, own foods, favourites, sizes, plans
export async function addBody(b: Partial<Omit<BodyEntry, 'id' | 'owner' | 'kind' | 'updatedAt'>>, intoProfile = true): Promise<BodyEntry> {
  const check = (v: number | undefined, lo: number, hi: number, what: string) => { if (v !== undefined && !(v >= lo && v <= hi)) throw new Error(`Check the ${what}: it should be between ${lo} and ${hi}.`) }
  check(b.weightKg, 2, 400, 'weight in kg'); check(b.waistCm, 30, 250, 'waist in cm'); check(b.exerciseMin, 0, 1440, 'exercise minutes'); check(b.walkMin, 0, 1440, 'walking minutes'); check(b.sleepH, 0, 24, 'hours of sleep')
  if (![b.weightKg, b.waistCm, b.exerciseMin, b.walkMin, b.sleepH, b.energy].some((v) => v !== undefined)) throw new Error('Enter at least one value.')
  await loadNutrition(); const now = Date.now(), at = b.at ?? now
  const row = await put<BodyEntry>({ ...b, id: `body:${newId()}`, owner: owner(), kind: 'body', at, date: b.date ?? dateIn(at), updatedAt: now })
  const p = useNutrition.getState().profile; if (intoProfile && p && (b.weightKg || b.waistCm) && !useNutrition.getState().body.some((x) => x.at > at && x.weightKg)) await put({ ...p, ...(b.weightKg ? { weightKg: b.weightKg } : {}), ...(b.waistCm ? { waistCm: b.waistCm } : {}), updatedAt: Date.now() })
  return row
}
export const removeRow = drop
export async function saveFood(food: Omit<Food, 'id'> & { id?: string }): Promise<Food> {
  const name = food.name.trim(); if (!name) throw new Error('Give the food a name.')
  const same = useNutrition.getState().foods.find((f) => f.food.id === food.id || (food.barcode && f.food.barcode === food.barcode)), id = same?.food.id ?? food.id ?? `c${newId()}`, f: Food = { ...food, name, id }
  await put<OwnFood>({ id: `food:${owner()}:${id}`, owner: owner(), kind: 'food', food: f, updatedAt: Date.now() }); return f
}
const sig = (items: Item[]) => items.map((i) => `${i.foodId}:${i.grams}`).sort().join('|')
export const favouriteOf = (items: Item[]) => useNutrition.getState().favourites.find((f) => sig(f.items) === sig(items))
export async function toggleFavourite(e: Pick<LogEntry, 'items' | 'type' | 'meal'>, name = e.items.map((i) => i.name).join(', ')): Promise<boolean> {
  const had = favouriteOf(e.items); if (had) { await drop(had.id); return false }
  await put<Favourite>({ id: `fav:${newId()}`, owner: owner(), kind: 'favourite', name: name.slice(0, 120), type: e.type, ...(e.meal ? { meal: e.meal } : {}), items: e.items, updatedAt: Date.now() }); return true
}
export const mySizes = (rows = useNutrition.getState().servings) => new Map(rows.map((s) => [`${s.foodId}|${s.unit}`, s.grams]))
export async function rememberSize(foodId: string, unit: string, grams: number) {
  if (!(grams > 0 && grams < 5000)) throw new Error('Enter a weight between 1 and 5,000 g.')
  return put<Serving>({ id: `size:${owner()}:${foodId}:${unit}`, owner: owner(), kind: 'serving', foodId, unit, grams, updatedAt: Date.now() })
}
export async function savePlan(p: Omit<Plan, 'owner' | 'kind' | 'updatedAt'>): Promise<Plan> {
  const row = await put<Plan>({ ...p, owner: owner(), kind: 'plan', updatedAt: Date.now() })
  // Drafts nobody kept don't pile up.
  for (const old of useNutrition.getState().plans.filter((x) => !x.saved && x.id !== row.id)) await drop(old.id)
  return row
}

// ------------------------------------------------------------ photos (this device only)
export async function keepPhoto(blob: Blob, thumb: Blob): Promise<string> { const id = newId(); await (await getDb()).put('nutritionPhotos', { id, owner: owner(), blob, thumb, at: Date.now() }); return id }
export async function photo(id: string): Promise<MealPhoto | undefined> { const p = await (await getDb()).get('nutritionPhotos', id); return p?.owner === owner() ? p : undefined }
/** Deletes the picture and keeps the meal. */
export async function removePhoto(id: string, unlink = true): Promise<void> {
  const p = await photo(id); if (p) await (await getDb()).delete('nutritionPhotos', id)
  if (unlink) for (const e of useNutrition.getState().logs.filter((x) => x.photos.includes(id))) await changeEntry(e.id, { photos: e.photos.filter((x) => x !== id) })
}

// ------------------------------------------------------------ export, delete, move
export async function exportNutrition(): Promise<string> { const me = owner(); return JSON.stringify({ app: 'hobbay-nutrition', version: 1, exportedAt: Date.now(), note: 'Meal photos are not included.', records: (await (await getDb()).getAllFromIndex('nutrition', 'byOwner', me)).filter((r) => !r.gone) }, null, 1) }
export async function wipeNutrition(): Promise<void> {
  const db = await getDb(), me = owner()
  for (const k of await db.getAllKeysFromIndex('nutrition', 'byOwner', me)) await db.delete('nutrition', k)
  for (const p of await db.getAll('nutritionPhotos')) if (p.owner === me) await db.delete('nutritionPhotos', p.id)
  await loadNutrition(true)
}
/** Records made before signing in stay separate until the person brings them over. */
export const deviceRecords = async () => (owner() === 'device' ? 0 : (await (await getDb()).getAllKeysFromIndex('nutrition', 'byOwner', 'device')).length)
export async function bringDeviceRecords(): Promise<number> {
  const db = await getDb(), me = owner(); if (me === 'device') return 0
  const rows = await db.getAllFromIndex('nutrition', 'byOwner', 'device'), had = !!useNutrition.getState().profile; let n = 0
  for (const r of rows) {
    if (r.kind === 'profile' && had) { await db.delete('nutrition', r.id); continue }
    const id = r.kind === 'profile' ? `profile:${me}` : r.id.replace(/^(log|food|size):device:/, `$1:${me}:`)
    await db.put('nutrition', { ...r, id, owner: me, updatedAt: Date.now() }); if (id !== r.id) await db.delete('nutrition', r.id); n++
  }
  for (const p of await db.getAll('nutritionPhotos')) if (p.owner === 'device') await db.put('nutritionPhotos', { ...p, owner: me })
  await loadNutrition(true); changed.forEach((f) => f()); return n
}
