import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Heart, ListMusic, ListPlus, Loader2, MoreHorizontal, Pencil, Play, Plus, Search, Shuffle, Trash2, Link2, Music2, WifiOff, X, ChevronLeft, ListEnd, ListStart, Check } from 'lucide-react'
import type { Playlist, Track } from '@/db/types'
import { Button, Empty, Modal, Segmented, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import * as lib from '@/music/library'
import { usePlayer } from '@/music/player'
import { extractLinks, fetchLinkMeta, parseYouTubeUrl, videoRef, type YouTubeRef } from '@/music/youtube'
import { expandPlaylist } from '@/music/backends'
import { Artwork, TrackMeta, fmt, useLibrary, useOnline } from '@/music/ui/parts'
import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { SongDetails } from '@/music/ui/SongDetails'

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
        <TrackMeta t={t} sub={`${[t.artist].filter(Boolean).join(' · ')}${t.durationMs ? ` · ${fmt(t.durationMs)}` : ''}`} />
      </button>
      {unavailable && <span title="Needs internet" className="text-muted"><WifiOff size={14} aria-label="Needs internet" /></span>}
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
interface Draft { key: string; ref: YouTubeRef; title: string; artist: string; state: 'loading' | 'found' | 'missing'; reading?: boolean }

function AddLink({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [text, setText] = useState(''); const [drafts, setDrafts] = useState<Draft[]>([]); const [bad, setBad] = useState<string[]>([]); const [busy, setBusy] = useState(false); const asked = useRef(new Set<string>())
  // Playlist / mix links are opened and each song inside becomes its own entry.
  const [expanded, setExpanded] = useState<Record<string, YouTubeRef[] | 'failed'>>({}); const expanding = useRef(new Set<string>()); const [capped, setCapped] = useState(false)
  const reset = () => { setText(''); setDrafts([]); setBad([]); setBusy(false); asked.current.clear(); setExpanded({}); expanding.current.clear(); setCapped(false) }
  // Every pasted link is detected on its own; each one's song name is fetched automatically.
  useEffect(() => {
    const links = extractLinks(text); const seen = new Set<string>(); const good: YouTubeRef[] = []; const rejected: string[] = []
    const reading: YouTubeRef[] = []
    const add = (ref: YouTubeRef) => { const k = ref.videoId ?? ref.url; if (!seen.has(k)) { seen.add(k); good.push(ref) } }
    for (const l of links) {
      const p = parseYouTubeUrl(l); if (!p.ok) { rejected.push(l); continue }
      const ref = p.ref
      if (ref.kind !== 'playlist') { add(ref); continue }
      const ex = expanded[ref.listId!]
      if (ex === 'failed') { rejected.push(l); continue }
      if (ex) { ex.forEach(add); continue }
      reading.push(ref)
      if (!expanding.current.has(ref.listId!)) {
        expanding.current.add(ref.listId!)
        void expandPlaylist(ref.listId!, { limit: 100 }).then((ids) => {
          if (ids.length >= 100) setCapped(true)
          setExpanded((e) => ({ ...e, [ref.listId!]: ids.length ? ids.map(videoRef) : 'failed' }))
        })
      }
    }
    setBad(rejected)
    setDrafts((prev) => [
      ...reading.map((ref) => ({ key: ref.url, ref, title: 'Reading the playlist…', artist: '', state: 'loading' as const, reading: true })),
      ...good.map((ref) => prev.find((d) => d.key === ref.url) ?? { key: ref.url, ref, title: '', artist: '', state: 'loading' as const }),
    ])
    let alive = true
    for (const ref of good) {
      void (async () => {
        await new Promise((r) => setTimeout(r, 350))                      // let typing / pasting settle
        if (!alive) return
        if (asked.current.has(ref.url)) return
        asked.current.add(ref.url)
        const m = await fetchLinkMeta(ref)
        setDrafts((prev) => prev.map((d) => (d.key === ref.url && d.state === 'loading' ? { ...d, title: m?.title ?? '', artist: m?.artist ?? '', state: m ? 'found' : 'missing' } : d)))
      })()
    }
    return () => { alive = false }
  }, [text, expanded])
  const loading = drafts.some((d) => d.state === 'loading')
  const edit = (key: string, patch: Partial<Draft>) => setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)))
  const save = async (play: boolean) => {
    setBusy(true); let added = 0, dup = 0; const saved: Track[] = []; const errors: string[] = []
    for (const d of drafts) {
      const r = await lib.addYouTubeTrack({ url: d.ref.url, title: d.title, artist: d.artist })
      if (!r.ok) { errors.push(r.error); continue }
      if (r.duplicate) dup++; else added++
      saved.push(r.value)
    }
    if (!saved.length) { setBusy(false); onDone(errors[0] ?? 'Nothing was added.'); return }
    if (play) void usePlayer.getState().playTracks(saved)
    onDone(saved.length === 1 && !dup ? `Saved “${saved[0].title}”.` : `Saved ${added} song${added === 1 ? '' : 's'}${dup ? ` · ${dup} already in your library` : ''}${errors.length ? ` · ${errors.length} failed` : ''}.`)
    reset(); onClose()
  }
  const input = 'w-full rounded-xl border border-line bg-bg px-3 py-2 text-[14px] outline-none focus:border-accent'
  const n = drafts.length
  return (
    <Modal open={open} onClose={() => { reset(); onClose() }} title="Add songs">
      <div className="space-y-3">
        <label className="block text-[13px] font-medium">Paste one link or many — one per line is easiest
          <textarea value={text} onChange={(e) => setText(e.target.value)} autoFocus rows={4} placeholder="https://…" className={`${input} mt-1 resize-y text-[13px]`} /></label>
        {bad.length > 0 && <p role="alert" className="text-[13px] text-[#b4506a]">{bad.length} link{bad.length === 1 ? ' isn’t' : 's aren’t'} supported (or couldn’t be read) and will be skipped.</p>}
        {capped && <p className="text-[12.5px] text-muted">This list is very long — I took the first 100 songs. Remove any you don’t want below.</p>}
        {n > 0 && (
          <div>
            <p className="mb-1.5 flex items-center gap-2 text-[13px] text-muted">{loading ? <><Loader2 size={14} className="animate-spin" />Getting song names…</> : <span className="text-[#4f8a6a]">✓ {n} song{n === 1 ? '' : 's'} detected</span>}</p>
            <ul className="max-h-64 space-y-2 overflow-auto">
              {drafts.map((d) => (
                <li key={d.key} className="rounded-2xl bg-surface-2/60 p-2.5">
                  <div className="flex items-center gap-2">
                    <input value={d.title} onChange={(e) => edit(d.key, { title: e.target.value })} maxLength={160} aria-label="Song name" disabled={d.state === 'loading' || d.reading} placeholder={d.state === 'loading' ? 'Getting name…' : 'Untitled song'} className={input} />
                    <button onClick={() => setDrafts((p) => p.filter((x) => x.key !== d.key))} aria-label="Remove from list" className="rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-ink"><X size={15} /></button>
                  </div>
                  {d.artist && <p className="mt-1 truncate px-1 text-[12px] text-muted">{d.artist}</p>}
                  {d.state === 'missing' && <p className="mt-1 px-1 text-[12px] text-muted">Couldn’t fetch the name — type one or keep “Untitled song”.</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-[12px] leading-relaxed text-muted">Songs stream over the internet and play as audio only — nothing is downloaded. Tap the video button in the player any time to watch.</p>
        <div className="flex justify-end gap-2"><Button type="button" onClick={() => void save(false)} disabled={!n || loading || busy}>{n > 1 ? `Save ${n} songs` : 'Save'}</Button><Button variant="primary" onClick={() => void save(true)} disabled={!n || loading || busy}>Save &amp; play</Button></div>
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

/** Tick any number of songs from the library and add them to a playlist in one go. */
function SongPicker({ pl, tracks, onClose, onDone }: { pl: Playlist | null; tracks: Track[]; onClose: () => void; onDone: (m: string) => void }) {
  const [q, setQ] = useState(''); const [sel, setSel] = useState<Set<string>>(new Set())
  useEffect(() => { setQ(''); setSel(new Set()) }, [pl?.id])
  const have = new Set(pl?.trackIds ?? []); const shown = lib.searchTracks(tracks, q).filter((t) => !have.has(t.id))
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const add = async () => { if (!pl || !sel.size) return; await lib.addToPlaylist(pl.id, [...sel]); onDone(`Added ${sel.size} song${sel.size === 1 ? '' : 's'} to “${pl.name}”.`); onClose() }
  return (
    <Modal open={!!pl} onClose={onClose} title={pl ? `Add songs to “${pl.name}”` : 'Add songs'}>
      <div className="space-y-3">
        <div className="relative"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your songs" aria-label="Search songs to add" className="w-full rounded-xl border border-line bg-bg py-2.5 pl-9 pr-3 text-[14px] outline-none focus:border-accent" /></div>
        {shown.length ? (
          <ul className="max-h-[50vh] space-y-1 overflow-y-auto">{shown.map((t) => (
            <li key={t.id}><button onClick={() => toggle(t.id)} aria-pressed={sel.has(t.id)} className={cx('flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition', sel.has(t.id) ? 'bg-accent/10' : 'hover:bg-surface-2')}>
              <span className={cx('grid h-5 w-5 shrink-0 place-items-center rounded-full border', sel.has(t.id) ? 'border-accent bg-accent text-white' : 'border-line')}>{sel.has(t.id) && <Check size={12} />}</span>
              <Artwork track={t} className="h-10 w-10" rounded="rounded-lg" /><TrackMeta t={t} /></button></li>))}</ul>
        ) : <p className="py-6 text-center text-[13px] text-muted">{tracks.length ? (q ? 'No songs match.' : 'Every song is already in this playlist.') : 'Your library is empty — add song links first.'}</p>}
        <div className="flex items-center justify-between gap-2"><span className="text-[12.5px] text-muted">{sel.size} selected</span>
          <div className="flex gap-2"><Button onClick={onClose}>{sel.size ? 'Cancel' : 'Skip'}</Button><Button variant="primary" onClick={() => void add()} disabled={!sel.size}>Add {sel.size || ''}</Button></div></div>
      </div>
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
        {item(<Pencil size={18} />, 'Edit details & moods', () => { onRename(t); onClose() })}
        {t.kind === 'youtube' && t.url && <li><a href={t.url} target="_blank" rel="noopener noreferrer" className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-[15px] hover:bg-surface-2"><Link2 size={18} />Open original link</a></li>}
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
  const [rename, setRename] = useState(false); const [del, setDel] = useState(false); const [adding, setAdding] = useState(false)
  const play = (shuffle: boolean) => { if (!list.length) return; void usePlayer.getState().playTracks(list, 0, { shuffle }) }
  return (
    <div>
      <button onClick={onBack} className="mb-3 flex items-center gap-1 text-[14px] text-muted hover:text-ink"><ChevronLeft size={16} />Playlists</button>
      <div className="mb-5 flex items-end gap-4"><div className="w-32 shrink-0 sm:w-40"><Mosaic tracks={list} /></div>
        <div className="min-w-0"><h2 className="truncate text-[26px] font-semibold tracking-tight">{p.name}</h2><p className="text-[13px] text-muted">{list.length} track{list.length === 1 ? '' : 's'}</p>
          <div className="mt-3 flex flex-wrap gap-2"><Button variant="primary" onClick={() => play(false)} disabled={!list.length} icon={<Play size={15} fill="currentColor" />}>Play</Button><Button onClick={() => play(true)} disabled={!list.length} icon={<Shuffle size={15} />}>Shuffle</Button>
            <Button aria-label={p.favourite ? 'Unfavourite playlist' : 'Favourite playlist'} aria-pressed={p.favourite} onClick={() => void lib.togglePlaylistFavourite(p.id)} icon={<Heart size={15} fill={p.favourite ? 'currentColor' : 'none'} />}>{p.favourite ? 'Favourited' : 'Favourite'}</Button>
            <Button onClick={() => setAdding(true)} icon={<Plus size={15} />}>Add songs</Button><Button onClick={() => setRename(true)} icon={<Pencil size={15} />}>Rename</Button><Button variant="danger" onClick={() => setDel(true)} icon={<Trash2 size={15} />}>Delete</Button></div></div></div>
      {del && <div className="mb-4 rounded-2xl bg-[#c4808f]/10 p-3 text-sm"><p className="mb-2">Delete the playlist “{p.name}”? The songs stay in your library.</p><div className="flex justify-end gap-2"><Button onClick={() => setDel(false)}>Keep</Button><Button variant="danger" onClick={async () => { await lib.deletePlaylist(p.id); toast('Playlist deleted.'); onBack() }}>Delete playlist</Button></div></div>}
      {list.length ? <ul className="-mx-1.5">{list.map((t, i) => <TrackRow key={t.id} t={t} list={list} index={i} onMenu={(x) => onMenu(x, p)} extra={<span className="hidden gap-0.5 sm:flex"><button onClick={() => void lib.reorderPlaylist(p.id, i, i - 1)} disabled={i === 0} aria-label={`Move ${t.title} up`} className="rounded-full p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30"><ArrowUp size={14} /></button><button onClick={() => void lib.reorderPlaylist(p.id, i, i + 1)} disabled={i === list.length - 1} aria-label={`Move ${t.title} down`} className="rounded-full p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30"><ArrowDown size={14} /></button></span>} />)}</ul>
        : <Empty icon={<ListMusic />} title="This playlist is empty">Tap “Add songs” to pick songs from your library.</Empty>}
      {list.length > 0 && <p className="mt-2 text-[12px] text-muted sm:hidden">Tip: open ⋯ on a song to remove it from this playlist.</p>}
      <SongPicker pl={adding ? p : null} tracks={tracks} onClose={() => setAdding(false)} onDone={toast} />
      <NameModal open={rename} title="Rename playlist" initial={p.name} onClose={() => setRename(false)} onSave={(v) => void lib.renamePlaylist(p.id, v)} />
    </div>
  )
}

// ------------------------------------------------------------------ page
export default function Music() {
  const { tracks, playlists, loaded } = useLibrary(); const online = useOnline(); const notify = useApp((s) => s.notify)
  const [params, setParams] = useSearchParams(); const wanted = params.get('tab')
  const [tab, setTab] = useState<Tab>('library'); const [query, setQuery] = useState(''); const [filter, setFilter] = useState<lib.TrackFilter>('all')
  const [addYT, setAddYT] = useState(false); const [menu, setMenu] = useState<{ t: Track; pl?: Playlist } | null>(null); const [pick, setPick] = useState<Track | null>(null); const [renameT, setRenameT] = useState<Track | null>(null)
  const [openPl, setOpenPl] = useState<string | null>(null); const [newPl, setNewPl] = useState(false); const [pickPl, setPickPl] = useState<Playlist | null>(null)
  useEffect(() => { setTab(wanted === 'playlists' || wanted === 'favourites' || wanted === 'search' ? wanted : 'library'); setOpenPl(null) }, [wanted])
  const todo = params.get('do')
  // "Create & add" sends you back here with the matching box already open.
  useEffect(() => {
    if (todo !== 'link' && todo !== 'playlist') return
    if (todo === 'link') setAddYT(true); else setNewPl(true)
    setParams({}, { replace: true })
  }, [todo])   // eslint-disable-line react-hooks/exhaustive-deps
  const toast = (title: string) => notify({ title, kind: 'success' })
  const hasPlaying = usePlayer((s) => !!s.queue[s.index])
  const recentP = useMemo(() => lib.recentlyPlayed(tracks, 10), [tracks]); const recentA = useMemo(() => lib.recentlyAdded(tracks, 10), [tracks])
  const favs = useMemo(() => tracks.filter((t) => t.favourite), [tracks]); const results = useMemo(() => lib.searchTracks(tracks, query, filter), [tracks, query, filter])
  const openedPl = playlists.find((p) => p.id === openPl) ?? null

  const playAll = (shuffle: boolean, list = tracks) => { const p = online ? list : list.filter((t) => t.kind === 'local'); if (p.length) void usePlayer.getState().playTracks(p, 0, { shuffle }) }

  return (
    <div className={cx(hasPlaying && 'pb-24')}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[30px] font-semibold leading-tight tracking-tight sm:text-[36px]">Music</h1><p className="mt-1 text-[14px] text-muted">{tracks.length} song{tracks.length === 1 ? '' : 's'} · {playlists.length} playlist{playlists.length === 1 ? '' : 's'}</p></div>
        <Link to="/music/add"><Button variant="primary" icon={<Plus size={15} />}>Create &amp; add</Button></Link>
      </div>
            {!online && <div role="status" className="tint t-remind mb-4 flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-[13px]"><WifiOff size={15} />You’re offline — songs stream over the internet, so playback resumes when you reconnect.</div>}

      <div className="mb-5 overflow-x-auto hide-scrollbar"><Segmented<Tab> label="Music sections" value={tab} onChange={(t) => { setTab(t); setOpenPl(null) }} options={[{ value: 'library', label: 'Library' }, { value: 'playlists', label: 'Playlists' }, { value: 'search', label: 'Search' }, { value: 'favourites', label: `Favourites${favs.length ? ` · ${favs.length}` : ''}` }]} /></div>

      {!loaded ? null : tab === 'library' && (
        tracks.length === 0 ? (
          <div className="space-y-4"><Empty icon={<Music2 size={28} />} title="Your library is empty">Tap “Create & add”, then “Add song link”, paste a link, and the song name is filled in for you.</Empty></div>
        ) : (
          <>
            <div className="mb-6 flex gap-2"><Button variant="primary" onClick={() => playAll(false)} icon={<Play size={15} fill="currentColor" />}>Play all</Button><Button onClick={() => playAll(true)} icon={<Shuffle size={15} />}>Shuffle</Button></div>
            {recentP.length > 0 && <Section title="Recently played"><TrackList tracks={recentP} onMenu={(t) => setMenu({ t })} /></Section>}
            <Section title="Recently added"><TrackList tracks={recentA} onMenu={(t) => setMenu({ t })} /></Section>
            {tracks.length > recentA.length && <Section title="All music"><TrackList tracks={tracks} onMenu={(t) => setMenu({ t })} /></Section>}
          </>
        )
      )}

      {loaded && tab === 'playlists' && (openedPl ? <PlaylistDetail p={openedPl} tracks={tracks} onBack={() => setOpenPl(null)} onMenu={(t, pl) => setMenu({ t, pl })} toast={toast} /> : (
        <>
          <div className="mb-4"><Button variant="primary" onClick={() => setNewPl(true)} icon={<Plus size={15} />}>New playlist</Button></div>
          {playlists.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{playlists.map((p) => <PlaylistCard key={p.id} p={p} tracks={tracks} onOpen={() => setOpenPl(p.id)} />)}</div> : <Empty icon={<ListMusic size={28} />} title="No playlists yet">Create one for studying, workouts or focus — add any songs from your library.</Empty>}
        </>
      ))}

      {loaded && tab === 'search' && (
        <>
          <div className="relative mb-3"><Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input value={query} onChange={(e) => setQuery(e.target.value)} type="search" aria-label="Search music" placeholder="Search title, artist or album" className="w-full rounded-2xl border border-line bg-surface-1 py-3 pl-10 pr-3 text-[15px] outline-none focus:border-accent" /></div>
          <div className="mb-4 overflow-x-auto hide-scrollbar"><Segmented<lib.TrackFilter> label="Filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'favourites', label: 'Favourites' }, ]} /></div>
          <TrackList tracks={results} onMenu={(t) => setMenu({ t })} empty={<Empty icon={<Search size={26} />} title={query ? `No results for “${query}”` : 'Nothing here yet'}>{query ? 'Try a different word, or change the filter.' : 'Add music to your library first.'}</Empty>} />
        </>
      )}

      {loaded && tab === 'favourites' && (favs.length ? <><div className="mb-4 flex gap-2"><Button variant="primary" onClick={() => playAll(false, favs)} icon={<Play size={15} fill="currentColor" />}>Play favourites</Button><Button onClick={() => playAll(true, favs)} icon={<Shuffle size={15} />}>Shuffle</Button></div><TrackList tracks={favs} onMenu={(t) => setMenu({ t })} /></> : <Empty icon={<Heart size={26} />} title="No favourites yet">Tap the heart next to any song — or say “add this song to my favourites” to the assistant.</Empty>)}

      <AddLink open={addYT} onClose={() => setAddYT(false)} onDone={toast} />
      <SongPicker pl={pickPl} tracks={tracks} onClose={() => setPickPl(null)} onDone={toast} />
      <NameModal open={newPl} title="New playlist" initial="" onClose={() => setNewPl(false)} onSave={(v) => void lib.createPlaylist(v).then((r) => { if (r.ok) { toast(r.duplicate ? 'That playlist already exists.' : 'Playlist created.'); setTab('playlists'); setOpenPl(r.value.id); if (tracks.length) setPickPl(r.value) } })} />
      <SongDetails t={renameT} onClose={() => setRenameT(null)} />
      <TrackSheet t={menu?.t ?? null} onClose={() => setMenu(null)} onPlaylist={setPick} onRename={setRenameT} onToast={toast} inPlaylist={menu?.pl ? { id: menu.pl.id, name: menu.pl.name } : undefined} />
      <PlaylistPicker track={pick} playlists={playlists} onClose={() => setPick(null)} onDone={toast} />
    </div>
  )
}
