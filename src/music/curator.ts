/**
 * Keeps Hobbay's own collections filled, in the background: every composer's soundtracks page by page, then playable
 * copies a film at a time. Progress is saved after every step, so closing the app just pauses it. It runs only while
 * Web Fetch (the existing "Auto-fetch" setting) is on, and never edits a playlist you made.
 */
import { create } from 'zustand'
import type { Playlist, SoundtrackEntry, Track } from '@/db/types'
import { getDb } from '@/db/db'
import { musicVideos } from '@/streaming/search'
import { useApp } from '@/store/app'
import { COMPOSERS, PAGE_SIZE, collectionId, filmsBy, songKeyOf, songsByComposer, soundtrackLink, wikitexts, type CatalogueLanguage } from './catalogue'
import { isThatSong, keepTrack, matchLocal, withArtwork } from './collections'
import { canDiscover, toTrack } from './discover'
import * as lib from './library'
import { findArtist } from './request'
import { parseSoundtrack } from './soundtrack'

/** YouTube allows about 100 searches a day; the background leaves most of them for you. */
export const DAILY_BACKGROUND_SEARCHES = 40
const REFRESH_AFTER = 30 * 86400_000
const KEY = 'musicCuration'

interface ComposerState { offset: number; films: number; done: boolean; at: number }
export interface CurationState { language: string; composers: Record<string, ComposerState>; searched: Record<string, number>; day: string; used: number; error?: string }
const empty = (language: string): CurationState => ({ language, composers: {}, searched: {}, day: '', used: 0 })
export const loadState = async (): Promise<CurationState> => ((await (await getDb()).get('settings', KEY)) as CurationState | undefined) ?? empty(useApp.getState().settings.musicLanguage ?? 'tamil')
const saveState = async (s: CurationState) => { await (await getDb()).put('settings', s, KEY) }

export const useCurator = create<{ running: boolean; message: string }>(() => ({ running: false, message: '' }))

export const webFetchOn = () => !!useApp.getState().settings.agentAutoFetch
const online = () => typeof navigator === 'undefined' || navigator.onLine !== false
function onWifi() {
  const type = (navigator as Navigator & { connection?: { type?: string } }).connection?.type
  return !type || type === 'wifi' || type === 'ethernet' || type === 'unknown'
}
/** Why discovery can't run right now, or null. */
export function blockedBecause(): string | null {
  const s = useApp.getState().settings
  if (!s.agentAutoFetch) return 'Web Fetch is off, so nothing is being fetched.'
  if (!online()) return 'You’re offline. Discovery continues when you reconnect.'
  if (s.musicWifiOnly && !onWifi()) return 'Waiting for Wi-Fi.'
  return null
}

/** Soundtrack order, then anything else already there. Songs you removed stay removed. */
function withPlayable(p: Playlist, expected: SoundtrackEntry[]): Playlist {
  const removed = new Set(p.removed ?? [])
  const ids = [...new Set([...p.trackIds, ...expected.map((e) => e.trackId).filter((x): x is string => !!x && !removed.has(x))])]
  return { ...p, expected, trackIds: ids, updatedAt: Date.now() }
}

/** Adds newly read songs to the composer's collection without losing what is already known about them. */
async function mergeCatalogue(c: (typeof COMPOSERS)[number], songs: SoundtrackEntry[], language: string, tracks: Track[]) {
  const all = await lib.listPlaylists()
  const old = all.find((p) => p.auto && p.kind === 'composer' && p.entity === c.name) ?? all.find((p) => !p.auto && p.kind === 'composer' && p.entity === c.name)
  const known = new Map((old?.expected ?? []).map((e) => [`${e.page}|${songKeyOf(e.title)}`, e]))
  for (const s of songs) {
    const key = `${s.page}|${songKeyOf(s.title)}`
    const before = known.get(key)
    const trackId = before?.trackId ?? matchLocal(tracks, s, s.movie!, c.name)?.id
    known.set(key, { ...before, ...s, ...(trackId ? { trackId } : {}) })
  }
  const now = Date.now()
  if (!old && (await lib.dismissedLists()).includes(collectionId('composer', c.name))) return
  const base: Playlist = old ?? { id: collectionId('composer', c.name), name: c.title, trackIds: [], favourite: false, createdAt: now, updatedAt: now, kind: 'composer', entity: c.name, auto: true, language, description: `Songs composed by ${c.name}`, wiki: c.page.replace(/_/g, ' ') }
  await lib.putPlaylist({ ...withPlayable(base, [...known.values()]), status: 'fetching', discoveredAt: now })
}

/** A film gets its own playlist once something on it can be played — never an empty card. */
export async function moviePlaylists() {
  const all = await lib.listPlaylists()
  const films = new Map<string, SoundtrackEntry[]>()
  for (const p of all) if (p.auto && p.kind === 'composer') for (const e of p.expected ?? []) if (e.page) films.set(e.page, [...(films.get(e.page) ?? []), e])
  const dismissed = await lib.dismissedLists()
  for (const [page, entries] of films) {
    if (!entries.some((e) => e.trackId)) continue
    const old = all.find((p) => p.kind === 'movie' && p.wiki === page)
    if ((old && !old.auto) || (!old && dismissed.includes(collectionId('movie', page)))) continue                                              // yours: left exactly as it is
    const now = Date.now()
    const base: Playlist = old ?? { id: collectionId('movie', page), name: `${entries[0].movie} – Original Soundtrack`, trackIds: [], favourite: false, createdAt: now, updatedAt: now, kind: 'movie', entity: entries[0].movie, wiki: page, auto: true, composer: entries[0].composer, sourceUrl: entries[0].url, description: [entries[0].year, entries[0].composer && `Music: ${entries[0].composer}`].filter(Boolean).join(' · ') }
    // keep what a fetch already found or learned for this film
    const was = new Map((old?.expected ?? []).map((e) => [songKeyOf(e.title), e]))
    const next = withPlayable(base, entries.map((e) => { const k = was.get(songKeyOf(e.title)); return k ? { ...e, ...(e.trackId ? {} : { trackId: k.trackId, status: k.status, reason: k.reason, checkedAt: k.checkedAt }) } : e }))
    if (old && old.trackIds.join() === next.trackIds.join() && old.expected?.length === next.expected?.length) continue
    await lib.putPlaylist({ ...next, status: entries.every((e) => e.trackId) ? 'complete' : 'partial' })
  }
}

/** One YouTube search for a film, matched against every missing song on it. */
export async function findPlayable(movie: string, page: string): Promise<number> {
  const lists = (await lib.listPlaylists()).filter((p) => p.auto && p.expected?.some((e) => e.page === page && !e.trackId))
  if (!lists.length) return 0
  const videos = await musicVideos(`${movie} movie songs`)
  const found = new Map<string, string>()
  for (const p of lists) {
    for (const e of p.expected!.filter((x) => x.page === page && !x.trackId)) {
      const key = songKeyOf(e.title)
      if (found.has(key)) continue
      const v = videos.find((x) => isThatSong(x, e.title, movie, p.language, e))
      if (v) found.set(key, (await keepTrack(toTrack(v, {}), { album: movie, composer: e.composer, lyricist: e.lyricist, artist: e.singers ?? e.composer, language: p.language })).id)
    }
  }
  if (!found.size) return 0
  for (const stale of lists) {
    const p = (await lib.getPlaylist(stale.id)) ?? stale                        // re-read: it may have changed meanwhile
    await lib.putPlaylist(withPlayable(p, p.expected!.map((e) => (e.page === page && !e.trackId && found.has(songKeyOf(e.title)) ? { ...e, trackId: found.get(songKeyOf(e.title)) } : e))))
  }
  return found.size
}

let job: Promise<void> | null = null
let cancelled = false
export const stopCuration = () => { cancelled = true }

export interface RunOptions { delay?: number; /** refresh just this composer */ only?: string; pageSize?: number }
/** Starts or resumes. Calling it while it runs returns the same job, so there is never a second one. */
export function curate(o: RunOptions = {}): Promise<void> {
  if (job) return job
  cancelled = false
  job = run(o).finally(() => { job = null; useCurator.setState({ running: false }) })
  return job
}

async function run({ delay = 1500, only, pageSize = PAGE_SIZE }: RunOptions) {
  const blocked = blockedBecause()
  if (blocked) { useCurator.setState({ message: blocked }); return }
  const settings = useApp.getState().settings
  const language = (settings.musicLanguage ?? 'tamil') as CatalogueLanguage
  let state = await loadState()
  if (state.language !== language) state = { ...empty(language), day: state.day, used: state.used }
  const pause = () => new Promise((r) => setTimeout(r, delay))
  const stop = () => cancelled || !!blockedBecause()
  useCurator.setState({ running: true, message: 'Organising your music…' })
  state.error = undefined

  // 1. the catalogue
  for (const c of COMPOSERS) {
    if (only && c.name !== only) continue
    let s = state.composers[c.name] ?? { offset: 0, films: 0, done: false, at: 0 }
    if (s.done && (only || (settings.musicAutoRefresh && Date.now() - s.at > REFRESH_AFTER))) s = { offset: 0, films: 0, done: false, at: 0 }
    const re = findArtist(c.name)?.re ?? new RegExp(c.name, 'i')
    while (!s.done) {
      if (stop()) return finish(state)
      try {
        const films = await retry(() => filmsBy(c.page, language, s.offset, pageSize), delay)
        const texts = await retry(() => wikitexts(films.map((f) => f.page)), delay)
        // films without a track list of their own point to a soundtrack article: read those too
        const links = new Map(films.flatMap((f) => {
          const text = texts.get(f.page) ?? ''
          const link = parseSoundtrack(text).songs.length ? undefined : soundtrackLink(text)
          return link ? [[f.page, link] as const] : []
        }))
        const albums = links.size ? await retry(() => wikitexts([...links.values()]), delay) : new Map<string, string>()
        const albumOf = (page: string) => { const link = links.get(page); return link ? { page: link, text: albums.get(link) ?? '' } : undefined }
        const songs = films.flatMap((f) => songsByComposer(texts.get(f.page) ?? '', f, re, albumOf(f.page), language)).map(({ url, ...x }) => ({ ...x, url, language }))
        const tracks = await lib.listTracks()
        useCurator.setState({ message: `Reading ${c.name} soundtracks (${s.films + films.length} films)…` })
        if (songs.length) await mergeCatalogue(c, songs, language, tracks)
        s = { offset: s.offset + films.length, films: s.films + films.length, done: films.length < pageSize, at: Date.now() }
        state.composers[c.name] = s
        await saveState(state)
      } catch (e) { state.error = e instanceof Error ? e.message : 'Discovery stopped.'; return finish(state) }
      await pause()
    }
    const made = (await lib.listPlaylists()).find((p) => p.auto && p.kind === 'composer' && p.entity === c.name)
    if (made) {
      await lib.putPlaylist({ ...made, status: made.expected?.every((e) => e.trackId) ? 'complete' : 'partial' })
      await withArtwork(made)
    }
  }
  await moviePlaylists()

  // 2. playable copies, a few films a day
  const today = new Date().toDateString()
  if (state.day !== today) { state.day = today; state.used = 0 }
  if (canDiscover()) {
    // take turns between composers, newest films first, so every collection gets something early
    const queues = (await lib.listPlaylists()).filter((p) => p.auto && p.kind === 'composer' && (!only || p.entity === only))
      .map((p) => [...new Map((p.expected ?? []).filter((e) => !e.trackId && e.page && Date.now() - (state.searched[e.page] ?? 0) > REFRESH_AFTER).sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).map((e) => [e.page!, e])).values()])
    for (let i = 0; queues.some((q) => i < q.length); i++) {
      for (const q of queues) {
        const e = q[i]
        if (!e || state.searched[e.page!] > Date.now() - REFRESH_AFTER) continue
        if (stop() || state.used >= DAILY_BACKGROUND_SEARCHES) { await moviePlaylists(); return finish(state) }
        useCurator.setState({ message: `Finding playable songs: ${e.movie}…` })
        try { state.used++; await findPlayable(e.movie!, e.page!); state.searched[e.page!] = Date.now() }
        catch (err) { state.error = err instanceof Error ? err.message : 'The search stopped.'; await moviePlaylists(); return finish(state) }
        await saveState(state)
        await pause()
      }
    }
    await moviePlaylists()
  }
  return finish(state)
}

async function retry<T>(fn: () => Promise<T>, delay: number): Promise<T> {
  try { return await fn() } catch { await new Promise((r) => setTimeout(r, delay * 2)); return fn() }
}

async function finish(state: CurationState) {
  await saveState(state)
  const lists = (await lib.listPlaylists()).filter((p) => p.auto && p.kind === 'composer')
  const known = lists.reduce((n, p) => n + (p.expected?.length ?? 0), 0)
  const playable = lists.reduce((n, p) => n + (p.expected?.filter((e) => e.trackId).length ?? 0), 0)
  const done = COMPOSERS.every((c) => state.composers[c.name]?.done)
  const why = state.error ?? blockedBecause()
    ?? (!canDiscover() ? 'Add your YouTube key (Settings → Modules) to find playable copies.' : state.used >= DAILY_BACKGROUND_SEARCHES ? 'Today’s background searches are used; more tomorrow.' : '')
  useCurator.setState({ message: `${done ? 'Catalogue read' : 'Discovery partly done'}: ${known} songs identified, ${playable} playable. ${why}`.trim() })
}
