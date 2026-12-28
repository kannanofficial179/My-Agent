/**
 * What takes up this app's space on this device, measured: every record in the app's databases, every file in its
 * offline caches, and local storage. Used and allowed space come from the browser. Nothing here is estimated by us.
 */
import { openDB } from 'idb'
import { getDb } from '@/db/db'

export interface Part { name: string; bytes: number; items: number }
export interface Usage {
  /** The browser's own figures; absent when it doesn't report them. */ used?: number; allowed?: number
  parts: Part[]
}

const GROUPS: [string, string[]][] = [
  ['Music files you added', ['musicFiles']],
  ['Music library & playlists', ['tracks', 'playlists', 'playHistory']],
  ['Videos kept for offline', ['offlineVideos', 'offlineParts']],
  ['Videos & watch history', ['videos', 'videoCollections', 'watchHistory']],
  ['Chess & games', ['games', 'analyses', 'puzzleProgress', 'puzzleAttempts', 'training', 'achievements', 'openingProgress', 'lessonProgress', 'coach', 'daily', 'gameSaves', 'gameRuns', 'gameStats', 'dailyChallenges']],
  ['Notes, tasks & calendar', ['notes', 'tasks', 'reminders', 'alarms', 'focusSessions', 'events', 'budgets', 'budgetMembers', 'budgetPayments', 'budgetExpenses', 'budgetCategories', 'budgetItems', 'budgetAllocations', 'budgetSettlements', 'budgetReceipts', 'budgetEvents', 'budgetEntries', 'budgetPlans']],
  ['Bobo: chats, memory & workflows', ['conversations', 'messages', 'chatFiles', 'chatBlobs', 'memories', 'agentActions', 'agentContext', 'workflows', 'workflowRuns']],
]
const OTHER = 'Settings, profile & other'

/** Bytes a stored value holds: its text form plus the full size of any files inside it. */
export function sizeOf(value: unknown): number {
  let files = 0
  const text = JSON.stringify(value, (_k, v: unknown) => {
    if (typeof Blob !== 'undefined' && v instanceof Blob) { files += v.size; return 0 }
    if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) { files += v.byteLength; return 0 }
    return v
  })
  return files + (text ? new TextEncoder().encode(text).length : 0)
}

async function measure(parts: Map<string, Part>, name: string, bytes: number, items = 1) {
  const p = parts.get(name) ?? { name, bytes: 0, items: 0 }
  parts.set(name, { name, bytes: p.bytes + bytes, items: p.items + items })
}

export async function storageUsage(): Promise<Usage> {
  const parts = new Map<string, Part>()

  const db = await getDb()
  for (const store of Array.from(db.objectStoreNames)) {
    const group = GROUPS.find(([, stores]) => stores.includes(store))?.[0] ?? OTHER
    for (let c = await db.transaction(store).store.openCursor(); c; c = await c.continue()) await measure(parts, group, sizeOf(c.value))
  }
  // the account-sync notes live in their own small database
  try {
    const names = (await indexedDB.databases?.())?.map((d) => d.name) ?? []
    if (names.includes('hobbay-music-sync')) {
      const notes = await openDB('hobbay-music-sync')
      for (const v of await notes.getAll('kv')) await measure(parts, 'Sync records', sizeOf(v))
      notes.close()
    }
  } catch { /* not listable in this browser: it falls under "not itemised" */ }

  if (typeof caches !== 'undefined') for (const key of await caches.keys()) {
    const name = key === 'hobbay-posters' ? 'Movie posters' : key === 'bobo-voice' ? 'Bobo’s voice model' : 'App files for offline use'
    const cache = await caches.open(key)
    for (const request of await cache.keys()) { const res = await cache.match(request); if (res) await measure(parts, name, (await res.blob()).size) }
  }

  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; await measure(parts, OTHER, new TextEncoder().encode(k + (localStorage.getItem(k) ?? '')).length) }

  let used: number | undefined; let allowed: number | undefined
  try { const e = await navigator.storage?.estimate?.(); used = e?.usage; allowed = e?.quota } catch { /* not reported */ }
  return { used, allowed, parts: [...parts.values()].filter((p) => p.bytes > 0).sort((a, b) => b.bytes - a.bytes) }
}

/** The measured parts, plus whatever the browser counts beyond them, each with its share of the total. */
export function breakdown(u: Usage) {
  const measured = u.parts.reduce((n, p) => n + p.bytes, 0)
  const total = Math.max(u.used ?? 0, measured)
  const rest = total - measured
  const rows = rest > 0 ? [...u.parts, { name: 'Not itemised (browser overhead)', bytes: rest, items: 0 }] : u.parts
  return { total, free: u.allowed !== undefined && u.used !== undefined ? Math.max(0, u.allowed - u.used) : undefined, rows: rows.map((p) => ({ ...p, share: total ? p.bytes / total : 0 })) }
}

export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`)
