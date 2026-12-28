/**
 * Videos kept on this device. A video is stored in pieces: each piece and the new total are written in one step, so what the list says is stored is
 * exactly what is there, also after a crash or a refresh. Nothing here ever touches the original file, and nothing finished is removed by itself.
 */
import { getDb } from '@/db/db'
import type { OfflineVideo } from '@/db/types'

export const PART = 4 * 1024 * 1024
/** Kept free for everything else Hobbay saves. */
export const SPARE = 50 * 1024 * 1024
export const LARGE = 500 * 1024 * 1024

export const records = async () => (await (await getDb()).getAll('offlineVideos')).sort((a, b) => b.at - a.at)
export const record = async (id: string) => (await getDb()).get('offlineVideos', id)
export const putRecord = async (r: OfflineVideo) => { await (await getDb()).put('offlineVideos', r) }
const range = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity])

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
/** A fingerprint of a piece, so a damaged copy is noticed. Browsers only offer it on secure pages. */
const sumOf = async (b: ArrayBuffer) => (globalThis.crypto?.subtle ? hex(await crypto.subtle.digest('SHA-256', b)) : '')

/** Writes the next piece and the new total together. */
export async function addPart(r: OfflineVideo, bytes: Uint8Array): Promise<OfflineVideo> {
  const data = bytes.slice().buffer, sum = await sumOf(data), next = { ...r, got: r.got + data.byteLength, parts: r.parts + 1 }
  const tx = (await getDb()).transaction(['offlineVideos', 'offlineParts'], 'readwrite')
  try {
    await Promise.all([tx.objectStore('offlineParts').put({ id: r.id, n: r.parts, blob: new Blob([data]), size: data.byteLength, sum }), tx.objectStore('offlineVideos').put(next), tx.done])
  } catch (e) { await tx.done.catch(() => undefined); throw tx.error ?? e }
  return next
}
export async function dropParts(id: string) { await (await getDb()).delete('offlineParts', range(id)) }
/** Takes the copy off this device: the pieces and its line in the list, in one step. */
export async function dropCopy(id: string) {
  const tx = (await getDb()).transaction(['offlineVideos', 'offlineParts'], 'readwrite')
  await Promise.all([tx.objectStore('offlineParts').delete(range(id)), tx.objectStore('offlineVideos').delete(id), tx.done])
}

/** The stored video as one file. It points at the stored pieces, so a long film isn't read into memory. Fails when a piece is missing. */
export async function blobOf(r: OfflineVideo): Promise<Blob> {
  const parts = await (await getDb()).getAll('offlineParts', range(r.id))
  if (parts.length !== r.parts || parts.some((p, i) => p.n !== i || p.blob.size !== p.size) || parts.reduce((n, p) => n + p.size, 0) !== r.size) throw new Error(GONE)
  return new Blob(parts.map((p) => p.blob), { type: r.mime })
}
export const GONE = 'Part of this download is missing. The browser may have cleared it to save space. Delete the copy and download it again.'
/** Reads every piece back and compares it with what was received. */
export async function intact(r: OfflineVideo, step?: (done: number) => void): Promise<boolean> {
  const db = await getDb(); let total = 0
  for (let n = 0; n < r.parts; n++) {
    const p = await db.get('offlineParts', [r.id, n]); if (!p) return false
    const data = await p.blob.arrayBuffer().catch(() => null); if (!data || data.byteLength !== p.size || (p.sum && await sumOf(data) !== p.sum)) return false
    total += data.byteLength; step?.(total)
  }
  return total === r.size
}

export interface Space { used: number | null; allowed: number | null; free: number | null; /** The browser promised not to clear it by itself. */ kept: boolean | null }
/** The browser's own figures; null where it doesn't say. */
export async function space(): Promise<Space> {
  let used: number | null = null, allowed: number | null = null, kept: boolean | null = null
  try { const e = await navigator.storage?.estimate?.(); used = e?.usage ?? null; allowed = e?.quota ?? null } catch { /* not reported */ }
  try { kept = (await navigator.storage?.persisted?.()) ?? null } catch { /* not reported */ }
  return { used, allowed, free: used !== null && allowed !== null ? Math.max(0, allowed - used) : null, kept }
}
/** Asks the browser not to clear Hobbay's storage. It decides by itself, and the answer may be no. */
export async function askToKeep(): Promise<boolean> { try { return (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false } catch { return false } }
