import { getDb } from '@/db/db'
import type { CollectionItem, CollectionType, Video, VideoCategory, VideoCollection, WatchEntry } from '@/db/types'
import { newId } from '@/lib/game'
import { expandPlaylist } from '@/music/backends'
import { fetchLinkMeta, parseYouTubeUrl, videoRef } from '@/music/youtube'
import { useApp } from '@/store/app'
import { kindFor } from '@/cloud/logic'
import { savePosition } from '@/cloud/ops'
import { loaded, urlOf, useCloud } from '@/cloud/store'
import { lookAt } from '@/cloud/thumbs'
import { addUploads } from '@/cloud/uploads'
import type { CloudFile } from '@/cloud/types'
import { useAuth } from '@/lib/auth'
import { copyOf, dataUrl, deleteCopy, isOffline, useOffline } from './downloads'
import { blobOf } from './offline'
import { canUpload, cloudFile, forgetFile, isYouTube, keepFile, mine, pickedFile, YT_HOST } from './source'
import { getSearchKey, playlistVideos } from './search'

export const CHANGED = 'streaming-changed'
const changed = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGED)) }
/** For a video with no picture of its own: a plain film sign, never an invented poster. */
const NO_ART = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#232327"/><g fill="none" stroke="#6b6b73" stroke-width="5" stroke-linejoin="round"><rect x="128" y="62" width="64" height="56" rx="8"/><path d="M152 79l18 11-18 11z" fill="#6b6b73"/></g></svg>')}`
/** Addresses of the small pictures in the cloud, for this visit only. */
const cloudArt = new Map<string, string>()
export const thumb = (v: Pick<Video, 'youtubeVideoId' | 'art' | 'cloudId'>) => (v.youtubeVideoId ? `https://i.ytimg.com/vi/${v.youtubeVideoId}/mqdefault.jpg` : v.art ?? cloudArt.get(v.cloudId ?? '') ?? NO_ART)
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()

const noEnd = (name: string) => name.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[._]+/g, ' ').trim() || name
const measured = (f: CloudFile) => ({ name: f.name, mime: f.mime, size: f.size, modifiedAt: f.modifiedAt, width: f.width ?? undefined, height: f.height ?? undefined })
/** A video of the cloud library, as Streaming shows it. The cloud keeps the file and its details; nothing is copied by listing it. */
const fromCloud = (f: CloudFile): Video => ({ id: `cloud:${f.id}`, youtubeVideoId: '', source: 'cloud', cloudId: f.id, owner: f.ownerUid, title: noEnd(f.name), sourceUrl: '', file: measured(f), durationSec: f.duration ? Math.round(f.duration) : undefined, category: 'other', createdAt: f.uploadedAt, updatedAt: f.updatedAt })
/** Everything there is to watch: saved videos, the account's cloud videos, and copies on this device whose line in the library is gone. */
export async function listVideos(): Promise<Video[]> {
  const rows = await (await getDb()).getAll('videos'), cloud = useCloud.getState(), uid = useAuth.getState().user?.uid
  const files = cloud.files.filter((f) => f.kind === 'video' && !f.trashedAt), there = new Map(files.map((f) => [f.id, f]))
  const shown = rows.filter((v) => v.source !== 'cloud' || (v.owner === uid && (there.has(v.cloudId ?? '') || cloud.status !== 'ready' || isOffline(v.id))))
  const taken = new Set(shown.map((v) => v.cloudId)), have = new Set(shown.map((v) => v.id))
  const alone = useOffline.getState().list.filter((r) => r.status === 'completed' && mine(r) && !have.has(r.id) && !(r.cloudId && there.has(r.cloudId)))
  for (const f of files) if (f.thumbPath && !cloudArt.has(f.id)) { cloudArt.set(f.id, NO_ART); void urlOf(f.thumbPath).then((u) => { cloudArt.set(f.id, u); changed() }, () => undefined) }
  return [...shown, ...files.filter((f) => !taken.has(f.id)).map(fromCloud), ...alone.map((r): Video => ({ id: r.id, youtubeVideoId: '', source: r.from, cloudId: r.cloudId, owner: r.owner || undefined, title: r.title, sourceUrl: r.url ?? '', file: { name: r.name, mime: r.mime, size: r.size, modifiedAt: r.modifiedAt, width: r.width, height: r.height }, art: r.art, durationSec: r.duration, category: r.category, createdAt: r.at, updatedAt: r.at }))]
    .map((v) => (v.source === 'cloud' && !v.art && copyOf(v.id)?.art ? { ...v, art: copyOf(v.id)!.art } : v)).sort((a, b) => b.createdAt - a.createdAt)
}
export const getVideo = async (id: string) => { const v = await (await getDb()).get('videos', id); return v && v.source !== 'cloud' ? v : (await listVideos()).find((x) => x.id === id) }
/** A cloud video gets a line of its own here the first time something is kept about it (a new name, a collection, where it was left). */
async function ensureRow(id: string) { const db = await getDb(); if (await db.get('videos', id)) return; const v = await getVideo(id); if (v) await db.put('videos', v) }
export const listCollections = async () => (await (await getDb()).getAll('videoCollections')).sort((a, b) => b.updatedAt - a.updatedAt)
export const getCollection = async (id: string) => (await getDb()).get('videoCollections', id)
/** Where the videos were left. For a cloud video the account keeps its place too: the newer of the two counts, whichever device it was. */
export async function listHistory(): Promise<WatchEntry[]> {
  const db = await getDb(), all = new Map((await db.getAll('watchHistory')).map((e) => [e.videoId, e])), files = useCloud.getState().files.filter((f) => f.kind === 'video' && !f.trashedAt && f.position > 0 && f.viewedAt)
  if (files.length && useApp.getState().settings.streamSync) {
    const ids = new Map((await db.getAll('videos')).filter((v) => v.cloudId).map((v) => [v.cloudId!, v.id]))
    for (const f of files) { const id = ids.get(f.id) ?? `cloud:${f.id}`, e = all.get(id); if (!e || f.viewedAt! > e.lastWatchedAt) all.set(id, { videoId: id, positionSec: Math.floor(f.position), durationSec: Math.floor(f.duration ?? e?.durationSec ?? 0), lastWatchedAt: f.viewedAt!, completed: false }) }
  }
  return [...all.values()].sort((a, b) => b.lastWatchedAt - a.lastWatchedAt)
}
export const getEntry = async (videoId: string) => (await listHistory()).find((e) => e.videoId === videoId)

export function searchVideos(all: Video[], q: string) {
  const words = norm(q).split(' ').filter(Boolean)
  return all.filter((v) => { const hay = norm(`${v.title} ${v.channel ?? ''}`); return words.every((w) => hay.includes(w)) })
}
/** Finds by title, collection, season and episode ("s1 e2", "season 1"), and the details typed for a video. */
export function searchLibrary(all: Video[], collections: VideoCollection[], q: string) {
  const words = norm(q).replace(/\b(season|episode|ep|s|e) ?(\d+)\b/g, (_, k: string, n: string) => `${k[0] === 's' ? 's' : 'e'}${Number(n)}`).split(' ').filter(Boolean)
  const about = new Map<string, string>()
  for (const c of collections) for (const i of c.items) about.set(i.videoId, `${about.get(i.videoId) ?? ''} ${norm(c.name)}${i.season ? ` s${i.season}` : ''}${i.episode ? ` e${i.episode}` : ''}`)
  return all.filter((v) => { const hay = ` ${norm([v.title, v.channel, v.file?.name, v.genre, v.language, v.year, v.description].filter(Boolean).join(' '))} ${about.get(v.id) ?? ''} `; return words.every((w) => (/^[se]\d+$/.test(w) ? hay.includes(` ${w} `) : hay.includes(w))) })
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

const sameFile = (v: Video, f: File) => v.file?.size === f.size && v.file.modifiedAt === f.lastModified && v.file.name === f.name
/** Adds videos of this device to the library. Only their details are saved here; the file is neither copied nor sent until a place is chosen for it. */
export async function addFiles(files: File[], category: VideoCategory = 'other'): Promise<{ videos: Video[]; skipped: number }> {
  const rows = await (await getDb()).getAll('videos'), videos: Video[] = []; let skipped = 0
  for (const f of files) {
    const t = kindFor(f); if (t?.kind !== 'video' || !f.size) { skipped++; continue }
    const old = [...rows, ...videos].find((v) => sameFile(v, f)); if (old) { keepFile(old.id, f); videos.push(old); continue }
    const l = await lookAt(f, 'video'), now = Date.now()
    const v: Video = { id: newId(), youtubeVideoId: '', source: 'file', title: noEnd(f.name).slice(0, 200), sourceUrl: '', file: { name: f.name, mime: t.mime, size: f.size, modifiedAt: f.lastModified, width: l.width ?? undefined, height: l.height ?? undefined }, art: l.thumb ? await dataUrl(l.thumb) : undefined, durationSec: l.duration ? Math.round(l.duration) : undefined, category, createdAt: now, updatedAt: now }
    await (await getDb()).put('videos', v); keepFile(v.id, f); videos.push(v)
  }
  changed(); return { videos, skipped }
}
/** The same file, picked again. Returns why not, or null. */
export function chooseAgain(v: Video, f: File): string | null { if (!sameFile(v, f)) return `That is a different file. Choose “${v.file?.name}” again.`; keepFile(v.id, f); changed(); return null }

/** Adds a direct link to a video file. It is opened first, so only a link that really is a video is kept. */
export async function addLink(url: string, o: { allowed: boolean; title?: string; category?: VideoCategory }): Promise<{ ok: true; video: Video; duplicate: boolean } | { ok: false; error: string }> {
  let u: URL; try { u = new URL(url.trim()) } catch { return { ok: false, error: 'That isn’t a complete link.' } }
  if (YT_HOST.test(u.hostname)) return { ok: false, error: 'YouTube videos can be saved to watch online, but not downloaded.' }
  if (u.protocol !== 'https:' && u.origin !== location.origin) return { ok: false, error: 'Only secure links (https) can be used.' }
  if (!o.allowed) return { ok: false, error: 'Confirm that you own this video or are allowed to download it.' }
  const old = (await listVideos()).find((v) => v.source === 'link' && v.sourceUrl === u.href); if (old) return { ok: true, video: old, duplicate: true }
  const seen = await new Promise<{ duration?: number; width?: number; height?: number } | null>((yes) => {
    const el = document.createElement('video'), end = (r: Parameters<typeof yes>[0]) => { clearTimeout(t); yes(r); el.removeAttribute('src'); el.load() }, t = setTimeout(() => end(null), 15_000)
    el.preload = 'metadata'; el.muted = true; el.onloadedmetadata = () => end({ duration: Number.isFinite(el.duration) ? Math.round(el.duration) : undefined, width: el.videoWidth || undefined, height: el.videoHeight || undefined }); el.onerror = () => end(null); el.src = u.href
  })
  if (!seen) return { ok: false, error: 'That link couldn’t be opened as a video. It has to lead straight to a video file this browser can play.' }
  const name = decodeURIComponent(u.pathname.split('/').pop() || 'video'), now = Date.now()
  const video: Video = { id: newId(), youtubeVideoId: '', source: 'link', title: (o.title?.trim() || noEnd(name)).slice(0, 200), sourceUrl: u.href, file: { name, mime: kindFor({ name, type: '' })?.mime ?? 'video/mp4', size: 0, width: seen.width, height: seen.height }, durationSec: seen.duration, category: o.category ?? 'other', createdAt: now, updatedAt: now }
  await (await getDb()).put('videos', video); changed(); return { ok: true, video, duplicate: false }
}

/** A film Bobo found, with the page it came from and why it may be kept. The same film is one entry, however often it is asked for. */
export async function addFilm(f: { film?: string; title: string; url: string; name: string; mime: string; size: number; height?: number; minutes?: number; year?: number; language?: string; category: VideoCategory; description?: string; art?: string; via?: 'live'; page: string; licence: string; licenceUrl?: string }): Promise<Video> {
  const db = await getDb(), all = await listVideos(), old = all.find((v) => v.source === 'link' && (v.sourceUrl === f.url || !!f.film && v.origin?.film === f.film && !f.name.match(/e\d/i))), now = Date.now()
  if (old && old.sourceUrl !== f.url && copyOf(old.id)) await deleteCopy(old.id)                  // another file of the same film was chosen
  const video: Video = { ...(old ?? { id: newId(), createdAt: now }), youtubeVideoId: '', source: 'link', title: f.title.slice(0, 200), sourceUrl: f.url, file: { name: f.name, mime: f.mime, size: f.size, height: f.height }, category: f.category, updatedAt: now, year: f.year, language: f.language, description: old?.description ?? f.description, art: f.art ?? old?.art, via: f.via, origin: { page: f.page, licence: f.licence, licenceUrl: f.licenceUrl, film: f.film, at: now }, ...(f.minutes ? { durationSec: Math.round(f.minutes * 60) } : {}) }
  await db.put('videos', video); changed(); return video
}

/** Sends the video to the person's own cloud through the cloud's own uploads. Only ever called after they asked for it. Returns the upload's id. */
export async function saveToCloud(v: Video): Promise<string> {
  await loaded(); const copy = copyOf(v.id), can = canUpload(v, copy); if (!can.ok) throw new Error(can.why)
  const file = pickedFile(v.id) ?? new File([await blobOf(copy!)], copy!.name, { type: copy!.mime, lastModified: copy!.modifiedAt })
  const [id] = addUploads([file]); await ensureRow(v.id)
  const db = await getDb(), row = await db.get('videos', v.id); if (row) await db.put('videos', { ...row, cloudId: id }); changed(); return id
}

export async function updateVideo(id: string, patch: Partial<Pick<Video, 'title' | 'category' | 'durationSec' | 'blocked' | 'description' | 'year' | 'genre' | 'language'>>) {
  await ensureRow(id)
  // read and written in one go, so a video deleted meanwhile isn't put back
  const t = (await getDb()).transaction('videos', 'readwrite'), v = await t.store.get(id)
  if (v) await t.store.put({ ...v, ...patch, title: patch.title?.trim().slice(0, 200) || v.title, updatedAt: Date.now() })
  await t.done; if (v) changed()
}
/** Takes a video out of the library, with the copy on this device. The original file, and a copy in the cloud, stay where they are. */
export async function deleteVideo(id: string) {
  const db = await getDb(); if (copyOf(id)) await deleteCopy(id); forgetFile(id)
  await db.delete('videos', id); await db.delete('watchHistory', id)
  for (const c of await listCollections()) if (c.items.some((i) => i.videoId === id)) await saveCollection({ ...c, items: c.items.filter((i) => i.videoId !== id) })
  changed()
}

export async function saveCollection(c: VideoCollection) { await (await getDb()).put('videoCollections', { ...c, updatedAt: Date.now() }); changed() }
/** Ready-made collections, created the first time something is put in them. */
export const MY_LIST = 'My List'
export const DEFAULT_COLLECTIONS = [MY_LIST, 'Watch Later', 'Favourite Videos', 'Comedy']
export const inMyList = (all: VideoCollection[], id: string) => !!all.find((c) => c.name === MY_LIST && c.type === 'custom')?.items.some((i) => i.videoId === id)
export async function setMyList(id: string, on: boolean) { const c = await createCollection(MY_LIST, 'custom'); return on ? addToCollection(c.id, id) : removeFromCollection(c.id, id) }
export const defaultName = (q: string) => DEFAULT_COLLECTIONS.find((n) => norm(n) === norm(q).replace(/^list$/, 'my list').replace(/^favou?rites?( videos?)?$/, 'favourite videos'))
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
  await ensureRow(videoId)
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
/** Only the kind of device, for "last watched on". */
export const thisDevice = () => { const u = navigator.userAgent; return /iPad|iPhone/.test(u) ? 'iPhone or iPad' : /Android/.test(u) ? 'Android device' : /Windows/.test(u) ? 'Windows computer' : /Mac OS/.test(u) ? 'Mac' : /Linux|CrOS/.test(u) ? 'computer' : 'another device' }
/** `skipped`: the end was reached by dragging the timeline, not by watching, so it doesn't count as finished. */
export async function saveProgress(videoId: string, positionSec: number, durationSec: number, skipped = false) {
  const s = useApp.getState().settings
  if (!s.watchHistoryOn) return
  await ensureRow(videoId)
  // stopping a video as it is deleted must not leave its history behind
  const t = (await getDb()).transaction(['videos', 'watchHistory'], 'readwrite'), rows = t.objectStore('watchHistory')
  if (!(await t.objectStore('videos').getKey(videoId))) { await t.done; return }
  const old = await rows.get(videoId)
  const completed = !skipped && durationSec > 0 && positionSec / durationSec >= DONE_AT
  await rows.put({ videoId, positionSec: s.savePositionOn ? Math.floor(positionSec) : 0, durationSec: Math.floor(durationSec) || old?.durationSec || 0, lastWatchedAt: Date.now(), completed: completed || !!old?.completed, device: thisDevice() })
  await t.done; changed()
}
/** The account's own note of where a cloud video was left. */
export async function syncPosition(v: Video, at: number, length?: number) { const f = cloudFile(v); if (f && useApp.getState().settings.streamSync && navigator.onLine) await savePosition(f, at, length).catch(() => undefined) }
export async function setWatched(videoId: string, completed: boolean) {
  await ensureRow(videoId); const v = await getVideo(videoId); if (v && !isYouTube(v)) void syncPosition(v, 0)
  const db = await getDb(); const old = await db.get('watchHistory', videoId)
  await db.put('watchHistory', { videoId, positionSec: 0, durationSec: old?.durationSec ?? 0, lastWatchedAt: old?.lastWatchedAt ?? Date.now(), completed }); changed()
}
export async function hideFromContinue(videoId: string) { const db = await getDb(); const e = await getEntry(videoId); if (e) { await db.put('watchHistory', { ...e, hidden: true }); changed() } }
export async function removeEntry(videoId: string) { const v = await getVideo(videoId); if (v && !isYouTube(v)) await syncPosition(v, 0); await (await getDb()).delete('watchHistory', videoId); changed() }
export async function clearWatchHistory() { await (await getDb()).clear('watchHistory'); changed() }
export async function clearStreamingData() { const db = await getDb(); for (const s of ['videos', 'videoCollections', 'watchHistory'] as const) await db.clear(s); changed() }
export const percent = (e?: WatchEntry) => (e?.completed ? 100 : e && e.durationSec > 0 ? Math.min(99, Math.round((e.positionSec / e.durationSec) * 100)) : null)
export const unfinished = (history: WatchEntry[], keepDone = false) => history.filter((h) => !h.hidden && (h.completed ? keepDone : h.positionSec > 0))
