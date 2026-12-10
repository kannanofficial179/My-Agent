/**
 * MusicMetadataResolver: what is known about one song. Credits come from the film's own track list (saved on your
 * playlists, else read from Wikipedia); the rest from the track itself. Nothing is filled in by guessing, and each role
 * is only ever taken from a field that means that role — a track's "artist" may be its composer, so it is never
 * called the singer.
 */
import type { Playlist, SoundtrackEntry, Track } from '@/db/types'
import { useApp } from '@/store/app'
import { nameKey, songKeyOf } from '../catalogue'
import * as lib from '../library'
import { titleHas } from '../match'
import { findFilms, soundtrackOf, wikiUrl, type Song } from '../soundtrack'
import { mayFetch } from './sources'

export type Role = 'singer' | 'composer' | 'lyricist' | 'director' | 'producer' | 'cast'
export const ROLE_LABEL: Record<Role, string> = { singer: 'Singer', composer: 'Composer', lyricist: 'Lyricist', director: 'Director', producer: 'Producer', cast: 'Actor' }

/** "A, B & C (rap: D)" → A, B, C. */
export const people = (credit?: string): string[] => [...new Set((credit ?? '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s*(?:,|;|&|\/|\+|\band\b)\s*/i).map((s) => s.trim()).filter((s) => s.length > 1 && !/^(?:chorus|others?|various(?: artists)?)$/i.test(s)))]

export interface SongInfo {
  /** The name on the film's track list when known, else the track's. */ title: string
  movie?: string
  /** The film's Wikipedia article. */ page?: string
  album?: string
  year?: number; language?: string
  singers: string[]; composers: string[]; lyricists: string[]
  /** Credited on the upload or file, role not stated. */ artist?: string
  durationMs?: number; genre?: string; source: string
  /** Where the credits were read. */ creditsFrom?: string
  /** Its place on the film's own track list. */ listed?: { n: number; of: number }
}

const entryName = (e: SoundtrackEntry) => e.title
/** The track list line this track is: by its id first, else the same song name on the same film. */
export function entryFor(t: Track, playlists: Playlist[]): { entry: SoundtrackEntry; list: Playlist } | undefined {
  // a film's own list says the most, then Hobbay's other collections
  const order = [...playlists].sort((a, b) => Number(b.kind === 'movie') - Number(a.kind === 'movie'))
  for (const list of order) { const entry = list.expected?.find((e) => e.trackId === t.id); if (entry) return { entry, list } }
  if (!t.album) return undefined
  for (const list of order) {
    const entry = list.expected?.find((e) => {
      const film = e.movie ?? (list.kind === 'movie' ? list.entity : undefined)
      return !!film && nameKey(film) === nameKey(t.album!) && (songKeyOf(entryName(e)) === songKeyOf(t.title) || titleHas(t.title, e.title, film))
    })
    if (entry) return { entry, list }
  }
  return undefined
}

function build(t: Track, entry?: Partial<SoundtrackEntry> & Partial<Song>, list?: Playlist): SongInfo {
  const movie = entry?.movie ?? (list?.kind === 'movie' ? list.entity : undefined)
  const page = entry?.page ?? (list?.kind === 'movie' ? list.wiki : undefined)
  const year = entry?.year ?? (list?.kind === 'movie' ? Number(/\b(19|20)\d\d\b/.exec(`${list.description ?? ''} ${list.wiki ?? ''}`)?.[0]) || undefined : undefined)
  const n = list?.kind === 'movie' && list.sourceUrl ? (list.expected?.findIndex((e) => e === entry) ?? -1) + 1 : 0
  return {
    listed: n ? { n, of: list!.expected!.length } : undefined,
    title: entry?.title ?? t.title, movie, page, album: movie ? undefined : t.album, year,
    language: entry?.language ?? t.language ?? list?.language,
    singers: people(entry?.singers),
    composers: people(entry?.composer ?? (list?.kind === 'movie' ? list.composer : undefined) ?? t.composer),
    lyricists: people(entry?.lyricist ?? t.lyricist),
    artist: entry?.singers ? undefined : t.artist,
    durationMs: t.durationMs ?? entry?.durationMs, genre: t.genre,
    source: t.kind === 'youtube' ? 'YouTube (official player)' : `A file on this device${t.fileName ? ` · ${t.fileName}` : ''}`,
    creditsFrom: entry?.url ?? list?.sourceUrl,
  }
}

/** What the device already knows, without asking anyone. */
export async function localInfo(t: Track): Promise<SongInfo> {
  const hit = entryFor(t, await lib.listPlaylists())
  return build(t, hit?.entry, hit?.list)
}

/**
 * Adds what Wikipedia lists for a song whose film is named but whose credits aren't saved. Only a single film of that
 * name will do. Returns `info` unchanged when there is nothing certain to add.
 */
export async function onlineInfo(t: Track, info: SongInfo): Promise<SongInfo> {
  const name = info.movie ?? info.album
  if (!name || !mayFetch() || (info.singers.length && info.composers.length && info.page)) return info
  let page = info.page; let title = name; let year = info.year
  if (!page) {
    const films = await findFilms([name, info.year, info.language ?? useApp.getState().settings.musicLanguage].filter(Boolean).join(' '))
    if (films.length !== 1) return info
    page = films[0].page; title = films[0].title; year = year ?? films[0].year
  }
  const sound = await soundtrackOf({ page, title })
  const songs = sound.songs.filter((s) => songKeyOf(s.title) === songKeyOf(info.title) || titleHas(t.title, s.title, title))
  const song = songs.length === 1 ? songs[0] : undefined
  // an album that only shares a film's name is not that film: without the song on its list, nothing is claimed
  if (!song && !info.page) return info
  const more = build(t, { ...(song ?? { title: info.title }), movie: title, page, year, language: info.language, url: song ? sound.url : wikiUrl(page) })
  return {
    ...info, title: song?.title ?? info.title, movie: title, album: undefined, page, year,
    singers: info.singers.length ? info.singers : more.singers,
    composers: info.composers.length ? info.composers : people(song?.composer ?? sound.composer),
    lyricists: info.lyricists.length ? info.lyricists : more.lyricists,
    artist: info.singers.length || more.singers.length ? undefined : info.artist,
    creditsFrom: info.creditsFrom ?? more.creditsFrom,
  }
}

export interface LibrarySong { track: Track; title: string; movie?: string; page?: string; year?: number; singers: string[]; composers: string[]; lyricists: string[] }
/** Every song you can actually play, with the credits known for it. */
export async function librarySongs(): Promise<LibrarySong[]> {
  const [tracks, playlists] = await Promise.all([lib.listTracks(), lib.listPlaylists()])
  return tracks.filter((t) => !t.blocked).map((track) => {
    const hit = entryFor(track, playlists)
    const i = build(track, hit?.entry, hit?.list)
    return { track, title: i.title, movie: i.movie ?? i.album, page: i.page, year: i.year, singers: i.singers, composers: i.composers, lyricists: i.lyricists }
  })
}

const FIELD = { singer: 'singers', composer: 'composers', lyricist: 'lyricists' } as const
/** Songs credited to one of these names in this role — never in another one. */
export function songsBy(songs: LibrarySong[], names: string[], role: Role): LibrarySong[] {
  if (role !== 'singer' && role !== 'composer' && role !== 'lyricist') return []
  const keys = new Set(names.map(nameKey).filter((k) => k.length > 2))
  return songs.filter((s) => s[FIELD[role]].some((n) => keys.has(nameKey(n))))
}
export const songsOfFilm = (songs: LibrarySong[], title: string, page?: string) => songs.filter((s) => (page && s.page ? s.page === page : !!s.movie && nameKey(s.movie) === nameKey(title)))

/** The soundtrack playlist you already have for this film. None is made here. */
export const playlistOfFilm = (playlists: Playlist[], title: string, page?: string) =>
  playlists.find((p) => p.kind === 'movie' && !!page && p.wiki === page) ?? playlists.find((p) => p.kind === 'movie' && !(page && p.wiki) && nameKey(p.entity ?? '') === nameKey(title))
