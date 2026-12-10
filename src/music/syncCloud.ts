/**
 * The account's copy, in the existing Firestore under `users/{uid}/…`, which firestore.rules limits to that account.
 * One document per song or playlist; a very large playlist is split into parts (a document may hold at most 1 MiB).
 */
import { useAuth } from '@/lib/auth'
import { getFirebaseApp } from '@/lib/firebase'
import { useApp } from '@/store/app'
import { onLibraryChange } from './library'
import { releaseDevice, syncNow, useMusicSync, type Cloud, type CloudDoc } from './sync'

const PART = 180_000
const within = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(Object.assign(new Error('The cloud didn’t answer in time.'), { code: 'unavailable' })), 30_000))])

interface Head { v: number; at?: { toMillis(): number }; json?: string | null; parts?: number }

export async function firestoreCloud(uid: string): Promise<Cloud> {
  const f = await import('firebase/firestore')
  const store = f.getFirestore(getFirebaseApp())
  const head = (id: string) => f.doc(store, 'users', uid, 'music', id)
  const part = (id: string, i: number) => f.doc(store, 'users', uid, 'musicParts', `${id}__${i}`)
  const assemble = async (id: string, h: Head, get: (r: ReturnType<typeof part>) => Promise<{ data(): unknown }>): Promise<CloudDoc> => {
    let json = h.json ?? null
    if (h.parts) {
      const pieces: string[] = []
      for (let i = 0; i < h.parts; i++) {
        const d = (await get(part(id, i))).data() as { v: number; s: string } | undefined
        if (!d || d.v !== h.v) throw new Error('The cloud copy changed while it was being read. It will retry.')
        pieces.push(d.s)
      }
      json = pieces.join('')
    }
    return { id, v: h.v, at: h.at?.toMillis() ?? Date.now(), json }
  }
  return {
    async changes(since) {
      const q = f.query(f.collection(store, 'users', uid, 'music'), f.where('at', '>=', f.Timestamp.fromMillis(since)))
      const snap = await within(f.getDocsFromServer(q))
      const out: CloudDoc[] = []
      for (const d of snap.docs) out.push(await assemble(d.id, d.data() as Head, (r) => f.getDocFromServer(r)))
      return out
    },
    update: (id, fn) => within(f.runTransaction(store, async (tx) => {
      const snap = await tx.get(head(id))
      const old = snap.exists() ? (snap.data() as Head) : null
      const cur = old ? await assemble(id, old, (r) => tx.get(r)) : null
      const next = fn(cur)
      if (next === undefined) return cur
      const v = (cur?.v ?? 0) + 1
      const parts = next && next.length > PART ? Math.ceil(next.length / PART) : 0
      for (let i = 0; i < parts; i++) tx.set(part(id, i), { v, s: next!.slice(i * PART, (i + 1) * PART) })
      for (let i = parts; i < (old?.parts ?? 0); i++) tx.delete(part(id, i))
      tx.set(head(id), parts ? { v, parts, at: f.serverTimestamp() } : { v, json: next, at: f.serverTimestamp() })
      return { id, v, at: Date.now(), json: next }
    })),
  }
}

/** Keeps syncing while signed in: shortly after any change, when the connection or the app comes back, and each minute. */
export function startMusicSync(): () => void {
  const user = useAuth.getState().user
  if (!user) return () => {}
  let cloud: Promise<Cloud> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  const run = async () => { if (!stopped) await syncNow(user.uid, await (cloud ??= firestoreCloud(user.uid))) }
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => void run(), 4000) }
  const visible = () => { if (!document.hidden) soon() }
  const offLibrary = onLibraryChange(soon)
  const offSettings = useApp.subscribe((s, before) => { if (s.settings !== before.settings) soon() })
  window.addEventListener('online', soon); window.addEventListener('offline', soon); document.addEventListener('visibilitychange', visible)
  const every = setInterval(() => void run(), 60_000)
  void run()
  return () => {
    stopped = true; releaseDevice(user.uid); clearTimeout(timer); clearInterval(every); offLibrary(); offSettings()
    window.removeEventListener('online', soon); window.removeEventListener('offline', soon); document.removeEventListener('visibilitychange', visible)
    useMusicSync.setState({ state: 'off', at: 0, pending: 0, message: '' })
  }
}
