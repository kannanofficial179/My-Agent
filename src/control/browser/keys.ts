/**
 * The paired key lives in its own IndexedDB database as a non-extractable CryptoKey: the page can use it to prove who it is,
 * but no script can read it out, and it is never part of Hobbay's backups or cloud copy.
 */
import { openDB } from 'idb'
export interface Pairing { id: string; key: CryptoKey; at: number }
const db = () => openDB('hobbay-bridge', 1, { upgrade: (d) => { d.createObjectStore('k') } })
async function use<T>(fn: (d: Awaited<ReturnType<typeof db>>) => Promise<T>): Promise<T> { const d = await db(); try { return await fn(d) } finally { d.close() } }
export const idbKeys = {
  get: () => use(async (d) => (await d.get('k', 'pair')) as Pairing | undefined),
  put: (p: Pairing) => use(async (d) => { await d.put('k', p, 'pair') }),
  clear: () => use(async (d) => { await d.delete('k', 'pair') }),
}
export type KeyStore = typeof idbKeys
