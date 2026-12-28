/**
 * Optional: the same diary on the person's other devices. Off until they switch it on in their nutrition profile. Records go to their own
 * account area, which only that signed-in account may read or write (firestore.rules). Photos never leave the device. The newest change of a record wins.
 */
import { create } from 'zustand'
import { getDb } from '@/db/db'
import { useAuth } from '@/lib/auth'
import { getFirebaseApp } from '@/lib/firebase'
import { loadNutrition, onNutritionChange, owner, useNutrition } from './store'
import type { NutritionRow } from './types'

export interface Remote { all(): Promise<NutritionRow[]>; put(r: NutritionRow): Promise<void>; clear(): Promise<void> }
export const useNutritionSync = create<{ state: 'off' | 'working' | 'done' | 'failed'; at: number; message: string }>(() => ({ state: 'off', at: 0, message: '' }))
/** Which side has the newer copy of each record. */
export function reconcile(here: NutritionRow[], there: NutritionRow[]): { down: NutritionRow[]; up: NutritionRow[] } {
  const a = new Map(here.map((r) => [r.id, r])), b = new Map(there.map((r) => [r.id, r]))
  return { down: there.filter((r) => { const l = a.get(r.id); return l ? r.updatedAt > l.updatedAt : !r.gone }), up: here.filter((r) => { const o = b.get(r.id); return !o || r.updatedAt > o.updatedAt }) }
}
export async function syncNutrition(uid: string, cloud: Remote): Promise<{ down: number; up: number }> {
  const db = await getDb(), here = await db.getAllFromIndex('nutrition', 'byOwner', uid), { down, up } = reconcile(here, (await cloud.all()).filter((r) => r && typeof r.id === 'string' && r.owner === uid))
  if (owner() !== uid) return { down: 0, up: 0 }
  // Another device's photos are not here, so its picture references are dropped on arrival and kept out on the way up.
  for (const r of down) { const mine = here.find((x) => x.id === r.id); await db.put('nutrition', r.kind === 'log' ? { ...r, photos: mine?.kind === 'log' ? mine.photos ?? [] : [] } : r) }
  for (const r of up) await cloud.put(r.kind === 'log' && !r.gone ? { ...r, photos: [] } : r)
  if (down.length) await loadNutrition(true)
  return { down: down.length, up: up.length }
}
async function account(uid: string): Promise<Remote> {
  const f = await import('firebase/firestore'), store = f.getFirestore(getFirebaseApp()), col = f.collection(store, 'users', uid, 'nutrition'), name = (id: string) => encodeURIComponent(id)
  return { all: async () => (await f.getDocsFromServer(col)).docs.map((d) => JSON.parse(String(d.data().json)) as NutritionRow), put: (r) => f.setDoc(f.doc(col, name(r.id)), { json: JSON.stringify(r), at: r.updatedAt }), clear: async () => { for (const d of (await f.getDocsFromServer(col)).docs) await f.deleteDoc(d.ref) } }
}
let busy: Promise<void> | null = null
export function syncSoon(): Promise<void> {
  const uid = useAuth.getState().user?.uid; if (!uid || !useNutrition.getState().profile?.cloud) { useNutritionSync.setState({ state: 'off' }); return Promise.resolve() }
  return (busy ??= (async () => { useNutritionSync.setState({ state: 'working', message: '' }); try { await syncNutrition(uid, await account(uid)); useNutritionSync.setState({ state: 'done', at: Date.now() }) } catch { useNutritionSync.setState({ state: 'failed', message: 'Your diary is safe on this device. It couldn’t be copied to your account just now and will try again.' }) } })().finally(() => { busy = null }))
}
/** Removes the account's copy, for "switch off" and "delete everything". */
export async function clearAccountCopy() { const uid = useAuth.getState().user?.uid; if (uid) await (await account(uid)).clear() }
export function startNutritionSync() {
  let t: ReturnType<typeof setTimeout> | undefined; const soon = () => { clearTimeout(t); t = setTimeout(() => void syncSoon(), 4000) }, off = onNutritionChange(soon), auth = useAuth.subscribe((s, b) => { if (s.user?.uid !== b.user?.uid) void loadNutrition(true).then(soon) })
  void loadNutrition().then(soon); window.addEventListener('online', soon); return () => { off(); auth(); clearTimeout(t); window.removeEventListener('online', soon) }
}
