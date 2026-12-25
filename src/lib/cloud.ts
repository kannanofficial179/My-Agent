import { create } from 'zustand'
import { dumpAll, restoreAll } from '@/db/db'
import { useAuth } from './auth'
import { getFirebaseApp } from './firebase'

/**
 * Cloud backup of the local database in Firestore. The app stays local-first: IndexedDB is the working copy and this
 * mirrors it per signed-in user so data survives a lost device and follows the user across devices.
 *
 * Layout:  users/{uid}/meta/manifest   → { updatedAt, chunks: { [store]: number } }
 *          users/{uid}/data/{store}__{n} → { store, n, json }   (each doc well under Firestore's 1 MiB limit)
 */
const CHUNK = 180_000   // characters per document (UTF-8 worst case stays < 1 MiB)
const LAST_KEY = 'gm-cloud-last'

interface CloudState {
  status: 'idle' | 'syncing' | 'ok' | 'error'
  lastSyncedAt: number | null
  message: string | null
}
export const useCloud = create<CloudState>(() => ({ status: 'idle', lastSyncedAt: Number(localStorage.getItem(LAST_KEY)) || null, message: null }))
const set = (p: Partial<CloudState>) => useCloud.setState(p)

async function fs() {
  const m = await import('firebase/firestore')
  return { ...m, db: m.getFirestore(getFirebaseApp()) }
}
const uid = () => { const u = useAuth.getState().user; if (!u) throw new Error('Sign in first.'); return u.uid }

const explain = (e: unknown): string => {
  const code = (e as { code?: string })?.code ?? ''
  if (code === 'permission-denied') return 'Firestore rules block this account. Publish the rules from firestore.rules in the project (Firebase console → Firestore → Rules).'
  if (code === 'unavailable' || code === 'failed-precondition') return 'Can’t reach the cloud right now (offline?). Your data is safe on this device.'
  if (code === 'not-found') return 'The Firestore database hasn’t been created yet (Firebase console → Firestore Database → Create database).'
  return e instanceof Error ? e.message : 'Cloud sync failed.'
}

let lastHash = ''
const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return `${s.length}:${h}` }

/** Upload everything. Skips the network entirely when nothing changed since the last upload. */
export async function pushToCloud(opts: { force?: boolean } = {}): Promise<boolean> {
  if (!navigator.onLine) { set({ status: 'error', message: 'You’re offline — will sync when you’re back.' }); return false }
  try {
    const id = uid(); const data = await dumpAll({ cloud: true, uid: id }); const json = JSON.stringify(data)
    const h = hash(json); if (!opts.force && h === lastHash) return true
    set({ status: 'syncing', message: null })
    const { db, doc, getDoc, writeBatch, serverTimestamp } = await fs()
    const manifestRef = doc(db, 'users', id, 'meta', 'manifest')
    const old = (await getDoc(manifestRef)).data() as { chunks?: Record<string, number> } | undefined
    const chunks: Record<string, number> = {}
    const ops: { ref: ReturnType<typeof doc>; value?: Record<string, unknown> }[] = []
    for (const [store, rows] of Object.entries(data)) {
      if (!rows.length) continue
      const s = JSON.stringify(rows); const n = Math.ceil(s.length / CHUNK); chunks[store] = n
      for (let i = 0; i < n; i++) ops.push({ ref: doc(db, 'users', id, 'data', `${store}__${i}`), value: { store, n: i, json: s.slice(i * CHUNK, (i + 1) * CHUNK) } })
    }
    for (const [store, n] of Object.entries(old?.chunks ?? {})) for (let i = (chunks[store] ?? 0); i < n; i++) ops.push({ ref: doc(db, 'users', id, 'data', `${store}__${i}`) })   // stale chunks
    for (let i = 0; i < ops.length; i += 400) {
      const b = writeBatch(db)
      for (const o of ops.slice(i, i + 400)) o.value ? b.set(o.ref, o.value) : b.delete(o.ref)
      await b.commit()
    }
    const u = useAuth.getState().user
    await (await import('firebase/firestore')).setDoc(manifestRef, { chunks, updatedAt: serverTimestamp(), name: u?.name ?? '', email: u?.email ?? '' })
    lastHash = h; const at = Date.now(); try { localStorage.setItem(LAST_KEY, String(at)) } catch { /* */ }
    set({ status: 'ok', lastSyncedAt: at, message: null }); return true
  } catch (e) { set({ status: 'error', message: explain(e) }); return false }
}

/** Download the user's cloud copy and merge it into this device (cloud rows win on the same id). Returns the number of stores restored. */
export async function pullFromCloud(): Promise<number> {
  try {
    const id = uid(); set({ status: 'syncing', message: null })
    const { db, doc, getDoc, getDocs, collection } = await fs()
    const manifest = (await getDoc(doc(db, 'users', id, 'meta', 'manifest'))).data() as { chunks?: Record<string, number> } | undefined
    if (!manifest?.chunks) { set({ status: 'ok', message: null }); return 0 }
    const parts: Record<string, string[]> = {}
    for (const d of (await getDocs(collection(db, 'users', id, 'data'))).docs) { const v = d.data() as { store: string; n: number; json: string }; (parts[v.store] ??= [])[v.n] = v.json }
    const data: Record<string, unknown[]> = {}
    for (const [store, n] of Object.entries(manifest.chunks)) {
      const p = parts[store]; if (!p || p.length < n || p.slice(0, n).some((x) => typeof x !== 'string')) throw new Error(`The cloud copy of “${store}” is incomplete. Try syncing from the other device again.`)
      data[store] = JSON.parse(p.slice(0, n).join('')) as unknown[]
    }
    // once the account has a synced music library, that is the truth: an older backup must not bring deleted items back
    const { query, limit } = await fs()
    if (!(await getDocs(query(collection(db, 'users', id, 'music'), limit(1)))).empty) { delete data.tracks; delete data.playlists }
    await restoreAll(data, 'merge')
    set({ status: 'ok', message: null }); return Object.keys(data).length
  } catch (e) { set({ status: 'error', message: explain(e) }); return 0 }
}

const UID_KEY = 'gm-cloud-uid'
/**
 * Runs whenever the app opens signed in. The cloud copy is only merged DOWN the first time this account is used on this
 * device — after that the device is the source of truth, so a stale cloud copy can never overwrite newer local progress.
 */
export async function syncOnSignIn(): Promise<number> {
  const id = uid(); let known = ''
  try { known = localStorage.getItem(UID_KEY) ?? '' } catch { /* */ }
  let pulled = 0
  if (known !== id) {
    pulled = await pullFromCloud()
    if (useCloud.getState().status === 'error') return 0          // don't mark the device as synced; try again next launch
    try { localStorage.setItem(UID_KEY, id) } catch { /* */ }
  }
  await pushToCloud({ force: true })
  return pulled
}

let timer: ReturnType<typeof setInterval> | null = null
/** Keep the cloud copy fresh while signed in: every 90 s and whenever the app is hidden or closed. */
export function startAutoSync(): () => void {
  stopAutoSync()
  const tick = () => { if (useAuth.getState().user && navigator.onLine) void pushToCloud() }
  timer = setInterval(tick, 90_000)
  const vis = () => { if (document.hidden) tick() }
  document.addEventListener('visibilitychange', vis); window.addEventListener('online', tick)
  return () => { stopAutoSync(); document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', tick) }
}
export function stopAutoSync() { if (timer) { clearInterval(timer); timer = null } }
