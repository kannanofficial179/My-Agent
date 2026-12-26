/** One live copy of the signed-in account's cloud library. It lives in memory only and is emptied the moment the account changes. */
import { create } from 'zustand'
import { useEffect } from 'react'
import { useAuth } from '@/lib/auth'
import { firebaseConfigured } from '@/lib/firebase'
import { codeOf, explain, fs, st } from './fb'
import type { CloudFile, CloudFolder } from './types'

/** Whether files can be stored: 'missing' means the project has no storage yet, 'blocked' that its rules aren't published. */
export type Service = 'unknown' | 'ready' | 'missing' | 'blocked'
interface State { uid: string | null; status: 'off' | 'loading' | 'ready' | 'error'; error: string; files: CloudFile[]; folders: CloudFolder[]; service: Service }
const empty = (): State => ({ uid: null, status: 'off', error: '', files: [], folders: [], service: 'unknown' })
export const useCloud = create<State>(empty)

const ms = (v: unknown) => (v && typeof v === 'object' && 'toMillis' in v ? (v as { toMillis(): number }).toMillis() : typeof v === 'number' ? v : null)
type Snap = { id: string; data(o?: { serverTimestamps: 'estimate' }): Record<string, unknown> }
export function toFile(d: Snap): CloudFile {
  const v = d.data({ serverTimestamps: 'estimate' })
  return { width: null, height: null, duration: null, thumbPath: null, favourite: false, folderId: null, position: 0, ...v, id: d.id, albumIds: (v.albumIds as string[]) ?? [], uploadedAt: ms(v.uploadedAt) ?? 0, updatedAt: ms(v.updatedAt) ?? 0, modifiedAt: ms(v.modifiedAt) ?? 0, trashedAt: ms(v.trashedAt), viewedAt: ms(v.viewedAt) } as CloudFile
}
const toFolder = (d: Snap): CloudFolder => { const v = d.data({ serverTimestamps: 'estimate' }); return { parentId: null, ...v, id: d.id, createdAt: ms(v.createdAt) ?? 0, updatedAt: ms(v.updatedAt) ?? 0 } as CloudFolder }

let users = 0, closing: ReturnType<typeof setTimeout> | undefined, off: (() => void)[] = [], started = ''
const onReset = new Set<(signedOut: string) => void>()
/** Work that must stop when the account changes (uploads, downloads, saved addresses). */
export const whenAccountChanges = (fn: (previous: string) => void) => { onReset.add(fn) }

function stop() { clearTimeout(closing); off.forEach((f) => f()); off = []; started = '' }
function reset(previous: string) { stop(); urls.clear(); onReset.forEach((f) => f(previous)); useCloud.setState(empty(), true) }

async function start() {
  const uid = useAuth.getState().user?.uid
  if (!uid || started === uid) return
  stop(); started = uid; useCloud.setState({ ...empty(), uid, status: 'loading' })
  const bad = (e: unknown) => { if (started !== uid) return; stop(); useCloud.setState({ status: 'error', error: explain(e) }) }
  try {
    const { db, collection, onSnapshot } = await fs()
    if (started !== uid) return
    let a = false, b = false
    const ready = () => { if (a && b) useCloud.setState({ status: 'ready' }) }
    const files = new Map<string, CloudFile>()
    off.push(onSnapshot(collection(db, 'users', uid, 'cloudFiles'), (s) => {
      if (started !== uid) return
      for (const c of s.docChanges()) if (c.type === 'removed') files.delete(c.doc.id); else files.set(c.doc.id, toFile(c.doc))
      a = true; useCloud.setState({ files: [...files.values()].filter((f) => f.ownerUid === uid) }); ready()
    }, bad))
    off.push(onSnapshot(collection(db, 'users', uid, 'cloudFolders'), (s) => { if (started !== uid) return; b = true; useCloud.setState({ folders: s.docs.map(toFolder).filter((f) => f.ownerUid === uid).sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true })) }); ready() }, bad))
    void checkService()
  } catch (e) { bad(e) }
}

/** Asks the project's storage itself, so setup problems are named before an upload fails. */
export async function checkService() {
  const uid = useAuth.getState().user?.uid; if (!uid || !navigator.onLine) return
  let service: Service = 'unknown'
  try { const { storage, ref, list } = await st(); await list(ref(storage, `users/${uid}/cloud/photos`), { maxResults: 1 }); service = 'ready' }
  catch (e) { const c = codeOf(e); service = c === 'storage/unauthorized' ? 'blocked' : c === 'storage/object-not-found' || c === 'storage/bucket-not-found' || c === 'storage/no-default-bucket' || (e as { status?: number }).status === 404 ? 'missing' : 'unknown' }
  if (service === 'missing') console.warn('[cloud] The project has no storage bucket: Firebase console, Storage, Get started, then publish storage.rules.')
  if (service === 'blocked') console.warn('[cloud] storage.rules are not published.')
  if (useCloud.getState().uid === uid) useCloud.setState({ service })
}

/** Keeps the library live while something needs it. All users share the same two listeners, which stay a little after the last one leaves. */
export function openCloud(): () => void {
  users++; clearTimeout(closing); void start(); let gone = false
  return () => { if (gone) return; gone = true; if (--users === 0) closing = setTimeout(() => { if (!users) { stop(); useCloud.setState(empty(), true) } }, 180_000) }
}
export const retryCloud = () => { started = ''; void start() }
export function useCloudLibrary() { const uid = useAuth((s) => s.user?.uid); useEffect(() => (uid ? openCloud() : undefined), [uid]); return useCloud() }
/** For work outside a page: the library, once it has arrived. */
export async function loaded(): Promise<State> {
  if (!firebaseConfigured) throw new Error('Cloud isn’t available in this copy of Hobbay.')
  if (!useAuth.getState().user) throw new Error('Sign in to use Cloud.')
  const release = openCloud()
  try {
    return await new Promise<State>((yes, no) => {
      const t = setTimeout(() => { un(); no(new Error('Your cloud library didn’t load in time. Check your connection.')) }, 20_000)
      const look = (s: State) => { if (s.status === 'ready') { clearTimeout(t); un(); yes(s) } else if (s.status === 'error') { clearTimeout(t); un(); no(new Error(s.error)) } }
      const un = useCloud.subscribe(look); look(useCloud.getState())
    })
  } finally { release() }
}

/** Addresses are asked for once per session with the account's own sign-in, and are never saved. */
const urls = new Map<string, Promise<string>>()
export function urlOf(path: string, fresh = false): Promise<string> {
  const uid = useAuth.getState().user?.uid
  if (!uid || !path.startsWith(`users/${uid}/cloud/`)) return Promise.reject(new Error('This file belongs to another account.'))
  const had = urls.get(path); if (had && !fresh) return had
  const p = st().then(({ storage, ref, getDownloadURL }) => getDownloadURL(ref(storage, path)))
  urls.set(path, p); p.catch(() => { if (urls.get(path) === p) urls.delete(path) })
  return p
}

let account = useAuth.getState().user?.uid ?? ''
useAuth.subscribe((s) => { const now = s.user?.uid ?? ''; if (now === account) return; const was = account; account = now; reset(was); if (now && users) void start() })
