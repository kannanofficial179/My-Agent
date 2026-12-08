import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, Captions, Check, Maximize, MoreHorizontal, Play, Pause, Plus, Repeat, RotateCcw, RotateCw, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react'
import type { CollectionType, Video, VideoCategory, VideoCollection, WatchEntry } from '@/db/types'
import { Button, Empty, Modal, Segmented, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import * as lib from '@/streaming/library'
import * as p from '@/streaming/player'
import { SearchPanel } from '@/streaming/SearchPanel'

type Tab = 'home' | 'serials' | 'movies' | 'playlists' | 'history'
export interface Data { videos: Video[]; collections: VideoCollection[]; history: WatchEntry[] }
const field = 'w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm'
export const clock = (s: number) => { const t = Math.floor(s); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}` }
const round = 'grid h-10 w-10 place-items-center rounded-full bg-surface-2 transition hover:bg-surface-3 active:scale-95 disabled:opacity-40'
const STATUS: Record<p.VideoStatus, string> = { idle: '', loading: 'Loading…', ready: 'Ready', playing: 'Playing', buffering: 'Buffering…', paused: 'Paused', ended: 'Finished', error: 'Unavailable' }

export function useData() {
  const [d, setD] = useState<Data | null>(null)
  const load = useCallback(() => void Promise.all([lib.listVideos(), lib.listCollections(), lib.listHistory()]).then(([videos, collections, history]) => setD({ videos, collections, history })), [])
  useEffect(() => { load(); window.addEventListener(lib.CHANGED, load); return () => window.removeEventListener(lib.CHANGED, load) }, [load])
  return d
}

/** The picture and the app's controls. YouTube's own controls remain on the video itself. */
export function Watch({ data }: { data: Data }) {
  const s = p.useVideo(); const host = useRef<HTMLDivElement>(null); const frame = useRef<HTMLDivElement>(null)
  useEffect(() => { if (host.current) p.attach(host.current); return () => p.detach() }, [])
  const playing = s.status === 'playing' || s.status === 'buffering'
  const at = s.queue.indexOf(s.video?.id ?? '')
  const col = data.collections.find((c) => c.id === s.collectionId)
  const full = () => void (document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen?.())
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input,textarea,select,button,[role="dialog"]') || e.metaKey || e.ctrlKey || e.altKey) return
      const now = p.useVideo.getState(); const toggle = () => (now.status === 'playing' ? p.pause() : p.play())
      const run: Record<string, () => void> = {
        k: toggle, ' ': toggle, j: () => p.seek(now.position - 10), arrowleft: () => p.seek(now.position - 10), l: () => p.seek(now.position + 10), arrowright: () => p.seek(now.position + 10),
        m: p.toggleMute, f: full, n: () => void p.step(1), p: () => void p.step(-1),
      }
      const fn = run[e.key.toLowerCase()]
      if (fn) { e.preventDefault(); fn() }
    }
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <section aria-label="Video player" className="mb-8">
      {/* While playing, taps go to the app (pause) instead of waking the embedded player's own interface. */}
      <div ref={frame} className="grid place-items-center bg-transparent [&:fullscreen]:bg-black">
      <div onClick={() => { if (playing) p.pause() }} className={cx('relative aspect-video w-full overflow-hidden rounded-3xl bg-black shadow-2xl [&_iframe]:h-full [&_iframe]:w-full', playing && 'cursor-pointer [&_iframe]:pointer-events-none')}>
        {/* The owner of this app chose to trim the embed's title and bottom bars: the player is three frames tall and only the
            middle one (the picture) shows. YouTube's terms don't allow this; delete the `-top-full h-[300%]` to undo it.
            Captions are drawn at the player's bottom edge, so turning them on shows the whole player again. */}
        <div ref={host} className={cx('absolute inset-x-0', s.captions ? 'top-0 h-full' : '-top-full h-[300%]')} />
        {s.error && s.video && (
          <div role="alert" className="absolute inset-0 grid place-items-center overflow-hidden p-4 text-center text-white">
            <img src={lib.thumb(s.video)} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover blur-xl" />
            <div className="relative max-w-sm rounded-3xl border border-white/20 bg-black/45 px-5 py-4 backdrop-blur-xl">
              <p className="text-[14px] font-medium">{s.video.blocked ? 'The owner doesn’t allow this video to play inside other apps.' : s.error}</p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[13px]">
                {at >= 0 && at < s.queue.length - 1 && <button onClick={() => void p.step(1)} className="rounded-full bg-white px-4 py-2 font-medium text-black">Play next</button>}
                <button onClick={p.retry} className="rounded-full bg-white/15 px-4 py-2">Retry</button>
                <a href={s.video.sourceUrl} target="_blank" rel="noreferrer" className="rounded-full bg-white/15 px-4 py-2">Open outside Hobbay</a>
              </div>
            </div>
          </div>
        )}
      </div>
      </div>
      {s.notice && <p role="status" className="mt-3 text-sm text-muted">{s.notice}</p>}
      <div className="glass glass-strong mt-3 rounded-3xl p-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1"><h2 className="line-clamp-2 text-[17px] font-semibold leading-snug">{s.video?.title}</h2><p className="text-[13px] text-muted">{col ? `${col.name} · ${at + 1} of ${s.queue.length} · ` : ''}<span role="status">{s.status === 'ready' && s.position ? `Ready at ${clock(s.position)}` : STATUS[s.status]}</span></p></div>
          <button onClick={p.stop} aria-label="Close video" className={round}><X size={16} /></button>
        </div>
        <div className="mt-3 flex items-center gap-2 text-[12px] tabular-nums text-muted">
          <span>{clock(s.position)}</span><input type="range" aria-label="Timeline" min={0} max={Math.max(1, Math.floor(s.duration))} value={Math.floor(s.position)} disabled={!s.duration} onChange={(e) => p.seek(Number(e.target.value))} className="min-w-0 flex-1 accent-[var(--accent)]" /><span>{s.duration ? clock(s.duration) : '--:--'}</span>
        </div>
        <div className="mt-2 flex items-center justify-center gap-3">
          <button className={round} aria-label="Previous video" disabled={at <= 0} onClick={() => void p.step(-1)}><SkipBack size={17} /></button>
          <button className={round} aria-label="Back 10 seconds" onClick={() => p.seek(s.position - 10)}><RotateCcw size={17} /></button>
          <button className={cx(round, '!h-14 !w-14 !bg-accent text-white shadow-lg')} aria-label={playing ? 'Pause video' : 'Play video'} onClick={() => (playing ? p.pause() : p.play())}>{playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</button>
          <button className={round} aria-label="Forward 10 seconds" onClick={() => p.seek(s.position + 10)}><RotateCw size={17} /></button>
          <button className={round} aria-label="Next video" disabled={at < 0 || at >= s.queue.length - 1} onClick={() => void p.step(1)}><SkipForward size={17} /></button>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 border-t border-line pt-3">
          <button className={round} aria-label={s.muted ? 'Unmute' : 'Mute'} onClick={p.toggleMute}>{s.muted ? <VolumeX size={17} /> : <Volume2 size={17} />}</button>
          <input type="range" aria-label="Video volume" min={0} max={100} value={s.muted ? 0 : s.volume} onChange={(e) => p.setVolume(Number(e.target.value))} className="w-24 accent-[var(--accent)]" />
          <select aria-label="Playback speed" value={s.rate} onChange={(e) => p.setRate(Number(e.target.value))} className="h-10 rounded-full bg-surface-2 px-3 text-sm">{s.rates.map((r) => <option key={r} value={r}>{r}×</option>)}</select>
          <button className={cx(round, s.repeat && 'ring-2 ring-accent')} aria-label="Repeat" aria-pressed={s.repeat} onClick={p.toggleRepeat}><Repeat size={17} /></button>
          <button className={cx(round, s.captions && 'ring-2 ring-accent')} aria-label="Captions" aria-pressed={s.captions} onClick={() => p.setCaptions(!s.captions)}><Captions size={17} /></button>
          <button className={round} aria-label="Fullscreen" onClick={full}><Maximize size={17} /></button>
        </div>
      </div>
      {s.queue.length > 1 && <ol aria-label="Queue" className="mt-3 max-h-56 space-y-1 overflow-y-auto">{s.queue.map((id, i) => { const v = data.videos.find((x) => x.id === id); return v ? <li key={id}><button onClick={() => void p.openVideo(id, { autoplay: true })} className={cx('w-full truncate rounded-xl px-3 py-2 text-left text-sm', i === at ? 'bg-accent/15 font-medium' : 'hover:bg-surface-2')}>{i + 1}. {v.title}</button></li> : null })}</ol>}
    </section>
  )
}

function VideoCard({ v, entry, onOpen, onMenu }: { v: Video; entry?: WatchEntry; onOpen: () => void; onMenu: () => void }) {
  const pc = lib.percent(entry)
  return (
    <div className="min-w-0">
      <button onClick={onOpen} aria-label={`Open ${v.title}`} className="relative block aspect-video w-full overflow-hidden rounded-2xl bg-surface-2 transition active:scale-[0.98]">
        <img src={lib.thumb(v)} alt="" loading="lazy" className="h-full w-full object-cover" />
        {pc !== null && <span className="absolute inset-x-0 bottom-0 h-1 bg-black/40"><span className="block h-full bg-accent" style={{ width: `${pc}%` }} /></span>}
      </button>
      <div className="mt-1.5 flex items-start gap-1">
        <div className="min-w-0 flex-1"><div className="line-clamp-2 text-[13.5px] font-medium leading-snug">{v.title}</div><div className="truncate text-[12px] text-muted">{pc === 100 ? 'Watched' : entry?.positionSec ? `At ${clock(entry.positionSec)}` : v.channel ?? ''}</div></div>
        <button onClick={onMenu} aria-label={`Options for ${v.title}`} className="rounded-full p-1 text-muted hover:bg-surface-2"><MoreHorizontal size={16} /></button>
      </div>
    </div>
  )
}
const Grid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{children}</div>
const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="mb-7"><h2 className="mb-3 text-lg font-semibold">{title}</h2>{children}</section>

function AddVideo({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [url, setUrl] = useState(''); const [title, setTitle] = useState(''); const [category, setCategory] = useState<VideoCategory>('other'); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg('')
    const r = await lib.addFromUrl(url, { category, title })
    setBusy(false)
    if (!r.ok) { setMsg(r.error); return }
    setUrl(''); setTitle('')
    setMsg(r.kind === 'playlist' ? `Imported ${r.added}, already saved ${r.existing}, without a title (possibly unavailable) ${r.untitled}.` : r.duplicate ? `“${r.video.title}” is already saved.` : r.titled ? `Saved “${r.video.title}”.` : 'Saved, but the title couldn’t be fetched. Rename it from its menu.')
  }
  return (
    <Modal open={open} onClose={() => { setMsg(''); onClose() }} title="Add video">
      <form onSubmit={submit} className="space-y-3">
        <label className="block text-sm">Video or playlist link<input value={url} onChange={(e) => setUrl(e.target.value)} className={field} placeholder="https://youtu.be/…" required /></label>
        <label className="block text-sm">Title (optional)<input value={title} onChange={(e) => setTitle(e.target.value)} className={field} /></label>
        <label className="block text-sm">Category<select value={category} onChange={(e) => setCategory(e.target.value as VideoCategory)} className={field}><option value="other">Other</option><option value="movie">Movie</option><option value="serial">Serial</option></select></label>
        <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add'}</Button>
        {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
      </form>
    </Modal>
  )
}

function VideoMenu({ v, data, onClose }: { v: Video; data: Data; onClose: () => void }) {
  const entry = data.history.find((h) => h.videoId === v.id)
  return (
    <Modal open onClose={onClose} title="Video options">
      <div className="space-y-3">
        <label className="block text-sm">Title<input defaultValue={v.title} onBlur={(e) => void lib.updateVideo(v.id, { title: e.target.value })} className={field} /></label>
        <label className="block text-sm">Category<select defaultValue={v.category} onChange={(e) => void lib.updateVideo(v.id, { category: e.target.value as VideoCategory })} className={field}><option value="other">Other</option><option value="movie">Movie</option><option value="serial">Serial</option></select></label>
        <fieldset className="text-sm"><legend className="mb-1">Collections</legend>{data.collections.length ? data.collections.map((c) => <label key={c.id} className="flex items-center gap-2 py-1"><input type="checkbox" checked={c.items.some((i) => i.videoId === v.id)} onChange={(e) => void (e.target.checked ? lib.addToCollection(c.id, v.id) : lib.removeFromCollection(c.id, v.id))} />{c.name}</label>) : <span className="text-muted">No collections yet.</span>}</fieldset>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void lib.setWatched(v.id, !entry?.completed)} icon={<Check size={14} />}>{entry?.completed ? 'Mark unwatched' : 'Mark watched'}</Button>
          {entry && <Button onClick={() => void lib.removeEntry(v.id)}>Remove from history</Button>}
          {entry && !entry.completed && !entry.hidden && <Button onClick={() => void lib.hideFromContinue(v.id)}>Remove from Continue Watching</Button>}
          <Button variant="danger" onClick={() => { if (window.confirm(`Delete “${v.title}” from your library?`)) { if (p.useVideo.getState().video?.id === v.id) p.stop(); void lib.deleteVideo(v.id); onClose() } }}>Delete video</Button>
        </div>
      </div>
    </Modal>
  )
}

function Collection({ c, data, onBack, onOpen }: { c: VideoCollection; data: Data; onBack: () => void; onOpen: (id: string, autoplay: boolean, c: VideoCollection) => void }) {
  const [adding, setAdding] = useState(false)
  const byId = new Map(data.videos.map((v) => [v.id, v])); const next = lib.nextInCollection(c, data.history)
  const watched = c.items.filter((i) => data.history.find((h) => h.videoId === i.videoId)?.completed).length
  const num = (videoId: string, key: 'season' | 'episode', value: string) => void lib.patchItem(c.id, videoId, { [key]: value ? Number(value) : undefined })
  const small = 'rounded-lg border border-line bg-bg px-2 py-1 text-sm'
  return (
    <div>
      <button onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-accent"><ArrowLeft size={15} />All collections</button>
      <div className="space-y-2">
        <input aria-label="Collection name" key={c.name} defaultValue={c.name} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== c.name) void lib.saveCollection({ ...c, name }) }} className={cx(field, 'text-lg font-semibold')} />
        <input aria-label="Description" key={`d${c.description}`} defaultValue={c.description} placeholder="Description" onBlur={(e) => { if (e.target.value !== (c.description ?? '')) void lib.saveCollection({ ...c, description: e.target.value }) }} className={field} />
        <p className="text-[13px] text-muted">{watched} of {c.items.length} watched</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={!c.items.length} onClick={() => onOpen(c.items[0].videoId, true, c)}>Play all</Button>
          <Button disabled={!next} onClick={() => next && onOpen(next, false, c)}>{c.type === 'serial' ? 'Next episode' : 'Continue'}</Button>
          <Button onClick={() => setAdding(true)} icon={<Plus size={14} />}>Add videos</Button>
          {c.items.length > 0 && <select aria-label="Cover image" value={c.coverVideoId ?? ''} onChange={(e) => void lib.saveCollection({ ...c, coverVideoId: e.target.value || undefined })} className="max-w-[12rem] rounded-full bg-surface-2 px-3 text-sm"><option value="">Cover: first video</option>{c.items.map((i) => <option key={i.videoId} value={i.videoId}>{byId.get(i.videoId)?.title}</option>)}</select>}
          <Button variant="danger" onClick={() => { if (window.confirm(`Delete the collection “${c.name}”? The videos stay in your library.`)) { void lib.deleteCollection(c.id); onBack() } }}>Delete collection</Button>
        </div>
      </div>
      <ul aria-label="Videos in collection" className="mt-4 space-y-2">
        {c.items.map((it, i) => {
          const v = byId.get(it.videoId); if (!v) return null
          const e = data.history.find((h) => h.videoId === v.id)
          return (
            <li key={v.id} className="card flex flex-wrap items-center gap-2 !p-2">
              <button onClick={() => onOpen(v.id, false, c)} className="flex min-w-0 flex-1 basis-52 items-center gap-3 text-left"><img src={lib.thumb(v)} alt="" className="h-12 w-20 shrink-0 rounded-lg object-cover" /><span className="min-w-0"><span className="line-clamp-2 text-sm font-medium">{v.title}</span><span className="text-xs text-muted">{e?.completed ? 'Watched' : e?.positionSec ? `At ${clock(e.positionSec)}` : 'Unwatched'}{c.lastVideoId === v.id ? ' · last watched' : ''}</span></span></button>
              {c.type === 'serial' && <><input aria-label={`Season of ${v.title}`} type="number" min={1} placeholder="S" key={`s${it.season}`} defaultValue={it.season} onBlur={(ev) => num(v.id, 'season', ev.target.value)} className={cx(small, 'w-14')} /><input aria-label={`Episode number of ${v.title}`} type="number" min={1} placeholder="Ep" key={`e${it.episode}`} defaultValue={it.episode} onBlur={(ev) => num(v.id, 'episode', ev.target.value)} className={cx(small, 'w-16')} /></>}
              <button aria-label={`Mark ${v.title} ${e?.completed ? 'unwatched' : 'watched'}`} aria-pressed={!!e?.completed} onClick={() => void lib.setWatched(v.id, !e?.completed)} className={cx('rounded-full p-1.5', e?.completed ? 'text-accent' : 'text-muted')}><Check size={16} /></button>
              <button aria-label={`Move ${v.title} up`} disabled={i === 0} onClick={() => void lib.moveItem(c.id, i, i - 1)} className="rounded-full p-1.5 text-muted disabled:opacity-30"><ArrowUp size={16} /></button>
              <button aria-label={`Move ${v.title} down`} disabled={i === c.items.length - 1} onClick={() => void lib.moveItem(c.id, i, i + 1)} className="rounded-full p-1.5 text-muted disabled:opacity-30"><ArrowDown size={16} /></button>
              <button aria-label={`Remove ${v.title} from collection`} onClick={() => void lib.removeFromCollection(c.id, v.id)} className="rounded-full p-1.5 text-muted"><X size={16} /></button>
            </li>
          )
        })}
      </ul>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add videos">
        {data.videos.length ? data.videos.map((v) => <label key={v.id} className="flex items-center gap-2 py-1.5 text-sm"><input type="checkbox" checked={c.items.some((i) => i.videoId === v.id)} onChange={(e) => void (e.target.checked ? lib.addToCollection(c.id, v.id) : lib.removeFromCollection(c.id, v.id))} />{v.title}</label>) : <p className="text-sm text-muted">Add a video to your library first.</p>}
      </Modal>
    </div>
  )
}

const TYPES: Record<'serials' | 'movies' | 'playlists', CollectionType[]> = { serials: ['serial'], movies: ['movie'], playlists: ['playlist', 'custom'] }

export default function Streaming() {
  const settings = useApp((s) => s.settings); const data = useData(); const watching = p.useVideo((s) => !!s.video)
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams(); const tab = (params.get('tab') ?? 'home') as Tab
  const [q, setQ] = useState(''); const [adding, setAdding] = useState(false); const [menu, setMenu] = useState<string | null>(null); const [openId, setOpenId] = useState<string | null>(null); const [name, setName] = useState('')
  useEffect(() => setOpenId(null), [tab])
  if (!settings.streamingEnabled) return <Navigate to="/music" replace />
  if (!data) return null
  const byId = new Map(data.videos.map((v) => [v.id, v])); const entry = (id: string) => data.history.find((h) => h.videoId === id)
  const openVideo = (id: string, autoplay = false, c?: VideoCollection) => { void p.openVideo(id, { autoplay, queue: c?.items.map((i) => i.videoId), collectionId: c?.id }); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  // Choosing a new video plays it; one that was left part-way waits at that point for you to press play.
  const cards = (videos: Video[]) => <Grid>{videos.map((v) => { const e = entry(v.id); return <VideoCard key={v.id} v={v} entry={e} onOpen={() => openVideo(v.id, !e || e.completed || !e.positionSec)} onMenu={() => setMenu(v.id)} /> })}</Grid>
  const pickVideos = (ids: string[]) => ids.map((id) => byId.get(id)).filter(Boolean) as Video[]
  const watched = pickVideos(data.history.map((h) => h.videoId))
  const continuing = pickVideos(lib.unfinished(data.history).map((h) => h.videoId))
  const section = tab === 'serials' || tab === 'movies' || tab === 'playlists' ? tab : null
  const opened = data.collections.find((c) => c.id === openId)
  const menuVideo = menu ? byId.get(menu) : undefined
  const found = q.trim() ? lib.searchVideos(data.videos, q) : null
  const categoryVideos = section && section !== 'playlists' ? data.videos.filter((v) => v.category === (section === 'serials' ? 'serial' : 'movie')) : []
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><Link to="/music" className="inline-flex items-center gap-1 text-sm font-medium text-accent"><ArrowLeft size={14} />Music</Link><h1 className="text-[30px] font-semibold leading-tight tracking-tight sm:text-[36px]">Streaming</h1></div>
        <Button variant="primary" onClick={() => setAdding(true)} icon={<Plus size={15} />}>Add video</Button>
      </div>
      {watching && <Watch data={data} />}
      <SearchPanel collections={data.collections} initial={params.get('q') ?? undefined} onPlay={(id) => openVideo(id, true)} />
      <input type="search" aria-label="Search videos" placeholder="Filter your saved videos" value={q} onChange={(e) => setQ(e.target.value)} className={cx(field, 'mb-3')} />
      {found ? (found.length ? cards(found) : <Empty title="No saved video matches">Try another word.</Empty>) : <>
        <div className="mb-5 overflow-x-auto hide-scrollbar"><Segmented<Tab> label="Streaming sections" value={tab} onChange={(t) => setParams(t === 'home' ? {} : { tab: t }, { replace: true })} options={[{ value: 'home', label: 'Home' }, { value: 'serials', label: 'My Serials' }, { value: 'movies', label: 'My Movies' }, { value: 'playlists', label: 'My Playlists' }, { value: 'history', label: 'History' }]} /></div>
        {tab === 'home' && (data.videos.length === 0 ? <Empty title="No videos yet">Search above, or tap “Add video” and paste a link.</Empty> : <>
          {settings.continueWatchingOn && continuing.length > 0 && <Section title="Continue Watching">{cards(continuing)}</Section>}
          {watched.length > 0 && <Section title="Recently watched">{cards(watched.slice(0, 4))}</Section>}
          <Section title="All videos">{cards(data.videos)}</Section>
        </>)}
        {section && (opened ? <Collection c={opened} data={data} onBack={() => setOpenId(null)} onOpen={openVideo} /> : <>
          {section === 'playlists' ? <div className="mb-4"><Link to="/streaming/playlist/new"><Button variant="primary" icon={<Plus size={15} />}>New playlist</Button></Link></div> : <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) void lib.createCollection(name, section === 'serials' ? 'serial' : section === 'movies' ? 'movie' : 'custom').then((c) => { setName(''); setOpenId(c.id) }) }} className="mb-4 flex gap-2"><input aria-label="New collection name" value={name} onChange={(e) => setName(e.target.value)} placeholder="New collection name" className={field} /><Button type="submit">Create</Button></form>}
          <Grid>{data.collections.filter((c) => TYPES[section].includes(c.type)).map((c) => {
            const cover = byId.get(c.coverVideoId ?? c.items[0]?.videoId ?? '')
            return <button key={c.id} onClick={() => (section === 'playlists' ? navigate(`/streaming/playlist/${c.id}`) : setOpenId(c.id))} className="min-w-0 text-left"><span className="block aspect-video overflow-hidden rounded-2xl bg-surface-2">{cover && <img src={lib.thumb(cover)} alt="" className="h-full w-full object-cover" />}</span><span className="mt-1.5 block truncate text-sm font-medium">{c.name}</span><span className="text-xs text-muted">{c.items.length} video{c.items.length === 1 ? '' : 's'}</span></button>
          })}</Grid>
          {categoryVideos.length > 0 && <div className="mt-6"><Section title={section === 'serials' ? 'Serial videos' : 'Movie videos'}>{cards(categoryVideos)}</Section></div>}
        </>)}
        {tab === 'history' && (watched.length ? <>
          <div className="mb-3"><Button variant="danger" onClick={() => { if (window.confirm('Clear all watch history? Your videos and collections stay.')) void lib.clearWatchHistory() }}>Clear history</Button></div>
          <ul className="space-y-2">{watched.map((v) => { const e = entry(v.id)!; return <li key={v.id} className="card flex items-center gap-3 !p-2"><button onClick={() => openVideo(v.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left"><img src={lib.thumb(v)} alt="" className="h-12 w-20 rounded-lg object-cover" /><span className="min-w-0"><span className="line-clamp-2 text-sm font-medium">{v.title}</span><span className="text-xs text-muted">{new Date(e.lastWatchedAt).toLocaleDateString()} · {e.completed ? 'Completed' : lib.percent(e) === null ? `At ${clock(e.positionSec)}` : `${lib.percent(e)}% watched`}</span></span></button><button aria-label={`Remove ${v.title} from history`} onClick={() => void lib.removeEntry(v.id)} className="rounded-full p-2 text-muted"><X size={16} /></button></li> })}</ul>
        </> : <Empty title="Nothing watched yet">Videos you watch appear here.</Empty>)}
      </>}
      <AddVideo open={adding} onClose={() => setAdding(false)} />
      {menuVideo && <VideoMenu v={menuVideo} data={data} onClose={() => setMenu(null)} />}
    </div>
  )
}
