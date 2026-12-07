/**
 * Plugin tokens at rest: AES-GCM encrypted with a key that cannot be exported, in their own database
 * (so backups and cloud sync never contain them). Honest limit of a web app: code running on this same site could still ask
 * the browser to decrypt; this is not a hardware keystore.
 */
import { openDB } from 'idb'

const db = () => openDB('hobbay-vault', 1, { upgrade(d) { d.createObjectStore('v') } })
async function key(): Promise<CryptoKey> {
  const d = await db()
  try {
    let k = (await d.get('v', '#key')) as CryptoKey | undefined
    if (!k) { k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); await d.put('v', k, '#key') }
    return k
  } finally { d.close() }
}
export async function setSecret(id: string, value: Record<string, string>) {
  const k = await key(); const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify(value)))
  const d = await db(); await d.put('v', { iv, data }, id); d.close()
}
export async function getSecret(id: string): Promise<Record<string, string> | null> {
  const d = await db(); const row = (await d.get('v', id)) as { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer } | undefined; d.close()
  if (!row) return null
  try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv }, await key(), row.data))) as Record<string, string> } catch { return null }
}
export async function removeSecret(id: string) { const d = await db(); await d.delete('v', id); d.close() }
export async function clearVault() { const d = await db(); await d.clear('v'); d.close() }
