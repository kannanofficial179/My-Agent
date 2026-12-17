/**
 * My Creations and Generation History. Kept on this device in their own small database (not the main one, so pictures are never copied into
 * cloud sync), and keyed by account so one person never sees another's pictures on a shared device.
 */
import { openDB } from 'idb'

export type Access = 'free' | 'personal'
export interface Creation { id: string; uid: string; blob: Blob; prompt: string; negative?: string; style?: string; ratio: string; size: string; width: number; height: number; model: string; modelId: string; access: Access; at: number }
export interface HistoryItem { id: string; uid: string; at: number; prompt: string; model: string; access: Access; requested: number; generated: number; charged: number; status: 'COMPLETED' | 'FAILED' | 'CANCELLED'; error?: string }

const db = () => openDB('hobbay-images', 2, { upgrade(d) { if (!d.objectStoreNames.contains('creations')) d.createObjectStore('creations', { keyPath: 'id' }).createIndex('byUser', 'uid'); if (!d.objectStoreNames.contains('history')) d.createObjectStore('history', { keyPath: 'id' }).createIndex('byUser', 'uid'); if (!d.objectStoreNames.contains('jobs')) d.createObjectStore('jobs', { keyPath: 'id' }).createIndex('byUser', 'uid') } })
const mine = async <T extends { uid: string; at: number }>(store: 'creations' | 'history', uid: string) => { const d = await db(); const rows = (await d.getAllFromIndex(store, 'byUser', uid)) as T[]; d.close(); return rows.sort((a, b) => b.at - a.at) }

export const listCreations = (uid: string) => mine<Creation>('creations', uid)
export async function addCreation(c: Creation) { const d = await db(); await d.put('creations', c); d.close() }
export async function getCreation(uid: string, id: string) { const d = await db(); const c = (await d.get('creations', id)) as Creation | undefined; d.close(); return c && c.uid === uid ? c : undefined }
/** Deletes only the caller's own picture. */
export async function deleteCreation(uid: string, id: string) { const c = await getCreation(uid, id); if (!c) return false; const d = await db(); await d.delete('creations', id); d.close(); return true }
export async function clearCreations(uid: string) { for (const c of await listCreations(uid)) await deleteCreation(uid, c.id) }
export const listHistory = (uid: string) => mine<HistoryItem>('history', uid)
export async function addHistory(h: HistoryItem) {
  const d = await db(); await d.put('history', h); d.close()
  const all = await listHistory(h.uid); if (all.length > 200) { const x = await db(); for (const old of all.slice(200)) await x.delete('history', old.id); x.close() }
}
export async function clearHistory(uid: string) { const d = await db(); for (const h of await listHistory(uid)) await d.delete('history', h.id); d.close() }

/** An image-generation job shown as a card in the chat. Kept so the card survives a refresh. */
export type JobStatus = 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED'
export interface JobRecord {
  id: string; uid: string; status: JobStatus; statusText: string
  req: { prompt: string; negative?: string; style?: string; ratio: string; size: 'standard' | 'hd'; count: number; modelId?: string }
  access?: Access; provider?: string; model?: string; creationIds: string[]; width?: number; height?: number; charged?: number; remaining?: number
  error?: { code: string; message: string; charged: number }; partial?: string; needsChoice?: boolean; personalReady?: boolean
  createdAt: number; startedAt?: number; completedAt?: number; attempt: number
}
export async function putJob(j: JobRecord) { const d = await db(); await d.put('jobs', j); d.close() }
export async function getJob(uid: string, id: string) { const d = await db(); const j = (await d.get('jobs', id)) as JobRecord | undefined; d.close(); return j && j.uid === uid ? j : undefined }
export async function listJobs(uid: string) { const d = await db(); const r = (await d.getAllFromIndex('jobs', 'byUser', uid)) as JobRecord[]; d.close(); return r.sort((a, b) => b.createdAt - a.createdAt) }

export type Retention = 'keep' | '30' | '7'
/** Removes this account's pictures older than the chosen number of days. */
export async function applyRetention(uid: string, retention: Retention, now = Date.now()) {
  if (retention === 'keep') return 0
  const cutoff = now - Number(retention) * 86_400_000; let n = 0
  for (const c of await listCreations(uid)) if (c.at < cutoff && (await deleteCreation(uid, c.id))) n++
  return n
}
