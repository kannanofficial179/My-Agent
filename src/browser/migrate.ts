/** Clears out what the removed external Chrome control kept on this device, and carries over the settings that still apply. Safe to run again. */
import { getDb } from '@/db/db'

const LEGACY = 'chromiumControl', GONE = ['chromiumAccess', LEGACY]
let ran: Promise<void> | null = null
async function run() {
  const db = await getDb(), old = await db.get('settings', LEGACY), now = await db.get('settings', 'boboControl')
  if (old !== undefined && now === undefined) await db.put('settings', old, 'boboControl')
  for (const k of GONE) await db.delete('settings', k)
  // the pairing key had its own database
  try { indexedDB.deleteDatabase('hobbay-bridge') } catch { /* never existed */ }
}
export const dropOldSettings = () => (ran ??= run().catch(() => { ran = null }))
/** After a backup from an older version is restored. */
export const resetMigration = () => { ran = null }
