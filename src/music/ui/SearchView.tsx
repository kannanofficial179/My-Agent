import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Loader } from '@/components/Loader'
import { Check, ChevronLeft, Clock, Disc3, Globe, ListMusic, Mic2, Pause, Play, Plus, Search, Shuffle, WifiOff, X } from 'lucide-react'
import type { Playlist, Track } from '@/db/types'
import { Button, Empty, Spinner, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import { useArtistPhoto } from '@/music/artistPhoto'
import * as lib from '@/music/library'
import { usePlayer } from '@/music/player'
import { canDiscover } from '@/music/discover'
import { useSearch } from '@/music/searchState'
import { youTubeSearchUrl } from '@/music/search'
import { searchLibrary, searchOnline, suggest, type AlbumHit, type Person, type SongHit, type TopResult } from '@/music/universalSearch'
import { Artwork, useOnline } from '@/music/ui/parts'
import { Cover } from '@/music/ui/Collections'
import { Group } from '@/music/ui/kit'
import { artistPlaylist } from '@/music/collections'
import { findArtist } from '@/music/request'
import { filmAsked, filmsFor, isSaved } from '@/music/films'
import type { Film } from '@/music/soundtrack'
import { FilmCard, FilmCover, useOpenFilm } from '@/music/ui/Films'
import { LikeButton } from '@/music/ui/LikeButton'

/**
 * The one music search. It reads results from `searchLibrary` (the same engine Bobo uses), and only reaches the internet when the
 * user has switched Web Fetch on and asks for it. Searching never plays anything.
 */
interface Props { tracks: Track[]; playlists: Playlist[]; loaded: boolean; onOpenPlaylist: (id: string) => void; renderTracks: (tracks: Track[]) => ReactNode; tracksOf: (p: Playlist) => Track[] }

const ROLE = { singer: 'Singer', composer: 'Composer' } as const
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()
const PAGE = 6
type Filter = 'all' | 'songs' | 'movies' | 'artists' | 'albums' | 'playlists'
const FILTERS: [Filter, string][] = [['all', 'All'], ['songs', 'Songs'], ['movies', 'Movies'], ['artists', 'Artists'], ['albums', 'Albums'], ['playlists', 'Playlists']]
/** Shown before anything is typed. Each one is an ordinary search, so what opens is what that search finds. */
const BROWSE: [label: string, query: string, colours: string][] = [
  ['Melody', 'melody songs', 'from-[#5b6fc9] to-[#8a63c4]'], ['Romantic', 'romantic songs', 'from-[#b84d74] to-[#d07a5c]'], ['Mass', 'mass songs', 'from-[#a8432f] to-[#c97a2e]'], ['Sad', 'sad songs', 'from-[#3f5f86] to-[#5d7fa3]'],
  ['Party', 'party songs', 'from-[#8a3fa8] to-[#c44f8c]'], ['Travel', 'travel songs', 'from-[#2f7f78] to-[#4f9a5f]'], ['Workout', 'workout songs', 'from-[#8f5a1f] to-[#b8862f]'], ['Devotional', 'devotional songs', 'from-[#9a6a1f] to-[#b5543f]'],
  ['Tamil', 'tamil songs', 'from-[#7a3f6e] to-[#a85a5a]'], ['Hindi', 'hindi songs', 'from-[#3f6f4f] to-[#6f8f3f]'], ['Old classics', 'evergreen songs', 'from-[#6a5a4a] to-[#94795a]'], ['English', 'english songs', 'from-[#41597f] to-[#6a5fa8]'],
]

function Avatar({ name, className }: { name: string; className?: string }) {
  // A portrait appears only when a verified one was found; otherwise initials, which never pretend to be a photo.
  const photo = useArtistPhoto(name); const [bad, setBad] = useState(false)
  useEffect(() => setBad(false), [photo?.url])
  if (photo && !bad) return <img src={photo.url} alt={name} title={photo.credit} loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} className={cx('shrink-0 rounded-full object-cover object-top', className)} />
  return <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent/20 to-gold/25 font-semibold text-accent', className)}>{initials(name)}</span>
}
const roleText = (p: Person) => (p.roles.length ? p.roles.map((r) => ROLE[r]).join(' · ') : 'Artist')
const countText = (p: Person) => [p.songs.length ? `${p.songs.length} song${p.songs.length === 1 ? '' : 's'} saved` : 'No songs saved yet', p.albums.length ? `${p.albums.length} album${p.albums.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')

export function SearchView({ tracks, playlists, loaded, onOpenPlaylist, renderTracks, tracksOf }: Props) {
  const { query, setQuery, recent, remember, forget, setShown } = useSearch()
  const [debounced, setDebounced] = useState(query); const [focus, setFocus] = useState(false)
  const [open, setOpen] = useState<Person | null>(null); const [limit, setLimit] = useState(PAGE)
  const online = useOnline(); const fetchOn = useApp((s) => !!s.settings.agentAutoFetch)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { const id = window.setTimeout(() => setDebounced(query), 220); return () => window.clearTimeout(id) }, [query])
  useEffect(() => { setLimit(PAGE); setOpen(null) }, [debounced])
  const res = useMemo(() => searchLibrary(debounced, tracks, playlists), [debounced, tracks, playlists])
  const hints = useMemo(() => (focus ? suggest(query, tracks, playlists) : []), [focus, query, tracks, playlists])
  const typing = query.trim() !== debounced.trim()
  const [filter, setFilter] = useState<Filter>('all'); useEffect(() => setFilter('all'), [debounced])

  // ---- the film this search names, from the film catalogue (needs no key, only Web Fetch)
  const asked = useMemo(() => (loaded && online && fetchOn && debounced.trim().length > 1 ? filmAsked(debounced) : null), [loaded, online, fetchOn, debounced])
  const [found, setFound] = useState<{ name: string; films: Film[]; state: 'loading' | 'done' | 'error' } | null>(null)
  useEffect(() => {
    if (!asked) { setFound(null); return }
    let live = true
    setFound({ name: asked, films: [], state: 'loading' })
    const id = window.setTimeout(() => void filmsFor(asked).then((films) => { if (live) setFound({ name: asked, films, state: 'done' }) }, () => { if (live) setFound({ name: asked, films: [], state: 'error' }) }), 600)
    return () => { live = false; window.clearTimeout(id) }
  }, [asked])
  const films = useMemo(() => (found && found.name === asked ? found.films.filter((f) => !isSaved(f, playlists)) : []), [found, asked, playlists])
  const finding = !!asked && found?.state === 'loading'
  const { open: openFilm, busy: opening, error: filmError } = useOpenFilm(onOpenPlaylist)

  // what is on screen, so Bobo's "play the second one" means the second one shown here
  const visible = res.songs.slice(0, limit)
  useEffect(() => {
    if (!debounced.trim()) { setShown(null); return }
    const items = visible.length ? visible.map((hit) => ({ type: 'song' as const, hit }))
      : [...res.soundtracks.map((playlist) => ({ type: 'playlist' as const, playlist })), ...res.playlists.map((playlist) => ({ type: 'playlist' as const, playlist })), ...res.albums.map((a) => ({ type: 'album' as const, name: a.name, tracks: a.tracks }))]
    setShown({ at: Date.now(), query: debounced, items })
  }, [res, limit])   // eslint-disable-line react-hooks/exhaustive-deps

  // ---- online (only on request, only with Web Fetch on)
  const [net, setNet] = useState<{ q: string; state: 'loading' | 'done' | 'error'; songs: SongHit[]; error?: string } | null>(null)
  const run = useRef(0); const [netLimit, setNetLimit] = useState(PAGE)
  useEffect(() => { run.current++; setNet(null); setNetLimit(PAGE) }, [debounced])
  const lookOnline = async () => {
    const id = ++run.current; const ctl = new AbortController(); const q = debounced
    setNet({ q, state: 'loading', songs: [] })
    const r = await searchOnline(q, { signal: ctl.signal, have: tracks })
    if (run.current !== id) return                                         // a newer search replaced this one
    setNet({ q, state: r.error ? 'error' : 'done', songs: r.songs, error: r.error })
  }
  useEffect(() => () => { run.current++ }, [])
  // Nothing saved answers this ("sad tamil songs"): look online without another tap, once the typing has stopped.
  const autoNet = loaded && online && fetchOn && canDiscover() && debounced.trim().length >= 3 && !typing && !res.songs.length
  useEffect(() => {
    if (!autoNet) return
    const id = window.setTimeout(() => void lookOnline(), 900)
    return () => window.clearTimeout(id)
  }, [autoNet, debounced])   // eslint-disable-line react-hooks/exhaustive-deps

  const playTracks = (list: Track[], shuffle = false) => { if (list.length) void usePlayer.getState().playTracks(online ? list : list.filter((t) => t.kind === 'local'), 0, { shuffle }) }
  const playHit = (h: SongHit) => {
    if (h.track) return playTracks([h.track])
    if (!h.videoId) return
    // played from where it was found: nothing is added to the library
    void usePlayer.getState().playTracks([tracks.find((t) => t.ytVideoId === h.videoId) ?? onlineTrack(h)], 0)
  }
  const submit = () => { setDebounced(query); setFocus(false); if (query.trim()) remember(query) }
  const pick = (v: string) => { setQuery(v); setDebounced(v); setFocus(false); remember(v); input.current?.blur() }

  const hasQuery = !!debounced.trim()
  const showNet = hasQuery && fetchOn && canDiscover()
  const has: Record<Filter, boolean> = { all: true, songs: res.songs.length > 0 || res.more.length > 0 || !!net?.songs.length, movies: res.soundtracks.length > 0 || films.length > 0, artists: res.artists.length > 0, albums: res.albums.length > 0, playlists: res.playlists.length > 0 }
  const chips = FILTERS.filter(([k]) => has[k]), on = has[filter] ? filter : 'all'
  const show = (k: Filter) => on === 'all' || on === k
  const most = (k: Filter, n: number) => (on === k ? 60 : n)
  // the film itself is the answer when nothing saved is, or when a movie was asked for
  const topFilm = films.length > 0 && (!res.top || (res.intent.wantMovie && !res.soundtracks.length)) ? films[0] : null
  const otherFilms = topFilm && on === 'all' ? films.slice(1) : films

  return (
    <div>
      <div className="relative mb-3">
        <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
        <input ref={input} value={query} onChange={(e) => setQuery(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => window.setTimeout(() => setFocus(false), 150)} onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') setFocus(false) }}
          type="search" enterKeyHint="search" role="combobox" aria-expanded={hints.length > 0} aria-controls="music-suggest" aria-label="Search music" autoComplete="off" placeholder="Songs, singers, films, moods"
          className="h-12 w-full rounded-full border border-line bg-surface-1 pl-11 pr-12 text-[16px] outline-none focus:border-accent [&::-webkit-search-cancel-button]:hidden" />
        {query && <button onClick={() => { setQuery(''); setDebounced(''); input.current?.focus() }} aria-label="Clear search" className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-ink"><X size={17} /></button>}
        {hints.length > 0 && (
          <ul id="music-suggest" role="listbox" aria-label="Suggestions" className="absolute inset-x-0 top-[calc(100%+6px)] z-20 overflow-hidden rounded-2xl border border-line bg-bg shadow-lg">
            {hints.map((h) => <li key={h} role="option" aria-selected={false}><button onMouseDown={(e) => e.preventDefault()} onClick={() => pick(h)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] hover:bg-surface-2"><Search size={14} className="shrink-0 text-muted" /><span className="truncate">{h}</span></button></li>)}
          </ul>
        )}
      </div>

      {!online && <div role="status" className="tint t-remind m-meta mb-3 flex items-center gap-2 rounded-2xl px-3.5 py-2.5"><WifiOff size={15} className="shrink-0" />You’re offline. Your saved music is still searchable; online search is paused.</div>}

      {!hasQuery && (recent.length > 0
        ? <section className="mb-6"><div className="mb-2 flex items-center justify-between"><h2 className="m-h2">Recent searches</h2><button onClick={() => forget()} className="m-meta text-muted hover:text-ink">Clear all</button></div>
          <ul className="flex flex-wrap gap-2">{recent.map((r) => <li key={r} className="flex items-center rounded-full bg-surface-2 pl-3.5"><button onClick={() => pick(r)} className="flex items-center gap-1.5 py-1.5 text-[14px]"><Clock size={13} className="text-muted" />{r}</button><button onClick={() => forget(r)} aria-label={`Remove ${r} from recent searches`} className="grid h-8 w-8 place-items-center text-muted hover:text-ink"><X size={13} /></button></li>)}</ul></section>
        : null)}
      {!hasQuery && <section aria-label="Browse all"><h2 className="m-h2 mb-3">Browse all</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {BROWSE.map(([label, q, colours]) => <button key={label} onClick={() => pick(q)} className={cx('h-20 rounded-2xl bg-gradient-to-br p-3 text-left text-[16px] font-bold leading-tight text-white transition active:scale-[.97]', colours)}><span className="flex h-full items-start">{label}</span></button>)}
      </div></section>}

      {hasQuery && !loaded && <div className="grid place-items-center py-16"><Spinner label="Searching…" /></div>}
      {hasQuery && loaded && (
        open ? <ArtistProfile person={open} tracks={tracks} playlists={playlists} onBack={() => setOpen(null)} playTracks={playTracks} onOpenPlaylist={onOpenPlaylist} renderTracks={renderTracks} playHit={playHit} /> : (
          <>
          {chips.length > 2 && <div role="radiogroup" aria-label="Show" className="hide-scrollbar -mx-3.5 -mb-1 flex gap-2 overflow-x-auto px-3.5 pb-5 pt-1">{chips.map(([k, l]) => <button key={k} role="radio" aria-checked={on === k} onClick={() => setFilter(k)} className={cx('m-button min-h-[36px] shrink-0 rounded-full px-3.5 transition active:scale-95', on === k ? 'bg-ink text-bg' : 'bg-surface-2 hover:bg-surface-3')}>{l}</button>)}</div>}
          <div aria-busy={typing} onClickCapture={() => remember(debounced)} className={cx(typing && 'opacity-70 transition-opacity')}>
            {on === 'all' && topFilm && <Group title="Top result"><FilmTop film={topFilm} busy={opening === topFilm.page} onOpen={() => void openFilm(topFilm)} /></Group>}
            {on === 'all' && !topFilm && res.top && <Group title="Top result"><TopCard top={res.top} onArtist={setOpen} onOpenPlaylist={onOpenPlaylist} playHit={playHit} playTracks={playTracks} /></Group>}
            {filmError && <p role="alert" className="tint t-remind m-meta mb-4 rounded-2xl px-3.5 py-2.5">{filmError}</p>}
            {finding && on === 'all' && <p role="status" className="m-meta mb-4 flex items-center gap-2"><Loader size={15} />Looking for a movie called “{asked}”…</p>}
            {show('movies') && (res.soundtracks.length > 0 || otherFilms.length > 0) && <Group title="Movies"><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {res.soundtracks.slice(0, most('movies', 6)).map((p) => <ListCard key={p.id} title={p.entity ?? p.name} sub="Movie soundtrack" cover={<Cover p={p} list={tracksOf(p)} />} onClick={() => onOpenPlaylist(p.id)} />)}
              {otherFilms.map((f) => <FilmCard key={f.page} film={f} busy={opening === f.page} onOpen={() => void openFilm(f)} />)}
            </div></Group>}
            {show('artists') && res.artists.length > 0 && <Group title="Artists"><ul className="grid gap-2 sm:grid-cols-2">{res.artists.slice(0, most('artists', 4)).map((a) => (
              <li key={a.id}><button onClick={() => setOpen(a)} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface-1 p-3 text-left hover:bg-surface-2/70" aria-label={`Open ${a.name}, ${roleText(a)}`}><Avatar name={a.name} className="h-12 w-12 text-[15px]" /><span className="min-w-0"><span className="m-row-title block truncate">{a.name}</span><span className="m-meta block truncate">{roleText(a)} · {countText(a)}</span></span></button></li>))}</ul></Group>}
            {show('songs') && res.songs.length > 0 && <Group title={`Songs (${res.songs.length})`}>
              {renderTracks(visible.map((h) => h.track!).filter(Boolean))}
              {res.songs.length > limit && <div className="mt-2"><Button onClick={() => setLimit((n) => n + PAGE * 2)} size="sm">Show more ({res.songs.length - limit})</Button></div>}
              {visible.some((h) => h.why) && <p className="m-meta mt-2">{visible.find((h) => h.why)?.why === 'composed by' ? '' : 'Mood matches are estimated from song names and tags; Hobbay does not listen to the audio.'}</p>}
            </Group>}
            {show('albums') && res.albums.length > 0 && <Group title="Albums"><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {res.albums.slice(0, most('albums', 6)).map((a) => <AlbumCard key={a.id} a={a} onPlay={() => playTracks(a.tracks)} />)}
            </div></Group>}
            {show('playlists') && res.playlists.length > 0 && <Group title="Playlists"><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">{res.playlists.slice(0, most('playlists', 8)).map((p) => <ListCard key={p.id} title={p.name} sub={p.kind === 'composer' ? 'Composer collection' : p.kind === 'singer' ? 'Singer collection' : 'Playlist'} cover={<Cover p={p} list={tracksOf(p)} />} onClick={() => onOpenPlaylist(p.id)} />)}</div></Group>}
            {show('songs') && res.more.length > 0 && <Group title="On soundtracks, not playable yet"><ul className="space-y-1">{res.more.slice(0, 8).map((h) => <MetaRow key={h.id} h={h} />)}</ul><p className="m-meta mt-2">These are named on a soundtrack. Hobbay has nothing to play for them yet.</p></Group>}

            {showNet && show('songs') && (
              <Group title="Online">
                {!net && <Button onClick={() => void lookOnline()} icon={<Globe size={15} />} disabled={!online}>Also search online for “{debounced.trim()}”</Button>}
                {net?.state === 'loading' && <p role="status" className="m-meta flex items-center gap-2"><Loader size={15} />Searching online…</p>}
                {net?.state === 'error' && <div role="alert" className="tint t-remind m-meta rounded-2xl px-3.5 py-2.5">{net.error} <button onClick={() => void lookOnline()} className="font-medium underline">Try again</button></div>}
                {net?.state === 'done' && (net.songs.length
                  ? <><ul className="space-y-1">{net.songs.slice(0, netLimit).map((h) => <OnlineRow key={h.id} h={h} saved={tracks.find((t) => t.ytVideoId === h.videoId)} onPlay={() => void playHit(h)} />)}</ul>
                    {net.songs.length > netLimit && <div className="mt-2"><Button size="sm" onClick={() => setNetLimit((n) => n + PAGE * 2)}>Show more ({net.songs.length - netLimit})</Button></div>}</>
                  : <p className="m-meta">Nothing online matched in a way that could be checked.</p>)}
              </Group>
            )}
            {res.total === 0 && !typing && !finding && !films.length && !(net && (net.state === 'loading' || net.songs.length)) && <Empty icon={<Search size={26} />} title={`Nothing saved for “${debounced.trim()}”`}>
              <p>{!fetchOn ? 'Turn on Web Fetch in the assistant settings to see songs from YouTube right here.' : !canDiscover() ? (online ? 'Add your YouTube search key in Settings → Modules to see songs from YouTube right here.' : 'Connect to the internet to search beyond your library.') : 'Your library has no match.'}</p>
              {online && <a href={youTubeSearchUrl(debounced.trim())} target="_blank" rel="noreferrer" className="mt-3 inline-flex h-10 items-center gap-2 rounded-full bg-ink px-5 text-sm font-medium text-bg"><Globe size={15} />Search on YouTube</a>}
            </Empty>}
          </div>
          </>
        )
      )}
    </div>
  )
}

function ListCard({ title, sub, cover, onClick }: { title: string; sub: string; cover: ReactNode; onClick: () => void }) {
  return <button onClick={onClick} className="group text-left" aria-label={`Open ${title}`}><span className="block overflow-hidden rounded-2xl">{cover}</span><span className="m-row-title mt-2 block truncate">{title}</span><span className="m-meta block truncate">{sub}</span></button>
}
function AlbumCard({ a, onPlay }: { a: AlbumHit; onPlay: () => void }) {
  return <button onClick={onPlay} className="group text-left" aria-label={`Play album ${a.name}`}><span className="relative block aspect-square overflow-hidden rounded-2xl bg-surface-2"><Artwork track={a.tracks[0]} className="h-full w-full" rounded="rounded-2xl" /><span className="absolute bottom-2 right-2 grid h-9 w-9 place-items-center rounded-full bg-ink text-bg opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100"><Play size={14} fill="currentColor" /></span></span><span className="m-row-title mt-2 block truncate">{a.name}</span><span className="m-meta block truncate">Album · {a.tracks.length} song{a.tracks.length === 1 ? '' : 's'}</span></button>
}
function MetaRow({ h }: { h: SongHit }) {
  return <li className="flex items-center gap-3 rounded-xl px-1.5 py-2 opacity-80"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted"><ListMusic size={16} /></span><span className="min-w-0 flex-1"><span className="m-row-title block truncate">{h.title}</span><span className="m-meta block truncate">{[h.artist, h.album].filter(Boolean).join(' · ')}</span></span><span className="m-label shrink-0 rounded-full bg-surface-2 px-2.5 py-1">Metadata only</span></li>
}
function Poster({ id }: { id?: string }) {
  const [bad, setBad] = useState(false)
  if (id && !bad) return <img src={`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} alt="" loading="lazy" onError={() => setBad(true)} className="h-12 w-12 shrink-0 rounded-lg bg-surface-2 object-cover" />
  return <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted"><Globe size={16} /></span>
}
/** A song found online. Pressing the row plays it from there; it joins the library only through its own button. */
function OnlineRow({ h, saved, onPlay }: { h: SongHit; /** The same video, once it is in the library. */ saved?: Track; onPlay: () => void }) {
  const [busy, setBusy] = useState(false)
  const now = usePlayer((s) => { const c = s.queue[s.index]; return !!c?.ytVideoId && c.ytVideoId === h.videoId ? s.status : null }), on = now === 'playing' || now === 'loading'
  const press = () => { if (on) usePlayer.getState().pause(); else if (now === 'paused') void usePlayer.getState().play(); else onPlay() }
  const add = async () => { if (busy) return; setBusy(true); try { await lib.putTrack({ ...onlineTrack(h), addedAt: Date.now() }) } finally { setBusy(false) } }
  return (
    <li data-testid="online-song" className={cx('flex items-center gap-1 rounded-xl pr-1.5 transition-colors hover:bg-surface-2/70', now && 'bg-surface-2/70')}>
      <button type="button" onClick={press} aria-label={`${on ? 'Pause' : 'Play'} ${h.title}`} className="group flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1.5 py-2 text-left">
        <span className="relative shrink-0"><Poster id={h.videoId} /><span aria-hidden className={cx('absolute inset-0 grid place-items-center rounded-lg bg-black/45 text-white transition-opacity', now ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100')}>{now === 'loading' ? <Loader size={18} /> : on ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}</span></span>
        <span className="min-w-0 flex-1"><span className={cx('m-row-title line-clamp-2 [overflow-wrap:anywhere] sm:line-clamp-1', now && 'text-accent')}>{h.title}</span><span className="m-meta block truncate">{h.artist}{now === 'loading' ? ' · Loading…' : on ? ' · Playing online' : now === 'paused' ? ' · Paused' : now === 'error' ? ' · Can’t be played here' : ''}</span></span>
      </button>
      <LikeButton track={saved ?? onlineTrack(h)} className="h-10" />
      {saved ? <span role="img" aria-label="In your library" title="In your library" className="grid h-10 w-10 shrink-0 place-items-center text-good"><Check size={18} /></span>
        : <button type="button" disabled={busy} onClick={() => void add()} aria-label={`Add ${h.title} to your library`} title="Add to your library" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-3 hover:text-ink disabled:opacity-50"><Plus size={18} /></button>}
    </li>)
}
/** What the player needs to play a result as it is. The id is the video's own, so adding it later is the same song. */
const onlineTrack = (h: SongHit): Track => ({ id: `yt-${h.videoId}`, kind: 'youtube', title: h.title.slice(0, 160), artist: h.artist?.slice(0, 120) || undefined, url: `https://www.youtube.com/watch?v=${h.videoId}`, ytVideoId: h.videoId, addedAt: 0, favourite: false, playCount: 0 })

function FilmTop({ film, busy, onOpen }: { film: Film; busy: boolean; onOpen: () => void }) {
  return <div className="flex items-center gap-4 rounded-3xl border border-line bg-surface-1 p-4"><FilmCover film={film} small className="h-24 w-24" /><div className="min-w-0 flex-1"><p className="m-label">{['Movie', film.year].filter(Boolean).join(' · ')}</p><h3 className="m-h2 truncate">{film.title}</h3>{film.description && <p className="m-meta truncate">{film.description}</p>}<div className="mt-2"><Button size="sm" variant="primary" disabled={busy} onClick={onOpen} icon={busy ? <Loader size={14} /> : <Disc3 size={14} />}>{busy ? 'Opening…' : 'Open songs'}</Button></div></div></div>
}

function TopCard({ top, onArtist, onOpenPlaylist, playHit, playTracks }: { top: TopResult; onArtist: (p: Person) => void; onOpenPlaylist: (id: string) => void; playHit: (h: SongHit) => void; playTracks: (t: Track[], shuffle?: boolean) => void }) {
  const shell = 'flex items-center gap-4 rounded-3xl border border-line bg-surface-1 p-4'
  if (top.type === 'artist') { const a = top.artist; return <div className={shell}><Avatar name={a.name} className="h-20 w-20 text-2xl" /><div className="min-w-0 flex-1"><p className="m-label">{roleText(a)}</p><h3 className="m-h2 truncate">{a.name}</h3><p className="m-meta mb-2">{countText(a)}</p><div className="flex flex-wrap gap-2"><Button size="sm" variant="primary" onClick={() => onArtist(a)} icon={<Mic2 size={14} />}>Open profile</Button>{a.songs.length > 0 && <Button size="sm" onClick={() => playTracks(a.songs)} icon={<Play size={14} fill="currentColor" />}>Play</Button>}</div></div></div> }
  if (top.type === 'song') { const s = top.song; return <div className={shell}>{s.track ? <Artwork track={s.track} className="h-20 w-20" rounded="rounded-2xl" /> : <span className="grid h-20 w-20 place-items-center rounded-2xl bg-surface-2"><ListMusic /></span>}<div className="min-w-0 flex-1"><p className="m-label">Song</p><h3 className="m-h2 truncate">{s.title}</h3><p className="m-meta mb-2 truncate">{[s.artist, s.album].filter(Boolean).join(' · ')}</p><div className="flex items-center gap-1"><Button size="sm" variant="primary" onClick={() => playHit(s)} icon={<Play size={14} fill="currentColor" />}>Play</Button>{s.track && <LikeButton track={s.track} />}</div></div></div> }
  if (top.type === 'album') { const a = top.album; return <div className={shell}><Artwork track={a.tracks[0]} className="h-20 w-20" rounded="rounded-2xl" /><div className="min-w-0 flex-1"><p className="m-label">Album</p><h3 className="m-h2 truncate">{a.name}</h3><p className="m-meta mb-2">{a.tracks.length} songs</p><Button size="sm" variant="primary" onClick={() => playTracks(a.tracks)} icon={<Play size={14} fill="currentColor" />}>Play</Button></div></div> }
  const p = top.playlist
  return <div className={shell}><span className="grid h-20 w-20 shrink-0 place-items-center rounded-2xl bg-surface-2 text-accent"><Disc3 /></span><div className="min-w-0 flex-1"><p className="m-label">{top.type === 'soundtrack' ? 'Movie soundtrack' : 'Playlist'}</p><h3 className="m-h2 truncate">{p.name}</h3><div className="mt-2"><Button size="sm" variant="primary" onClick={() => onOpenPlaylist(p.id)}>Open {top.type === 'soundtrack' ? 'soundtrack' : 'playlist'}</Button></div></div></div>
}

/** A well-known composer or singer without a collection yet: makes one from what is saved and, with Web Fetch on, what is found online. */
function MakeCollection({ person, onOpen }: { person: Person; onOpen: (id: string) => void }) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const artist = findArtist(person.name)
  if (!artist || person.lists.some((p) => (p.kind === 'composer' || p.kind === 'singer') && findArtist(p.entity ?? '')?.name === artist.name)) return null
  const make = async () => {
    setBusy(true); setMsg('')
    let id: string | undefined, wrong = ''
    try { const r = await artistPlaylist(artist.name, artist.role); id = r.playlist?.id; if (!id) wrong = r.reason ?? `No songs could be confirmed for ${artist.name}.` } catch (e) { wrong = e instanceof Error ? e.message : 'The search failed.' }
    if (!live.current) return
    setBusy(false); setMsg(wrong); if (id) onOpen(id)
  }
  return <div className="mb-5"><Button disabled={busy} onClick={() => void make()} icon={busy ? <Loader size={15} /> : <ListMusic size={15} />}>{busy ? 'Finding songs…' : 'Make a collection'}</Button>{msg && <p role="alert" className="m-meta mt-2">{msg}</p>}</div>
}

function ArtistProfile({ person, tracks, playlists, onBack, playTracks, onOpenPlaylist, renderTracks, playHit }: { person: Person; tracks: Track[]; playlists: Playlist[]; onBack: () => void; playTracks: (t: Track[], s?: boolean) => void; onOpenPlaylist: (id: string) => void; renderTracks: (t: Track[]) => ReactNode; playHit: (h: SongHit) => void }) {
  void tracks; void playlists; void playHit
  const sung = person.songs
  return (
    <div>
      <button onClick={onBack} className="m-meta mb-3 inline-flex items-center gap-1 text-muted hover:text-ink"><ChevronLeft size={16} />Back to results</button>
      <div className="mb-5 flex items-center gap-4"><Avatar name={person.name} className="h-24 w-24 text-3xl" />
        <div className="min-w-0"><p className="m-label">{roleText(person)}</p><h2 className="m-page-title truncate">{person.name}</h2><p className="m-meta">{countText(person)}</p></div></div>
      {sung.length > 0 && <div className="mb-5 flex gap-2"><Button variant="primary" onClick={() => playTracks(sung)} icon={<Play size={15} fill="currentColor" />}>Play</Button><Button onClick={() => playTracks(sung, true)} icon={<Shuffle size={15} />}>Shuffle</Button></div>}
      <MakeCollection person={person} onOpen={onOpenPlaylist} />
      {sung.length > 0 ? <Group title={`Songs (${sung.length})`}>{renderTracks(sung)}</Group> : <p className="m-meta mb-5">You have no songs by {person.name} saved yet.</p>}
      {person.albums.length > 0 && <Group title="Albums & films in your library"><ul className="flex flex-wrap gap-2">{person.albums.map((a) => <li key={a} className="rounded-full bg-surface-2 px-3.5 py-1.5 text-[14px]">{a}</li>)}</ul></Group>}
      {person.lists.length > 0 && <Group title="Collections"><ul className="space-y-1">{person.lists.map((p) => <li key={p.id}><button onClick={() => onOpenPlaylist(p.id)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-surface-2/70"><Disc3 size={18} className="text-accent" /><span className="m-row-title truncate">{p.name}</span></button></li>)}</ul></Group>}
      {person.related.length > 0 && <Group title="Credited alongside"><p className="m-meta">{person.related.join(' · ')}</p><p className="m-meta mt-1">From the credits on songs you have saved.</p></Group>}
    </div>
  )
}
