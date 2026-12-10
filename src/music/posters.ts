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
  const found = new Set(title.split(/[|\-–—()[\]"“”]+/).map((part) => m.albums.get(nameKey(part.replace(NOISE, ' ')))).filter(Boolean))
  return found.size === 1 ? [...found][0] : undefined
}
export const posterIn = (m: Posters, t: Partial<Pick<Track, 'id' | 'album' | 'artwork' | 'title'>> | null | undefined): string | undefined =>
  !t || t.artwork ? undefined                                                    // a file's own cover stays
    : (t.id ? m.songs.get(t.id) : undefined) ?? (t.album ? m.albums.get(nameKey(t.album)) : t.title ? inTitle(m, t.title) : undefined)

export const usePosters = create<Posters>(() => ({ songs: new Map(), albums: new Map() }))
let watching = false
const load = () => lib.listPlaylists().then((p) => { usePosters.setState(posterMap(p)); void savePosters(p) }).catch(() => {})
export function watchPosters() {
  if (watching) return
  watching = true
  lib.onLibraryChange(() => void load())
  void load()
}
export const posterOf = (t: Parameters<typeof posterIn>[1]) => { watchPosters(); return posterIn(usePosters.getState(), t) }

/**
 * Keeps every poster's picture on this device: the service worker stores what is fetched here (see vite.config), so it
 * is downloaded once and shows offline. One at a time, in the background.
 */
let saving = false
const saved = new Set<string>()
async function savePosters(playlists: Playlist[]) {
  if (saving || typeof caches === 'undefined' || !navigator.serviceWorker?.controller || !navigator.onLine) return
  saving = true
  try {
    for (const p of playlists) {
      const art = coverOf(p)?.url
      const url = art && imageSrc(art)
      if (!url || saved.has(url)) continue
      if (!(await caches.match(url))) await fetch(url, { mode: 'cors' })
      saved.add(url)
    }
  } catch { /* offline: next time */ } finally { saving = false }
}
