/** The front of Music, laid out as the big players do it: shortcuts to what you play most, shelves of covers, then every song. */
import { useMemo, useState, type ReactNode } from 'react'
import { ChevronRight, Heart, Play, Shuffle } from 'lucide-react'
import type { Playlist, Track } from '@/db/types'
import { cx } from '@/components/ui'
import { playFromList } from '../autoplay'
import { recentlyAdded, recentlyPlayed } from '../library'
import { songInfo } from '../mood'
import { usePlayer } from '../player'
import { useApp } from '@/store/app'
import { featuredFilms } from '../films'
import { Cover, ELSEWHERE, mixes } from './Collections'
import { FilmCard, useOpenFilm } from './Films'
import { LikeButton, LikeList } from './LikeButton'
import { Artwork } from './parts'

const FIRST = 40
const name = (t: Track) => songInfo(t).title
const H2 = 'text-[20px] font-bold leading-tight tracking-[-0.02em]'

/** Runs to the edges of the page, so the next cover peeks in. */
export function Shelf({ title, onAll, children }: { title: string; onAll?: () => void; children: ReactNode }) {
  return (
    <section className="mb-7" aria-label={title}>
      <h2 className={cx(H2, 'mb-3')}>{onAll ? <button onClick={onAll} className="flex items-center gap-0.5">{title}<ChevronRight size={20} className="text-muted" aria-hidden /></button> : title}</h2>
      <div className="hide-scrollbar -mx-3.5 flex snap-x scroll-px-3.5 gap-3.5 overflow-x-auto px-3.5 pb-1 sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:scroll-px-0 lg:px-0">{children}</div>
    </section>
  )
}
const WIDE = 'w-[38vw] max-w-[168px] shrink-0 snap-start'
function Tile({ cover, title, sub, label, onClick, on, like }: { cover: ReactNode; title: string; sub?: string; label: string; onClick: () => void; on?: boolean; like?: ReactNode }) {
  return (
    <div className={cx('relative', WIDE)}>
    <button onClick={onClick} aria-label={label} className="block w-full text-left transition active:scale-[.97]">
      {cover}
      <span className={cx('mt-2 block truncate text-[13.5px] font-semibold leading-snug', on && 'text-accent')}>{title}</span>
      {sub && <span className="m-meta block truncate">{sub}</span>}
    </button>
    {like}
    </div>
  )
}

/** Your film playlists first, then well-loved films you can open. Those need Web Fetch, since their song lists are read when opened. */
export function MovieShelf({ playlists, tracksOf, onPlaylist, onAll }: { playlists: Playlist[]; tracksOf: (p: Playlist) => Track[]; onPlaylist: (id: string) => void; onAll?: () => void }) {
  const fetchOn = useApp((s) => !!s.settings.agentAutoFetch), language = useApp((s) => s.settings.musicLanguage); const { open, busy, error } = useOpenFilm(onPlaylist)
  const mine = playlists.filter((p) => p.kind === 'movie').sort((a, b) => Number(!!b.favourite) - Number(!!a.favourite) || b.updatedAt - a.updatedAt).slice(0, 10)
  const more = useMemo(() => (fetchOn ? featuredFilms(language, playlists, 12) : []), [fetchOn, language, playlists])
  if (!mine.length && !more.length) return null
  return (
    <>
      <Shelf title="Movies" onAll={onAll}>
        {mine.map((p) => <Tile key={p.id} label={`Open ${p.name}`} title={p.entity ?? p.name} sub={`${p.trackIds.length} song${p.trackIds.length === 1 ? '' : 's'}`} onClick={() => onPlaylist(p.id)} cover={<Cover p={p} list={tracksOf(p)} />} like={<LikeList id={p.id} name={p.name} on={!!p.favourite} />} />)}
        {more.map((f) => <FilmCard key={f.page} film={f} busy={busy === f.page} onOpen={() => void open(f)} className={WIDE} />)}
      </Shelf>
      {error && <p role="alert" className="m-meta -mt-4 mb-6">{error}</p>}
    </>
  )
}

type Sort = 'added' | 'played' | 'title' | 'artist'
const SORTS: [Sort, string][] = [['added', 'Recently added'], ['played', 'Most played'], ['title', 'Title'], ['artist', 'Artist']]
export function sortTracks(tracks: Track[], by: Sort): Track[] {
  const l = [...tracks]
  if (by === 'played') return l.sort((a, b) => b.playCount - a.playCount || b.addedAt - a.addedAt)
  if (by === 'title') return l.sort((a, b) => name(a).localeCompare(name(b)))
  if (by === 'artist') return l.sort((a, b) => Number(!a.artist) - Number(!b.artist) || (a.artist ?? '').localeCompare(b.artist ?? '') || name(a).localeCompare(name(b)))
  return l.sort((a, b) => b.addedAt - a.addedAt)
}

interface Props { tracks: Track[]; playlists: Playlist[]; tracksOf: (p: Playlist) => Track[]; onPlaylist: (id: string) => void; onTab: (t: 'playlists' | 'favourites') => void; playAll: (shuffle: boolean, list: Track[]) => void; renderTracks: (l: Track[]) => ReactNode; status?: ReactNode }

export function MusicHome({ tracks, playlists, tracksOf, onPlaylist, onTab, playAll, renderTracks, status }: Props) {
  const cur = usePlayer((s) => s.queue[s.index]?.id), playing = usePlayer((s) => s.status === 'playing')
  const [sort, setSort] = useState<Sort>('added'); const [all, setAll] = useState(false)
  const recent = useMemo(() => recentlyPlayed(tracks, 15), [tracks]), added = useMemo(() => recentlyAdded(tracks, 15), [tracks])
  const sorted = useMemo(() => sortTracks(tracks, sort), [tracks, sort])
  const made = useMemo(() => mixes(tracks).filter((m) => !ELSEWHERE.includes(m.name) && m.group !== 'Languages' && m.group !== 'Albums').slice(0, 12), [tracks])
  const liked = useMemo(() => tracks.filter((t) => t.favourite && !t.blocked), [tracks]), favs = tracks.filter((t) => t.favourite).length
  const lists = useMemo(() => [...playlists].sort((a, b) => Number(!!b.favourite) - Number(!!a.favourite) || b.updatedAt - a.updatedAt), [playlists])
  const plain = lists.filter((p) => p.kind !== 'movie')                       // films have a shelf of their own
  // eight at most: favourites, two playlists, then the songs you play most
  const pinned = lists.slice(0, 2), loved = useMemo(() => tracks.filter((t) => t.playCount > 0 && !t.blocked).sort((a, b) => b.playCount - a.playCount || (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0)).slice(0, 8), [tracks])
  const songs = loved.slice(0, 7 - pinned.length), even = (1 + pinned.length + songs.length) % 2 ? songs.slice(0, -1) : songs
  const quick = 'flex h-[56px] min-w-0 items-center overflow-hidden rounded-xl bg-surface-2 text-left transition hover:bg-surface-3 active:scale-[.98]', words = 'line-clamp-2 min-w-0 flex-1 px-2.5 text-[12.5px] font-semibold leading-[1.25] [overflow-wrap:anywhere]'
  const song = (list: Track[]) => list.map((t, i) => <Tile key={t.id} label={`Play ${t.title}`} on={t.id === cur} title={name(t)} sub={t.artist ?? '\u00A0'} onClick={() => void playFromList(list, i)} cover={<Artwork track={t} className="aspect-square w-full" rounded="rounded-xl" playing={t.id === cur && playing} />} like={<LikeButton track={t} cover />} />)
  return (
    <>
      <div className="mb-7 grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="music-shortcuts">
        <button className={quick} onClick={() => onTab('favourites')}><span className="grid h-full w-[56px] shrink-0 place-items-center bg-gradient-to-br from-[#7d5fc4] to-[#d38aa6] text-white"><Heart size={20} fill="currentColor" aria-hidden /></span><span className={words}>Favourites{favs > 0 && <span className="m-meta block font-normal">{favs} song{favs === 1 ? '' : 's'}</span>}</span></button>
        {pinned.map((p) => <button key={p.id} className={quick} onClick={() => onPlaylist(p.id)}><span className="block h-full w-[56px] shrink-0 overflow-hidden [&_span]:hidden"><Cover p={p} list={tracksOf(p)} /></span><span className={words}>{p.name}</span></button>)}
        {even.map((t) => <button key={t.id} className={quick} aria-label={`Play ${t.title}`} onClick={() => void playFromList(even, even.indexOf(t))}><Artwork track={t} className="h-full w-[56px]" rounded="rounded-none" playing={t.id === cur && playing} /><span className={cx(words, t.id === cur && 'text-accent')}>{name(t)}</span></button>)}
      </div>
      {recent.length > 0 && <Shelf title="Recently played">{song(recent)}</Shelf>}
      {made.length > 0 && <Shelf title="Made for you">{made.map((m) => <Tile key={m.name} label={`Play ${m.name}`} title={m.name} sub={`${m.tracks.length} song${m.tracks.length === 1 ? '' : 's'}`} onClick={() => void usePlayer.getState().playTracks(m.tracks, 0)} cover={<span className="relative block"><Cover list={m.tracks} /><span className="absolute bottom-2 right-2 grid h-9 w-9 place-items-center rounded-full bg-ink text-bg shadow-lg"><Play size={15} fill="currentColor" aria-hidden /></span></span>} />)}</Shelf>}
      <MovieShelf playlists={playlists} tracksOf={tracksOf} onPlaylist={onPlaylist} onAll={() => onTab('playlists')} />
      {liked.length > 0 && <Shelf title="Songs you like" onAll={() => onTab('favourites')}>{song(liked.slice(0, 15))}</Shelf>}
      {plain.length > 0 && <Shelf title="Your playlists" onAll={() => onTab('playlists')}>{plain.slice(0, 12).map((p) => <Tile key={p.id} label={`Open ${p.name}`} title={p.name} sub={`${p.trackIds.length} song${p.trackIds.length === 1 ? '' : 's'}`} onClick={() => onPlaylist(p.id)} cover={<Cover p={p} list={tracksOf(p)} />} like={<LikeList id={p.id} name={p.name} on={!!p.favourite} />} />)}</Shelf>}
      <Shelf title="Recently added">{song(added)}</Shelf>
      <section aria-label="Songs">
        <div className="mb-2 flex items-center gap-2">
          <div className="min-w-0 flex-1"><h2 className={H2}>Songs</h2><div className="flex items-baseline gap-1.5"><span className="m-meta shrink-0">{tracks.length} song{tracks.length === 1 ? '' : 's'}</span>
            <select aria-label="Sort songs" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="m-meta min-h-[32px] min-w-0 cursor-pointer rounded-md bg-transparent pr-1 font-medium">{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div></div>
          <button onClick={() => playAll(true, sorted)} aria-label="Shuffle" title="Shuffle" className="grid h-11 w-11 place-items-center rounded-full bg-surface-2 transition active:scale-95"><Shuffle size={18} /></button>
          <button onClick={() => playAll(false, sorted)} aria-label="Play all" title="Play all" className="grid h-12 w-12 place-items-center rounded-full bg-ink text-bg shadow-lg transition active:scale-95"><Play size={20} fill="currentColor" className="ml-0.5" /></button>
        </div>
        {renderTracks(all ? sorted : sorted.slice(0, FIRST))}
        {!all && sorted.length > FIRST && <button onClick={() => setAll(true)} className="m-button mt-3 h-11 w-full rounded-full bg-surface-2 transition hover:bg-surface-3">Show all {sorted.length} songs</button>}
        {status}
      </section>
    </>
  )
}
