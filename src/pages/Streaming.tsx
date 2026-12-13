import { askConfirm } from '../components/Dialogs'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, Captions, Check, ChevronDown, Maximize, MoreVertical, Minimize, Search, MoreHorizontal, Play, Pause, Plus, Repeat, RotateCcw, RotateCw, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react'
import type { CollectionType, Video, VideoCategory, VideoCollection, WatchEntry } from '@/db/types'
import { Button, Empty, Modal, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import * as lib from '@/streaming/library'
import * as p from '@/streaming/player'
import { SearchPanel } from '@/streaming/SearchPanel'
import { clearRecent, recentSearches } from '@/streaming/search'
import { usePagePublish } from '@/agent/page/context'

type Tab = 'home' | 'later' | 'favourites' | 'serials' | 'movies' | 'playlists' | 'history'
export interface Data { videos: Video[]; collections: VideoCollection[]; history: WatchEntry[] }
const field = 'w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm'
export const clock = (s: number) => { const t = Math.floor(s); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}` }
const round = 'grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-2 transition hover:bg-surface-3 active:scale-95 disabled:opacity-40'
const STATUS: Record<p.VideoStatus, string> = { idle: '', loading: 'Loading…', ready: 'Ready', playing: 'Playing', buffering: 'Buffering…', paused: 'Paused', ended: 'Finished', error: 'Unavailable' }

export function useData() {
  const [d, setD] = useState<Data | null>(null)
  const load = useCallback(() => void Promise.all([lib.listVideos(), lib.listCollections(), lib.listHistory()]).then(([videos, collections, history]) => setD({ videos, collections, history })), [])
  useEffect(() => { load(); window.addEventListener(lib.CHANGED, load); return () => window.removeEventListener(lib.CHANGED, load) }, [load])
  return d
}

/** Full screen shows only this element, so the app's controls are drawn over the picture. They fade while playing. */
function FullControls({ more, hasPrevious, onExit }: { more: boolean; hasPrevious: boolean; onExit: () => void | Promise<void> }) {
  const s = p.useVideo(); const playing = s.status === 'playing' || s.status === 'buffering'
  const [awake, setAwake] = useState(true); const timer = useRef<number | undefined>(undefined)
  const wake = useCallback(() => { setAwake(true); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setAwake(false), 3500) }, [])
  useEffect(() => { wake(); return () => window.clearTimeout(timer.current) }, [wake])
  const shown = awake || !playing
  const glass = 'border border-white/25 bg-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_6px_20px_rgba(0,0,0,0.35)] backdrop-blur-xl backdrop-saturate-150'
  const btn = cx('grid h-11 w-11 shrink-0 place-items-center rounded-full transition hover:bg-white/20 active:scale-95 disabled:opacity-35', glass)
  return (
    // covers the whole picture, so no tap ever reaches the embedded player
    <div onPointerMove={wake} onPointerDown={wake} onKeyDown={wake} onClick={(e) => e.stopPropagation()} className={cx('absolute inset-0 z-10 text-white', !shown && 'cursor-none')}>
      <div aria-label="Full screen controls" role="group" className={cx('flex h-full flex-col justify-between transition-opacity duration-200', shown ? 'opacity-100' : 'pointer-events-none opacity-0')}>
        <div className="flex items-center gap-3 bg-gradient-to-b from-black/70 to-transparent p-4">
          <p className="min-w-0 flex-1 truncate text-[15px] font-medium">{s.video?.title}</p>
          <button className={btn} aria-label="Exit full screen" onClick={() => void onExit()}><Minimize size={18} /></button>
        </div>
        <div className={cx('mx-auto mb-[max(10px,env(safe-area-inset-bottom))] w-[min(860px,calc(100%-20px))] rounded-3xl px-4 py-2.5', glass)}>
          <div className="flex items-center gap-3 text-[12.5px] tabular-nums">
            <span>{clock(s.position)}</span><input type="range" aria-label="Timeline" min={0} max={Math.max(1, Math.floor(s.duration))} value={Math.floor(s.position)} disabled={!s.duration} onChange={(e) => p.seek(Number(e.target.value))} className="h-6 min-w-0 flex-1 accent-[var(--accent)]" /><span>{s.duration ? clock(s.duration) : '--:--'}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2 sm:gap-3">
            <button className={btn} aria-label="Previous video" disabled={!hasPrevious} onClick={() => void p.step(-1)}><SkipBack size={18} /></button>
            <button className={btn} aria-label="Back 10 seconds" onClick={() => p.seek(s.position - 10)}><RotateCcw size={18} /></button>
            <button className={cx(btn, '!h-14 !w-14 !bg-accent/70')} aria-label={playing ? 'Pause video' : 'Play video'} onClick={() => (playing ? p.pause() : p.play())}>{playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</button>
            <button className={btn} aria-label="Forward 10 seconds" onClick={() => p.seek(s.position + 10)}><RotateCw size={18} /></button>
            <button className={btn} aria-label="Next video" disabled={!more} onClick={() => void p.step(1)}><SkipForward size={18} /></button>
            <span className="flex items-center gap-2 sm:ml-4">
              <button className={btn} aria-label={s.muted ? 'Unmute' : 'Mute'} onClick={p.toggleMute}>{s.muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
              <input type="range" aria-label="Video volume" min={0} max={100} value={s.muted ? 0 : s.volume} onChange={(e) => p.setVolume(Number(e.target.value))} className="h-6 w-24 accent-[var(--accent)]" />
            </span>
            <select aria-label="Playback speed" value={s.rate} onChange={(e) => p.setRate(Number(e.target.value))} className={cx('h-11 rounded-full px-3 text-sm [&>option]:text-black', glass)}>{s.rates.map((r) => <option key={r} value={r}>{r}×</option>)}</select>
            <button className={cx(btn, s.repeat && 'ring-2 ring-accent')} aria-label="Repeat" aria-pressed={s.repeat} onClick={p.toggleRepeat}><Repeat size={18} /></button>
            <button className={cx(btn, s.captions && 'ring-2 ring-accent')} aria-label="Captions" aria-pressed={s.captions} onClick={() => p.setCaptions(!s.captions)}><Captions size={18} /></button>
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * The one video player. Expanded it shows every control; collapsed it becomes a mini player above the tab bar. It is the
 * same element in both shapes (only its classes change), so collapsing never reloads or stops the video.
 */
export function Watch({ data }: { data: Data }) {
  const s = p.useVideo(); const host = useRef<HTMLDivElement>(null); const frame = useRef<HTMLDivElement>(null)
  const [mini, setMini] = useState(false); const [isFull, setFull] = useState(false)
  useEffect(() => { const on = () => setFull(!!frame.current && document.fullscreenElement === frame.current); document.addEventListener('fullscreenchange', on); return () => document.removeEventListener('fullscreenchange', on) }, [])
  useEffect(() => { if (host.current) p.attach(host.current); return () => p.detach() }, [])
  useEffect(() => setMini(false), [s.video?.id])
  const playing = s.status === 'playing' || s.status === 'buffering'
  const at = s.queue.indexOf(s.video?.id ?? '')
  const more = at >= 0 && at < s.queue.length - 1
  const col = data.collections.find((c) => c.id === s.collectionId)
  const full = async () => {
    if (document.fullscreenElement) { await document.exitFullscreen(); return }
    await frame.current?.requestFullscreen?.()
    // phones turn sideways for the picture; where the browser can't (desktop, iPhone) this does nothing. Leaving unlocks it.
    await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => {})
  }
  const toggle = () => (playing ? p.pause() : p.play())
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input,textarea,select,button,[role="dialog"]') || e.metaKey || e.ctrlKey || e.altKey) return
      const now = p.useVideo.getState(); const flip = () => (now.status === 'playing' ? p.pause() : p.play())
      const run: Record<string, () => void> = {
        k: flip, ' ': flip, j: () => p.seek(now.position - 10), arrowleft: () => p.seek(now.position - 10), l: () => p.seek(now.position + 10), arrowright: () => p.seek(now.position + 10),
        m: p.toggleMute, f: full, n: () => void p.step(1), p: () => void p.step(-1),
      }
      const fn = run[e.key.toLowerCase()]
      if (fn) { e.preventDefault(); fn() }
    }
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key)
  }, [])
  const status = s.status === 'ready' && s.position ? `Ready at ${clock(s.position)}` : STATUS[s.status]
  const small = 'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 active:scale-95 disabled:opacity-40'
  return (
    <section aria-label={mini ? 'Video mini player' : 'Video player'} className={mini ? !s.front ? 'hidden' : 'bobo-in pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[56] flex justify-center px-3 lg:bottom-4 lg:left-60 lg:justify-end lg:px-6' : 'mx-auto mb-5 w-full max-w-2xl'}>
      <div className={mini ? 'glass glass-strong pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-[22px] p-2' : ''}>
        <div ref={frame} className={cx('relative grid place-items-center bg-transparent [&:fullscreen]:bg-black', mini ? 'w-24 shrink-0 sm:w-28' : 'w-full')}>
          {/* While playing, taps go to the app (pause) instead of waking the embedded player's own interface. */}
          <div onClick={() => { if (mini) setMini(false); else if (playing) p.pause() }} className={cx('relative aspect-video w-full overflow-hidden bg-black [&_iframe]:h-full [&_iframe]:w-full', mini ? 'cursor-pointer rounded-xl' : isFull ? '!w-[min(100vw,177.78vh)]' : 'rounded-3xl shadow-xl', playing && 'cursor-pointer [&_iframe]:pointer-events-none')}>
            {/* The owner of this app chose to trim the embed's title and bottom bars: the player is three frames tall and only the
                middle one (the picture) shows. YouTube's terms don't allow this; delete the `-top-full h-[300%]` to undo it.
                Captions are drawn at the player's bottom edge, so turning them on shows the whole player again. */}
            <div ref={host} className={cx('absolute inset-x-0', s.captions ? 'top-0 h-full' : '-top-full h-[300%]')} />
            {s.video && s.status === 'ready' && !s.notice && (
              <img src={lib.thumb(s.video).replace('mqdefault', 'hq720')} onError={(e) => { const small = lib.thumb(s.video!); if (e.currentTarget.src !== small) e.currentTarget.src = small }} onClick={(e) => { if (!mini) { e.stopPropagation(); p.play() } }} alt="" className="absolute inset-0 h-full w-full cursor-pointer object-cover" />
            )}
            {s.error && s.video && !mini && (
              <div role="alert" className="absolute inset-0 grid place-items-center overflow-y-auto p-3 text-center text-white">
                <img src={lib.thumb(s.video)} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover blur-xl" />
                <div className="relative max-w-sm rounded-2xl border border-white/20 bg-black/55 px-4 py-3 backdrop-blur-xl">
                  <p className="text-[13px] font-medium">{s.video.blocked ? 'The owner doesn’t allow this video to play inside other apps.' : s.error}</p>
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-[12.5px]">
                    {more && <button onClick={() => void p.step(1)} className="rounded-full bg-white px-3 py-1.5 font-medium text-black">Play next</button>}
                    <button onClick={p.retry} className="rounded-full bg-white/15 px-3 py-1.5">Retry</button>
                    <a href={s.video.sourceUrl} target="_blank" rel="noreferrer" className="rounded-full bg-white/15 px-3 py-1.5">Open outside Hobbay</a>
                  </div>
                </div>
              </div>
            )}
          </div>
          {isFull && <FullControls more={more} hasPrevious={at > 0} onExit={full} />}
        </div>
        {mini ? <>
          <button onClick={() => setMini(false)} aria-label="Open full video player" className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-medium">{s.video?.title}</span><span role="status" className="block truncate text-xs text-muted">{status}</span></button>
          <button className={small} aria-label={playing ? 'Pause video' : 'Play video'} onClick={toggle}>{playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}</button>
          {more && <button className={small} aria-label="Next video" onClick={() => void p.step(1)}><SkipForward size={17} /></button>}
          <button className={small} aria-label="Close video" onClick={p.stop}><X size={17} /></button>
        </> : (
          <div className="glass glass-strong mt-3 rounded-3xl p-3 sm:p-4">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="line-clamp-2 break-words text-[15px] font-semibold leading-snug">{s.video?.title}</h2>
                {s.video?.channel && <p className="truncate text-[13px] text-muted">{s.video.channel}</p>}
                <p className="truncate text-[12px] text-muted">{col ? `${col.name} · ${at + 1} of ${s.queue.length} · ` : ''}<span role="status">{status}</span></p>
              </div>
              <button onClick={() => setMini(true)} aria-label="Collapse player" className={small}><ChevronDown size={18} /></button>
              <button onClick={p.stop} aria-label="Close video" className={small}><X size={17} /></button>
            </div>
            <div className="mt-2 flex items-center gap-2 text-[11.5px] tabular-nums text-muted">
              <span>{clock(s.position)}</span><input type="range" aria-label="Timeline" min={0} max={Math.max(1, Math.floor(s.duration))} value={Math.floor(s.position)} disabled={!s.duration} onChange={(e) => p.seek(Number(e.target.value))} className="h-6 min-w-0 flex-1 accent-[var(--accent)]" /><span>{s.duration ? clock(s.duration) : '--:--'}</span>
            </div>
            <div className="mx-auto mt-1 grid max-w-xs grid-cols-5 place-items-center">
              <button className={round} aria-label="Previous video" disabled={at <= 0} onClick={() => void p.step(-1)}><SkipBack size={18} /></button>
              <button className={round} aria-label="Back 10 seconds" onClick={() => p.seek(s.position - 10)}><RotateCcw size={18} /></button>
              <button className={cx(round, '!h-14 !w-14 !bg-accent text-white shadow-md')} aria-label={playing ? 'Pause video' : 'Play video'} onClick={toggle}>{playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" className="ml-0.5" />}</button>
              <button className={round} aria-label="Forward 10 seconds" onClick={() => p.seek(s.position + 10)}><RotateCw size={18} /></button>
              <button className={round} aria-label="Next video" disabled={!more} onClick={() => void p.step(1)}><SkipForward size={18} /></button>
            </div>
            <div>
              <div className="mt-3 flex items-center justify-center gap-3 border-t border-line pt-3">
                <select aria-label="Playback speed" value={s.rate} onChange={(e) => p.setRate(Number(e.target.value))} className="h-10 rounded-full bg-surface-2 px-3 text-sm">{s.rates.map((r) => <option key={r} value={r}>{r}×</option>)}</select>
                <button className={cx(small, s.repeat && 'ring-2 ring-accent')} aria-label="Repeat" aria-pressed={s.repeat} onClick={p.toggleRepeat}><Repeat size={17} /></button>
                <button className={cx(small, s.captions && 'ring-2 ring-accent')} aria-label="Captions" aria-pressed={s.captions} onClick={() => p.setCaptions(!s.captions)}><Captions size={17} /></button>
                {!!document.fullscreenEnabled && <button className={small} aria-label="Fullscreen" onClick={full}><Maximize size={17} /></button>}
              </div>
            </div>
          </div>
        )}
      </div>
      {s.notice && !mini && <p role="status" className="mt-3 text-sm text-muted">{s.notice}</p>}
      {!mini && s.queue.length > 1 && <div className="mt-3">
        <div className="mb-1 flex items-center gap-2 text-sm"><span className="flex-1 font-semibold">Queue</span><Button onClick={p.shuffleQueue}>Shuffle</Button><Button onClick={p.clearQueue}>Clear queue</Button></div>
        <ol aria-label="Queue" className="max-h-56 space-y-1 overflow-y-auto">{s.queue.map((id, i) => { const v = data.videos.find((x) => x.id === id); return v ? <li key={id} className={cx('flex items-center rounded-xl', i === at ? 'bg-accent/15 font-medium' : 'hover:bg-surface-2')}>
          <button onClick={() => void p.openVideo(id, { autoplay: true })} className="min-w-0 flex-1 truncate px-3 py-2 text-left text-sm">{i + 1}. {v.title}</button>
          <button aria-label={`Move ${v.title} earlier`} disabled={i === 0} onClick={() => p.moveQueued(id, -1)} className="p-1.5 text-muted disabled:opacity-30"><ArrowUp size={15} /></button>
          <button aria-label={`Move ${v.title} later`} disabled={i === s.queue.length - 1} onClick={() => p.moveQueued(id, 1)} className="p-1.5 text-muted disabled:opacity-30"><ArrowDown size={15} /></button>
          <button aria-label={`Remove ${v.title} from queue`} disabled={i === at} onClick={() => p.removeQueued(id)} className="p-1.5 text-muted disabled:opacity-30"><X size={15} /></button>
        </li> : null })}</ol>
      </div>}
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
          <Button onClick={() => { void p.enqueue(v.id, true); onClose() }}>Play next</Button>
          <Button onClick={() => { void p.enqueue(v.id); onClose() }}>Add to queue</Button>
          {lib.DEFAULT_COLLECTIONS.filter((n) => !data.collections.some((c) => c.name === n)).map((n) => <Button key={n} onClick={() => void lib.createCollection(n, 'custom').then((c) => lib.addToCollection(c.id, v.id))}>Add to {n}</Button>)}
          {entry && <Button onClick={() => void lib.removeEntry(v.id)}>Remove from history</Button>}
          {entry && !entry.completed && !entry.hidden && <Button onClick={() => void lib.hideFromContinue(v.id)}>Remove from Continue Watching</Button>}
          <Button variant="danger" onClick={() => { void askConfirm(`Delete “${v.title}”?`, { body: 'It is removed from your library.', yes: 'Delete', danger: true }).then((ok) => { if (ok) { if (p.useVideo.getState().video?.id === v.id) p.stop(); void lib.deleteVideo(v.id); onClose() } }) }}>Delete video</Button>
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
          <Button variant="danger" onClick={() => { void askConfirm(`Delete the collection “${c.name}”?`, { body: 'The videos stay in your library.', yes: 'Delete', danger: true }).then((ok) => { if (ok) { void lib.deleteCollection(c.id); onBack() } }) }}>Delete collection</Button>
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

const SECTIONS: [Tab, string][] = [['home', 'Home'], ['later', 'Watch Later'], ['favourites', 'Favourite Videos'], ['serials', 'My Serials'], ['movies', 'My Movies'], ['playlists', 'My Playlists'], ['history', 'History']]
const TYPES: Record<'serials' | 'movies' | 'playlists', CollectionType[]> = { serials: ['serial'], movies: ['movie'], playlists: ['playlist', 'custom'] }

export default function Streaming() {
  const settings = useApp((s) => s.settings); const data = useData(); const watching = p.useVideo((s) => !!s.video)
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams(); const tab = (params.get('tab') ?? 'home') as Tab
  const [q, setQ] = useState(''); const [searching, setSearching] = useState(false); const [more, setMore] = useState(false); const sound = p.useVideo(); const [adding, setAdding] = useState(false); const [menu, setMenu] = useState<string | null>(null); const [openId, setOpenId] = useState<string | null>(null); const [name, setName] = useState('')
  useEffect(() => setOpenId(null), [tab])
  const viewing = data?.collections.find((c) => c.id === openId)
  usePagePublish('collection', viewing ? { entity: { type: 'collection', id: viewing.id, name: viewing.name } } : null)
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
  const showSearch = searching || !!params.get('q')
  const row = 'flex min-h-[44px] w-full items-center justify-between rounded-xl px-3 text-left text-sm'
  const go = (t: Tab) => { setQ(''); setParams(t === 'home' ? {} : { tab: t }, { replace: true }); setMore(false) }
  return (
    <div>
      <header className="mb-4 flex items-center gap-2">
        <Link to="/music" aria-label="Back to Music" className={cx(round, '!h-10 !w-10')}><ArrowLeft size={18} /></Link>
        <h1 className="min-w-0 flex-1 truncate text-[24px] font-semibold tracking-tight sm:text-[30px]">Streaming</h1>
        <button aria-label="Go to search" aria-pressed={showSearch} onClick={() => { if (showSearch) { setSearching(false); if (params.get('q')) setParams({}, { replace: true }) } else { setSearching(true); setTimeout(() => document.querySelector<HTMLInputElement>('input[aria-label="Search YouTube videos"]')?.focus(), 60) } }} className={cx(round, '!h-10 !w-10', showSearch && 'ring-2 ring-accent')}><Search size={17} /></button>
        <button aria-label="More options" onClick={() => setMore(true)} className={cx(round, '!h-10 !w-10')}><MoreVertical size={18} /></button>
        <Button variant="primary" aria-label="Add video" onClick={() => setAdding(true)} icon={<Plus size={15} />}>Add</Button>
      </header>
      {watching && <Watch data={data} />}
      <div className={showSearch ? 'bobo-in' : 'hidden'}><SearchPanel collections={data.collections} initial={params.get('q') ?? undefined} onPlay={(id) => openVideo(id, true)} /></div>
      {(q.trim() || tab !== 'home') && <div className="mb-3 flex items-center gap-2"><h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{q.trim() ? `Saved videos matching “${q.trim()}”` : SECTIONS.find(([t]) => t === tab)?.[1]}</h2><button onClick={() => go('home')} className="text-sm font-medium text-accent">Back to Home</button></div>}
      {found ? (found.length ? cards(found) : <Empty title="No saved video matches">Try another word.</Empty>) : <>
        {tab === 'home' && (data.videos.length === 0 ? <Empty title="No videos yet">Tap the search icon, or “Add” to paste a link.</Empty> : <>
          {settings.continueWatchingOn && continuing.length > 0 && <Section title="Continue Watching">{cards(continuing)}</Section>}
          {watched.length > 0 && <Section title="Recently watched">{cards(watched.slice(0, 4))}</Section>}
          <Section title="All videos">{cards(data.videos)}</Section>
        </>)}
        {(tab === 'later' || tab === 'favourites') && (() => { const n = tab === 'later' ? 'Watch Later' : 'Favourite Videos'; const saved = pickVideos(data.collections.find((c) => c.name === n)?.items.map((i) => i.videoId) ?? []); return saved.length ? cards(saved) : <Empty title={`Nothing in ${n} yet`}>Open a video’s menu and choose “Add to {n}”.</Empty> })()}
        {section && (opened ? <Collection c={opened} data={data} onBack={() => setOpenId(null)} onOpen={openVideo} /> : <>
          {section === 'playlists' ? <div className="mb-4"><Link to="/streaming/playlist/new"><Button variant="primary" icon={<Plus size={15} />}>New playlist</Button></Link></div> : <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) void lib.createCollection(name, section === 'serials' ? 'serial' : section === 'movies' ? 'movie' : 'custom').then((c) => { setName(''); setOpenId(c.id) }) }} className="mb-4 flex gap-2"><input aria-label="New collection name" value={name} onChange={(e) => setName(e.target.value)} placeholder="New collection name" className={field} /><Button type="submit">Create</Button></form>}
          <Grid>{data.collections.filter((c) => TYPES[section].includes(c.type)).map((c) => {
            const cover = byId.get(c.coverVideoId ?? c.items[0]?.videoId ?? '')
            return <button key={c.id} onClick={() => (section === 'playlists' ? navigate(`/streaming/playlist/${c.id}`) : setOpenId(c.id))} className="min-w-0 text-left"><span className="block aspect-video overflow-hidden rounded-2xl bg-surface-2">{cover && <img src={lib.thumb(cover)} alt="" className="h-full w-full object-cover" />}</span><span className="mt-1.5 block truncate text-sm font-medium">{c.name}</span><span className="text-xs text-muted">{c.items.length} video{c.items.length === 1 ? '' : 's'}</span></button>
          })}</Grid>
          {categoryVideos.length > 0 && <div className="mt-6"><Section title={section === 'serials' ? 'Serial videos' : 'Movie videos'}>{cards(categoryVideos)}</Section></div>}
        </>)}
        {tab === 'history' && (watched.length ? <>
          <div className="mb-3"><Button variant="danger" onClick={() => { void askConfirm('Clear all watch history?', { body: 'Your videos and collections stay.', yes: 'Clear', danger: true }).then((ok) => { if (ok) void lib.clearWatchHistory() }) }}>Clear history</Button></div>
          <ul className="space-y-2">{watched.map((v) => { const e = entry(v.id)!; return <li key={v.id} className="card flex items-center gap-3 !p-2"><button onClick={() => openVideo(v.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left"><img src={lib.thumb(v)} alt="" className="h-12 w-20 rounded-lg object-cover" /><span className="min-w-0"><span className="line-clamp-2 text-sm font-medium">{v.title}</span><span className="text-xs text-muted">{new Date(e.lastWatchedAt).toLocaleDateString()} · {e.completed ? 'Completed' : lib.percent(e) === null ? `At ${clock(e.positionSec)}` : `${lib.percent(e)}% watched`}</span></span></button><button aria-label={`Remove ${v.title} from history`} onClick={() => void lib.removeEntry(v.id)} className="rounded-full p-2 text-muted"><X size={16} /></button></li> })}</ul>
        </> : <Empty title="Nothing watched yet">Videos you watch appear here.</Empty>)}
      </>}
      <Modal open={more} onClose={() => setMore(false)} title="Streaming options">
        <nav aria-label="Streaming sections" className="space-y-0.5">{SECTIONS.map(([t, label]) => <button key={t} aria-current={tab === t ? 'page' : undefined} onClick={() => go(t)} className={cx(row, tab === t ? 'bg-accent/15 font-medium' : 'hover:bg-surface-2')}>{label}{tab === t && <Check size={15} />}</button>)}</nav>
        <form onSubmit={(e) => { e.preventDefault(); setMore(false) }} className="mt-3 border-t border-line pt-3"><input type="search" aria-label="Search videos" placeholder="Filter your saved videos" value={q} onChange={(e) => setQ(e.target.value)} className={field} /></form>
        {sound.video && <div className="mt-3 flex items-center gap-3 border-t border-line pt-3">
          <button className={round} aria-label={sound.muted ? 'Unmute' : 'Mute'} onClick={p.toggleMute}>{sound.muted ? <VolumeX size={17} /> : <Volume2 size={17} />}</button>
          <input type="range" aria-label="Video volume" min={0} max={100} value={sound.muted ? 0 : sound.volume} onChange={(e) => p.setVolume(Number(e.target.value))} className="h-6 min-w-0 flex-1 accent-[var(--accent)]" />
        </div>}
        {recentSearches().length > 0 && <div className="mt-3 border-t border-line pt-3">
          <div className="mb-2 flex items-center justify-between text-sm"><span className="font-medium">Recent searches</span><button onClick={() => { clearRecent(); setMore(false) }} className="font-medium text-accent">Clear recent</button></div>
          <div className="flex flex-wrap gap-1.5">{recentSearches().map((s) => <button key={s} onClick={() => { setMore(false); setParams({ q: s }, { replace: true }) }} className="rounded-full border border-line px-3 py-1 text-[12.5px]">{s}</button>)}</div>
        </div>}
      </Modal>
      <AddVideo open={adding} onClose={() => setAdding(false)} />
      {menuVideo && <VideoMenu v={menuVideo} data={data} onClose={() => setMenu(null)} />}
    </div>
  )
}
