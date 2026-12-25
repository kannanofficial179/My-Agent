/** Files of Bobo's conversations in this app's own database. The bytes are kept once per file, however many chats use it. */
import { getDb } from '@/db/db'
import { useAuth } from '@/lib/auth'
import type { ChatFile } from './types'

const mine = (f: ChatFile) => !f.owner || f.owner === useAuth.getState().user?.uid
export const ownerNow = () => useAuth.getState().user?.uid
export const getFile = async (id: string) => { const f = await (await getDb()).get('chatFiles', id); return f && mine(f) ? f : undefined }
export const filesOf = async (conversationId: string) => (await (await getDb()).getAllFromIndex('chatFiles', 'byConv', conversationId)).filter(mine).sort((a, b) => a.at - b.at)
export const allFiles = async () => (await (await getDb()).getAll('chatFiles')).filter(mine).sort((a, b) => b.at - a.at)
export async function putFile(f: ChatFile, blob?: Blob) {
  const db = await getDb(); const tx = db.transaction(['chatFiles', 'chatBlobs'], 'readwrite'); const blobs = tx.objectStore('chatBlobs')
  if (blob && !(await blobs.getKey(f.hash))) await blobs.put({ hash: f.hash, blob })
  const old = await tx.objectStore('chatFiles').get(f.id); await tx.objectStore('chatFiles').put(f)
  if (old && old.hash !== f.hash && !(await tx.objectStore('chatFiles').index('byHash').getKey(old.hash))) await blobs.delete(old.hash)
  await tx.done; return f
}
/** Changes some fields of a file as it is stored now. Reading and sending can finish at the same moment, and neither may undo the other. */
export async function patchFile(id: string, p: Partial<ChatFile>): Promise<ChatFile | undefined> {
  const tx = (await getDb()).transaction('chatFiles', 'readwrite'); const cur = await tx.store.get(id); const next = cur && { ...cur, ...p }; if (next) await tx.store.put(next); await tx.done; return next
}
export const blobOf = async (f: Pick<ChatFile, 'hash'>) => (await (await getDb()).get('chatBlobs', f.hash))?.blob
export async function removeFile(id: string) {
  const db = await getDb(); const tx = db.transaction(['chatFiles', 'chatBlobs'], 'readwrite'); const f = await tx.objectStore('chatFiles').get(id)
  if (f) { await tx.objectStore('chatFiles').delete(id); if (!(await tx.objectStore('chatFiles').index('byHash').getKey(f.hash))) await tx.objectStore('chatBlobs').delete(f.hash) }
  await tx.done
}
export async function removeFilesOf(conversationId: string) { for (const k of await (await getDb()).getAllKeysFromIndex('chatFiles', 'byConv', conversationId)) await removeFile(k) }
export async function hashOf(bytes: BufferSource): Promise<string> { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('') }
