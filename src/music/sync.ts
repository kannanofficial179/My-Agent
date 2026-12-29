/**
 * The music library follows the signed-in account. IndexedDB stays the working copy; this keeps it and the account's
 * copy the same, one record at a time. Only descriptions travel: names, order, favourites, provider video ids and
 * play counts. Audio files and cached media are never read here.
 */
import { openDB, type IDBPDatabase } from 'idb'
import { create } from 'zustand'
import { getDb } from '@/db/db'
import { DEFAULT_SETTINGS, type Playlist, type Settings, type Track } from '@/db/types'
import { newId } from '@/lib/game'
import { useApp } from '@/store/app'
import { canon, resolve, type Rec } from './merge'
import { keepCover } from './cover'
import { notifyLibrary } from './library'

export interface CloudDoc { id: string; v: number; at: number; json: string | null }
export interface Cloud {
  /** Everything written since `since` (server time, ms). */
  changes(since: number): Promise<CloudDoc[]>
  /** Atomic read-then-write. Return the new content (null = deleted), or undefined to leave it as it is. */
  update(id: string, fn: (current: CloudDoc | null) => string | null | undefined): Promise<CloudDoc | null>
}

// ------------------------------------------------------------ this device's sync notes (never backed up or uploaded)
const NOTES = 'hobbay-music-sync'
let notes: Promise<IDBPDatabase> | null = null
const db = () => (notes ??= openDB(NOTES, 1, { upgrade: (d) => { d.createObjectStore('kv') } }))
const read = async <T>(key: string) => (await (await db()).get('kv', key)) as T | undefined
const write = async (key: string, value: unknown) => { await (await db()).put('kv', value, key) }
/** Test helper and "delete everything": forget the connection. */
export async function closeSyncNotes() { if (notes) (await notes).close(); notes = null }
export const SYNC_DB = NOTES

interface State { epoch: string; cursor: number; base: Record<string, { v: number; json: string | null }> }
/** If the library was wiped or replaced, the notes no longer describe it: start again by merging, which never deletes. */
async function loadState(uid: string): Promise<State> {
  const main = await getDb()
  const marker = (await main.get('settings', 'musicSyncEpoch')) as string | undefined
  const state = await read<State>(`state:${uid}`)
  if (state && marker === state.epoch) return state
  const epoch = marker ?? newId()
  if (!marker) await main.put('settings', epoch, 'musicSyncEpoch')
  return { epoch, cursor: 0, base: {} }
}

// ------------------------------------------------------------ local records <-> what travels
const TRACK_FIELDS = ['kind', 'title', 'artist', 'album', 'composer', 'lyricist', 'durationMs', 'url', 'ytVideoId', 'ytListId', 'ytStart', 'fileName', 'size', 'genre', 'language', 'tags', 'bpm', 'userMoods', 'blocked', 'favourite', 'addedAt', 'playCount', 'lastPlayedAt'] as const
const PREFS = ['musicAutoCurate', 'musicAutoRefresh', 'musicAutoAdd', 'musicArtwork', 'musicWifiOnly', 'musicLanguage', 'musicAutoplay', 'musicBlend'] as const

const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) }
/** The same song has the same key on every device, so it can't arrive twice. */
export function trackKey(t: Pick<Track, 'kind' | 'ytVideoId' | 'ytListId' | 'ytStart' | 'fileName' | 'size' | 'id'>): string {
  if (t.kind === 'youtube' && (t.ytVideoId || t.ytListId)) return `t_yt_${t.ytVideoId ?? ''}_${t.ytListId ?? ''}_${t.ytStart ?? 0}`
  if (t.kind === 'local' && t.fileName) return `t_f_${hash(`${t.fileName}|${t.size ?? 0}`)}`
  return `t_id_${t.id}`
}

const pick = <T extends object>(o: T, keys: readonly (keyof T)[]) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) as Rec

interface Local { records: Map<string, string>; idOf: Map<string, string>; keyOf: Map<string, string> }
async function readLocal(): Promise<Local> {
  const main = await getDb()
  const [tracks, playlists, dismissed] = await Promise.all([main.getAll('tracks'), main.getAll('playlists'), main.get('settings', 'musicDismissed')])
  const records = new Map<string, string>(); const idOf = new Map<string, string>(); const keyOf = new Map<string, string>()
  for (const t of tracks.sort((a, b) => a.addedAt - b.addedAt || a.id.localeCompare(b.id))) {
    const key = trackKey(t); keyOf.set(t.id, key)
    if (idOf.has(key)) continue
    idOf.set(key, t.id); records.set(key, canon(pick(t, TRACK_FIELDS)))
  }
  for (const p of playlists) records.set(`p_${p.id}`, playlistWire(p, keyOf))
  records.set('prefs', prefsWire(dismissed))
  return { records, idOf, keyOf }
}
const prefsWire = (dismissed: unknown) => canon({ ...pick(useApp.getState().settings, PREFS), dismissed })
/** A playlist as it travels: songs named by their keys, not by this device's ids. */
function playlistWire(p: Playlist, keyOf: Map<string, string>) {
  const ref = (id: string) => keyOf.get(id) ?? id
  const refs = (ids?: string[]) => (ids ? [...new Set(ids.map(ref))] : undefined)
  return canon({ ...p, trackIds: refs(p.trackIds), removed: refs(p.removed), expected: p.expected?.map((e) => (e.trackId ? { ...e, trackId: ref(e.trackId) } : e)) })
}
/** One record as it is right now. */
async function readOne(id: string, map: Local): Promise<string | undefined> {
  const main = await getDb()
  if (id === 'prefs') return prefsWire(await main.get('settings', 'musicDismissed'))
  if (id.startsWith('t_')) { const t = await main.get('tracks', map.idOf.get(id) ?? id); return t ? canon(pick(t, TRACK_FIELDS)) : undefined }
  const p = await main.get('playlists', id.slice(2))
  return p ? playlistWire(p, map.keyOf) : undefined
}

/** Writes one record from the account onto this device, keeping what only this device has (its audio file, its cover). */
async function applyLocal(id: string, json: string | null, map: Local) {
  const main = await getDb()
  const rec = json ? (JSON.parse(json) as Rec) : null
  if (id === 'prefs') {
    if (!rec) return
    const patch = pick(rec as unknown as Settings, PREFS) as Partial<Settings>
    await useApp.getState().patchSettings(patch)
    if (rec.dismissed) await main.put('settings', rec.dismissed, 'musicDismissed')
  } else if (id.startsWith('t_')) {
    const localId = map.idOf.get(id) ?? id
    const old = await main.get('tracks', localId)
    if (!rec) { await main.delete('tracks', localId); return }
    const keep = old ? Object.fromEntries(Object.entries(old).filter(([k]) => !(TRACK_FIELDS as readonly string[]).includes(k))) : {}
    await main.put('tracks', { favourite: false, playCount: 0, ...keep, ...rec, id: localId } as unknown as Track)
    map.idOf.set(id, localId); map.keyOf.set(localId, id)
  } else {
    const pid = id.slice(2)
    if (!rec) { await main.delete('playlists', pid); return }
    const p = rec as unknown as Playlist
    const here = (ref: string) => map.idOf.get(ref) ?? ref
    await main.put('playlists', keepCover({ ...p, id: pid, trackIds: (p.trackIds ?? []).map(here), ...(p.removed ? { removed: p.removed.map(here) } : {}), ...(p.expected ? { expected: p.expected.map((e) => (e.trackId ? { ...e, trackId: here(e.trackId) } : e)) } : {}) }, await main.get('playlists', pid)))
  }
}

// ------------------------------------------------------------ one sync
const order = (id: string) => (id.startsWith('t_') ? 0 : id === 'prefs' ? 1 : 2)      // songs before the lists that use them

/** Brings this device and the account together. Safe to run again at any time. Call claimDevice first. */
export async function syncOnce(uid: string, cloud: Cloud): Promise<{ sent: number; received: number }> {
  if ((await read<string>('owner')) !== uid) throw new Error('This device’s library belongs to a different account.')
  const state = await loadState(uid)
  const remote = new Map((await cloud.changes(state.cursor)).map((d) => [d.id, d]))
  const local = await readLocal()
  const ids = [...new Set([...Object.keys(state.base), ...local.records.keys(), ...remote.keys()])].sort((a, b) => order(a) - order(b))
  let sent = 0; let received = 0
  try {
    for (const id of ids) {
      const base = state.base[id]; const mine = local.records.get(id); const r = remote.get(id)
      const localChanged = base ? (mine ?? null) !== base.json : mine !== undefined
      const remoteChanged = !!r && r.v !== base?.v
      if (!localChanged && !remoteChanged) continue
      if (useOwner && useOwner !== uid) break                                       // signed out or switched while we were working
      let doc: CloudDoc | null = r ?? null
      if (localChanged) {
        doc = await cloud.update(id, (cur) => {
          const next = resolve(base?.json, mine, cur ? cur.json : undefined, cur?.at)
          return next === undefined || (cur && next === cur.json) ? undefined : (sent++, next)
        })
      }
      if (!doc) continue
      if ((doc.json ?? undefined) !== mine) {
        // edited here while we were talking to the account: leave it and the notes alone, the next run merges it
        if ((await readOne(id, local)) !== mine) continue
        await applyLocal(id, doc.json, local); received++
      }
      state.base[id] = { v: doc.v, json: doc.json }
    }
    state.cursor = Math.max(state.cursor, ...[...remote.values()].map((d) => d.at))
  } finally {
    await write(`state:${uid}`, state)
    if (received) notifyLibrary()
  }
  return { sent, received }
}

/** How many records here the account hasn't received yet. */
export async function pendingChanges(uid: string): Promise<number> {
  const state = await loadState(uid); const local = await readLocal()
  const ids = new Set([...Object.keys(state.base), ...local.records.keys()])
  return [...ids].filter((id) => { const base = state.base[id]; const mine = local.records.get(id); return base ? (mine ?? null) !== base.json : mine !== undefined && id !== 'prefs' }).length
}

// ------------------------------------------------------------ one account at a time on this device
let useOwner = ''
const PARKED = ['tracks', 'playlists', 'playHistory'] as const
const KEPT_KEYS = ['musicCuration', 'musicDismissed', 'musicSyncEpoch'] as const

/**
 * Call before anything syncs after sign-in. If the library here belongs to another account it is set aside (not
 * deleted) and this account's own set-aside library, if any, is put back. Nobody sees or uploads someone else's.
 */
export async function claimDevice(uid: string, previousUid?: string): Promise<boolean> {
  useOwner = uid                                                       // a sync for someone else stops here
  await running
  const owner = (await read<string>('owner')) ?? previousUid
  if (!owner || owner === uid) { await write('owner', uid); return false }
  const main = await getDb()
  const parked: Record<string, unknown[]> = {}
  for (const s of PARKED) parked[s] = await main.getAll(s)
  const keys: Record<string, unknown> = {}
  for (const k of KEPT_KEYS) keys[k] = await main.get('settings', k)
  await write(`vault:${owner}`, { parked, keys, prefs: pick(useApp.getState().settings, PREFS) })
  const mine = await read<{ parked: Record<string, unknown[]>; keys: Record<string, unknown>; prefs: Partial<Settings> }>(`vault:${uid}`)
  for (const s of PARKED) {
    const tx = main.transaction(s, 'readwrite'); await tx.store.clear()
    for (const row of mine?.parked[s] ?? []) await tx.store.put(row as never)
    await tx.done
  }
  for (const k of KEPT_KEYS) { if (mine?.keys[k] !== undefined) await main.put('settings', mine.keys[k], k); else await main.delete('settings', k) }
  await useApp.getState().patchSettings({ ...(pick(DEFAULT_SETTINGS, PREFS) as Partial<Settings>), ...mine?.prefs })
  await write('owner', uid)
  notifyLibrary()
  return true
}
export const releaseDevice = (uid: string) => { if (useOwner === uid) useOwner = '' }

// ------------------------------------------------------------ running it
export interface SyncStatus { state: 'off' | 'syncing' | 'synced' | 'offline' | 'error'; at: number; pending: number; message: string }
export const useMusicSync = create<SyncStatus>(() => ({ state: 'off', at: 0, pending: 0, message: '' }))

let running: Promise<void> | null = null
export function syncNow(uid: string, cloud: Cloud): Promise<void> {
  return (running ??= (async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) { useMusicSync.setState({ state: 'offline', pending: await pendingChanges(uid), message: '' }); return }
      useMusicSync.setState({ state: 'syncing' })
      await syncOnce(uid, cloud)
      useMusicSync.setState({ state: 'synced', at: Date.now(), pending: await pendingChanges(uid), message: '' })
    } catch (e) {
      const code = (e as { code?: string }).code
      const message = code === 'permission-denied' ? 'Your account isn’t allowed to save music to the cloud yet.' : code === 'unavailable' ? 'Can’t reach the cloud right now.' : e instanceof Error ? e.message : 'Sync failed.'
      useMusicSync.setState({ state: 'error', message, pending: await pendingChanges(uid).catch(() => 0) })
    }
  })().finally(() => { running = null }))
}
