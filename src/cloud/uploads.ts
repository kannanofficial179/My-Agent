/**
 * Uploads to Firebase Storage. Every number shown comes from Firebase's own upload events.
 * An upload keeps one id from start to finish, so trying again can never store the file twice. What is waiting is remembered (its name, not
 * the file), so after a refresh it is listed as interrupted: a browser can't reopen the file by itself, the person picks it again.
 */
import type { UploadTask } from 'firebase/storage'
import { create } from 'zustand'
import { useAuth } from '@/lib/auth'
import { codeOf, explain, fs, owner, st, still } from './fb'
import { ALLOWANCE, bytes, inspect, Meter, pathFor, safeName, saveAs, thumbFor, uniqueName } from './logic'
import { freshId } from './ops'
import { loaded, useCloud, whenAccountChanges } from './store'
import { lookAt, type Look } from './thumbs'
import type { CloudKind } from './types'

export type UploadStatus = 'waiting' | 'preparing' | 'uploading' | 'paused' | 'finalising' | 'completed' | 'failed' | 'cancelled' | 'interrupted'
export interface Upload {
  id: string; name: string; kind: CloudKind; mime: string; size: number; modifiedAt: number; sent: number; status: UploadStatus
  speed: number | null; eta: number | null; error: string; folderId: string | null; albumId: string | null; at: number
  /** The file has to be picked again before it can be sent. */ needsFile: boolean
  /** Could not be stored at all, so there is nothing to retry. */ refused?: boolean
}
export const useUploads = create<{ list: Upload[] }>(() => ({ list: [] }))
export const ACTIVE: UploadStatus[] = ['waiting', 'preparing', 'uploading', 'paused', 'finalising']
export const active = (u: Upload) => ACTIVE.includes(u.status)

const live = new Map<string, { file: File; look?: Look; task?: UploadTask; cancelled?: boolean }>()
const AT_ONCE = 2
const key = (uid: string) => `hobbay-cloud-uploads:${uid}`
const get = (id: string) => useUploads.getState().list.find((u) => u.id === id)
function set(id: string, p: Partial<Upload>) { useUploads.setState((s) => ({ list: s.list.map((u) => (u.id === id ? { ...u, ...p } : u)) })); if (p.status) { remember(); pump() } }
function remember() {
  const uid = useAuth.getState().user?.uid; if (!uid) return
  const open = useUploads.getState().list.filter((u) => !u.refused && !['completed', 'cancelled'].includes(u.status)).map(({ id, name, kind, mime, size, modifiedAt, folderId, albumId, at }) => ({ id, name, kind, mime, size, modifiedAt, folderId, albumId, at }))
  try { if (open.length) localStorage.setItem(key(uid), JSON.stringify(open)); else localStorage.removeItem(key(uid)) } catch { /* private window */ }
}
/** Another tab that is sending this file holds its lock. */
const elsewhere = async (id: string) => !!(await navigator.locks?.query().catch(() => null))?.held?.some((l) => l.name === `cloud-up-${id}`)

const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
useUploads.subscribe((s) => { if (typeof window === 'undefined') return; if (s.list.some(active)) window.addEventListener('beforeunload', warn); else window.removeEventListener('beforeunload', warn) })

/** Puts files in line. Returns their ids, in order, including the ones that were refused. */
export function addUploads(files: File[], to: { folderId?: string | null; albumId?: string | null } = {}): string[] {
  owner(); const add: Upload[] = [], ids: string[] = []
  files.forEach((file, i) => {
    const twin = [...useUploads.getState().list, ...add].find((u) => active(u) && u.size === file.size && u.modifiedAt === file.lastModified && u.name === safeName(file.name))
    if (twin) { ids.push(twin.id); return }                                          // the same file picked twice while it is on its way
    const id = freshId(), r = inspect(file), bad = 'error' in r
    add.push({ id, name: safeName(file.name), kind: bad ? 'file' : r.kind, mime: bad ? file.type : r.mime, size: file.size, modifiedAt: file.lastModified, sent: 0, status: bad ? 'failed' : 'waiting', speed: null, eta: null, error: bad ? r.error : '', refused: bad || undefined, folderId: to.folderId ?? null, albumId: to.albumId ?? null, at: Date.now() + i, needsFile: false })
    if (!bad) live.set(id, { file }); ids.push(id)
  })
  useUploads.setState((s) => ({ list: [...s.list, ...add] })); remember(); pump()
  return ids
}

function pump() {
  const l = useUploads.getState().list; let room = AT_ONCE - l.filter((u) => ['preparing', 'uploading', 'finalising'].includes(u.status)).length
  for (const u of l) if (u.status === 'waiting' && room-- > 0) { const go = () => send(u.id); set(u.id, { status: 'preparing', error: '' }); if (navigator.locks) void navigator.locks.request(`cloud-up-${u.id}`, go); else void go() }
}

async function exists(path: string, size: number) {
  const { storage, ref, getMetadata } = await st()
  try { return (await getMetadata(ref(storage, path))).size === size } catch (e) { if (codeOf(e) === 'storage/object-not-found') return false; throw e }
}

/** Refuses a file that doesn't fit beside what is stored and what is already on its way. */
function room(id: string, size: number, files: { id: string; size: number }[]) {
  const there = new Set(files.map((f) => f.id)), coming = useUploads.getState().list.filter((u) => u.id !== id && !there.has(u.id) && ['preparing', 'uploading', 'paused', 'finalising'].includes(u.status)).reduce((n, u) => n + u.size, 0)
  const free = Math.max(0, ALLOWANCE - files.reduce((n, f) => n + f.size, 0) - coming)
  if (size > free && !there.has(id)) throw new Error(`Not enough space: this needs ${bytes(size)} and ${bytes(free)} of your ${bytes(ALLOWANCE)} is free. Delete something from Trash or Storage first.`)
}

async function send(id: string) {
  const job = live.get(id), first = get(id); if (!job || !first) return
  let uid = ''
  const stopped = () => { still(uid); if (job.cancelled) throw Object.assign(new Error(), { code: 'storage/canceled' }) }
  try {
    uid = owner(); room(id, first.size, (await loaded()).files); 
    // the file may have been moved or changed since it was picked
    try { await job.file.slice(0, 1).arrayBuffer() } catch { throw new Error('This file can’t be read any more. It was moved, changed or deleted on your device.') }
    job.look ??= await lookAt(job.file, first.kind); stopped()
    const path = pathFor(uid, first.kind, id), s = await st()
    // an earlier try may have arrived although the answer got lost
    if (!(first.sent > 0 && await exists(path, first.size))) {
      stopped(); const meter = new Meter()
      const task = s.uploadBytesResumable(s.ref(s.storage, path), job.file, { contentType: first.mime, cacheControl: 'private, max-age=31536000, immutable', contentDisposition: saveAs(first.name), customMetadata: { ownerUid: uid } })
      job.task = task; meter.add(0); set(id, { status: 'uploading' })
      await new Promise<void>((yes, no) => task.on('state_changed', (x) => {
        if (get(id)?.status === 'finalising') return
        const state: UploadStatus = x.state === 'paused' ? 'paused' : 'uploading'; if (state === 'paused') meter.reset(); else meter.add(x.bytesTransferred)
        const was = get(id)?.status; const p = { sent: x.bytesTransferred, ...(state === 'paused' ? { speed: null, eta: null } : meter.read(x.totalBytes)) }
        if (was === state) set(id, p); else set(id, { ...p, status: state })
      }, no, () => (task.snapshot.metadata?.size === first.size ? yes() : no(new Error('The file didn’t arrive in full. Try again.')))))
    }
    stopped(); set(id, { status: 'finalising', sent: first.size, speed: null, eta: null })
    await finish(uid, first, path, job.look)
    live.delete(id); set(id, { status: 'completed' })
  } catch (e) {
    job.task = undefined
    if (codeOf(e) === 'storage/canceled') { if (!get(id)) live.delete(id); else set(id, { status: 'cancelled', speed: null, eta: null }) }
    else if (get(id)) set(id, { status: 'failed', error: navigator.onLine ? explain(e) : 'You’re offline. Try again when you’re back.', speed: null, eta: null })
  }
}

/** The file is stored: add its small picture and put it in the library. Doing this twice changes nothing. */
async function finish(uid: string, u: Pick<Upload, 'id' | 'name' | 'kind' | 'mime' | 'size' | 'modifiedAt' | 'folderId' | 'albumId'>, path: string, look?: Look) {
  const s = await st(), m = await fs(); let thumbPath: string | null = null
  if (look?.thumb) try { thumbPath = thumbFor(uid, u.id); await s.uploadBytes(s.ref(s.storage, thumbPath), look.thumb, { contentType: look.thumb.type, cacheControl: 'private, max-age=31536000, immutable', customMetadata: { ownerUid: uid } }) } catch { thumbPath = null }
  still(uid)
  const lib = useCloud.getState(), folderId = lib.folders.some((f) => f.id === u.folderId) ? u.folderId : null
  const name = uniqueName(u.name, lib.files.filter((f) => f.folderId === folderId && !f.trashedAt && f.id !== u.id).map((f) => f.name))
  await m.setDoc(m.doc(m.db, 'users', uid, 'cloudFiles', u.id), {
    id: u.id, ownerUid: uid, name, path, thumbPath, kind: u.kind, mime: u.mime, size: u.size, width: look?.width ?? null, height: look?.height ?? null, duration: look?.duration ?? null,
    favourite: false, folderId, albumIds: u.albumId && lib.folders.some((f) => f.id === u.albumId) ? [u.albumId] : [], trashedAt: null, viewedAt: null, position: 0, modifiedAt: u.modifiedAt, uploadedAt: m.serverTimestamp(), updatedAt: m.serverTimestamp(),
  })
  if (name !== u.name) { set(u.id, { name }); void s.updateMetadata(s.ref(s.storage, path), { contentDisposition: saveAs(name) }).catch(() => undefined) }
}

export const pauseUpload = (id: string) => { live.get(id)?.task?.pause() }
export const resumeUpload = (id: string) => { live.get(id)?.task?.resume() }
export function cancelUpload(id: string) {
  const u = get(id), job = live.get(id); if (!u || u.status === 'finalising' || u.status === 'completed') return
  if (job) job.cancelled = true
  if (job?.task) job.task.cancel(); else if (u.status !== 'preparing') { set(id, { status: 'cancelled', needsFile: false }) }
}
/** Sends a failed, cancelled or interrupted upload again, under the same id. `file` is needed when the browser no longer has it. */
export function retryUpload(id: string, file?: File): string | null {
  const u = get(id); if (!u || active(u) || u.refused || u.status === 'completed') return null
  if (file) { if (file.size !== u.size || file.lastModified !== u.modifiedAt) return `That is a different file. Pick “${u.name}” again.`; live.set(id, { file }) }
  const job = live.get(id); if (!job) { set(id, { status: 'interrupted', needsFile: true }); return null }
  job.cancelled = false; set(id, { status: 'waiting', sent: u.sent, error: '', needsFile: false }); return null
}
/** Takes finished, failed and cancelled ones off the list. */
export function clearUploads(id?: string) { useUploads.setState((s) => ({ list: s.list.filter((u) => active(u) || (id && u.id !== id)) })); for (const k of live.keys()) if (!get(k)) live.delete(k); remember() }

/** After a refresh: what was still on its way. A file that had fully arrived is simply finished; the rest must be picked again. */
export async function recoverUploads() {
  const uid = useAuth.getState().user?.uid; if (!uid) return
  let was: Upload[] = []; try { was = JSON.parse(localStorage.getItem(key(uid)) ?? '[]') as Upload[] } catch { /* nothing readable */ }
  for (const u of was) {
    if (get(u.id) || await elsewhere(u.id)) continue
    if (useAuth.getState().user?.uid !== uid) return
    if (get(u.id)) continue
    useUploads.setState((s) => ({ list: [...s.list, { ...u, sent: 0, status: 'interrupted', speed: null, eta: null, error: '', needsFile: true }] }))
    try {
      if (!await exists(pathFor(uid, u.kind, u.id), u.size)) continue
      const lib = await loaded(); if (!lib.files.some((f) => f.id === u.id)) await finish(uid, u, pathFor(uid, u.kind, u.id))
      if (get(u.id)?.status === 'interrupted') set(u.id, { status: 'completed', sent: u.size, needsFile: false })
    } catch { /* it stays listed as interrupted */ }
  }
}
/** Resolves when these uploads have ended, one way or another. */
export const uploadsEnded = (ids: string[], tick?: (l: Upload[]) => void, signal?: AbortSignal) => new Promise<Upload[]>((yes) => {
  const look = () => { const l = useUploads.getState().list.filter((u) => ids.includes(u.id)); tick?.(l); if (signal?.aborted) l.forEach((u) => cancelUpload(u.id)); if (!l.some(active)) { un(); signal?.removeEventListener('abort', look); yes(l) } }
  const un = useUploads.subscribe(look); signal?.addEventListener('abort', look); look()
})

whenAccountChanges((previous) => {
  for (const j of live.values()) { j.cancelled = true; j.task?.cancel() }
  live.clear(); useUploads.setState({ list: [] }); if (previous) try { localStorage.removeItem(key(previous)) } catch { /* */ }
})
