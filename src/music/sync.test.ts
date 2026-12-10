import { beforeEach, describe, expect, it } from 'vitest'
import { openDB } from 'idb'
import { closeDb, getDb } from '@/db/db'
import type { Track } from '@/db/types'
import { useApp } from '@/store/app'
import { merge3, resolve } from './merge'
import * as lib from './library'
import { SYNC_DB, claimDevice, closeSyncNotes, pendingChanges, syncOnce, type Cloud, type CloudDoc } from './sync'

/** Stands in for Firestore: one space per account, versioned documents, atomic updates. */
function account() {
  const docs = new Map<string, CloudDoc>(); let clock = 1000
  const cloud: Cloud = {
    changes: async (since) => [...docs.values()].filter((d) => d.at >= since).map((d) => ({ ...d })),
    update: async (id, fn) => {
      const cur = docs.get(id) ?? null
      const next = fn(cur ? { ...cur } : null)
      if (next === undefined) return cur
      const doc = { id, v: (cur?.v ?? 0) + 1, at: ++clock, json: next }
      docs.set(id, doc); return { ...doc }
    },
  }
  return { cloud, docs }
}

// ---- two devices in one test process: each keeps its own copy of both databases
const MAIN = ['tracks', 'playlists', 'playHistory', 'settings', 'musicFiles'] as const
type Snapshot = { main: Record<string, [IDBValidKey, unknown][]>; notes: [IDBValidKey, unknown][] }
const devices = new Map<string, Snapshot>(); let here = ''
const notesDb = () => openDB(SYNC_DB, 1, { upgrade: (d) => { d.createObjectStore('kv') } })
async function use(device: string, uid = 'user-a') {
  const main = await getDb(); const notes = await notesDb()
  const snap: Snapshot = { main: {}, notes: [] }
  for (const s of MAIN) { const keys = await main.getAllKeys(s); snap.main[s] = await Promise.all(keys.map(async (k) => [k, await main.get(s, k as never)] as [IDBValidKey, unknown])) }
  for (const k of await notes.getAllKeys('kv')) snap.notes.push([k, await notes.get('kv', k)])
  if (here) devices.set(here, snap)
  const next = devices.get(device)
  for (const s of MAIN) { await main.clear(s); for (const [k, v] of next?.main[s] ?? []) await main.put(s, v as never, s === 'settings' ? (k as string) : undefined) }
  await notes.clear('kv'); for (const [k, v] of next?.notes ?? []) await notes.put('kv', v, k)
  notes.close(); here = device
  await useApp.getState().reload()
  await claimDevice(uid)
}

const song = (id: string, extra: Partial<Track> = {}): Track => ({ id, kind: 'youtube', title: id, ytVideoId: `vid-${id}`, url: `https://youtu.be/vid-${id}`, addedAt: 1, favourite: false, playCount: 0, ...extra })
const names = async () => (await lib.listPlaylists()).map((p) => p.name).sort()
const playlist = async (name: string) => (await lib.listPlaylists()).find((p) => p.name === name)!
const titles = async (name: string) => { const t = await lib.listTracks(); return (await playlist(name)).trackIds.map((id) => t.find((x) => x.id === id)?.title) }
const make = async (name: string, ids: string[]) => { for (const id of ids) if (!(await lib.getTrack(id))) await lib.putTrack(song(id)); const r = await lib.createPlaylist(name, ids); if (!r.ok) throw new Error(r.error); return r.value }

let a = account()
const sync = (uid = 'user-a', cloud = a.cloud) => syncOnce(uid, cloud)

beforeEach(async () => {
  await closeDb(); await closeSyncNotes()
  indexedDB.deleteDatabase('grandmaster-ai'); indexedDB.deleteDatabase(SYNC_DB); localStorage.clear()
  devices.clear(); here = ''; a = account()
  await useApp.getState().reload()
})

describe('one account on two devices', () => {
  it('brings playlists, order and favourites to a new device, and later changes both ways', async () => {
    await use('A'); await make('Harris Hits', ['one', 'two', 'three']); await lib.toggleFavourite('two'); await sync()
    await use('B'); await sync()
    expect(await names()).toEqual(['Harris Hits']); expect(await titles('Harris Hits')).toEqual(['one', 'two', 'three'])
    expect((await lib.listTracks()).filter((t) => t.favourite).map((t) => t.title)).toEqual(['two'])
    // a song added on B reaches A
    await lib.putTrack(song('four')); await lib.addToPlaylist((await playlist('Harris Hits')).id, ['four']); await sync()
    await use('A'); await sync()
    expect(await titles('Harris Hits')).toEqual(['one', 'two', 'three', 'four'])
    // a favourite on A reaches B, once
    await lib.toggleFavourite((await lib.listTracks()).find((t) => t.title === 'four')!.id); await sync()
    await use('B'); await sync()
    expect((await lib.listTracks()).filter((t) => t.title === 'four')).toMatchObject([{ favourite: true }])
    expect(await lib.listTracks()).toHaveLength(4)
  })

  it('does nothing more once both are up to date', async () => {
    await use('A'); await make('Focus', ['one']); await sync()
    expect(await sync()).toEqual({ sent: 0, received: 0 })
    await use('B'); await sync(); expect(await sync()).toEqual({ sent: 0, received: 0 })
  })

  it('keeps offline edits and sends them on reconnection', async () => {
    await use('A'); await make('Drive', ['one']); await sync()
    await lib.putTrack(song('two')); await lib.addToPlaylist((await playlist('Drive')).id, ['two'])
    expect(await pendingChanges('user-a')).toBe(2)
    await sync(); expect(await pendingChanges('user-a')).toBe(0)
    await use('B'); await sync(); expect(await titles('Drive')).toEqual(['one', 'two'])
  })

  it('merges clashing offline edits without losing songs: newest name wins, additions and removals both stay', async () => {
    await use('A'); await make('Mix', ['one', 'two']); await sync()
    await use('B'); await sync()
    // B, offline: renames, adds "b", removes "one"
    const id = (await playlist('Mix')).id
    await lib.putTrack(song('b')); await lib.addToPlaylist(id, ['b']); await lib.removeFromPlaylist(id, (await lib.getPlaylist(id))!.trackIds[0])
    await lib.renamePlaylist(id, 'Harris Favourite Songs')
    // A, later: renames and adds "a"
    await use('A'); await new Promise((r) => setTimeout(r, 5))
    await lib.putTrack(song('a')); await lib.addToPlaylist(id, ['a']); await lib.renamePlaylist(id, 'My Harris Hits'); await sync()
    await use('B'); await sync()                                     // the older edit arrives last
    expect(await names()).toEqual(['My Harris Hits'])
    expect((await titles('My Harris Hits')).sort()).toEqual(['a', 'b', 'two'])
    await use('A'); await sync(); expect((await titles('My Harris Hits')).sort()).toEqual(['a', 'b', 'two'])
  })

  it('deletes everywhere, but an edit made elsewhere survives a deletion', async () => {
    await use('A'); await make('Gone', ['one']); await make('Kept', ['two']); await sync()
    await use('B'); await sync(); await lib.renamePlaylist((await playlist('Kept')).id, 'Kept and renamed'); await sync()
    await use('A'); await lib.deletePlaylist((await playlist('Gone')).id); await lib.deletePlaylist((await playlist('Kept')).id); await sync()
    expect(await names()).toEqual(['Kept and renamed'])
    await use('B'); await sync(); expect(await names()).toEqual(['Kept and renamed'])
  })

  it('joins the same video saved separately on two devices', async () => {
    await use('A'); await lib.putTrack(song('x', { id: 'idA' })); await lib.createPlaylist('From A', ['idA']); await sync()
    await use('B'); await lib.putTrack(song('x', { id: 'idB' })); await lib.createPlaylist('From B', ['idB']); await sync(); await sync()
    expect(await lib.listTracks()).toHaveLength(1)
    expect(await titles('From A')).toEqual(['x']); expect(await titles('From B')).toEqual(['x'])
  })

  it('syncs music preferences', async () => {
    await use('A'); await useApp.getState().patchSettings({ musicLanguage: 'hindi' }); await sync()
    await use('B'); await sync()
    expect(useApp.getState().settings.musicLanguage).toBe('hindi')
  })

  it('never sends audio: a local file travels as its name and details only', async () => {
    await use('A')
    await (await getDb()).put('musicFiles', { id: 'f1', blob: new Blob(['AUDIOBYTES']), name: 'song.mp3', addedAt: 1 })
    await lib.putTrack({ id: 'l1', kind: 'local', title: 'My recording', fileId: 'f1', fileName: 'song.mp3', size: 10, mime: 'audio/mpeg', artwork: 'data:image/png;base64,AAAA', addedAt: 1, favourite: false, playCount: 0 })
    await sync()
    const sent = [...a.docs.values()].map((d) => d.json).join()
    expect(sent).toContain('My recording'); expect(sent).not.toMatch(/AUDIOBYTES|base64|fileId|blob|audio\/mpeg/)
    await use('B'); await sync()
    const [t] = await lib.listTracks()
    expect(t.title).toBe('My recording'); expect(await lib.hasAudio(t)).toBe(false)   // shown, but not claimed playable
  })

  it('starts by merging, never deleting, after this device was wiped', async () => {
    await use('A'); await make('Safe', ['one']); await sync()
    const main = await getDb(); for (const s of ['tracks', 'playlists', 'settings'] as const) await main.clear(s)
    await sync()
    expect(await names()).toEqual(['Safe']); expect([...a.docs.values()].every((d) => d.json !== null)).toBe(true)
  })
})

describe('two accounts', () => {
  it('shows and uploads nothing of the other account on a shared device', async () => {
    const b = account()
    await use('A', 'user-a'); await make('Private A', ['secret']); await sync('user-a')
    await claimDevice('user-b')
    expect(await lib.listPlaylists()).toEqual([]); expect(await lib.listTracks()).toEqual([])
    await sync('user-b', b.cloud)
    expect([...b.docs.values()].map((d) => d.json).join()).not.toMatch(/Private A|secret/)
    await make('Private B', ['mine']); await sync('user-b', b.cloud)
    await claimDevice('user-a')
    expect(await names()).toEqual(['Private A'])                      // set aside, not destroyed
    await sync('user-a'); expect([...a.docs.values()].map((d) => d.json).join()).not.toMatch(/Private B/)
  })

  it('refuses to sync a library claimed by someone else', async () => {
    await use('A', 'user-a')
    await expect(syncOnce('user-b', account().cloud)).rejects.toThrow(/different account/)
  })
})

describe('merge rules', () => {
  it('adds play counts from both devices and keeps the later listen', () => {
    expect(merge3({ playCount: 2, lastPlayedAt: 1 }, { playCount: 5, lastPlayedAt: 9 }, { playCount: 3, lastPlayedAt: 4 })).toEqual({ playCount: 6, lastPlayedAt: 9 })
  })
  it('follows the side that reordered', () => {
    expect(merge3({ trackIds: ['a', 'b', 'c'] }, { trackIds: ['c', 'a', 'b'] }, { trackIds: ['a', 'b', 'c', 'd'] }).trackIds).toEqual(['c', 'a', 'b', 'd'])
  })
  it('does not revive something deleted before this device ever synced it', () => {
    expect(resolve(undefined, '{"createdAt":5}', null, 100)).toBeNull()
    expect(resolve(undefined, '{"createdAt":500}', null, 100)).toBe('{"createdAt":500}')
  })
})

describe('a large library', () => {
  it('reaches a new device in reasonable time', async () => {
    await use('A')
    for (let i = 0; i < 600; i++) await (await getDb()).put('tracks', song(`s${i}`))
    await lib.createPlaylist('Everything', Array.from({ length: 600 }, (_, i) => `s${i}`))
    await sync()
    await use('B'); const from = Date.now(); await sync()
    expect(Date.now() - from).toBeLessThan(15_000)
    expect(await lib.listTracks()).toHaveLength(600); expect((await playlist('Everything')).trackIds).toHaveLength(600)
  }, 60_000)
})
