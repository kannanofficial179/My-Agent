/** Changes to the library. Each writes only the fields it means to, so two devices don't undo each other, and never brings back a deleted item. */
import type { UpdateData } from 'firebase/firestore'
import { newId } from '@/lib/game'
import { codeOf, fs, owner, st } from './fb'
import { renamed, safeName, saveAs, uniqueName } from './logic'
import { useCloud } from './store'
import type { CloudFile, CloudFolder } from './types'

export const freshId = () => crypto.randomUUID?.() ?? `${newId()}-${newId()}-${newId()}`.slice(0, 60)
const own = (f: { ownerUid: string }) => { const uid = owner(); if (f.ownerUid !== uid) throw new Error('This belongs to another account.'); return uid }
type Patch = Record<string, unknown>

async function patch(files: CloudFile[], make: (f: CloudFile, m: Awaited<ReturnType<typeof fs>>) => Patch) {
  const m = await fs()
  for (let i = 0; i < files.length; i += 200) {
    const b = m.writeBatch(m.db)
    for (const f of files.slice(i, i + 200)) b.update(m.doc(m.db, 'users', own(f), 'cloudFiles', f.id), { ...make(f, m), updatedAt: m.serverTimestamp() } as UpdateData<Patch>)
    await b.commit()
  }
}

export const setFavourite = (files: CloudFile[], on: boolean) => patch(files, () => ({ favourite: on }))
export const moveTo = (files: CloudFile[], folderId: string | null) => patch(files, () => ({ folderId }))
export const toTrash = (files: CloudFile[]) => patch(files, (_, m) => ({ trashedAt: m.serverTimestamp() }))
export const restore = (files: CloudFile[]) => patch(files, () => ({ trashedAt: null }))
export const addToAlbum = (files: CloudFile[], album: string) => patch(files.filter((f) => !f.albumIds.includes(album)), (_, m) => ({ albumIds: m.arrayUnion(album) }))
export const removeFromAlbum = (files: CloudFile[], album: string) => patch(files, (_, m) => ({ albumIds: m.arrayRemove(album) }))
export const viewed = (f: CloudFile) => patch([f], (_, m) => ({ viewedAt: m.serverTimestamp() }))
export const savePosition = (f: CloudFile, at: number, length?: number) => patch([f], () => ({ position: Math.round(at * 10) / 10, ...(length && !f.duration ? { duration: length } : {}) }))

export async function renameFile(f: CloudFile, typed: string): Promise<string> {
  own(f); const others = useCloud.getState().files.filter((x) => x.id !== f.id && x.folderId === f.folderId && !x.trashedAt).map((x) => x.name)
  const name = uniqueName(renamed(f.name, typed), others); if (name === f.name) return name
  await patch([f], () => ({ name }))
  // the name a plain download gets; the library's own name is already right if this fails
  try { const { storage, ref, updateMetadata } = await st(); await updateMetadata(ref(storage, f.path), { contentDisposition: saveAs(name) }) } catch { /* */ }
  return name
}

/** Deletes the stored file first and its record last, so a file is never left behind unseen. */
export async function deleteForever(files: CloudFile[], step?: (done: number) => void): Promise<{ done: number; failed: number }> {
  const s = await st(), m = await fs(); let done = 0, failed = 0
  const drop = async (path: string) => { try { await s.deleteObject(s.ref(s.storage, path)) } catch (e) { if (codeOf(e) !== 'storage/object-not-found') throw e } }
  for (const f of files) {
    try { const uid = own(f); await drop(f.path); if (f.thumbPath) await drop(f.thumbPath); await m.deleteDoc(m.doc(m.db, 'users', uid, 'cloudFiles', f.id)); done++ } catch { failed++ }
    step?.(done + failed)
  }
  return { done, failed }
}

export async function createFolder(kind: CloudFolder['kind'], typed: string, parentId: string | null = null): Promise<CloudFolder> {
  const uid = owner(), m = await fs(), id = freshId(), now = Date.now()
  const name = uniqueName(safeName(typed).slice(0, 110), useCloud.getState().folders.filter((f) => f.kind === kind && f.parentId === parentId).map((f) => f.name))
  const folder = { id, ownerUid: uid, kind, name, parentId }
  await m.setDoc(m.doc(m.db, 'users', uid, 'cloudFolders', id), { ...folder, createdAt: m.serverTimestamp(), updatedAt: m.serverTimestamp() })
  return { ...folder, createdAt: now, updatedAt: now }
}
export async function renameFolder(f: CloudFolder, typed: string) { const uid = own(f), m = await fs(); await m.updateDoc(m.doc(m.db, 'users', uid, 'cloudFolders', f.id), { name: safeName(typed).slice(0, 110), updatedAt: m.serverTimestamp() }) }
/** Takes the album or folder away. Its files stay: they leave the album, or move up to the folder above. */
export async function deleteFolder(f: CloudFolder) {
  const uid = own(f), m = await fs(), { files, folders } = useCloud.getState()
  if (f.kind === 'album') await removeFromAlbum(files.filter((x) => x.albumIds.includes(f.id)), f.id)
  else {
    await moveTo(files.filter((x) => x.folderId === f.id), f.parentId)
    for (const c of folders.filter((x) => x.parentId === f.id)) await m.updateDoc(m.doc(m.db, 'users', uid, 'cloudFolders', c.id), { parentId: f.parentId, updatedAt: m.serverTimestamp() })
  }
  await m.deleteDoc(m.doc(m.db, 'users', uid, 'cloudFolders', f.id))
}
