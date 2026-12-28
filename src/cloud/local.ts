/**
 * Local Media: photos and videos the person picked from this device, to look at here. Separate from My Cloud in every way: its own list, its own
 * counts, and nothing is sent, copied or saved. Only the browser's reference to each file is held, in memory, so the list empties when Hobbay is
 * closed or the account changes. Removing something here only forgets the reference; the file on the device is never touched.
 */
import { create } from 'zustand'
import { whenAccountChanges } from './store'
import { kindFor, safeName } from './logic'
import { freshId } from './ops'
import { lookAt } from './thumbs'
import type { CloudFile } from './types'

export interface LocalItem { /** The shape the viewer and player understand; its paths start with "local:", never a cloud path. */ media: CloudFile; file: File; /** Can't be read any more. */ missing: boolean; /** The upload made from it, which becomes the cloud copy's id. */ upload: string | null }
export const useLocal = create<{ list: LocalItem[] }>(() => ({ list: [] }))
export const isLocal = (f: Pick<CloudFile, 'path'>) => f.path.startsWith('local:')
export const GONE = 'This file can’t be opened any more. It was moved, changed or deleted on your device. Choose it again.'

const get = (id: string) => useLocal.getState().list.find((x) => x.media.id === id)
const change = (id: string, p: Partial<LocalItem>) => useLocal.setState((s) => ({ list: s.list.map((x) => (x.media.id === id ? { ...x, ...p } : x)) }))
const open = new Map<string, string>(), thumbs = new Map<string, Promise<string>>()

/** Returns how many could not be shown because they are not photos or videos. */
export function addLocal(files: File[]): { added: number; skipped: number } {
  const have = useLocal.getState().list, add: LocalItem[] = []; let skipped = 0
  for (const file of files) {
    const t = kindFor(file); if (!t || t.kind === 'file') { skipped++; continue }
    const same = (x: LocalItem) => !x.missing && x.media.name === safeName(file.name) && x.file.size === file.size && x.file.lastModified === file.lastModified; if (have.some(same) || add.some(same)) continue
    const id = freshId()
    add.push({ file, missing: false, upload: null, media: { id, ownerUid: '', name: safeName(file.name), path: `local:file:${id}`, thumbPath: `local:thumb:${id}`, kind: t.kind, mime: t.mime, size: file.size, uploadedAt: 0, updatedAt: 0, modifiedAt: file.lastModified, width: null, height: null, duration: null, favourite: false, folderId: null, albumIds: [], trashedAt: null, viewedAt: null, position: 0 } })
  }
  useLocal.setState((s) => ({ list: [...add, ...s.list] })); return { added: add.length, skipped }
}
/** Whether the browser can still read it. It can't once the file is moved, changed or deleted, or a memory card is taken out. */
export async function readable(id: string): Promise<boolean> {
  const x = get(id); if (!x) return false
  try { await x.file.slice(0, 1).arrayBuffer(); if (x.missing) change(id, { missing: false }); return true } catch { change(id, { missing: true }); release(id); return false }
}

let queue: Promise<unknown>[] = [Promise.resolve(), Promise.resolve()], turn = 0
/** Two at a time, and only for files near the screen, so choosing hundreds doesn't fill the memory. */
function thumb(id: string): Promise<string> {
  const had = thumbs.get(id); if (had) return had
  const i = turn++ % queue.length
  const p = queue[i].then(async () => {
    const x = get(id); if (!x || !(await readable(id))) throw new Error(GONE)
    const l = await lookAt(x.file, x.media.kind), now = get(id); if (!now) throw new Error(GONE)
    change(id, { media: { ...now.media, width: l.width, height: l.height, duration: l.duration } })
    if (!l.thumb) throw new Error('No picture for this file.')
    return URL.createObjectURL(l.thumb)
  })
  queue[i] = p.catch(() => undefined); thumbs.set(id, p); p.catch(() => undefined); return p
}
/** An address for a local path that works only in this page. */
export async function localUrl(path: string): Promise<string> {
  const [, what, id] = path.split(':'); if (what === 'thumb') return thumb(id)
  if (!(await readable(id))) throw new Error(GONE)
  const had = open.get(id); if (had) return had
  const url = URL.createObjectURL(get(id)!.file); open.set(id, url); return url
}
/** The file itself, for work that reads it directly. Undefined for a cloud file. */
export const fileOf = (id: string): File | undefined => get(id)?.file
/** Lets go of the opened file once its viewer is closed. */
export function release(id: string) { const u = open.get(id); if (u) { URL.revokeObjectURL(u); open.delete(id) } }
export function removeLocal(ids: string[]) {
  for (const id of ids) { release(id); void thumbs.get(id)?.then((u) => URL.revokeObjectURL(u), () => undefined); thumbs.delete(id) }
  useLocal.setState((s) => ({ list: s.list.filter((x) => !ids.includes(x.media.id)) }))
}
export const setUpload = (id: string, upload: string) => change(id, { upload })
/** Where a local video was left, for as long as the list lives. */
export function keepPosition(id: string, position: number) { const x = get(id); if (x) change(id, { media: { ...x.media, position } }) }

whenAccountChanges(() => { removeLocal(useLocal.getState().list.map((x) => x.media.id)); queue = [Promise.resolve(), Promise.resolve()] })
