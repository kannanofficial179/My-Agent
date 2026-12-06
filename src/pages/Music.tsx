import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Heart, HardDrive, ListMusic, ListPlus, MoreHorizontal, Pencil, Play, Plus, Search, Shuffle, Trash2, Upload, Link2, Music2, WifiOff, X, ChevronLeft, ListEnd, ListStart } from 'lucide-react'
import type { Playlist, Track } from '@/db/types'
import { Badge, Button, Empty, Modal, Segmented, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import * as lib from '@/music/library'
import { usePlayer } from '@/music/player'
import { parseYouTubeUrl } from '@/music/youtube'
import { Artwork, TrackMeta, fmt, useLibrary, useOnline } from '@/music/ui/parts'
import { useEffect } from 'react'

type Tab = 'library' | 'playlists' | 'search' | 'favourites'

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="mb-7"><div className="mb-2 flex items-center justify-between"><h2 className="text-[17px] font-semibold tracking-tight">{title}</h2>{action}</div>{children}</section>
}

function TrackRow({ t, list, index, onMenu, extra }: { t: Track; list: Track[]; index: number; onMenu: (t: Track) => void; extra?: ReactNode }) {
  const cur = usePlayer((s) => s.queue[s.index]); const status = usePlayer((s) => s.status); const online = useOnline()
  const isCur = cur?.id === t.id; const unavailable = t.kind === 'youtube' && !online
  const play = () => void usePlayer.getState().playTracks(list, index)
  const fav = async () => { const n = await lib.toggleFavourite(t.id); if (n) usePlayer.getState().patchTrack(n) }
  return (
    <li className={cx('group flex items-center gap-1 rounded-2xl px-1.5 py-1.5 transition-colors hover:bg-surface-2/70', isCur && 'bg-accent/10')} data-testid="track-row">
      <button onClick={play} aria-label={`Play ${t.title}`} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <Artwork track={t} className="h-12 w-12" rounded="rounded-xl" playing={isCur && status === 'playing'} />
        <TrackMeta t={t} sub={`${[t.artist, t.kind === 'youtube' ? 'YouTube' : 'On this device'].filter(Boolean).join(' · ')}${t.durationMs ? ` · ${fmt(t.durationMs)}` : ''}`} />
      </button>
      {unavailable && <span title="YouTube tracks need internet" className="text-muted"><WifiOff size={14} aria-label="Needs internet" /></span>}
      {extra}
      <button onClick={() => void fav()} aria-label={t.favourite ? `Remove ${t.title} from favourites` : `Add ${t.title} to favourites`} aria-pressed={t.favourite} className={cx('rounded-full p-2 transition', t.favourite ? 'text-[#c4808f]' : 'text-muted hover:text-ink')}><Heart size={16} fill={t.favourite ? 'currentColor' : 'none'} /></button>
      <button onClick={() => onMenu(t)} aria-label={`More options for ${t.title}`} className="rounded-full p-2 text-muted hover:bg-surface-2 hover:text-ink"><MoreHorizontal size={18} /></button>
    </li>
  )
}

function TrackList({ tracks, onMenu, empty }: { tracks: Track[]; onMenu: (t: Track) => void; empty?: ReactNode }) {
  if (!tracks.length) return <>{empty}</>
  return <ul className="-mx-1.5">{tracks.map((t, i) => <TrackRow key={t.id} t={t} list={tracks} index={i} onMenu={onMenu} />)}</ul>
}

// ------------------------------------------------------------------ modals
function AddYouTube({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [url, setUrl] = useState(''); const [title, setTitle] = useState(''); const [artist, setArtist] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  const parsed = url.trim() ? parseYouTubeUrl(url) : null
  const reset = () => { setUrl(''); setTitle(''); setArtist(''); setErr(''); setBusy(false) }
  const save = async (play: boolean) => {
    setBusy(true); const r = await lib.addYouTubeTrack({ url, title, artist })
    if (!r.ok) { setErr(r.error); setBusy(false); return }
    if (play) void usePlayer.getState().playTracks([r.value])
    onDone(r.duplicate ? `“${r.value.title}” is already in your library.` : `Saved “${r.value.title}”.`); reset(); onClose()
  }
  return (
    <Modal open={open} onClose={() => { reset(); onClose() }} title="Add from YouTube">
      <div className="space-y-3">
        <label className="block text-[13px] font-medium">YouTube link<input value={url} onChange={(e) => { setUrl(e.target.value); setErr('') }} inputMode="url" autoFocus placeholder="https://youtu.be/…  or a playlist link" className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[15px] outline-none focus:border-accent" /></label>
        {parsed && !parsed.ok && <p role="alert" className="text-[13px] text-[#b4506a]">{parsed.error}</p>}
        {parsed?.ok && <p className="text-[13px] text-[#4f8a6a]">✓ {parsed.ref.kind === 'playlist' ? 'YouTube playlist' : 'YouTube video'} detected{parsed.ref.listId && parsed.ref.kind === 'video' ? ' (with playlist)' : ''}.</p>}
        <label className="block text-[13px] font-medium">Title <span className="font-normal text-muted">(your own name for it)</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[15px] outline-none focus:border-accent" /></label>
        <label className="block text-[13px] font-medium">Artist <span className="font-normal text-muted">(optional)</span><input value={artist} onChange={(e) => setArtist(e.target.value)} maxLength={120} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[15px] outline-none focus:border-accent" /></label>
        {err && <p role="alert" className="text-[13px] text-[#b4506a]">{err}</p>}
        <p className="text-[12px] leading-relaxed text-muted">Playback uses YouTube’s official embedded player and needs internet. Nothing is downloaded, and videos whose owners disable embedding can’t be played here.</p>
        <div className="flex justify-end gap-2"><Button onClick={() => void save(false)} disabled={!parsed?.ok || busy}>Save</Button><Button variant="primary" onClick={() => void save(true)} disabled={!parsed?.ok || busy}>Save &amp; play</Button></div>
      </div>
    </Modal>
  )
}

function NameModal({ open, title, initial, onClose, onSave, label = 'Name' }: { open: boolean; title: string; initial: string; onClose: () => void; onSave: (v: string) => void; label?: string }) {
  const [v, setV] = useState(initial); useEffect(() => { if (open) setV(initial) }, [open, initial])
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onSave(v.trim()); onClose() } }} className="space-y-3">
        <label className="block text-[13px] font-medium">{label}<input value={v} onChange={(e) => setV(e.target.value)} autoFocus maxLength={160} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[15px] outline-none focus:border-accent" /></label>
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={!v.trim()}>Save</Button></div>
      </form>
    </Modal>
  )
}

function PlaylistPicker({ track, playlists, onClose, onDone }: { track: Track | null; playlists: Playlist[]; onClose: () => void; onDone: (m: string) => void }) {
  const [name, setName] = useState('')
  if (!track) return null
  const add = async (p: Playlist) => { await lib.addToPlaylist(p.id, [track.id]); onDone(`Added to “${p.name}”.`); onClose() }
  const create = async () => { const r = await lib.createPlaylist(name, [track.id]); if (r.ok) { if (r.duplicate) await lib.addToPlaylist(r.value.id, [track.id]); onDone(`Added to “${r.value.name}”.`); setName(''); onClose() } }
  return (
    <Modal open onClose={onClose} title="Add to playlist">
      <ul className="mb-3 max-h-64 space-y-1 overflow-auto">{playlists.map((p) => <li key={p.id}><button onClick={() => void add(p)} className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left hover:bg-surface-2"><span className="truncate font-medium">{p.name}</span><span className="text-xs text-muted">{p.trackIds.length}{p.trackIds.includes(track.id) ? ' · added' : ''}</span></button></li>)}{!playlists.length && <li className="px-3 py-2 text-sm text-muted">No playlists yet — create one below.</li>}</ul>
      <form onSubmit={(e) => { e.preventDefault(); void create() }} className="flex gap-2"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="New playlist name" aria-label="New playlist name" className="min-w-0 flex-1 rounded-xl border border-line bg-bg px-3 py-2.5 text-[15px] outline-none focus:border-accent" /><Button variant="primary" type="submit" disabled={!name.trim()} icon={<Plus size={15} />}>Create</Button></form>
    </Modal>
  )
}

function TrackSheet({ t, onClose, onPlaylist, onRename, onToast, inPlaylist }: { t: Track | null; onClose: () => void; onPlaylist: (t: Track) => void; onRename: (t: Track) => void; onToast: (m: string) => void; inPlaylist?: { id: string; name: string } }) {
  const [confirm, setConfirm] = useState(false); useEffect(() => setConfirm(false), [t?.id])
  if (!t) return null
  const p = usePlayer.getState()
  const item = (icon: ReactNode, label: string, fn: () => void, danger = false) => <li key={label}><button onClick={fn} className={cx('flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] hover:bg-surface-2', danger && 'text-[#b4506a]')}>{icon}{label}</button></li>
  return (
    <Modal open onClose={onClose} title={t.title.length > 34 ? `${t.title.slice(0, 33)}…` : t.title}>
      <ul>
        {item(<ListStart size={18} />, 'Play next', () => { p.enqueue(t, true); if (!p.queue.length) void p.playTracks([t]); onToast('Will play next.'); onClose() })}
        {item(<ListEnd size={18} />, 'Add to queue', () => { p.enqueue(t); if (!p.queue.length) void p.playTracks([t]); onToast('Added to the queue.'); onClose() })}
        {item(<ListPlus size={18} />, 'Add to playlist…', () => { onPlaylist(t); onClose() })}
        {inPlaylist && item(<X size={18} />, `Remove from “${inPlaylist.name}”`, async () => { await lib.removeFromPlaylist(inPlaylist.id, t.id); onToast('Removed from the playlist.'); onClose() })}
        {item(<Pencil size={18} />, 'Rename', () => { onRename(t); onClose() })}
        {t.kind === 'youtube' && t.url && <li><a href={t.url} target="_blank" rel="noopener noreferrer" className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-[15px] hover:bg-surface-2"><Link2 size={18} />Open on YouTube</a></li>}
        {!confirm ? item(<Trash2 size={18} />, 'Delete from library', () => setConfirm(true), true) : <li className="mt-1 rounded-2xl bg-[#c4808f]/10 p-3 text-sm"><p className="mb-2">Delete “{t.title}”{t.kind === 'local' ? ' and its audio file from this device' : ''}? This can’t be undone.</p><div className="flex justify-end gap-2"><Button onClick={() => setConfirm(false)}>Keep</Button><Button variant="danger" onClick={async () => { if (usePlayer.getState().current()?.id === t.id) usePlayer.getState().stop(); await lib.deleteTrack(t.id); onToast('Deleted.'); onClose() }}>Delete</Button></div></li>}
      </ul>
    </Modal>
  )
}

// ------------------------------------------------------------------ playlists
function Mosaic({ tracks }: { tracks: Track[] }) {
  const four = tracks.slice(0, 4)
  if (!four.length) return <Artwork track={{ title: 'Playlist', kind: 'local' }} className="aspect-square w-full" rounded="rounded-2xl" />
  if (four.length < 4) return <Artwork track={four[0]} className="aspect-square w-full" rounded="rounded-2xl" />
  return <div className="grid aspect-square w-full grid-cols-2 gap-0.5 overflow-hidden rounded-2xl">{four.map((t) => <Artwork key={t.id} track={t} className="h-full w-full" rounded="rounded-none" />)}</div>
}

function PlaylistCard({ p, tracks, onOpen }: { p: Playlist; tracks: Track[]; onOpen: () => void }) {
  const byId = new Map(tracks.map((t) => [t.id, t])); const list = p.trackIds.map((i) => byId.get(i)).filter(Boolean) as Track[]
  return (
    <button onClick={onOpen} className="card group block w-full p-3 text-left transition hover:-translate-y-0.5" data-testid="playlist-card">
      <div className="relative"><Mosaic tracks={list} />{p.favourite && <Heart size={14} className="absolute right-2 top-2 fill-current text-[#c4808f] drop-shadow" />}</div>
      <div className="mt-2.5 truncate text-[15px] font-semibold">{p.name}</div><div className="text-[12px] text-muted">{list.length} track{list.length === 1 ? '' : 's'}</div>
    </button>
  )
}

function PlaylistDetail({ p, tracks, onBack, onMenu, toast }: { p: Playlist; tracks: Track[]; onBack: () => void; onMenu: (t: Track, pl: Playlist) => void; toast: (m: string) => void }) {
  const byId = new Map(tracks.map((t) => [t.id, t])); const list = p.trackIds.map((i) => byId.get(i)).filter(Boolean) as Track[]
  const [rename, setRename] = useState(false); const [del, setDel] = useState(false)
  const play = (shuffle: boolean) => { if (!list.length) return; void usePlayer.getState().playTracks(list, 0, { shuffle }) }
  return (
    <div>
      <button onClick={onBack} className="mb-3 flex items-center gap-1 text-[14px] text-muted hover:text-ink"><ChevronLeft size={16} />Playlists</button>
      <div className="mb-5 flex items-end gap-4"><div className="w-32 shrink-0 sm:w-40"><Mosaic tracks={list} /></div>
        <div className="min-w-0"><h2 className="truncate text-[26px] font-semibold tracking-tight">{p.name}</h2><p className="text-[13px] text-muted">{list.length} track{list.length === 1 ? '' : 's'}{list.some((t) => t.kind === 'youtube') ? ' · includes YouTube' : ''}</p>
          <div className="mt-3 flex flex-wrap gap-2"><Button variant="primary" onClick={() => play(false)} disabled={!list.length} icon={<Play size={15} fill="currentColor" />}>Play</Button><Button onClick={() => play(true)} disabled={!list.length} icon={<Shuffle size={15} />}>Shuffle</Button>
            <Button aria-label={p.favourite ? 'Unfavourite playlist' : 'Favourite playlist'} aria-pressed={p.favourite} onClick={() => void lib.togglePlaylistFavourite(p.id)} icon={<Heart size={15} fill={p.favourite ? 'currentColor' : 'none'} />}>{p.favourite ? 'Favourited' : 'Favourite'}</Button>
            <Button onClick={() => setRename(true)} icon={<Pencil size={15} />}>Rename</Button><Button variant="danger" onClick={() => setDel(true)} icon={<Trash2 size={15} />}>Delete</Button></div></div></div>
      {del && <div className="mb-4 rounded-2xl bg-[#c4808f]/10 p-3 text-sm"><p className="mb-2">Delete the playlist “{p.name}”? The songs stay in your library.</p><div className="flex justify-end gap-2"><Button onClick={() => setDel(false)}>Keep</Button><Button variant="danger" onClick={async () => { await lib.deletePlaylist(p.id); toast('Playlist deleted.'); onBack() }}>Delete playlist</Button></div></div>}
      {list.length ? <ul className="-mx-1.5">{list.map((t, i) => <TrackRow key={t.id} t={t} list={list} index={i} onMenu={(x) => onMenu(x, p)} extra={<span className="hidden gap-0.5 sm:flex"><button onClick={() => void lib.reorderPlaylist(p.id, i, i - 1)} disabled={i === 0} aria-label={`Move ${t.title} up`} className="rounded-full p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30"><ArrowUp size={14} /></button><button onClick={() => void lib.reorderPlaylist(p.id, i, i + 1)} disabled={i === list.length - 1} aria-label={`Move ${t.title} down`} className="rounded-full p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30"><ArrowDown size={14} /></button></span>} />)}</ul>
        : <Empty icon={<ListMusic />} title="This playlist is empty">Open the “⋯” menu on any song and choose “Add to playlist”.</Empty>}
      {list.length > 0 && <p className="mt-2 text-[12px] text-muted sm:hidden">Tip: open ⋯ on a song to remove it from this playlist.</p>}
      <NameModal open={rename} title="Rename playlist" initial={p.name} onClose={() => setRename(false)} onSave={(v) => void lib.renamePlaylist(p.id, v)} />
    </div>
  )
}

// ------------------------------------------------------------------ storage
function StoragePanel({ tracks }: { tracks: Track[] }) {
  const [est, setEst] = useState<{ usage?: number; quota?: number } | null>(null); const [persisted, setPersisted] = useState<boolean | null>(null)
  useEffect(() => { void lib.storageEstimate().then(setEst); void navigator.storage?.persisted?.().then(setPersisted).catch(() => {}) }, [tracks.length])
  const used = tracks.reduce((a, t) => a + (t.size ?? 0), 0); const mb = (n: number) => `${(n / 1048576).toFixed(n > 1e8 ? 0 : 1)} MB`
  return (
    <section className="card p-4" aria-label="Storage">
      <div className="mb-1 flex items-center gap-2 text-[15px] font-semibold"><HardDrive size={16} />Storage &amp; backup</div>
      <p className="text-[13px] text-muted">{tracks.filter((t) => t.kind === 'local').length} audio files · {mb(used)} on this device{est?.quota ? ` · ${mb(est.quota - (est.usage ?? 0))} free` : ''}.</p>
      <p className="mt-2 text-[12.5px] leading-relaxed text-muted">Your library (tracks, playlists, favourites, history) is included in Settings → Backup. Imported audio files stay on this device and are <b>not</b> inside the JSON backup — after restoring on a new device, re-import those files.</p>
      {persisted === false && <Button className="mt-2" onClick={async () => setPersisted(await lib.requestPersistence())}>Keep my music safe from automatic cleanup</Button>}
      {persisted && <Badge tone="good" className="mt-2">Persistent storage granted</Badge>}
    </section>
  )
}

// ------------------------------------------------------------------ page
export default function Music() {
  const { tracks, playlists, loaded } = useLibrary(); const online = useOnline(); const notify = useApp((s) => s.notify)
  const [tab, setTab] = useState<Tab>('library'); const [query, setQuery] = useState(''); const [filter, setFilter] = useState<lib.TrackFilter>('all')
  const [addYT, setAddYT] = useState(false); const [menu, setMenu] = useState<{ t: Track; pl?: Playlist } | null>(null); const [pick, setPick] = useState<Track | null>(null); const [renameT, setRenameT] = useState<Track | null>(null)
  const [openPl, setOpenPl] = useState<string | null>(null); const [newPl, setNewPl] = useState(false); const [busy, setBusy] = useState(''); const fileRef = useRef<HTMLInputElement>(null)
  const toast = (title: string) => notify({ title, kind: 'success' })
  const hasPlaying = usePlayer((s) => !!s.queue[s.index])
  const recentP = useMemo(() => lib.recentlyPlayed(tracks, 10), [tracks]); const recentA = useMemo(() => lib.recentlyAdded(tracks, 10), [tracks])
  const favs = useMemo(() => tracks.filter((t) => t.favourite), [tracks]); const results = useMemo(() => lib.searchTracks(tracks, query, filter), [tracks, query, filter])
  const openedPl = playlists.find((p) => p.id === openPl) ?? null

  const importFiles = async (files: FileList | null) => {
    if (!files?.length) return
    let added = 0, dup = 0; const errors: string[] = []
    for (let i = 0; i < files.length; i++) { setBusy(`Importing ${i + 1} of ${files.length}…`); const r = await lib.importLocalFile(files[i]); if (!r.ok) errors.push(r.error); else if (r.duplicate) dup++; else added++ }
    setBusy(''); if (fileRef.current) fileRef.current.value = ''
    notify({ title: added ? `Imported ${added} file${added === 1 ? '' : 's'}` : 'Nothing imported', body: [dup ? `${dup} already in your library` : '', ...errors.slice(0, 2)].filter(Boolean).join(' · ') || undefined, kind: added ? 'success' : 'info' })
  }
  const playAll = (shuffle: boolean, list = tracks) => { const p = online ? list : list.filter((t) => t.kind === 'local'); if (p.length) void usePlayer.getState().playTracks(p, 0, { shuffle }) }

  return (
    <div className={cx(hasPlaying && 'pb-24')}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[30px] font-semibold leading-tight tracking-tight sm:text-[36px]">Music</h1><p className="mt-1 text-[14px] text-muted">Your own library — {tracks.length} track{tracks.length === 1 ? '' : 's'}, {playlists.length} playlist{playlists.length === 1 ? '' : 's'}. Stored on this device.</p></div>
        <div className="flex flex-wrap gap-2"><Button onClick={() => setAddYT(true)} icon={<Link2 size={15} />}>Add YouTube link</Button><Button variant="primary" onClick={() => fileRef.current?.click()} icon={<Upload size={15} />}>Import audio</Button>
          <input ref={fileRef} type="file" multiple accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac" className="sr-only" aria-label="Import audio files" onChange={(e) => void importFiles(e.target.files)} /></div>
      </div>
      {busy && <p role="status" className="mb-3 text-[13px] text-muted">{busy}</p>}
      {!online && <div role="status" className="tint t-remind mb-4 flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-[13px]"><WifiOff size={15} />You’re offline — imported audio plays normally; YouTube tracks are paused until you reconnect.</div>}

      <div className="mb-5 overflow-x-auto hide-scrollbar"><Segmented<Tab> label="Music sections" value={tab} onChange={(t) => { setTab(t); setOpenPl(null) }} options={[{ value: 'library', label: 'Library' }, { value: 'playlists', label: 'Playlists' }, { value: 'search', label: 'Search' }, { value: 'favourites', label: `Favourites${favs.length ? ` · ${favs.length}` : ''}` }]} /></div>

      {!loaded ? null : tab === 'library' && (
        tracks.length === 0 ? (
          <div className="space-y-4"><Empty icon={<Music2 size={28} />} title="Your library is empty">Paste a YouTube link or import audio files you own. Everything is saved on this device.</Empty><StoragePanel tracks={tracks} /></div>
        ) : (
          <>
            <div className="mb-6 flex gap-2"><Button variant="primary" onClick={() => playAll(false)} icon={<Play size={15} fill="currentColor" />}>Play all</Button><Button onClick={() => playAll(true)} icon={<Shuffle size={15} />}>Shuffle</Button>{tracks.some((t) => t.kind === 'local') && <Button onClick={() => playAll(true, tracks.filter((t) => t.kind === 'local'))}>Offline only</Button>}</div>
            {recentP.length > 0 && <Section title="Recently played"><TrackList tracks={recentP} onMenu={(t) => setMenu({ t })} /></Section>}
            <Section title="Recently added"><TrackList tracks={recentA} onMenu={(t) => setMenu({ t })} /></Section>
            {tracks.length > recentA.length && <Section title="All music"><TrackList tracks={tracks} onMenu={(t) => setMenu({ t })} /></Section>}
            <StoragePanel tracks={tracks} />
          </>
        )
      )}

      {loaded && tab === 'playlists' && (openedPl ? <PlaylistDetail p={openedPl} tracks={tracks} onBack={() => setOpenPl(null)} onMenu={(t, pl) => setMenu({ t, pl })} toast={toast} /> : (
        <>
          <div className="mb-4"><Button variant="primary" onClick={() => setNewPl(true)} icon={<Plus size={15} />}>New playlist</Button></div>
          {playlists.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{playlists.map((p) => <PlaylistCard key={p.id} p={p} tracks={tracks} onOpen={() => setOpenPl(p.id)} />)}</div> : <Empty icon={<ListMusic size={28} />} title="No playlists yet">Create one for studying, workouts or focus — you can mix YouTube links and your own audio files.</Empty>}
        </>
      ))}

      {loaded && tab === 'search' && (
        <>
          <div className="relative mb-3"><Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input value={query} onChange={(e) => setQuery(e.target.value)} type="search" aria-label="Search music" placeholder="Search title, artist or album" className="w-full rounded-2xl border border-line bg-surface-1 py-3 pl-10 pr-3 text-[15px] outline-none focus:border-accent" /></div>
          <div className="mb-4 overflow-x-auto hide-scrollbar"><Segmented<lib.TrackFilter> label="Filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'favourites', label: 'Favourites' }, { value: 'local', label: 'Offline' }, { value: 'youtube', label: 'YouTube' }]} /></div>
          <TrackList tracks={results} onMenu={(t) => setMenu({ t })} empty={<Empty icon={<Search size={26} />} title={query ? `No results for “${query}”` : 'Nothing here yet'}>{query ? 'Try a different word, or change the filter.' : 'Add music to your library first.'}</Empty>} />
        </>
      )}

      {loaded && tab === 'favourites' && (favs.length ? <><div className="mb-4 flex gap-2"><Button variant="primary" onClick={() => playAll(false, favs)} icon={<Play size={15} fill="currentColor" />}>Play favourites</Button><Button onClick={() => playAll(true, favs)} icon={<Shuffle size={15} />}>Shuffle</Button></div><TrackList tracks={favs} onMenu={(t) => setMenu({ t })} /></> : <Empty icon={<Heart size={26} />} title="No favourites yet">Tap the heart next to any song — or say “add this song to my favourites” to the assistant.</Empty>)}

      <AddYouTube open={addYT} onClose={() => setAddYT(false)} onDone={toast} />
      <NameModal open={newPl} title="New playlist" initial="" onClose={() => setNewPl(false)} onSave={(v) => void lib.createPlaylist(v).then((r) => { if (r.ok) { toast(r.duplicate ? 'That playlist already exists.' : 'Playlist created.'); setOpenPl(r.value.id) } })} />
      <NameModal open={!!renameT} title="Rename track" initial={renameT?.title ?? ''} label="Title" onClose={() => setRenameT(null)} onSave={(v) => { if (renameT) void lib.updateTrack(renameT.id, { title: v }).then((n) => n && usePlayer.getState().patchTrack(n)) }} />
      <TrackSheet t={menu?.t ?? null} onClose={() => setMenu(null)} onPlaylist={setPick} onRename={setRenameT} onToast={toast} inPlaylist={menu?.pl ? { id: menu.pl.id, name: menu.pl.name } : undefined} />
      <PlaylistPicker track={pick} playlists={playlists} onClose={() => setPick(null)} onDone={toast} />
    </div>
  )
}
