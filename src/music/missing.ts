/**
 * PlaylistMissingTrackDiscoveryService: the one place that looks again for a playlist's unplayable songs. The playlist
 * menu and Bobo both call `fetchMissing`. It only ever adds a verified source to a song already on the list — it never
 * removes, replaces or reorders what is there — and saves after every song.
 */
import { create } from 'zustand'
import type { Availability, Playlist, SoundtrackEntry, Track } from '@/db/types'
import { getSearchKey, musicVideos, SearchError, type MusicVideo } from '@/streaming/search'
import { useApp } from '@/store/app'
import { keepTrack, matchLocal, missingOf, webFetch, withArtwork } from './collections'
import { toTrack } from './discover'
import * as lib from './library'
import { pick, type Wanted } from './match'

/** Songs searched in one run (each can cost up to two YouTube searches). Running it again takes the next ones. */
export const PER_RUN = 20

export const STATUS_TEXT: Record<Availability, string> = {
  AVAILABLE: 'Ready to play',
  SEARCH_REQUIRED: 'Not searched yet',
  SOURCE_NOT_FOUND: 'No matching upload found',
  EMBEDDING_UNAVAILABLE: 'Owner blocks playback in other apps',
  TEMPORARILY_UNAVAILABLE: 'Search failed, try again',
  METADATA_UNVERIFIED: 'Found uploads, none confirmed as this film’s song',
  API_ERROR: 'YouTube search not available',
}
const removedByYou = (p: Playlist, e: SoundtrackEntry) => !!e.trackId && !!p.removed?.includes(e.trackId)
/** What "Fetch missing songs" would look for. Songs you took out yourself are left out. */
export const fetchable = (p: Playlist) => missingOf(p).filter((e) => !removedByYou(p, e))
export const whyMissing = (p: Playlist, e: SoundtrackEntry) => (removedByYou(p, e) ? 'You removed it' : e.reason ?? STATUS_TEXT[e.status ?? 'SEARCH_REQUIRED'])
export const counts = (p: Playlist) => { const identified = p.expected?.length ?? 0; const unavailable = missingOf(p).length; return { identified, playable: identified - unavailable, unavailable } }

export interface Result { playlist: Playlist; total: number; checked: number; added: string[]; notFound: { title: string; status: Availability; reason: string }[]; reason?: string; message: string }
export interface Job { running: boolean; total: number; checked: number; added: number; failed: number; current?: string; message: string }
export const useMissing = create<{ jobs: Record<string, Job> }>(() => ({ jobs: {} }))
const show = (id: string, job: Job) => useMissing.setState((s) => ({ jobs: { ...s.jobs, [id]: job } }))

const running = new Map<string, Promise<Result | null>>()
/** Starts a search for this playlist, or joins the one already running. */
export function fetchMissing(id: string, o: { /** One search for the whole film; songs it doesn't show stay "not searched yet". */ quick?: boolean } = {}): Promise<Result | null> {
  const now = running.get(id)
  if (now) return now
  const job = run(id, !!o.quick).catch((e) => {
    const was = useMissing.getState().jobs[id]
    if (was) show(id, { ...was, running: false, message: 'The search stopped. You can try again.' })
    throw e
  }).finally(() => running.delete(id))
  running.set(id, job)
  return job
}

const keyOf = (e: SoundtrackEntry) => `${e.page ?? ''}|${e.title}`

/** Writes one song's outcome onto the playlist as it is now (it may have been edited while we searched). */
async function record(id: string, entry: SoundtrackEntry, status: Availability, o: { trackId?: string; reason?: string; checked?: boolean }) {
  const p = await lib.getPlaylist(id)
  if (!p?.expected) return
  const expected = p.expected.map((e) => {
    if (keyOf(e) !== keyOf(entry)) return e
    const next: SoundtrackEntry = { ...e, status, ...(o.trackId ? { trackId: o.trackId } : {}), ...(o.checked ? { checkedAt: Date.now() } : {}) }
    if (o.reason) next.reason = o.reason; else delete next.reason
    return next
  })
  await lib.putPlaylist({ ...p, expected, trackIds: o.trackId ? place(p.trackIds, expected, entry, o.trackId) : p.trackIds, declined: undefined, updatedAt: Date.now() })
}

/** Puts a new song where the soundtrack has it, without moving anything already in the playlist. */
export function place(ids: string[], expected: SoundtrackEntry[], entry: SoundtrackEntry, trackId: string): string[] {
  if (ids.includes(trackId)) return ids
  const at = expected.findIndex((e) => keyOf(e) === keyOf(entry))
  const out = [...ids]
  for (let i = at - 1; i >= 0; i--) { const j = out.indexOf(expected[i].trackId ?? ''); if (j >= 0) { out.splice(j + 1, 0, trackId); return out } }
  for (let i = at + 1; i < expected.length; i++) { const j = out.indexOf(expected[i].trackId ?? ''); if (j >= 0) { out.splice(j, 0, trackId); return out } }
  return [...out, trackId]
}

/** The same song in Hobbay's own collections (the composer's, the film's) gets the same source. */
async function share(from: string, entry: SoundtrackEntry, page: string | undefined, trackId: string) {
  if (!page) return
  for (const p of await lib.listPlaylists()) {
    if (p.id === from || !p.auto || !p.expected) continue
    const same = (e: SoundtrackEntry) => (e.page ?? p.wiki) === page && e.title === entry.title && !e.trackId
    const hit = p.expected.find(same)
    if (!hit || p.removed?.includes(trackId)) continue
    const expected = p.expected.map((e) => (same(e) ? { ...e, trackId, status: 'AVAILABLE' as const, reason: undefined } : e))
    await lib.putPlaylist({ ...p, expected, trackIds: place(p.trackIds, expected, hit, trackId), updatedAt: Date.now() })
  }
}

interface Stop { status: Availability; reason: string }
const stopFor = (e: unknown): Stop => {
  const kind = e instanceof SearchError ? e.kind : 'network'
  const reason = e instanceof Error ? e.message : 'The search stopped.'
  return { status: kind === 'network' ? 'TEMPORARILY_UNAVAILABLE' : 'API_ERROR', reason }
}
/** Why nothing can be searched online right now, or null. */
function cannot(): Stop | null {
  if (!webFetch()) return { status: 'SEARCH_REQUIRED', reason: 'Web Fetch is off, so I only used what is already on this device.' }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { status: 'TEMPORARILY_UNAVAILABLE', reason: 'You’re offline.' }
  if (!getSearchKey()) return { status: 'API_ERROR', reason: 'Searching needs your YouTube key (Settings → Modules).' }
  return null
}

async function run(id: string, quick: boolean): Promise<Result | null> {
  const p = await lib.getPlaylist(id)
  if (!p?.expected) return null
  const all = fetchable(p)
  // the ones never or longest ago looked for come first
  const todo = [...all].sort((a, b) => (a.checkedAt ?? 0) - (b.checkedAt ?? 0)).slice(0, PER_RUN)
  const added: string[] = []; const notFound: Result['notFound'] = []
  let stop = cannot()
  const searched = new Map<string, MusicVideo[]>()                            // one run never repeats a search, and never reuses an old one
  const look = async (q: string) => { let v = searched.get(q); if (!v) searched.set(q, (v = await musicVideos(q, { fresh: true, any: true }))); return v }
  const progress = (current?: string) => show(id, { running: true, total: todo.length, checked: added.length + notFound.length, added: added.length, failed: notFound.length, current, message: `Searching for ${todo.length} missing track${todo.length === 1 ? '' : 's'}…` })

  for (const e of todo) {
    progress(e.title)
    const film = e.movie ?? (p.kind === 'movie' ? p.entity : undefined)
    const want: Wanted | undefined = film ? { title: e.title, film, composer: e.composer ?? p.composer, singers: e.singers, language: e.language ?? p.language ?? useApp.getState().settings.musicLanguage } : undefined
    const tracks = await lib.listTracks()
    let track: Track | undefined = (e.trackId ? tracks.find((t) => t.id === e.trackId) : undefined) ?? (film ? matchLocal(tracks, e, film, want!.composer) : undefined)
    let failure: Stop | null = stop
    let searchedNow = false
    if (!track && !stop) {
      if (!want) failure = { status: 'METADATA_UNVERIFIED', reason: 'The film for this song isn’t known, so it can’t be verified' }
      else try {
        const first = (x?: string) => x?.split(/,|&| and /)[0].trim() ?? ''
        let verdict: 'embed' | 'weak' | 'no' = 'no'
        // the film's uploads, then this song by name, then with its people
        for (const q of [`${want.film} movie songs`, `${e.title} ${want.film} song`, `${e.title} ${first(want.composer)} ${first(want.singers)} ${want.film}`.replace(/\s+/g, ' ')].slice(0, quick ? 1 : 3)) {
          const found = pick(await look(q), want)
          if (found.video) { track = await keepTrack(toTrack(found.video, {}), { title: e.title, album: want.film, composer: want.composer, lyricist: e.lyricist, artist: e.singers ?? want.composer, language: want.language }); break }
          if (found.verdict === 'embed' || (found.verdict === 'weak' && verdict === 'no')) verdict = found.verdict
        }
        searchedNow = true
        if (!track) {
          const status: Availability = verdict === 'embed' ? 'EMBEDDING_UNAVAILABLE' : verdict === 'weak' ? 'METADATA_UNVERIFIED' : 'SOURCE_NOT_FOUND'
          failure = { status, reason: STATUS_TEXT[status] }
        }
      } catch (err) { failure = stop = stopFor(err) }
    }
    if (track) {
      added.push(e.title)
      await record(id, e, 'AVAILABLE', { trackId: track.id, checked: true })
      await share(id, e, e.page ?? p.wiki, track.id)
    } else {
      const f = failure ?? { status: 'SOURCE_NOT_FOUND' as const, reason: STATUS_TEXT.SOURCE_NOT_FOUND }
      notFound.push({ title: e.title, ...f })
      // with Web Fetch off nothing was looked for, so what an earlier search found still stands
      if (f.status !== 'SEARCH_REQUIRED' && !(quick && searchedNow)) await record(id, e, f.status, { reason: f.reason, checked: searchedNow })
    }
  }

  const next = (await lib.getPlaylist(id)) ?? p
  const left = all.length - todo.length
  const message = !all.length ? 'Nothing is missing.' : [
    `${added.length} of ${todo.length} missing track${todo.length === 1 ? '' : 's'} found and added.`,
    stop ? stop.reason : notFound.length ? quick ? `${notFound.length} not found yet. Use “Fetch missing songs” to look for each one.` : `${notFound.length} could not be verified.` : '',
    left ? `${left} more to search; fetch again for the next ones.` : '',
  ].filter(Boolean).join(' ')
  show(id, { running: false, total: todo.length, checked: todo.length, added: added.length, failed: notFound.length, message })
  return { playlist: added.length ? await withArtwork(next) : next, total: todo.length, checked: todo.length, added, notFound, reason: stop?.reason, message }
}
