/**
 * A song from a film shows that film's poster instead of its video thumbnail. Nothing is looked up here: the posters are
 * the ones already saved on the film playlists (and synced with the account), so this costs no API calls.
 */
import { create } from 'zustand'
import type { Playlist, Track } from '@/db/types'
import { coverOf } from './artwork'
import { nameKey } from './catalogue'
import * as lib from './library'

export interface Posters { songs: Map<string, string>; albums: Map<string, string>; /** Crops you set, by picture. */ focal?: Map<string, { x: number; y: number }> }

/**
 * TMDB sends its "other sites may read this" header only when asked, and browsers keep the first answer for a year. So
 * the app's readable (and saveable) copy gets an address of its own, apart from any plain one cached earlier.
 */
export const imageSrc = (url: string) => (url.startsWith('https://image.tmdb.org/') ? `${url}?app=1` : url)

/**
 * Songs on a film's track list — in its own playlist or a composer's — get its poster. A song you added to a film
 * playlist yourself is not assumed to be from the film, and two films of one name decide nothing.
 */
export function posterMap(playlists: Playlist[]): Posters {
  const songs = new Map<string, string>(); const albums = new Map<string, string>(); const unclear = new Set<string>()
  const pages = new Map<string, string>(); const focal = new Map<string, { x: number; y: number }>()
  for (const p of playlists) {
    const url = p.kind === 'movie' ? coverOf(p)?.url : undefined
    if (!url) continue
    if (p.art?.focal) focal.set(url, p.art.focal)
    const name = nameKey(p.entity ?? '')
    if (name) { if (albums.has(name) && albums.get(name) !== url) unclear.add(name); albums.set(name, url) }
    if (p.wiki) pages.set(p.wiki, url)
    for (const e of p.expected ?? []) if (e.trackId) songs.set(e.trackId, url)
  }
  for (const name of unclear) albums.delete(name)
  for (const p of playlists) for (const e of p.expected ?? []) {
    const url = e.trackId && !songs.has(e.trackId) ? (e.page ? pages.get(e.page) : undefined) ?? (e.movie ? albums.get(nameKey(e.movie)) : undefined) : undefined
    if (url) songs.set(e.trackId!, url)
  }
  return { songs, albums, focal }
}

const NOISE = /\b(video|songs?|full|lyrics?|lyrical|official|audio|hd|4k|tamil|movie|film|jukebox)\b/gi
/** The film an upload's own title names, as in "Bairavaa Video Songs | …" — only if that points to one poster. */
function inTitle(m: Posters, title: string) {
  const found = new Set(title.split(/[|_\-–—()[\]"“”]+/).map((part) => m.albums.get(nameKey(part.replace(NOISE, ' ')))).filter(Boolean))
  return found.size === 1 ? [...found][0] : undefined
}
export const posterIn = (m: Posters, t: Partial<Pick<Track, 'id' | 'album' | 'artwork' | 'title'>> | null | undefined): string | undefined =>
  !t || t.artwork ? undefined                                                    // a file's own cover stays
    : (t.id ? m.songs.get(t.id) : undefined) ?? (t.album ? m.albums.get(nameKey(t.album)) : undefined) ?? (t.title ? inTitle(m, t.title) : undefined)

export const usePosters = create<Posters>(() => ({ songs: new Map(), albums: new Map() }))
let watching = false
const load = () => lib.listPlaylists().then((p) => { usePosters.setState(posterMap(p)); void savePosters() }).catch(() => {})
export function watchPosters() {
  if (watching) return
  watching = true
  lib.onLibraryChange(() => void load())
  void load()
}
export const posterOf = (t: Parameters<typeof posterIn>[1]) => { watchPosters(); return posterIn(usePosters.getState(), t) }

/**
 * Keeps every cover's picture on this device, in the app's own picture store. The app writes and reads it itself, so it
 * works with or without the offline worker (a local dev server and a first visit have none). Each picture is downloaded
 * once, shows offline, and is fetched afresh after six months, which is as long as TMDB allows keeping one.
 */
const BOX = 'hobbay-posters'
const KEEP = 180 * 86400_000
const STAMP = 'x-saved'
const covers = (playlists: Playlist[]) => [...new Set(playlists.flatMap((p) => { const url = coverOf(p)?.url; return url ? [imageSrc(url)] : [] }))]
const current = (res: Response | undefined) => !!res && Date.now() - (Number(res.headers.get(STAMP)) || Date.now()) < KEEP

let job: Promise<void> | null = null
let again = false
/** Saves whatever isn't saved yet, one at a time in the background. */
export function savePosters(): Promise<void> {
  if (typeof caches === 'undefined') return Promise.resolve()
  again = true
  return (job ??= (async () => {
    try {
      while (again) {
        again = false
        const box = await caches.open(BOX)
        for (const url of covers(await lib.listPlaylists())) {
          const hit = await box.match(url)
          // a copy the offline worker made carries no date: it is stamped now, without downloading it again
          if (hit?.headers.get(STAMP) && current(hit)) continue
          if (!hit && !navigator.onLine) continue
          try {
            const res = hit && !hit.headers.get(STAMP) ? hit : await fetch(url, { mode: 'cors', cache: 'reload' })
            if (res.status !== 200) continue
            const picture = await res.blob()
            await box.put(url, new Response(picture, { headers: { 'content-type': picture.type || 'image/jpeg', [STAMP]: String(Date.now()) } }))
          } catch { /* this one next time */ }
        }
      }
    } catch { /* storage is full or switched off: pictures come from the network */ }
  })().finally(() => { job = null }))
}

/** How many of the covers are on this device. */
export async function postersSaved(): Promise<{ saved: number; total: number }> {
  const urls = covers(await lib.listPlaylists())
  if (typeof caches === 'undefined') return { saved: 0, total: urls.length }
  const box = await caches.open(BOX)
  let saved = 0
  for (const url of urls) if (await box.match(url)) saved++
  return { saved, total: urls.length }
}

const local = new Map<string, string>()
/** What can be shown right away: the saved copy's address, `null` when there is no store, `undefined` until looked up. */
export const knownCopy = (url: string): string | null | undefined => local.get(url) ?? (typeof caches === 'undefined' ? null : undefined)
/** An address for the picture saved on this device, or null when it isn't saved. */
export async function savedCopy(url: string): Promise<string | null> {
  const known = knownCopy(url)
  if (known !== undefined) return known
  try {
    const hit = await (await caches.open(BOX)).match(url)
    if (!hit || !current(hit)) return null
    const address = local.get(url) ?? URL.createObjectURL(await hit.blob())
    local.set(url, address)
    return address
  } catch { return null }
}
