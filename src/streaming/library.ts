import { getDb } from '@/db/db'
import type { CollectionItem, CollectionType, Video, VideoCategory, VideoCollection, WatchEntry } from '@/db/types'
import { newId } from '@/lib/game'
import { expandPlaylist } from '@/music/backends'
import { fetchLinkMeta, parseYouTubeUrl, videoRef } from '@/music/youtube'
import { useApp } from '@/store/app'
import { getSearchKey, playlistVideos } from './search'

export const CHANGED = 'streaming-changed'
const changed = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGED)) }
export const thumb = (v: Pick<Video, 'youtubeVideoId'>) => `https://i.ytimg.com/vi/${v.youtubeVideoId}/mqdefault.jpg`
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()

export const listVideos = async () => (await (await getDb()).getAll('videos')).sort((a, b) => b.createdAt - a.createdAt)
export const getVideo = async (id: string) => (await getDb()).get('videos', id)
export const listCollections = async () => (await (await getDb()).getAll('videoCollections')).sort((a, b) => b.updatedAt - a.updatedAt)
export const getCollection = async (id: string) => (await getDb()).get('videoCollections', id)
export const listHistory = async () => (await (await getDb()).getAll('watchHistory')).sort((a, b) => b.lastWatchedAt - a.lastWatchedAt)
export const getEntry = async (videoId: string) => (await getDb()).get('watchHistory', videoId)

export function searchVideos(all: Video[], q: string) {
  const words = norm(q).split(' ').filter(Boolean)
  return all.filter((v) => { const hay = norm(`${v.title} ${v.channel ?? ''}`); return words.every((w) => hay.includes(w)) })
}

export type AddResult =
  | { ok: false; error: string }
  | { ok: true; kind: 'video'; video: Video; duplicate: boolean; titled: boolean }
  | { ok: true; kind: 'playlist'; collection: VideoCollection; added: number; existing: number; untitled: number }

async function saveOne(videoId: string, url: string, category: VideoCategory, title?: string) {
  const found = (await listVideos()).find((v) => v.youtubeVideoId === videoId)
  if (found) return { video: found, duplicate: true, titled: true }
  const meta = await fetchLinkMeta(videoRef(videoId))
  const now = Date.now()
  const video: Video = { id: newId(), youtubeVideoId: videoId, title: (title?.trim() || meta?.title || 'Untitled video').slice(0, 200), channel: meta?.artist, sourceUrl: url, category, createdAt: now, updatedAt: now }
  await (await getDb()).put('videos', video); changed()
  return { video, duplicate: false, titled: !!(title?.trim() || meta?.title) }
}

/** Keep a search result, using the details the official API already returned. */
export async function saveResult(r: { id: string; title: string; channel?: string; durationSec?: number }, category: VideoCategory = 'other'): Promise<Video> {
  const found = (await listVideos()).find((v) => v.youtubeVideoId === r.id)
  if (found) return found
  const now = Date.now()
  const video: Video = { id: newId(), youtubeVideoId: r.id, title: r.title.slice(0, 200) || 'Untitled video', channel: r.channel, sourceUrl: videoRef(r.id).url, durationSec: r.durationSec, category, createdAt: now, updatedAt: now }
  await (await getDb()).put('videos', video); changed()
  return video
}

/** Save a whole playlist. Saving it again (same list or same name) updates it instead of making a second copy. */
export async function savePlaylist(listId: string, name: string, results: { id: string; title: string; channel?: string; durationSec?: number; embeddable?: boolean }[]) {
  const known = new Map((await listVideos()).map((v) => [v.youtubeVideoId, v]))
  const now = Date.now(); let added = 0
  const tx = (await getDb()).transaction('videos', 'readwrite')
  const ids = results.map((r) => {
    const old = known.get(r.id)
    const video: Video = old
      ? { ...old, durationSec: r.durationSec || old.durationSec, blocked: r.embeddable === undefined ? old.blocked : !r.embeddable }
      : { id: newId(), youtubeVideoId: r.id, title: r.title.slice(0, 200) || 'Untitled video', channel: r.channel, sourceUrl: videoRef(r.id).url, durationSec: r.durationSec, category: 'other', blocked: r.embeddable === false, createdAt: now, updatedAt: now }
    if (!old) { added++; known.set(r.id, video) }
    void tx.store.put(video)
    return video.id
  })
  await tx.done
  const all = await listCollections()
  const old = all.find((c) => c.sourceListId === listId) ?? all.find((c) => c.type === 'playlist' && c.name === name.trim().slice(0, 80))
  const c = old ?? (await createCollection(name, 'playlist'))
  const items = new Map(c.items.map((i) => [i.videoId, i]))
  const ordered = [...new Set(ids)].map((videoId) => items.get(videoId) ?? { videoId })
  const extra = c.items.filter((i) => !ids.includes(i.videoId))
  const collection = { ...c, sourceListId: listId, items: [...ordered, ...extra] }
  await saveCollection(collection)
  return { collection, added, total: ordered.length, blocked: results.filter((r) => r.embeddable === false).length }
}

export async function addFromUrl(input: string, o: { category?: VideoCategory; title?: string } = {}): Promise<AddResult> {
  const p = parseYouTubeUrl(input)
  if (!p.ok) return { ok: false, error: p.error.replace('song link', 'video link').replace('this song', 'this video') }
  const category = o.category ?? 'other'
  if (p.ref.videoId) return { ok: true, kind: 'video', ...(await saveOne(p.ref.videoId, p.ref.url, category, o.title)) }
  // With a key the official API reads the whole list; the embedded player can only see the first part of a long one.
  if (getSearchKey()) {
    try {
      const list = await playlistVideos(p.ref.listId!)
      const r = await savePlaylist(p.ref.listId!, o.title?.trim() || `Playlist (${list.videos.length} videos)`, list.videos)
      return { ok: true, kind: 'playlist', collection: r.collection, added: r.added, existing: r.total - r.added, untitled: list.unavailable }
    } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'The playlist couldn’t be read.' } }
  }
  const ids = await expandPlaylist(p.ref.listId!)
  if (!ids.length) return { ok: false, error: 'I couldn’t read that playlist, so nothing was imported. It may be private or empty, or you are offline.' }
  const saved = []
  for (const id of ids) saved.push(await saveOne(id, videoRef(id).url, category))
  const collection = await createCollection(o.title?.trim() || `Playlist (${ids.length} videos)`, 'playlist', saved.map((s) => s.video.id))
  return { ok: true, kind: 'playlist', collection, added: saved.filter((s) => !s.duplicate).length, existing: saved.filter((s) => s.duplicate).length, untitled: saved.filter((s) => !s.titled).length }
}

export async function updateVideo(id: string, patch: Partial<Pick<Video, 'title' | 'category' | 'durationSec' | 'blocked'>>) {
  const v = await getVideo(id); if (!v) return
  await (await getDb()).put('videos', { ...v, ...patch, title: patch.title?.trim().slice(0, 200) || v.title, updatedAt: Date.now() }); changed()
}
export async function deleteVideo(id: string) {
  const db = await getDb()
  await db.delete('videos', id); await db.delete('watchHistory', id)
  for (const c of await listCollections()) if (c.items.some((i) => i.videoId === id)) await saveCollection({ ...c, items: c.items.filter((i) => i.videoId !== id) })
  changed()
}

export async function saveCollection(c: VideoCollection) { await (await getDb()).put('videoCollections', { ...c, updatedAt: Date.now() }); changed() }
/** Ready-made collections, created the first time something is put in them. */
export const DEFAULT_COLLECTIONS = ['Watch Later', 'Favourite Videos', 'Comedy']
export const defaultName = (q: string) => DEFAULT_COLLECTIONS.find((n) => norm(n) === norm(q).replace(/^favou?rites?( videos?)?$/, 'favourite videos'))
export async function createCollection(name: string, type: CollectionType, videoIds: string[] = []) {
  // one collection per name and kind: asking again returns the one there is
  const twin = (await listCollections()).find((c) => c.type === type && norm(c.name) === norm(name))
  if (twin && !videoIds.length) return twin
  const now = Date.now()
  const c: VideoCollection = { id: newId(), name: name.trim().slice(0, 80) || 'Untitled', type, items: [...new Set(videoIds)].map((videoId) => ({ videoId })), createdAt: now, updatedAt: now }
  await saveCollection(c); return c
}
export async function deleteCollection(id: string) { await (await getDb()).delete('videoCollections', id); changed() }
export async function addToCollection(id: string, videoId: string) {
  const c = await getCollection(id); if (!c || c.items.some((i) => i.videoId === videoId)) return false
  const episode = c.type === 'serial' ? Math.max(0, ...c.items.map((i) => i.episode ?? 0)) + 1 : undefined
  await saveCollection({ ...c, items: [...c.items, { videoId, episode }] }); return true
}
export async function removeFromCollection(id: string, videoId: string) {
  const c = await getCollection(id); if (!c || !c.items.some((i) => i.videoId === videoId)) return false
  await saveCollection({ ...c, items: c.items.filter((i) => i.videoId !== videoId) }); return true
}
export async function moveItem(id: string, from: number, to: number) {
  const c = await getCollection(id); if (!c || to < 0 || to >= c.items.length) return
  const items = [...c.items]; const [x] = items.splice(from, 1); items.splice(to, 0, x); await saveCollection({ ...c, items })
}
export async function patchItem(id: string, videoId: string, patch: Partial<CollectionItem>) {
  const c = await getCollection(id); if (c) await saveCollection({ ...c, items: c.items.map((i) => (i.videoId === videoId ? { ...i, ...patch } : i)) })
}
export function findCollections(all: VideoCollection[], q: string) {
  const n = norm(q); const exact = all.filter((c) => norm(c.name) === n)
  return exact.length ? exact : all.filter((c) => n && (norm(c.name).includes(n) || n.includes(norm(c.name))))
}
/** Where to carry on in a collection: the last one if unfinished, else the first unwatched one after it. */
export function nextInCollection(c: VideoCollection, history: WatchEntry[]): string | undefined {
  const done = new Set(history.filter((h) => h.completed).map((h) => h.videoId)); const ids = c.items.map((i) => i.videoId)
  const at = c.lastVideoId ? ids.indexOf(c.lastVideoId) : -1
  if (at >= 0 && !done.has(ids[at])) return ids[at]
  return ids.slice(at + 1).find((id) => !done.has(id)) ?? ids.find((id) => !done.has(id))
}

// ------------------------------------------------------------ progress
const DONE_AT = 0.95
/** `skipped`: the end was reached by dragging the timeline, not by watching, so it doesn't count as finished. */
export async function saveProgress(videoId: string, positionSec: number, durationSec: number, skipped = false) {
  const s = useApp.getState().settings
  if (!s.watchHistoryOn) return
  const db = await getDb(); const old = await db.get('watchHistory', videoId)
  const completed = !skipped && durationSec > 0 && positionSec / durationSec >= DONE_AT
  await db.put('watchHistory', { videoId, positionSec: s.savePositionOn ? Math.floor(positionSec) : 0, durationSec: Math.floor(durationSec) || old?.durationSec || 0, lastWatchedAt: Date.now(), completed: completed || !!old?.completed })
  changed()
}
export async function setWatched(videoId: string, completed: boolean) {
  const db = await getDb(); const old = await db.get('watchHistory', videoId)
  await db.put('watchHistory', { videoId, positionSec: 0, durationSec: old?.durationSec ?? 0, lastWatchedAt: old?.lastWatchedAt ?? Date.now(), completed }); changed()
}
export async function hideFromContinue(videoId: string) { const db = await getDb(); const e = await db.get('watchHistory', videoId); if (e) { await db.put('watchHistory', { ...e, hidden: true }); changed() } }
export async function removeEntry(videoId: string) { await (await getDb()).delete('watchHistory', videoId); changed() }
export async function clearWatchHistory() { await (await getDb()).clear('watchHistory'); changed() }
export async function clearStreamingData() { const db = await getDb(); for (const s of ['videos', 'videoCollections', 'watchHistory'] as const) await db.clear(s); changed() }
export const percent = (e?: WatchEntry) => (e?.completed ? 100 : e && e.durationSec > 0 ? Math.min(99, Math.round((e.positionSec / e.durationSec) * 100)) : null)
export const unfinished = (history: WatchEntry[]) => history.filter((h) => !h.completed && !h.hidden && h.positionSec > 0)
