/** Which videos belong on which shelf. Pure: only what is really in the library, and an empty shelf is simply not there. */
import type { OfflineVideo, Video, VideoCollection, WatchEntry } from '@/db/types'
import { MY_LIST, unfinished } from './library'

export interface Shelves { continuing: Video[]; myList: Video[]; offline: Video[]; recent: Video[]; movies: Video[]; serials: VideoCollection[]; collections: VideoCollection[]; added: Video[]; like: { of: Video; videos: Video[] } | null }
export interface Library { videos: Video[]; collections: VideoCollection[]; history: WatchEntry[]; copies: OfflineVideo[] }
const words = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2 && !/^\d+$/.test(w) && !/^(the|and|with|from|official|video|movie|full|episode|part)$/.test(w)))

/** What in this library has something real in common with a video: its collection, channel, genre, or words of the title. */
export function similar(of: Video, l: Library): Video[] {
  const w = words(of.title), mine = l.collections.filter((c) => c.name !== MY_LIST && c.items.some((i) => i.videoId === of.id)), done = new Set(l.history.filter((h) => h.completed || h.positionSec > 0).map((h) => h.videoId))
  return l.videos.filter((v) => v.id !== of.id && !v.blocked && !done.has(v.id)).map((v) => ({ v, n: [...words(v.title)].filter((x) => w.has(x)).length + (of.channel && v.channel === of.channel ? 2 : 0) + (of.genre && v.genre?.toLowerCase() === of.genre.toLowerCase() ? 3 : 0) + (mine.some((c) => c.items.some((i) => i.videoId === v.id)) ? 3 : 0) }))
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n || b.v.createdAt - a.v.createdAt).slice(0, 15).map((x) => x.v)
}

export function shelves(l: Library, keepDone = false): Shelves {
  const byId = new Map(l.videos.map((v) => [v.id, v])), of = (ids: string[]) => ids.map((id) => byId.get(id)).filter((v) => !!v), stored = new Set(l.copies.filter((c) => c.status === 'completed').map((c) => c.id))
  const recent = of(l.history.map((h) => h.videoId)), inMovies = new Set(l.collections.filter((c) => c.type === 'movie').flatMap((c) => c.items.map((i) => i.videoId))), last = recent[0], like = last ? similar(last, l) : []
  return {
    continuing: of(unfinished(l.history, keepDone).map((h) => h.videoId)), myList: of(l.collections.find((c) => c.name === MY_LIST && c.type === 'custom')?.items.map((i) => i.videoId) ?? []),
    offline: l.videos.filter((v) => stored.has(v.id)), recent, movies: l.videos.filter((v) => v.category === 'movie' || inMovies.has(v.id)),
    serials: l.collections.filter((c) => c.type === 'serial' && c.items.length), collections: l.collections.filter((c) => c.type !== 'serial' && c.name !== MY_LIST && c.items.length),
    added: l.videos.slice(0, 20), like: last && like.length ? { of: last, videos: like } : null,
  }
}

export const FILTERS = [['all', 'All videos'], ['movies', 'Movies'], ['serials', 'Serials'], ['offline', 'Downloaded'], ['cloud', 'Cloud library'], ['local', 'Local library'], ['continuing', 'Continue Watching'], ['done', 'Completed'], ['list', 'My List']] as const
export type Filter = (typeof FILTERS)[number][0]
export function filtered(f: Filter, l: Library, inCloud: (v: Video) => boolean): Video[] {
  const s = shelves(l), done = new Set(l.history.filter((h) => h.completed).map((h) => h.videoId)), serial = new Set(s.serials.flatMap((c) => c.items.map((i) => i.videoId)))
  return f === 'movies' ? s.movies : f === 'serials' ? l.videos.filter((v) => v.category === 'serial' || serial.has(v.id)) : f === 'offline' ? s.offline : f === 'cloud' ? l.videos.filter(inCloud) : f === 'local' ? l.videos.filter((v) => v.source === 'file') : f === 'continuing' ? s.continuing : f === 'done' ? l.videos.filter((v) => done.has(v.id)) : f === 'list' ? s.myList : l.videos
}
