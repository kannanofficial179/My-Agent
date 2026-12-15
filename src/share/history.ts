import { getDb } from '@/db/db'
import type { FailCode, ShareKind } from './protocol'

export interface ShareRecord {
  id: string; dir: 'sent' | 'received'; at: number; deviceName: string; did: string; kind: ShareKind; title: string; count: number; bytes: number; durationMs: number
  status: 'verified' | 'failed' | 'declined' | 'cancelled'; code?: FailCode
  /** How to rebuild what was sent, so a failed transfer can be tried again. Files picked from the device can't be rebuilt. */
  retry?: { kind: ShareKind; ids: string[] }
  /** The received files that belong to this record. */
  fileIds?: string[]
}
export async function addRecord(r: ShareRecord) { await (await getDb()).put('shareHistory', r) }
export async function listRecords(): Promise<ShareRecord[]> { return (await (await getDb()).getAllFromIndex('shareHistory', 'byAt')).reverse() }
/** Clears the list of transfers only. Received files stay until they are deleted on their own. */
export async function clearRecords() { await (await getDb()).clear('shareHistory') }
export async function removeRecord(id: string) { await (await getDb()).delete('shareHistory', id) }

export interface SharedFile { id: string; blob: Blob; name: string; mime: string; size: number; root: string; at: number; from: string }
export async function saveSharedFile(f: SharedFile) { await (await getDb()).put('sharedFiles', f) }
export async function listSharedFiles(): Promise<SharedFile[]> { return (await (await getDb()).getAll('sharedFiles')).sort((a, b) => b.at - a.at) }
export async function deleteSharedFile(id: string) { await (await getDb()).delete('sharedFiles', id) }
export async function clearSharedFiles() { await (await getDb()).clear('sharedFiles') }
export async function sharedFilesBytes() { return (await listSharedFiles()).reduce((n, f) => n + f.size, 0) }
export async function hasReceivedRoot(root: string) { return (await listSharedFiles()).some((f) => f.root === root) }
/** Files whose picture may be shown inline. SVG and HTML are never rendered, because they can carry script. */
export const SAFE_IMAGE = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/i
