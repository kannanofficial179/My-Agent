import { keepCover } from './cover'
import { getDb } from '@/db/db'
import type { PlayEvent, Playlist, Track } from '@/db/types'
import { newId } from '@/lib/game'
import { fetchLinkMeta, parseYouTubeUrl } from './youtube'
import { readTags, type Tags } from './tags'

export const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|weba|webm|mp4)$/i
/** Hard stop for a single file so one import cannot exhaust device storage. */
export const MAX_FILE_BYTES = 300 * 1024 * 1024

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim()

// ------------------------------------------------------------ change notifications (UI refresh)
const bus = new EventTarget()
export const onLibraryChange = (cb: () => void) => { const h = () => cb(); bus.addEventListener('change', h); return () => bus.removeEventListener('change', h) }
const changed = () => bus.dispatchEvent(new Event('change'))
/** For writes that go straight to the database (sync, account switch). */
export const notifyLibrary = changed

// ------------------------------------------------------------ tracks
export async function listTracks(): Promise<Track[]> { return (await (await getDb()).getAll('tracks')).sort((a, b) => b.addedAt - a.addedAt) }
export async function getTrack(id: string) { return (await getDb()).get('tracks', id) }
export async function putTrack(t: Track) { await (await getDb()).put('tracks', t); changed() }

export type AddResult<T = Track> = { ok: true; value: T; duplicate?: boolean } | { ok: false; error: string }

export async function addYouTubeTrack(input: { url: string; title?: string; artist?: string }): Promise<AddResult> {
  const p = parseYouTubeUrl(input.url)
  if (!p.ok) return { ok: false, error: p.error }
  const ref = p.ref
  const all = await listTracks()
  const dup = all.find((t) => t.kind === 'youtube' && t.ytVideoId === ref.videoId && t.ytListId === ref.listId && (t.ytStart ?? 0) === (ref.start ?? 0))
  if (dup) return { ok: true, value: dup, duplicate: true }
  // No name given → fetch it from the link automatically.
  const meta = input.title?.trim() ? null : await fetchLinkMeta(ref)
  const title = input.title?.trim() || meta?.title || (ref.kind === 'playlist' ? `Playlist ${ref.listId!.slice(-6)}` : 'Untitled song')
  const artist = input.artist?.trim() || meta?.artist
  const t: Track = { id: newId(), kind: 'youtube', title: title.slice(0, 160), artist: artist?.slice(0, 120) || undefined, url: ref.url, ytVideoId: ref.videoId, ytListId: ref.listId, ytStart: ref.start, addedAt: Date.now(), favourite: false, playCount: 0 }
  await putTrack(t)
  return { ok: true, value: t }
}

export function isAudioFile(f: { name: string; type: string }) { return f.type.startsWith('audio/') || (f.type === 'video/mp4' && /\.m4a$/i.test(f.name)) || AUDIO_EXT.test(f.name) }

/** Duration probe; resolves undefined if the browser cannot decode the file. */
export function probeDuration(blob: Blob): Promise<number | undefined> {
  return new Promise((resolve) => {
    try {
      const a = document.createElement('audio'); const url = URL.createObjectURL(blob)
      const done = (v?: number) => { URL.revokeObjectURL(url); a.src = ''; resolve(v) }
      a.preload = 'metadata'; a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? Math.round(a.duration * 1000) : undefined); a.onerror = () => done(undefined)
      setTimeout(() => done(undefined), 4000); a.src = url
    } catch { resolve(undefined) }
  })
}

export async function importLocalFile(file: File, opts: { probe?: boolean } = {}): Promise<AddResult> {
  if (!isAudioFile(file)) return { ok: false, error: `“${file.name}” isn’t an audio file I recognise.` }
  if (file.size === 0) return { ok: false, error: `“${file.name}” is empty.` }
  if (file.size > MAX_FILE_BYTES) return { ok: false, error: `“${file.name}” is ${(file.size / 1048576).toFixed(0)} MB — larger than the ${MAX_FILE_BYTES / 1048576} MB per-file limit.` }
  const est = await storageEstimate()
  if (est && est.quota && est.usage !== undefined && est.quota - est.usage < file.size * 1.2) return { ok: false, error: 'There isn’t enough free storage on this device for that file.' }
  const all = await listTracks()
  const dup = all.find((t) => t.kind === 'local' && t.fileName === file.name && t.size === file.size)
  if (dup && (await hasAudio(dup))) return { ok: true, value: dup, duplicate: true }
  if (dup) {
    const fileId = dup.fileId ?? newId(); const t = { ...dup, fileId, mime: file.type || 'audio/mpeg' }
    const db = await getDb(); await db.put('musicFiles', { id: fileId, blob: file, name: file.name, addedAt: Date.now() }); await db.put('tracks', t); changed()
    return { ok: true, value: t }
  }
  const tags: Tags = await readTags(file).catch(() => ({}))
  const duration = opts.probe === false ? undefined : await probeDuration(file)
  const id = newId(); const fileId = newId()
  const base = file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim()
  const t: Track = {
    id, kind: 'local', title: (tags.title || base || 'Untitled').slice(0, 160), artist: tags.artist?.slice(0, 120), album: tags.album?.slice(0, 120), artwork: tags.artwork,
    fileId, mime: file.type || 'audio/mpeg', size: file.size, fileName: file.name, durationMs: duration, addedAt: Date.now(), favourite: false, playCount: 0,
  }
  const db = await getDb()
  const tx = db.transaction(['musicFiles', 'tracks'], 'readwrite')
  await tx.objectStore('musicFiles').put({ id: fileId, blob: file, name: file.name, addedAt: t.addedAt })
  await tx.objectStore('tracks').put(t); await tx.done
  changed(); void requestPersistence()
  return { ok: true, value: t }
}

export async function getAudioBlob(track: Track): Promise<Blob | null> {
  if (track.kind !== 'local' || !track.fileId) return null
  return (await (await getDb()).get('musicFiles', track.fileId))?.blob ?? null
}
export async function hasAudio(track: Track): Promise<boolean> { return track.kind === 'local' && !!track.fileId && !!(await (await getDb()).getKey('musicFiles', track.fileId)) }

export async function updateTrack(id: string, patch: Partial<Pick<Track, 'title' | 'artist' | 'album' | 'favourite' | 'language' | 'genre' | 'userMoods' | 'blocked'>>) {
  const t = await getTrack(id); if (!t) return null
  const n = { ...t, ...patch, title: (patch.title ?? t.title).trim().slice(0, 160) || t.title }; await putTrack(n); return n
}
export async function toggleFavourite(id: string, value?: boolean) { const t = await getTrack(id); return t ? updateTrack(id, { favourite: value ?? !t.favourite }) : null }

export async function deleteTrack(id: string) {
  const db = await getDb(); const t = await db.get('tracks', id); if (!t) return false
  const tx = db.transaction(['tracks', 'musicFiles', 'playlists'], 'readwrite')
  await tx.objectStore('tracks').delete(id)
  if (t.fileId) await tx.objectStore('musicFiles').delete(t.fileId)
  for (const p of await tx.objectStore('playlists').getAll()) if (p.trackIds.includes(id)) await tx.objectStore('playlists').put({ ...p, trackIds: p.trackIds.filter((x) => x !== id), updatedAt: Date.now() })
  await tx.done; changed(); return true
}

// ------------------------------------------------------------ queries
export type TrackFilter = 'all' | 'favourites' | 'local' | 'youtube'
export function searchTracks(tracks: Track[], query: string, filter: TrackFilter = 'all'): Track[] {
  const q = norm(query)
  const base = tracks.filter((t) => filter === 'all' || (filter === 'favourites' ? t.favourite : t.kind === filter))
  if (!q) return base
  const words = q.split(' ')
  return base
    .map((t) => { const hay = norm(`${t.title} ${t.artist ?? ''} ${t.album ?? ''} `); return { t, s: hay === q ? 3 : hay.includes(q) ? 2 : words.every((w) => hay.includes(w)) ? 1 : 0 } })
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s || b.t.addedAt - a.t.addedAt).map((x) => x.t)
}
export const recentlyAdded = (tracks: Track[], n = 12) => [...tracks].sort((a, b) => b.addedAt - a.addedAt).slice(0, n)
export const recentlyPlayed = (tracks: Track[], n = 12) => tracks.filter((t) => t.lastPlayedAt).sort((a, b) => b.lastPlayedAt! - a.lastPlayedAt!).slice(0, n)
export const addedBetween = (tracks: Track[], from: number, to: number) => tracks.filter((t) => t.addedAt >= from && t.addedAt < to).sort((a, b) => b.addedAt - a.addedAt)

// ------------------------------------------------------------ history
export async function logPlay(track: Track, at = Date.now()) {
  const db = await getDb()
  const ev: PlayEvent = { id: newId(), trackId: track.id, at, title: track.title, kind: track.kind }
  await db.put('playHistory', ev)
  const cur = await db.get('tracks', track.id)
  const keep = cur ?? (track.discovered ? { ...track, addedAt: at } : undefined)
  if (keep) await db.put('tracks', { ...keep, playCount: keep.playCount + 1, lastPlayedAt: at })
  changed(); return ev
}
export async function listHistory(limit = 50): Promise<PlayEvent[]> { return (await (await getDb()).getAll('playHistory')).sort((a, b) => b.at - a.at).slice(0, limit) }
export async function clearHistory() {
  const db = await getDb(); await db.clear('playHistory')
  const tx = db.transaction('tracks', 'readwrite'); for (const t of await tx.store.getAll()) if (t.lastPlayedAt) await tx.store.put({ ...t, lastPlayedAt: undefined, playCount: 0 }); await tx.done; changed()
}

// ------------------------------------------------------------ playlists
export async function listPlaylists(): Promise<Playlist[]> { return (await (await getDb()).getAll('playlists')).sort((a, b) => Number(b.favourite) - Number(a.favourite) || b.updatedAt - a.updatedAt) }
export async function getPlaylist(id: string) { return (await getDb()).get('playlists', id) }
export async function putPlaylist(p: Playlist) { const db = await getDb(); await db.put('playlists', keepCover(p, await db.get('playlists', p.id))); changed() }
export async function createPlaylist(name: string, trackIds: string[] = []): Promise<AddResult<Playlist>> {
  const n = name.trim(); if (!n) return { ok: false, error: 'A playlist needs a name.' }
  const existing = (await listPlaylists()).find((p) => norm(p.name) === norm(n)); if (existing) return { ok: true, value: existing, duplicate: true }
  const p: Playlist = { id: newId(), name: n.slice(0, 80), trackIds: [...new Set(trackIds)], favourite: false, createdAt: Date.now(), updatedAt: Date.now() }
  await (await getDb()).put('playlists', p); changed(); return { ok: true, value: p }
}
async function mutate(id: string, fn: (p: Playlist) => Playlist | null) { const p = await getPlaylist(id); if (!p) return null; const n = fn(p); if (!n) return null; const out = { ...n, updatedAt: Date.now() }; await (await getDb()).put('playlists', out); changed(); return out }
export const renamePlaylist = (id: string, name: string) => (name.trim() ? mutate(id, (p) => ({ ...p, name: name.trim().slice(0, 80) })) : Promise.resolve(null))
export const togglePlaylistFavourite = (id: string) => mutate(id, (p) => ({ ...p, favourite: !p.favourite }))
export const deletePlaylist = async (id: string) => {
  const p = await getPlaylist(id); if (!p) return false
  const db = await getDb(); await db.delete('playlists', id)
  if (p.auto) await db.put('settings', [...new Set([...(await dismissedLists()), id])], 'musicDismissed')   // don't build it again
  changed(); return true
}
/** Automatic collections you deleted. */
export const dismissedLists = async () => ((await (await getDb()).get('settings', 'musicDismissed')) as string[] | undefined) ?? []
export const addToPlaylist = (id: string, trackIds: string[]) => mutate(id, (p) => ({ ...p, trackIds: [...new Set([...p.trackIds, ...trackIds])] }))
export const removeFromPlaylist = (id: string, trackId: string) => mutate(id, (p) => ({ ...p, trackIds: p.trackIds.filter((t) => t !== trackId), removed: [...new Set([...(p.removed ?? []), trackId])] }))
export const reorderPlaylist = (id: string, from: number, to: number) => mutate(id, (p) => {
  if (from < 0 || from >= p.trackIds.length || to < 0 || to >= p.trackIds.length) return null
  const ids = [...p.trackIds]; const [x] = ids.splice(from, 1); ids.splice(to, 0, x); return { ...p, trackIds: ids }
})

// ------------------------------------------------------------ storage
export async function storageEstimate(): Promise<{ usage?: number; quota?: number } | null> { try { return (await navigator.storage?.estimate?.()) ?? null } catch { return null } }
export async function requestPersistence(): Promise<boolean> { try { return (await navigator.storage?.persist?.()) ?? false } catch { return false } }
export async function localStorageUsed(): Promise<number> { return (await (await getDb()).getAll('tracks')).reduce((a, t) => a + (t.size ?? 0), 0) }
