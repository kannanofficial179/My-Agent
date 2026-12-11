import { useMemo, useRef, useState, type ReactNode } from 'react'
import { RefreshCw, Crop, ArrowDown, ArrowUp, Heart, ListMusic, ListPlus, Loader2, MoreHorizontal, Pencil, Play, Plus, Search, Shuffle, Trash2, Link2, Music2, WifiOff, X, ChevronLeft, ListEnd, ListStart, Check } from 'lucide-react'
import type { Playlist, Track } from '@/db/types'
import { Button, Empty, Modal, Segmented, Spinner, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import { coverOf, refreshArtwork } from '@/music/artwork'
import { imageSrc } from '@/music/posters'
import { position, useFocal } from '@/music/ui/SmartMusicArtwork'
import { counts, fetchMissing, fetchable, useMissing } from '@/music/missing'
import { patchContext } from '@/agent/context'
import * as lib from '@/music/library'
import { usePlayer } from '@/music/player'
import { extractLinks, fetchLinkMeta, parseYouTubeUrl, videoRef, type YouTubeRef } from '@/music/youtube'
import { expandPlaylist } from '@/music/backends'
import { Artwork, TrackMeta, fmt, useLibrary, useOnline } from '@/music/ui/parts'
import { useEffect } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { rememberOpen, reopen, usePagePublish } from '@/agent/page/context'
import { SongDetails } from '@/music/ui/SongDetails'
import { Cover, Credits, Details, Discovery, Finder, Mixes, TYPE_LABEL } from '@/music/ui/Collections'
import { CollectionCard, Grid, Group, SyncLine, Tabs } from '@/music/ui/kit'
import { curate } from '@/music/curator'

type Tab = 'library' | 'playlists' | 'search' | 'favourites'

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="mb-6"><div className="mb-2 flex items-center justify-between"><h2 className="m-h2">{title}</h2>{action}</div>{children}</section>
}

function TrackRow({ t, list, index, onMenu, extra }: { t: Track; list: Track[]; index: number; onMenu: (t: Track) => void; extra?: ReactNode }) {
  const cur = usePlayer((s) => s.queue[s.index]); const status = usePlayer((s) => s.status); const online = useOnline()
  const isCur = cur?.id === t.id; const unavailable = t.kind === 'youtube' && !online
  // a local song synced from another device is listed, but its file isn't here
  const [elsewhere, setElsewhere] = useState(false)
  useEffect(() => { let live = true; if (t.kind === 'local') void lib.hasAudio(t).then((x) => { if (live) setElsewhere(!x) }); else setElsewhere(false); return () => { live = false } }, [t])
  const play = () => void usePlayer.getState().playTracks(list, index)
  const fav = async () => { const n = await lib.toggleFavourite(t.id); if (n) usePlayer.getState().patchTrack(n) }
  const sub = elsewhere ? 'File is on another device' : [t.artist, t.album].filter(Boolean).join(' · ')
  const icon = 'grid h-10 w-9 shrink-0 place-items-center rounded-full'
  return (
    <li className={cx('group flex items-center gap-1 rounded-xl py-1.5 pl-1.5 transition-colors hover:bg-surface-2/70', isCur && 'bg-accent/10')} data-testid="track-row">
      <button onClick={play} disabled={elsewhere} aria-label={`Play ${t.title}`} className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-60">
        <Artwork track={t} className="h-12 w-12" rounded="rounded-lg" playing={isCur && status === 'playing'} />
        <span className="block min-w-0 flex-1"><span className="m-row-title block truncate">{t.title}</span><span className="m-meta block truncate">{sub || '\u00A0'}</span></span>
      </button>
      {unavailable && <span title="Needs internet" className="text-muted"><WifiOff size={14} aria-label="Needs internet" /></span>}
      {t.durationMs ? <span className="m-label shrink-0 pl-1 tabular-nums max-[359px]:hidden">{fmt(t.durationMs)}</span> : null}
      {extra}
      <button onClick={() => void fav()} aria-label={t.favourite ? `Remove ${t.title} from favourites` : `Add ${t.title} to favourites`} aria-pressed={t.favourite} className={cx(icon, 'transition', t.favourite ? 'text-[#c4808f]' : 'text-muted hover:text-ink')}><Heart size={17} fill={t.favourite ? 'currentColor' : 'none'} /></button>
      <button onClick={() => onMenu(t)} aria-label={`More options for ${t.title}`} className={cx(icon, 'text-muted hover:bg-surface-2 hover:text-ink')}><MoreHorizontal size={18} /></button>
    </li>
  )
}

function TrackList({ tracks, onMenu, empty }: { tracks: Track[]; onMenu: (t: Track) => void; empty?: ReactNode }) {
  if (!tracks.length) return <>{empty}</>
  return <ul className="-ml-1.5">{tracks.map((t, i) => <TrackRow key={t.id} t={t} list={tracks} index={i} onMenu={onMenu} />)}</ul>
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

function NameModal({ open, title, initial, onClose, onSave, label = 'Name', optional }: { open: boolean; title: string; initial: string; onClose: () => void; onSave: (v: string) => void; label?: string; optional?: boolean }) {
  const [v, setV] = useState(initial); useEffect(() => { if (open) setV(initial) }, [open, initial])
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <form onSubmit={(e) => { e.preventDefault(); if (v.trim() || optional) { onSave(v.trim()); onClose() } }} className="space-y-3">
        <label className="block text-[13px] font-medium">{label}<input value={v} onChange={(e) => setV(e.target.value)} autoFocus maxLength={160} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[15px] outline-none focus:border-accent" /></label>
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={!v.trim() && !optional}>Save</Button></div>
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
        {item(<ListEnd size={18} />, 'Add to queue', () => { p.addToQueue(t); if (!p.queue.length) void p.playTracks([t]); onToast('Added to the queue.'); onClose() })}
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
const tracksOf = (p: Playlist, tracks: Track[]) => { const byId = new Map(tracks.map((t) => [t.id, t])); return p.trackIds.map((i) => byId.get(i)).filter(Boolean) as Track[] }
const countOf = (p: Playlist, n: number) => (p.expected ? `${counts(p).playable} of ${p.expected.length} tracks playable` : `${n} track${n === 1 ? '' : 's'}`)

function PlaylistCard({ p, tracks, onOpen }: { p: Playlist; tracks: Track[]; onOpen: () => void }) {
  const list = tracksOf(p, tracks)
  return <CollectionCard testId="playlist-card" onClick={onOpen} cover={<Cover p={p} list={list} />} favourite={p.favourite} title={p.name} kind={p.kind ? TYPE_LABEL[p.kind] : 'Your playlist'} meta={countOf(p, list.length)} />
}

/** Slides the square cut over a cover. Only the position is saved; the picture itself is untouched. */
function CropModal({ p, open, onClose }: { p: Playlist; open: boolean; onClose: () => void }) {
  const art = coverOf(p)
  const auto = useFocal(open && art ? imageSrc(art.url) : null, art?.focal)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => setAt(null), [open])
  if (!art) return null
  const now = at ?? auto
  const save = async (focal?: { x: number; y: number }) => {
    const { focal: _old, ...rest } = art
    const fresh = (await lib.getPlaylist(p.id)) ?? p
    await lib.putPlaylist({ ...fresh, art: focal ? { ...rest, focal } : rest, updatedAt: Date.now() })
    onClose()
  }
  const slider = (label: string, key: 'x' | 'y') => <label className="mt-3 block text-sm">{label}<input type="range" min={0} max={100} value={Math.round(now[key] * 100)} onChange={(e) => setAt({ ...now, [key]: Number(e.target.value) / 100 })} className="mt-1 w-full accent-[var(--accent)]" /></label>
  return (
    <Modal open={open} onClose={onClose} title="Adjust cover">
      <img src={imageSrc(art.url)} crossOrigin="anonymous" alt="Cover preview" style={{ objectPosition: position(now) }} className="mx-auto aspect-square w-full max-w-60 rounded-xl object-cover" />
      {slider('Up / down', 'y')}{slider('Left / right', 'x')}
      <div className="mt-4 flex justify-end gap-2"><Button onClick={() => void save()}>Automatic</Button><Button variant="primary" onClick={() => void save(now)}>Save</Button></div>
    </Modal>
  )
}

function PlaylistDetail({ p, tracks, onBack, onMenu, toast }: { p: Playlist; tracks: Track[]; onBack: () => void; onMenu: (t: Track, pl: Playlist) => void; toast: (m: string) => void }) {
  const list = tracksOf(p, tracks)
  const [sheet, setSheet] = useState(false); const [rename, setRename] = useState(false); const [describe, setDescribe] = useState(false); const [del, setDel] = useState(false); const [adding, setAdding] = useState(false); const [crop, setCrop] = useState(false)
  const play = (shuffle: boolean) => { if (!list.length) return; void usePlayer.getState().playTracks(list, 0, { shuffle }) }
  const missing = fetchable(p).length; const job = useMissing((x) => x.jobs[p.id]); const n = counts(p)
  // so "fetch the missing songs" said to Bobo means the playlist on screen
  useEffect(() => { void patchContext({ musicList: { playlistId: p.id, at: Date.now() } }) }, [p.id])
  const fetchNow = () => {
    if (job?.running) return toast(`${job.message} ${job.checked} of ${job.total} checked.`)
    void fetchMissing(p.id).then((r) => { if (r) toast(r.message) }).catch(() => toast('The search stopped. You can try again.'))
  }
  const minutes = list.length && list.every((t) => t.durationMs) ? Math.round(list.reduce((a, t) => a + t.durationMs!, 0) / 60000) : 0
  const action = (icon: ReactNode, label: string, fn: () => void, o: { danger?: boolean; disabled?: boolean } = {}) => (
    <li key={label}><button onClick={() => { setSheet(false); fn() }} disabled={o.disabled} className={cx('flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-[0.9375rem] hover:bg-surface-2 disabled:opacity-40', o.danger && 'text-[#b4506a]')}>{icon}{label}</button></li>
  )
  return (
    <div>
      <button onClick={onBack} className="m-button -ml-1 mb-2 flex min-h-[40px] items-center gap-1 text-muted hover:text-ink"><ChevronLeft size={17} />Playlists</button>
      <div className="mb-4 flex items-center gap-4">
        <div className="w-28 shrink-0 sm:w-40"><Cover p={p} list={list} /></div>
        <div className="min-w-0 flex-1">
          <p className="m-label">{p.kind ? TYPE_LABEL[p.kind] : 'Your playlist'}</p>
          <h2 className="m-title line-clamp-2 break-words">{p.name}</h2>
          {p.description && <p className="m-meta mt-0.5 line-clamp-2">{p.description}</p>}
          <p className="m-meta mt-1">{p.expected ? `${n.identified} identified · ${n.playable} playable · ${n.unavailable} unavailable` : countOf(p, list.length)}{minutes ? ` · ${minutes} min` : ''}</p>
        </div>
      </div>
      <div className="mb-5 flex items-center gap-2">
        <Button variant="primary" className="flex-1 sm:flex-none" onClick={() => play(false)} disabled={!list.length} icon={<Play size={15} fill="currentColor" />}>Play</Button>
        <Button className="flex-1 sm:flex-none" onClick={() => play(true)} disabled={!list.length} icon={<Shuffle size={15} />}>Shuffle</Button>
        <button onClick={() => setSheet(true)} aria-label="Playlist options" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-ink hover:bg-surface-3"><MoreHorizontal size={19} /></button>
      </div>
      <Modal open={sheet} onClose={() => setSheet(false)} title="Playlist options">
        <ul>
          {action(<Heart size={18} fill={p.favourite ? 'currentColor' : 'none'} />, p.favourite ? 'Remove from favourites' : 'Add to favourites', () => void lib.togglePlaylistFavourite(p.id))}
          {action(<ListEnd size={18} />, 'Add to queue', () => { list.forEach((t) => usePlayer.getState().addToQueue(t)); toast(`Added ${list.length} to the queue.`) }, { disabled: !list.length })}
          {action(<Plus size={18} />, 'Add songs', () => setAdding(true))}
          {(missing > 0 || job?.running) && action(<RefreshCw size={18} />, job?.running ? 'Fetching missing songs…' : `Fetch missing songs (${missing})`, fetchNow)}
          {action(<ListMusic size={18} />, 'Edit description', () => setDescribe(true))}
          {action(<Pencil size={18} />, 'Rename', () => setRename(true))}
          {coverOf(p) && action(<Crop size={18} />, 'Adjust cover', () => setCrop(true))}
          {action(<Trash2 size={18} />, 'Delete playlist', () => setDel(true), { danger: true })}
        </ul>
      </Modal>
      <CropModal p={p} open={crop} onClose={() => setCrop(false)} />
      <Modal open={del} onClose={() => setDel(false)} title="Delete playlist?">
        <p className="mb-4 text-sm">“{p.name}” will be removed on all your devices. The songs stay in your library.</p>
        <div className="flex justify-end gap-2"><Button onClick={() => setDel(false)}>Keep</Button><Button variant="danger" onClick={async () => { await lib.deletePlaylist(p.id); toast('Playlist deleted.'); onBack() }}>Delete</Button></div>
      </Modal>
      <Details p={p} />
      {list.length ? <ul className="-ml-1.5">{list.map((t, i) => <TrackRow key={t.id} t={t} list={list} index={i} onMenu={(x) => onMenu(x, p)} extra={<span className="hidden gap-0.5 sm:flex"><button onClick={() => void lib.reorderPlaylist(p.id, i, i - 1)} disabled={i === 0} aria-label={`Move ${t.title} up`} className="rounded-full p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30"><ArrowUp size={14} /></button><button onClick={() => void lib.reorderPlaylist(p.id, i, i + 1)} disabled={i === list.length - 1} aria-label={`Move ${t.title} down`} className="rounded-full p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30"><ArrowDown size={14} /></button></span>} />)}</ul>
        : <Empty icon={<ListMusic />} title="This playlist is empty"><Button className="mt-1" onClick={() => setAdding(true)} icon={<Plus size={15} />}>Add songs</Button></Empty>}
      <Credits p={p} />
      <SongPicker pl={adding ? p : null} tracks={tracks} onClose={() => setAdding(false)} onDone={toast} />
      <NameModal open={rename} title="Rename playlist" initial={p.name} onClose={() => setRename(false)} onSave={(v) => void lib.renamePlaylist(p.id, v)} />
      <NameModal open={describe} title="Playlist description" label="Description" optional initial={p.description ?? ''} onClose={() => setDescribe(false)} onSave={(v) => void lib.putPlaylist({ ...p, description: v.slice(0, 200), updatedAt: Date.now() })} />
    </div>
  )
}

// ------------------------------------------------------------------ page
export default function Music() {
  const { tracks, playlists, loaded } = useLibrary(); const online = useOnline(); const notify = useApp((s) => s.notify)
  const [params, setParams] = useSearchParams(); const wanted = params.get('tab')
  // covers are corrected in the background; browsing and playback never wait for it
  useEffect(() => { if (loaded) void refreshArtwork().catch(() => 0) }, [loaded, playlists.length])
  const [tab, setTab] = useState<Tab>('library'); const [query, setQuery] = useState(''); const [filter, setFilter] = useState<lib.TrackFilter>('all')
  const [addYT, setAddYT] = useState(false); const [menu, setMenu] = useState<{ t: Track; pl?: Playlist } | null>(null); const [pick, setPick] = useState<Track | null>(null); const [renameT, setRenameT] = useState<Track | null>(null)
  const [openPl, setOpenPl] = useState<string | null>(null); const [newPl, setNewPl] = useState(false); const [pickPl, setPickPl] = useState<Playlist | null>(null)
  useEffect(() => { setTab(wanted === 'playlists' || wanted === 'favourites' || wanted === 'search' ? wanted : 'library'); setOpenPl(null) }, [wanted])
  // the playlist that was open before a refresh is opened again
  useEffect(() => { const id = reopen('playlist'); if (id) { setTab('playlists'); setOpenPl(id) } }, [])
  const [touched, setTouched] = useState<Track | null>(null)                   // the song whose menu was last opened: "this song"
  useEffect(() => setTouched(null), [openPl, tab])
  const [all, setAll] = useState(() => new Set<string>())
  // collections organise themselves: when Music opens, and the moment Web Fetch is switched on
  const fetchOn = useApp((s) => s.settings.agentAutoFetch && s.settings.musicAutoCurate); const language = useApp((s) => s.settings.musicLanguage)
  useEffect(() => { if (fetchOn) void curate() }, [fetchOn, language])
  const todo = params.get('do')
  // a playlist the assistant linked to
  const linked = params.get('open')
  const visit = useLocation().key
  useEffect(() => { if (linked) { setTab('playlists'); setOpenPl(linked) } }, [linked, wanted, visit])
  // "Create & add" sends you back here with the matching box already open.
  useEffect(() => {
    if (todo !== 'link' && todo !== 'playlist') return
    if (todo === 'link') setAddYT(true); else setNewPl(true)
    setParams({}, { replace: true })
  }, [todo])   // eslint-disable-line react-hooks/exhaustive-deps
  const toast = (title: string) => notify({ title, kind: 'success' })
  const recentP = useMemo(() => lib.recentlyPlayed(tracks, 10), [tracks]); const recentA = useMemo(() => lib.recentlyAdded(tracks, 10), [tracks])
  const favs = useMemo(() => tracks.filter((t) => t.favourite), [tracks]); const results = useMemo(() => lib.searchTracks(tracks, query, filter), [tracks, query, filter])
  const openedPl = playlists.find((p) => p.id === openPl) ?? null
  const shownPl = tab === 'playlists' ? openedPl : null
  const picked = touched && (!shownPl || shownPl.trackIds.includes(touched.id)) ? touched : null
  usePagePublish('music', shownPl || picked ? { entity: shownPl ? { type: 'playlist', id: shownPl.id, name: shownPl.name } : undefined, selected: picked ? { type: 'song', id: picked.id, name: picked.title } : undefined, workflow: shownPl ? 'playlist-management' : undefined } : null)
  useEffect(() => { if (loaded) rememberOpen('playlist', shownPl?.id ?? null) }, [loaded, shownPl?.id])
  // collections are listed apart from songs: a film is not a song
  const foundLists = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? playlists.filter((p) => `${p.name} ${p.entity ?? ''}`.toLowerCase().includes(q) && (filter !== 'favourites' || p.favourite)).slice(0, 12) : []
  }, [playlists, query, filter])

  const playAll = (shuffle: boolean, list = tracks) => { const p = online ? list : list.filter((t) => t.kind === 'local'); if (p.length) void usePlayer.getState().playTracks(p, 0, { shuffle }) }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="min-w-0"><h1 className="m-page-title">Music</h1><p className="m-meta">{tracks.length} song{tracks.length === 1 ? '' : 's'} · {playlists.length} playlist{playlists.length === 1 ? '' : 's'}</p><SyncLine /></div>
        <div className="flex shrink-0 items-center gap-2">
          <Link to="/music/add"><Button variant="primary" icon={<Plus size={15} />}>Create &amp; add</Button></Link>
        </div>
      </div>
      {!online && <div role="status" className="tint t-remind m-meta mb-3 flex items-center gap-2 rounded-2xl px-3.5 py-2.5"><WifiOff size={15} className="shrink-0" />You’re offline. Playback resumes when you reconnect.</div>}

      <div className="mb-5"><Tabs<Tab> label="Music sections" value={tab} onChange={(t) => { setTab(t); setOpenPl(null) }} options={[{ value: 'library', label: 'Library' }, { value: 'playlists', label: 'Playlists' }, { value: 'search', label: 'Search' }, { value: 'favourites', label: `Favourites${favs.length ? ` · ${favs.length}` : ''}` }]} /></div>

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

      {loaded && tab === 'playlists' && (openedPl ? <PlaylistDetail p={openedPl} tracks={tracks} onBack={() => setOpenPl(null)} onMenu={(t, pl) => { setMenu({ t, pl }); setTouched(t) }} toast={toast} /> : (
        <>
          <Discovery />
          <Finder onOpen={setOpenPl} />
          {([['movie', 'Movie soundtracks'], ['composer', 'Composer collections'], ['singer', 'Artist collections'], [undefined, 'Your playlists']] as const).map(([kind, title]) => {
            const group = playlists.filter((p) => p.kind === kind)
            return group.length ? <Group key={title} title={`${title} (${group.length})`}><Grid>{(all.has(title) ? group : group.slice(0, 12)).map((p) => <PlaylistCard key={p.id} p={p} tracks={tracks} onOpen={() => setOpenPl(p.id)} />)}</Grid>{group.length > 12 && !all.has(title) && <button onClick={() => setAll(new Set([...all, title]))} className="mt-2 text-[13px] font-medium text-accent">Show all {group.length}</button>}</Group> : null
          })}
          {!playlists.length && <div className="mb-6"><Empty icon={<ListMusic size={28} />} title="No playlists yet">Find a movie or composer above, or create your own.</Empty></div>}
          <Mixes tracks={tracks} playlists={playlists} />
        </>
      ))}

      {tab === 'search' && (
        <>
          <div className="relative mb-3">
            <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} type="search" enterKeyHint="search" aria-label="Search music" placeholder="Search songs, artists or films" className="h-12 w-full rounded-full border border-line bg-surface-1 pl-11 pr-12 text-[16px] outline-none focus:border-accent [&::-webkit-search-cancel-button]:hidden" />
            {query && <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-ink"><X size={17} /></button>}
          </div>
          <div className="mb-4"><Segmented<lib.TrackFilter> label="Filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'favourites', label: 'Favourites' }]} /></div>
          {!loaded ? <Spinner label="Searching…" /> : (
            <>
              {foundLists.length > 0 && <Group title={`Playlists & soundtracks (${foundLists.length})`}><Grid>{foundLists.map((p) => <PlaylistCard key={p.id} p={p} tracks={tracks} onOpen={() => { setTab('playlists'); setOpenPl(p.id) }} />)}</Grid></Group>}
              {results.length > 0 ? <Section title={`Songs (${results.length})`}><TrackList tracks={results} onMenu={(t) => setMenu({ t })} /></Section>
                : !foundLists.length && <Empty icon={<Search size={26} />} title={query ? `No results for “${query}”` : 'Nothing here yet'}>{query ? 'Try a different word, or change the filter.' : 'Add music to your library first.'}</Empty>}
            </>
          )}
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
