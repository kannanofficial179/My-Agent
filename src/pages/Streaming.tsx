import { askConfirm, askText } from '../components/Dialogs'
import { SongRing } from '@/components/Loader'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useShallow } from 'zustand/react/shallow'
import { openSearch, page, useStage } from '@/streaming/stage'
import { ArrowDown, ArrowLeft, ArrowUp, Bookmark, Captions, Clapperboard, Clock, Heart, History as HistoryIcon, House, ListPlus, ListVideo, LockKeyhole, Tv, Check, ChevronDown, Cloud, Download, FastForward, FolderPlus, HardDriveDownload, Info, Maximize, MoreVertical, Minimize, Search, MoreHorizontal, Play, Pause, Plus, RotateCcw, RotateCw, Settings, Share2, SkipBack, SkipForward, Trash2, Volume2, VolumeX, X } from 'lucide-react'
import type { CollectionType, Video, VideoCategory, VideoCollection, WatchEntry } from '@/db/types'
import { Button, Empty, Modal, Segmented, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import * as lib from '@/streaming/library'
import * as p from '@/streaming/player'
import { useChat } from '@/agent/ui/chatStore'
import { filmOf } from '@/films/ask'
import { SearchPanel } from '@/streaming/SearchPanel'
import { Related } from '@/streaming/Related'
import { clearRecent, recentSearches } from '@/streaming/search'
import { usePagePublish } from '@/agent/page/context'
import { bytes } from '@/cloud/logic'
import { ownPicture, useShape } from '@/streaming/shape'
import { goTo } from '@/streaming/neighbours'
import { useZoom, type Zoom } from '@/streaming/zoom'
import { useCloud, useCloudLibrary } from '@/cloud/store'
import { busy, copyOf, loadOffline, useOffline } from '@/streaming/downloads'
import { FILTERS, filtered, type Filter } from '@/streaming/shelves'
import { canDownload, cannotPlay, canUpload, isYouTube, mine, NOT_SUPPORTED } from '@/streaming/source'
import { closeSheets, leaveSheets, openSheet, useSheets } from '@/streaming/sheets'
import { PlayButton, useCinema, useCopy, useInCloud, VideoCard, Where } from '@/streaming/ui/bits'
import { Details } from '@/streaming/ui/Details'
import { askDeleteCopy, Downloads, share, STATE } from '@/streaming/ui/Downloads'
import { Home } from '@/streaming/ui/Home'
import { SaveTo, startSave } from '@/streaming/ui/SaveTo'
import { VideoSettings } from '@/streaming/ui/VideoSettings'

type Tab = 'home' | 'library' | 'downloads' | 'mylist' | 'later' | 'favourites' | 'serials' | 'movies' | 'playlists' | 'history'
export interface Data { videos: Video[]; collections: VideoCollection[]; history: WatchEntry[] }
const field = 'w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm'
export const clock = (s: number) => { const t = Math.floor(s); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}` }
const round = 'grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-2 transition hover:bg-surface-3 active:scale-95 disabled:opacity-40'
const STATUS: Record<p.VideoStatus, string> = { idle: '', loading: 'Loading…', ready: 'Ready', playing: 'Playing', buffering: 'Buffering…', paused: 'Paused', ended: 'Finished', error: 'Unavailable' }

export function useData() {
  const [d, setD] = useState<Data | null>(null)
  const load = useCallback(() => void Promise.all([lib.listVideos(), lib.listCollections(), lib.listHistory()]).then(([videos, collections, history]) => setD({ videos, collections, history })), [])
  useEffect(() => {
    load(); void loadOffline().catch(() => undefined); window.addEventListener(lib.CHANGED, load)
    // the account's cloud library and the copies on this device are part of it, but not every step of a download
    const a = useCloud.subscribe((s, was) => { if (s.files !== was.files || s.status !== was.status) load() }), key = (s: ReturnType<typeof useOffline.getState>) => s.list.map((r) => `${r.id}${r.status === 'completed'}`).join(), b = useOffline.subscribe((s, was) => { if (s.list !== was.list && (key(s) !== key(was) || s.ready !== was.ready)) load() })
    return () => { window.removeEventListener(lib.CHANGED, load); a(); b() }
  }, [load])
  return d
}

// The only two things that follow the clock, and they exist only while the controls are on screen.
function TimeLabel() {
  const position = p.useVideo((s) => Math.floor(s.position)); const duration = p.useVideo((s) => s.duration)
  return <span className="rounded-full bg-black/55 px-3 py-1 text-[12px] font-medium tabular-nums">{clock(position)} / {duration ? clock(duration) : '--:--'}</span>
}
function Timeline() {
  const position = p.useVideo((s) => Math.floor(s.position)); const duration = p.useVideo((s) => Math.floor(s.duration))
  return <input type="range" aria-label="Timeline" min={0} max={Math.max(1, duration)} value={position} disabled={!duration} onChange={(e) => p.seek(Number(e.target.value))} style={{ '--at': `${duration ? Math.min(100, (position / duration) * 100) : 0}%` } as CSSProperties} className="video-line" />
}

/**
 * The app's controls, floating on the picture like any video player's, small or full screen (full screen shows only this
 * element's frame). They cover the whole picture, so no tap ever reaches the embedded player. While playing they fade;
 * a tap brings them back without pressing what was hidden under it. As on YouTube there are no skip buttons: a double tap
 * on either side skips (10 seconds unless chosen otherwise), holding the picture plays at 2×, and everything else is behind the settings button.
 */
/** How far one skip goes. */
const skipBy = () => p.useVideo.getState().skipBy
const SKIPS = /^(j|l|ArrowLeft|ArrowRight)$/i
/** How long YouTube shows its own buttons after a start or a jump (measured: 3.9 to 4.0 seconds), and a little more. */
const COVER_MS = 4300
/** Whether YouTube's own buttons may be on the picture: while it loads, and for a moment after every start or jump. */
function useTheirButtons() {
  const { status, id, jumped } = p.useVideo(useShallow((v) => ({ status: v.status, id: v.video?.id, jumped: v.jumped })))
  const waits = status === 'buffering' || status === 'loading'; const [on, setOn] = useState(true)
  useLayoutEffect(() => { if (waits) { setOn(true); return } if (status !== 'playing') { setOn(false); return } setOn(true); const t = setTimeout(() => setOn(false), COVER_MS); return () => clearTimeout(t) }, [waits, status, id, jumped])
  return on
}
/** For about three seconds after another caption language is put on, YouTube writes its name on the picture. */
function useNaming() {
  const n = p.useVideo((v) => v.relabelled), [seen, setSeen] = useState(n)
  useEffect(() => { const t = setTimeout(() => setSeen(n), COVER_MS); return () => clearTimeout(t) }, [n])
  return seen !== n
}
export function ScreenControls({ more, hasPrevious, onFull, onCollapse, full = false, turned = false, zoom }: { zoom?: Zoom; more: boolean; hasPrevious: boolean; onFull: () => void; onCollapse?: () => void; full?: boolean; turned?: boolean }) {
  // not the position: that changes every second, and redrawing all of this over the picture each time drops a frame
  const s = p.useVideo(useShallow((v) => ({ status: v.status, muted: v.muted, volume: v.volume, captions: v.captions, title: v.video?.title, asked: !!v.notice, jumped: v.jumped > 0 })))
  const playing = s.status === 'playing' || s.status === 'buffering' || s.status === 'loading'
  const [awake, setAwake] = useState(true); const timer = useRef<number | undefined>(undefined)
  const wake = useCallback(() => { setAwake(true); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setAwake(false), 3500) }, [])
  useEffect(() => { wake(); return () => window.clearTimeout(timer.current) }, [wake])
  const [locked, setLocked] = useState(false), [key, setKey] = useState(false), keyTimer = useRef<number | undefined>(undefined)
  useEffect(() => { if (!full) setLocked(false) }, [full])
  const showKey = () => { setKey(true); window.clearTimeout(keyTimer.current); keyTimer.current = window.setTimeout(() => setKey(false), 3000) }
  const shown = (awake || !playing) && !locked
  // YouTube's player draws its own spinner and pause button in the middle whenever a video starts or jumps, for about three seconds,
  // and that can't be switched off. For as long, the app's button stays exactly over it, so there is never a second one.
  // After a skip a pause button would look as if the video had stopped, so there a soft blur hides theirs instead.
  const theirs = useTheirButtons(), skipped = theirs && s.jumped && playing && !shown, cover = theirs && !skipped
  // YouTube's "10 seconds" bubble: it grows with each further skip on the same side. The controls make way for it.
  const [flash, setFlash] = useState<{ side: number; total: number } | null>(null); const flashTimer = useRef<number | undefined>(undefined), single = useRef<number | undefined>(undefined), still = useRef<{ x: number; y: number; until: number } | null>(null), mouse = useRef({ x: 0, y: 0 })
  useEffect(() => () => { window.clearTimeout(flashTimer.current); window.clearTimeout(single.current); window.clearTimeout(keyTimer.current) }, [])
  const bubble = useCallback((side: number) => {
    window.clearTimeout(timer.current); setAwake(false); still.current = { ...mouse.current, until: Date.now() + 900 }
    setFlash((f) => ({ side, total: (f && f.side === side ? f.total : 0) + skipBy() })); window.clearTimeout(flashTimer.current); flashTimer.current = window.setTimeout(() => setFlash(null), 800)
  }, [])
  // keys work without the pointer, so they bring the controls back too
  const [note, setNote] = useState(''); const noteTimer = useRef<number | undefined>(undefined)
  const tell = useCallback((t: string) => { setNote(t); window.clearTimeout(noteTimer.current); noteTimer.current = window.setTimeout(() => setNote(''), 1200) }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.('input:not([aria-label="Timeline"]),textarea,select,[role="dialog"]')) return
      if (full && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); const v = p.useVideo.getState(), to = Math.min(100, Math.max(0, (v.muted ? 0 : v.volume) + (e.key === 'ArrowUp' ? 5 : -5))); p.setVolume(to); tell(`Volume ${to}%`) }
      else if (SKIPS.test(e.key)) { if (!(e.target as HTMLElement).closest?.('input')) bubble(/^(l|ArrowRight)$/i.test(e.key) ? 1 : -1) }
      else if (e.key === '>' || e.key === '<') { const to = Math.min(2, Math.max(0.25, Math.round((p.useVideo.getState().rate + (e.key === '>' ? 0.25 : -0.25)) * 100) / 100)); p.setRate(to); tell(to === 1 ? 'Normal speed' : `Speed ${to}×`) }
      else if (/^[kmcnp0-9 ]$/i.test(e.key)) wake()
    }
    window.addEventListener('keydown', key); return () => { window.removeEventListener('keydown', key) }
  }, [full, wake, tell, bubble])
  const last = useRef({ at: 0, side: 0 }); const [settings, setSettings] = useState(false)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  // holding the picture plays at 2×, and letting go returns to the speed it had, as on YouTube
  const [fast, setFast] = useState(false), hold = useRef<{ t: number; x: number; y: number; back: number | null } | null>(null), wasHeld = useRef(false)
  const letGo = useCallback(() => { const h = hold.current; hold.current = null; if (!h) return; window.clearTimeout(h.t); if (h.back !== null) { p.setRate(h.back); setFast(false) } }, [])
  useEffect(() => letGo, [letGo])
  const press = (e: React.PointerEvent) => {
    letGo(); wasHeld.current = false
    if (!e.isPrimary || e.button || (e.target as HTMLElement).closest('button,input,select') || p.useVideo.getState().status !== 'playing') return
    const h = { t: 0, x: e.clientX, y: e.clientY, back: null as number | null }; hold.current = h
    h.t = window.setTimeout(() => { const v = p.useVideo.getState(); if (hold.current !== h || v.status !== 'playing' || v.rate >= 2) return; h.back = v.rate; wasHeld.current = true; p.setRate(2); setFast(true); window.clearTimeout(timer.current); setAwake(false) }, 500)
  }
  const moved = (e: React.PointerEvent) => {
    const h = hold.current; if (h && h.back === null && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 12) letGo()
    if (e.pointerType !== 'mouse') return
    // right after a skip a shaking hand doesn't bring the controls back, but going for a button does
    mouse.current = { x: e.clientX, y: e.clientY }; const s = still.current; if (!wasHeld.current && !(s && Date.now() < s.until && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 24)) wake()
  }
  const tap = (e: React.MouseEvent) => {
    e.stopPropagation(); if (wasHeld.current) { wasHeld.current = false; return } if (zoom?.took()) return
    if ((e.target as HTMLElement).closest('button,input,select')) { wake(); return }
    // turned sideways by the app, the picture's left-to-right runs down the screen
    const box = e.currentTarget.getBoundingClientRect(); const x = turned ? (box.height ? (e.clientY - box.top) / box.height : 0.5) : box.width ? (e.clientX - box.left) / box.width : 0.5
    const side = x < 0.35 ? -1 : x > 0.65 ? 1 : 0
    const twice = side !== 0 && side === last.current.side && e.timeStamp - last.current.at < 300
    last.current = { at: e.timeStamp, side }
    window.clearTimeout(single.current)
    const show = () => { if (shown && playing) { window.clearTimeout(timer.current); setAwake(false) } else wake() }
    if (twice) { p.seek(p.useVideo.getState().position + side * skipBy()); bubble(side) }
    // a tap at the side may be the first of two: nothing is shown until that is known
    else if (side) single.current = window.setTimeout(show, 300)
    else show()
  }
  // no shade over the picture (it visibly changed the video's colours); each button carries its own dark circle.
  // no backdrop blur: over a moving picture it has to be recomputed on every frame
  const round = 'grid shrink-0 place-items-center rounded-full bg-black/55 transition active:scale-90 disabled:opacity-35'
  const btn = cx(round, full ? 'h-11 w-11' : 'h-9 w-9')
  const queued = more || hasPrevious || full          // on the page, a video on its own shows neither: what is next is listed right under it
  const [seeking, setSeeking] = useState(false)
  const next = () => { if (seeking) return; setSeeking(true); void goTo(1).then((ok) => { if (!ok) tell('Nothing to play next') }).catch(() => undefined).finally(() => setSeeking(false)) }
  const icon = full ? 20 : 16, side = cx('transition-opacity duration-200', !shown && 'opacity-0')
  // swipe down on the picture to leave full screen, or to shrink the small player, and up for full screen, like YouTube
  const down = (e: React.TouchEvent) => { const t = e.touches[0]; swipe.current = e.touches.length > 1 || (e.target as HTMLElement).closest('input,select') ? null : { x: t.clientX, y: t.clientY } }
  const up = (e: React.TouchEvent) => {
    const a = swipe.current; swipe.current = null; if (!a || zoom?.took()) return
    const t = e.changedTouches[0]; const dx = t.clientX - a.x, dy = t.clientY - a.y
    const along = turned ? -dx : dy, across = turned ? dy : dx
    if (Math.abs(across) >= 70) return
    if (along > 90) (full ? onFull : onCollapse)?.(); else if (along < -90 && !full && onCollapse) onFull()
  }
  return (
    <>
    <div ref={zoom?.surface} data-testid="video-surface" onClick={tap} onTouchStart={down} onTouchEnd={up} onPointerDown={press} onPointerMove={moved} onPointerUp={letGo} onPointerCancel={letGo} onPointerLeave={letGo} onContextMenu={(e) => { if (hold.current || wasHeld.current) e.preventDefault() }} onKeyDown={(e) => { if (!SKIPS.test(e.key) || (e.target as HTMLElement).closest('input')) wake() }} onFocus={wake} className={cx('absolute inset-0 z-10 select-none overflow-hidden text-white', !full && onCollapse ? 'touch-manipulation sm:rounded-3xl [@media(min-height:560px)]:touch-none' : full ? 'touch-none' : 'touch-manipulation', !shown && 'cursor-none')}>
      <div aria-label="Video controls" role="group" className={cx('relative h-full transition-opacity duration-200', shown ? 'opacity-100' : 'pointer-events-none opacity-0')}>
        <div className={cx('absolute inset-x-0 top-0 flex items-center justify-end gap-2', full ? (turned ? 'px-[max(14px,env(safe-area-inset-top))] pt-[14px]' : 'px-[max(14px,env(safe-area-inset-left))] pt-[max(14px,env(safe-area-inset-top))]') : 'p-2')}>
          {full && <button className={btn} aria-label="Leave full screen" onClick={onFull}><ChevronDown size={icon + 4} /></button>}
          {!full && onCollapse && <button className={cx(btn, 'mr-auto')} aria-label="Collapse player" onClick={onCollapse}><ChevronDown size={icon + 4} /></button>}
          {full && <p className="min-w-0 flex-1 truncate text-[15px] font-medium drop-shadow">{s.title}</p>}
          {/* a phone has its own volume keys, and full screen has the arrow keys, as on YouTube */}
          {!full && <><button className={cx(btn, 'max-sm:hidden [@media(pointer:coarse)]:hidden')} aria-label={s.muted ? 'Unmute' : 'Mute'} onClick={p.toggleMute}>{s.muted ? <VolumeX size={icon} /> : <Volume2 size={icon} />}</button>
          <input type="range" aria-label="Video volume" min={0} max={100} value={s.muted ? 0 : s.volume} onChange={(e) => p.setVolume(Number(e.target.value))} className="hidden h-6 w-24 accent-[var(--accent)] sm:block [@media(pointer:coarse)]:!hidden" /></>}
          <button className={cx(btn, s.captions && 'ring-2 ring-accent')} aria-label="Captions" aria-pressed={s.captions} onClick={() => p.setCaptions(!s.captions)}><Captions size={icon} /></button>
          <button className={btn} aria-label="Settings" aria-haspopup="dialog" onClick={() => setSettings(true)}><Settings size={icon + 1} /></button>
        </div>
        <div className={cx('absolute inset-x-0 bottom-0', full ? (turned ? 'px-[max(14px,env(safe-area-inset-top))] pb-3 pt-8' : 'px-[max(14px,env(safe-area-inset-left))] pb-[max(12px,env(safe-area-inset-bottom))] pt-8') : 'px-3 pb-1 pt-4')}>
          <div className="flex items-center justify-between">
            {shown ? <TimeLabel /> : <span />}
            <span className="flex items-center gap-2">
              <button className={btn} aria-label={full ? 'Exit full screen' : 'Fullscreen'} onClick={onFull}>{full ? <Minimize size={icon} /> : <Maximize size={icon} />}</button>
            </span>
          </div>
          {shown ? <Timeline /> : <div className="h-6" />}
        </div>
      </div>
      {skipped && <span aria-hidden data-testid="skip-veil" className="pointer-events-none absolute left-1/2 top-1/2 -ml-8 -mt-8 h-16 w-16 rounded-full backdrop-blur-xl [mask-image:radial-gradient(closest-side,#000_82%,transparent)]" style={full ? { transform: 'translate(var(--px, 0), var(--py, 0)) scale(var(--pk, 1))' } : undefined} />}
      {/* zoomed in, YouTube's own button grows and moves with the picture; this lies over it when the app's can't follow to the edge */}
      {cover && full && <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 -ml-8 -mt-8 h-16 w-16 rounded-full bg-black" style={{ transform: 'translate(var(--px, 0), var(--py, 0)) scale(var(--pk, 1))' }} />}
      <div className={cx('pointer-events-none absolute inset-x-0 top-1/2 flex -translate-y-1/2 items-center justify-center [&>button]:pointer-events-auto', full ? 'gap-10 sm:gap-14' : 'gap-8 sm:gap-10', !shown && (cover ? '[&>button:not([data-main])]:!pointer-events-none' : '[&>button]:!pointer-events-none'))}>
        {queued && <button className={cx(btn, side)} aria-label="Previous video" disabled={!full && !hasPrevious} onClick={() => void goTo(-1)}><SkipBack size={icon} fill="currentColor" /></button>}
        {/* solid, unlike the others: YouTube draws its own play button and spinner in this very spot, and both would show. Its first one is bigger. */}
        <button data-main data-cover={cover} style={cover && full ? { transform: 'translate(var(--bx, 0), var(--by, 0)) scale(var(--bk, 1))' } : undefined} className={cx(round, '!bg-black transition-opacity duration-200', full ? 'h-20 w-20' : s.asked ? 'h-[76px] w-[76px]' : 'h-16 w-16', !shown && !cover && 'opacity-0')} aria-label={playing ? 'Pause video' : 'Play video'} onClick={() => (playing ? p.pause() : p.play())}>{s.status === 'buffering' || s.status === 'loading' ? <SongRing plain size={full ? 44 : 34} /> : playing ? <Pause size={full ? 36 : 24} fill="currentColor" /> : <Play size={full ? 36 : 24} fill="currentColor" className="ml-1" />}</button>
        {queued && <button className={cx(btn, side)} aria-label="Next video" disabled={!full && !more} onClick={next}>{seeking ? <SongRing plain size={icon + 2} /> : <SkipForward size={icon} fill="currentColor" />}</button>}
      </div>
      {fast && <span role="status" className="pointer-events-none absolute left-1/2 top-[10%] flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/65 px-4 py-1.5 text-[14px] font-medium">2× <FastForward size={15} fill="currentColor" /></span>}
      {note && <span role="status" className="pointer-events-none absolute left-1/2 top-[18%] -translate-x-1/2 rounded-full bg-black/65 px-4 py-1.5 text-[14px] font-medium">{note}</span>}
      {full && zoom?.label && <span role="status" data-testid="zoom-label" className="pointer-events-none absolute left-1/2 top-[18%] -translate-x-1/2 rounded-full bg-black/65 px-4 py-1.5 text-[14px] font-medium">{zoom.label}</span>}
      {flash && <div aria-hidden data-testid="seek-flash" className={cx('pointer-events-none absolute inset-y-0 grid w-1/3 place-items-center text-white', flash.side < 0 ? 'left-0' : 'right-0')}><span className="flex flex-col items-center gap-1 rounded-full bg-black/55 px-5 py-4 text-[13px] font-medium">{flash.side < 0 ? <RotateCcw size={22} /> : <RotateCw size={22} />}{flash.total} seconds</span></div>}
    </div>
    {locked && <div data-testid="screen-lock" onClick={(e) => { e.stopPropagation(); showKey() }} className="absolute inset-0 z-20 touch-none select-none">{key && <button onClick={(e) => { e.stopPropagation(); setLocked(false); setKey(false); wake() }} className="absolute bottom-[max(24px,env(safe-area-inset-bottom))] left-1/2 flex min-h-[48px] -translate-x-1/2 items-center gap-2 rounded-full bg-black/75 px-6 text-[15px] font-medium text-white"><LockKeyhole size={18} />Tap to unlock</button>}</div>}
    {settings && (full ? <VideoSettings inside onLock={() => { setLocked(true); showKey() }} onClose={() => setSettings(false)} /> : createPortal(<VideoSettings onClose={() => setSettings(false)} />, document.body))}
    </>
  )
}

/**
 * The one video player. Full size it works like YouTube's watch page: the picture stays at the top of the screen and only
 * what is under it scrolls. Collapsed it becomes a mini player above the tab bar. It is the same element in both shapes
 * (only its classes change), so collapsing never reloads or stops the video.
 */
export function Watch({ data }: { data: Data }) {
  const s = p.useVideo(useShallow((v) => ({ video: v.video, queue: v.queue, collectionId: v.collectionId, status: v.status, error: v.error, notice: v.notice, captions: v.captions, begun: v.begun, front: v.front, mini: v.mini, readyAt: v.status === 'ready' ? Math.floor(v.position) : 0 })))
  const host = useRef<HTMLDivElement>(null); const frame = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation(); const navigate = useNavigate()
  const onPage = pathname === '/streaming' || (/^\/streaming\/playlist\/[^/]+$/.test(pathname) && pathname !== '/streaming/playlist/new')
  // Where the browser has no full screen for this (an iPhone), or refuses it, the player covers the page itself: `filled`.
  const [isReal, setFull] = useState(false), [filled, setFilled] = useState(false), isFull = isReal || filled
  // The browser may refuse to turn the phone sideways. Then the player turns itself, so full screen is still landscape.
  const [noLock, setNoLock] = useState(false); const [upright, setUpright] = useState(false)
  useEffect(() => { const on = () => setUpright(window.innerHeight > window.innerWidth); on(); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on) }, [])
  const mini = s.mini || !onPage, setMini = (on: boolean) => p.useVideo.setState({ mini: on })
  const expand = () => { page.y = window.scrollY; setMini(false); if (!onPage) navigate('/streaming') }
  // going elsewhere shrinks it, and it stays small on coming back until it is tapped
  const was = useRef(onPage); useEffect(() => { if (was.current && !onPage) p.useVideo.setState({ mini: true }); was.current = onPage }, [onPage])
  // full size on the Streaming page, it takes the page's place; collapsing brings the page back where it was scrolled to
  const onStreaming = pathname === '/streaming', watchPage = onStreaming && !mini && !!s.video
  useLayoutEffect(() => {
    if (watchPage) { useStage.setState({ watching: true }); window.scrollTo(0, 0); return () => useStage.setState({ watching: false }) }
    const y = page.y; page.y = 0
    if (y && onStreaming) { const t = requestAnimationFrame(() => window.scrollTo(0, y)); return () => cancelAnimationFrame(t) }
  }, [watchPage])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const on = () => { const f = !!frame.current && document.fullscreenElement === frame.current; setFull(f); if (!f) setNoLock(false) }; document.addEventListener('fullscreenchange', on); return () => document.removeEventListener('fullscreenchange', on) }, [])
  useEffect(() => { if (host.current) p.attach(host.current); return () => p.detach() }, [])
  const playing = s.status === 'playing' || s.status === 'buffering' || s.status === 'loading'
  // captions sit at the player's bottom edge, which is trimmed away with YouTube's bars. It is shown only once those bars have gone.
  const theirs = useTheirButtons(), naming = useNaming(), bare = s.captions && s.status === 'playing' && !theirs && !naming
  const shape = useShape(s.video?.youtubeVideoId), tall = shape <= 1
  const at = s.queue.indexOf(s.video?.id ?? '')
  const more = at >= 0 && at < s.queue.length - 1
  const col = data.collections.find((c) => c.id === s.collectionId)
  const full = async () => {
    if (filled) { setFilled(false); setNoLock(false); return }
    if (document.fullscreenElement) { await document.exitFullscreen(); return }
    try { if (!document.fullscreenEnabled || !frame.current?.requestFullscreen) throw new Error('none'); await frame.current.requestFullscreen() } catch { setFilled(true) }
  }
  const latestFull = useRef(full); latestFull.current = full
  useEffect(() => { if (mini || !s.video) setFilled(false) }, [mini, s.video])
  useEffect(() => {
    if (!filled) return
    const root = document.documentElement, was = root.style.overflow; root.style.overflow = 'hidden'
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement).closest?.('[role="dialog"]')) { setFilled(false); setNoLock(false) } }
    window.addEventListener('keydown', key); return () => { root.style.overflow = was; window.removeEventListener('keydown', key) }
  }, [filled])
  // turning the phone on its side while watching fills the screen, and turning it back returns to the page
  useEffect(() => {
    const o = screen.orientation as ScreenOrientation | undefined; if (!watchPage || !o?.addEventListener || !window.matchMedia?.('(pointer: coarse)').matches) return
    let side = o.type.startsWith('landscape'), mine = false
    // already on its side when a video is opened: the page has no room for anything else, and its menu would lie over the picture
    if (side && !document.fullscreenElement && Math.min(window.screen.width, window.screen.height) < 600) { mine = true; setFilled(true) }
    const on = () => { const now = o.type.startsWith('landscape'); if (now === side) return; side = now; if (document.fullscreenElement) return; if (now && Math.min(window.screen.width, window.screen.height) < 600) { mine = true; setFilled(true) } else if (!now && mine) { mine = false; setFilled(false) } }
    o.addEventListener('change', on); return () => o.removeEventListener('change', on)
  }, [watchPage])
  const picture = useRef<HTMLDivElement>(null)
  // In full screen a phone turns sideways for an ordinary video and stays upright for one filmed upright, also when the next
  // one in the queue has the other shape. Where the browser can't turn it (desktop, iPhone) this does nothing. Leaving unlocks it.
  useEffect(() => {
    if (!isFull) return
    let gone = false; const coarse = window.matchMedia?.('(pointer: coarse)').matches
    const lock = (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> } | undefined)?.lock
    void (async () => { try { if (!lock) throw new Error('no lock'); await lock.call(screen.orientation, tall ? 'portrait' : 'landscape'); if (!gone) setNoLock(false) } catch { if (!gone) setNoLock(!!coarse) } })()
    return () => { gone = true }
  }, [isFull, tall])
  const turned = isFull && noLock && upright && !tall
  const zoom = useZoom({ on: isFull, picture, ratio: () => (tall ? shape : 16 / 9), turned, of: s.video?.id })
  const toggle = () => (playing ? p.pause() : p.play())
  useEffect(() => {
    if (!onPage) return
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input:not([type="range"]),textarea,select,[contenteditable="true"],[role="dialog"]') || e.metaKey || e.ctrlKey || e.altKey) return
      // a focused button keeps Space, and a slider the arrows; every other key still works after pressing one
      const el = e.target as HTMLElement; if ((e.key === ' ' && el.closest?.('button,a')) || (e.key.startsWith('Arrow') && el.closest?.('input'))) return
      const now = p.useVideo.getState(); const flip = () => (now.status === 'playing' || now.status === 'buffering' || now.status === 'loading' ? p.pause() : p.play())
      const run: Record<string, () => void> = {
        k: flip, ' ': flip, j: () => p.seek(now.position - now.skipBy), arrowleft: () => p.seek(now.position - now.skipBy), l: () => p.seek(now.position + now.skipBy), arrowright: () => p.seek(now.position + now.skipBy),
        m: p.toggleMute, f: () => void latestFull.current(), c: () => p.setCaptions(!now.captions), n: () => void goTo(1), p: () => void goTo(-1),
      }
      const fn = /^\d$/.test(e.key) ? () => { if (now.duration) p.seek((now.duration * Number(e.key)) / 10) } : run[e.key.toLowerCase()]
      if (fn) { e.preventDefault(); fn() }
    }
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key)
  }, [onPage])
  const status = s.readyAt ? `Ready at ${clock(s.readyAt)}` : STATUS[s.status]
  const small = 'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 active:scale-95 disabled:opacity-40'
  return (
    <section aria-label={mini ? 'Video mini player' : 'Video player'} className={mini ? !s.front ? 'hidden' : 'float-chrome bobo-in pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[56] flex justify-center px-3 lg:bottom-4 lg:left-60 lg:justify-end lg:px-6' : 'contents'}>
      <div className={mini ? 'pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-[22px] border border-line bg-bg p-2 shadow-lg' : 'contents'}>
        {/* Full size it sticks to the top of the screen, edge to edge on a phone. The boxes around it are "contents", so it sticks for the
            whole page. A screen too low to hold the picture and anything else (a phone on its side) lets it scroll. */}
        <div ref={frame} data-testid="video-frame" className={cx('grid place-items-center [&:fullscreen]:overflow-hidden [&:fullscreen]:bg-black [&:fullscreen]:pt-0', filled ? 'fixed inset-0 z-[80] overflow-hidden bg-black' : mini ? 'relative w-20 shrink-0 bg-transparent sm:w-28' : cx('relative z-20 -mx-3.5 pt-[env(safe-area-inset-top)] sm:mx-auto sm:w-full sm:max-w-2xl [@media(min-height:560px)]:sticky [@media(min-height:560px)]:top-0', tall ? 'bg-black sm:rounded-3xl [&:fullscreen]:rounded-none' : 'bg-bg'), watchPage && !filled && '-mt-4 sm:mt-0')}>
          {/* Normally this wrapper does not exist as a box. Turned by the app, it is a landscape screen laid on its side. */}
          <div data-testid="turned-stage" className={turned ? 'absolute left-full top-0 grid origin-top-left place-items-center' : 'contents'} style={turned ? { width: '100dvh', height: '100vw', transform: 'rotate(90deg)' } : undefined}>
          {/* While playing, taps go to the app (pause) instead of waking the embedded player's own interface. */}
          {/* An upright video gets an upright box: taller than usual on the page, as big as the screen allows in full screen. */}
          <div ref={picture} data-testid="video-picture" onClick={() => { if (mini) expand(); else if (playing) p.pause() }} style={tall && !mini ? { aspectRatio: shape, width: isFull ? `min(100vw, ${100 * shape}dvh)` : `min(100%, calc(min(max(56svh, 356px), 100vw) * ${shape}))` } : undefined} className={cx('relative aspect-video w-full overflow-hidden bg-black [&_iframe]:h-full [&_iframe]:w-full', mini ? 'cursor-pointer rounded-xl' : tall ? '' : isFull ? (turned ? '!w-[min(100dvh,177.78vw)]' : '!w-[min(100vw,177.78dvh)]') : 'sm:rounded-3xl', playing && 'cursor-pointer [&_iframe]:pointer-events-none')}>
            {/* The owner of this app chose to trim the embed's title and bottom bars: the player is taller than the frame (half a
                frame, at least 72px, above and below) and only the middle shows. It is kept no taller than that, because a bigger
                player costs more to draw. YouTube's terms don't allow this; use `top-0 h-full` always to undo it.
                Captions are drawn at the player's bottom edge, so with them on the whole player is shown while YouTube's own bars are away. */}
            <div ref={host} data-testid="video-host" data-bare={bare} className={cx('absolute inset-x-0', bare ? 'top-0 h-full' : '-top-[max(50%,72px)] h-[calc(100%_+_2_*_max(50%,72px))]')} />
            {/* small, the still picture also hides YouTube's own play button: the mini player has one beside it */}
            {s.video && ((!s.begun && !s.notice && !s.error) || s.status === 'ended' || (mini && s.status === 'paused')) && (
              <img src={tall ? ownPicture(s.video.youtubeVideoId) : lib.thumb(s.video).replace('mqdefault', 'hq720')} onError={(e) => { const small = lib.thumb(s.video!); if (e.currentTarget.src !== small) e.currentTarget.src = small }} onClick={(e) => { if (!mini) { e.stopPropagation(); p.play() } }} alt="" className="absolute inset-0 h-full w-full cursor-pointer object-cover" />
            )}
            {s.error && s.video && !mini && (
              <div role="alert" className="absolute inset-0 grid place-items-center overflow-y-auto p-3 text-center text-white">
                <button aria-label="Collapse player" onClick={() => setMini(true)} className="absolute left-2 top-2 z-10 grid h-9 w-9 place-items-center rounded-full bg-black/55"><ChevronDown size={20} /></button>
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
          {(isFull || !mini) && s.video && (isFull || !s.error) && <ScreenControls key={s.video.id} zoom={zoom} full={isFull} turned={turned} more={more} hasPrevious={at > 0} onFull={() => void full()} onCollapse={() => setMini(true)} />}
          </div>
        </div>
        {mini ? <>
          <button onClick={expand} aria-label="Open full video player" className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-medium">{s.video?.title}</span><span role="status" className="block truncate text-xs text-muted">{status}</span></button>
          <button className={small} aria-label={playing ? 'Pause video' : 'Play video'} onClick={toggle}>{playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}</button>
          {more && <button className={cx(small, 'max-[419px]:hidden')} aria-label="Next video" onClick={() => void p.step(1)}><SkipForward size={17} /></button>}
          <button className={small} aria-label="Close video" onClick={p.stop}><X size={17} /></button>
        </> : null}
      </div>
      {!mini && <div className="mx-auto mb-5 w-full max-w-2xl">
        <div className="mt-3 flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="line-clamp-2 break-words text-[17px] font-semibold leading-snug">{s.video?.title}</h2>
            {col && <p className="mt-0.5 truncate text-[12.5px] text-muted">{col.name} · {at + 1} of {s.queue.length}</p>}
            <span role="status" className="sr-only">{status}</span>
          </div>
          {s.video && onStreaming && <button onClick={() => openSheet('menu', s.video!.id)} aria-label="Video options" className="-mr-2 -mt-1.5 grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><MoreVertical size={19} /></button>}
        </div>
      {s.notice && <p role="status" className="mt-3 text-sm text-muted">{s.notice}</p>}
      {s.queue.length > 1 && <div className="mt-4">
        <div className="mb-1 flex items-center gap-2 text-sm"><span className="flex-1 font-semibold">Queue</span><Button onClick={p.shuffleQueue}>Shuffle</Button><Button onClick={p.clearQueue}>Clear queue</Button></div>
        <ol aria-label="Queue" className="max-h-56 space-y-1 overflow-y-auto">{s.queue.map((id, i) => { const v = data.videos.find((x) => x.id === id); return v ? <li key={id} className={cx('flex items-center rounded-xl', i === at ? 'bg-accent/15 font-medium' : 'hover:bg-surface-2')}>
          <button onClick={() => void p.openVideo(id, { autoplay: true })} className="min-w-0 flex-1 truncate px-3 py-2 text-left text-sm">{i + 1}. {v.title}</button>
          <button aria-label={`Move ${v.title} earlier`} disabled={i === 0} onClick={() => p.moveQueued(id, -1)} className="p-1.5 text-muted disabled:opacity-30"><ArrowUp size={15} /></button>
          <button aria-label={`Move ${v.title} later`} disabled={i === s.queue.length - 1} onClick={() => p.moveQueued(id, 1)} className="p-1.5 text-muted disabled:opacity-30"><ArrowDown size={15} /></button>
          <button aria-label={`Remove ${v.title} from queue`} disabled={i === at} onClick={() => p.removeQueued(id)} className="p-1.5 text-muted disabled:opacity-30"><X size={15} /></button>
        </li> : null })}</ol>
      </div>}
      {watchPage && s.video && <Related key={s.video.id} video={s.video} saved={data.videos} />}
      </div>}
    </section>
  )
}

const Grid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-x-2.5 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 lg:gap-x-3">{children}</div>
const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="mb-7"><h2 className="mb-3 text-lg font-semibold">{title}</h2>{children}</section>

const HOW = [['youtube', 'YouTube link'], ['file', 'From this device'], ['link', 'Direct link']] as const
function AddVideo({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [how, setHow] = useState<(typeof HOW)[number][0]>('youtube'); const [allowed, setAllowed] = useState(false); const pick = useRef<HTMLInputElement>(null)
  const [url, setUrl] = useState(''); const [title, setTitle] = useState(''); const [category, setCategory] = useState<VideoCategory>('other'); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg('')
    if (how === 'link') {
      const r = await lib.addLink(url, { allowed, title, category }); setBusy(false)
      if (!r.ok) { setMsg(r.error); return }
      setUrl(''); setTitle(''); setAllowed(false); setMsg(r.duplicate ? `“${r.video.title}” is already saved.` : `Saved “${r.video.title}”. Choose Download from its menu to keep it on this device.`); return
    }
    const r = await lib.addFromUrl(url, { category, title })
    setBusy(false)
    if (!r.ok) { setMsg(r.error); return }
    setUrl(''); setTitle('')
    setMsg(r.kind === 'playlist' ? `Imported ${r.added}, already saved ${r.existing}, without a title (possibly unavailable) ${r.untitled}.` : r.duplicate ? `“${r.video.title}” is already saved.` : r.titled ? `Saved “${r.video.title}”.` : 'Saved, but the title couldn’t be fetched. Rename it from its menu.')
  }
  const files = async (l: File[]) => {
    if (!l.length) return; setBusy(true); setMsg('')
    const { videos, skipped } = await lib.addFiles(l, category); setBusy(false)
    if (!videos.length) { setMsg('That isn’t a video Hobbay knows. Choose a video file, such as MP4, WebM or MKV.'); return }
    if (videos.length === 1 && !skipped) { onClose(); openSheet('save', videos[0].id); return }
    setMsg(`Added ${videos.length} video${videos.length === 1 ? '' : 's'}${skipped ? `, left out ${skipped} that ${skipped === 1 ? 'isn’t a video' : 'aren’t videos'}` : ''}. Choose Download from a video’s menu to keep it.`)
  }
  const kind = <label className="block text-sm">Category<select value={category} onChange={(e) => setCategory(e.target.value as VideoCategory)} className={field}><option value="other">Other</option><option value="movie">Movie</option><option value="serial">Serial</option></select></label>
  return (
    <Modal open={open} onClose={() => { setMsg(''); onClose() }} title="Add video">
      <div className="mb-4"><Segmented label="Where the video comes from" value={how} onChange={(v) => { setHow(v); setMsg('') }} options={HOW.map(([value, label]) => ({ value, label }))} /></div>
      {how === 'file' ? <div className="space-y-3">
        {kind}
        <Button variant="primary" disabled={busy} onClick={() => pick.current?.click()}>{busy ? 'Reading…' : 'Choose videos'}</Button>
        <input ref={pick} type="file" multiple accept="video/*,.mkv" aria-label="Videos from this device" className="hidden" onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; void files(l) }} />
        <p className="text-sm text-muted">Choosing a video doesn’t copy or send it. You decide next where to keep it.</p>
        {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
      </div> : <form onSubmit={submit} className="space-y-3">
        <label className="block text-sm">{how === 'link' ? 'Link to the video file' : 'Video or playlist link'}<input value={url} onChange={(e) => setUrl(e.target.value)} className={field} placeholder={how === 'link' ? 'https://…/my-video.mp4' : 'https://youtu.be/…'} required /></label>
        {how !== 'link' && <p className="text-[13px] text-muted">YouTube videos are watch online only. To download a video, <button type="button" onClick={() => setHow('file')} className="text-ink underline underline-offset-2">choose a file from this device</button>.</p>}
        <label className="block text-sm">Title (optional)<input value={title} onChange={(e) => setTitle(e.target.value)} className={field} /></label>
        {kind}
        {how === 'link' && <label className="flex items-start gap-2.5 text-sm"><input type="checkbox" checked={allowed} onChange={(e) => setAllowed(e.target.checked)} className="mt-0.5" required /><span>I own this video, or its owner or licence allows me to download it.</span></label>}
        <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add'}</Button>
        {msg && <p role="status" className="text-sm text-muted">{msg}</p>}
      </form>}
    </Modal>
  )
}

const Item = ({ icon, children, onClick, disabled, note, danger }: { icon: ReactNode; children: ReactNode; onClick: () => void; disabled?: boolean; note?: string; danger?: boolean }) => <button disabled={disabled} onClick={onClick} className={cx('flex min-h-[46px] w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[15px] transition hover:bg-surface-2 disabled:hover:bg-transparent', disabled && 'text-muted', danger && 'text-bad')}><span className="shrink-0">{icon}</span><span className="min-w-0">{children}{note && <span className="block text-[12.5px] text-muted">{note}</span>}</span></button>
function VideoMenu({ v, data, onClose, onPlay }: { v: Video; data: Data; onClose: () => void; onPlay: (id: string) => void }) {
  const entry = data.history.find((h) => h.videoId === v.id), copy = useCopy(v.id), cloud = useInCloud(v), [edit, setEdit] = useState(false), [cols, setCols] = useState(false), dest = useApp((s) => s.settings.streamDest)
  const yt = isYouTube(v), stop = cannotPlay(v, copy), listed = lib.inMyList(data.collections, v.id), done = copy?.status === 'completed', going = !!copy && busy(copy), can = canDownload(v), up = canUpload(v, copy), others = data.collections.filter((c) => c.name !== lib.MY_LIST), inside = others.filter((c) => c.items.some((i) => i.videoId === v.id)), left = !!entry?.positionSec && !entry.completed, watching = useStage((x) => x.watching), [shared, setShared] = useState<'' | 'copied' | 'refused'>('')
  const shareIt = async () => {
    if (typeof navigator.share === 'function') { try { await navigator.share({ title: v.title, url: v.sourceUrl }) } catch { /* closed without sharing */ } return }
    try { await navigator.clipboard.writeText(v.sourceUrl); setShared('copied') } catch { setShared('refused') }
  }
  const queueIt = (next: boolean) => { onClose(); void p.enqueue(v.id, next).then((r) => { if (r !== 'opened') useApp.getState().notify({ title: r === 'current' ? 'This video is playing now' : r === 'already' ? 'Already in the queue' : next ? 'Plays next' : 'Added to the queue', body: v.title, kind: r === 'added' ? 'success' : 'info' }) }) }
  const save = () => { if (done) { openSheet('save', v.id); return } if (dest === 'device' && can.ok) onClose(); startSave(v, () => openSheet('save', v.id)) }
  const cloudOwn = v.source === 'cloud'
  return (
    <Modal open onClose={onClose} title="Video options">
      <p className="-mt-3 mb-2 line-clamp-2 text-sm text-muted">{v.title}</p>
      {/* while watching, the page's own ⋮ is out of sight, so the ways to your videos are here too */}
      {watching && <nav aria-label="Your videos" className="mb-2 grid grid-cols-4 gap-1.5 border-b border-line pb-3">{(['history', 'library', 'later', 'downloads'] as const).map((t) => { const I = ICONS[t]; return <button key={t} onClick={() => { onClose(); visit(t) }} className="flex min-w-0 flex-col items-center gap-1.5 rounded-xl bg-surface-2 px-1 py-3 text-center text-[12px] font-medium leading-tight transition hover:bg-surface-3 active:scale-95"><I size={20} />{nameOf(t)}</button> })}</nav>}
      <div>
        <Item icon={<Play size={18} />} disabled={!!stop} note={stop ?? undefined} onClick={() => { onClose(); onPlay(v.id) }}>{left ? 'Resume' : 'Play'}</Item>
        {yt ? <><Item icon={<Download size={18} />} disabled note={NOT_SUPPORTED} onClick={() => {}}>Can’t be downloaded</Item>
          <Item icon={<Search size={18} />} note="Bobo searches the web and downloads one only if its owner allows it" onClick={() => { onClose(); p.pause(); void useChat.getState().send(`Download ${filmOf(v.title)} movie`); useChat.getState().setView('panel') }}>Find a copy I may download</Item></>
          : done ? <><Item icon={<HardDriveDownload size={18} />} disabled note={`${bytes(copy.size)} on this device`} onClick={() => {}}>Downloaded</Item>{!cloud && !cloudOwn && <Item icon={<Cloud size={18} />} disabled={!up.ok} note={up.why} onClick={() => openSheet('save', v.id)}>Save to My Cloud</Item>}<Item icon={<Trash2 size={18} />} onClick={() => { void askDeleteCopy(copy).then((ok) => { if (ok) onClose() }) }}>Delete downloaded copy</Item></>
            : going ? <Item icon={<Download size={18} />} note={`${STATE[copy.status]}${copy.size ? ` · ${share(copy.got, copy.size)}%` : ''}`} onClick={() => { onClose(); location.hash = '#/streaming?tab=downloads' }}>See the download</Item>
              : <Item icon={<Download size={18} />} disabled={!can.ok && !up.ok && v.source !== 'file'} note={!can.ok && !up.ok && v.source !== 'file' ? can.why : undefined} onClick={save}>Download</Item>}
        <Item icon={listed ? <Check size={18} /> : <Plus size={18} />} onClick={() => void lib.setMyList(v.id, !listed)}>{listed ? 'Remove from My List' : 'Add to My List'}</Item>
        {yt && <Item icon={shared === 'copied' ? <Check size={18} /> : <Share2 size={18} />} onClick={() => void shareIt()}>{shared === 'copied' ? 'Link copied' : 'Share'}</Item>}
        {shared === 'refused' && <label className="mb-1 block pl-11 pr-3 text-[12.5px] text-muted">Copying was not allowed. Copy the link from here:<input readOnly value={v.sourceUrl} onFocus={(e) => e.target.select()} className={field} /></label>}
        {watching && <Item icon={<Search size={18} />} onClick={() => { onClose(); page.y = 0; openSearch(); p.useVideo.setState({ mini: true }) }}>Search videos</Item>}
        <Item icon={<Info size={18} />} onClick={() => openSheet('details', v.id)}>View details</Item>
        <Item icon={<FolderPlus size={18} />} onClick={() => setCols(!cols)}>Add to collection</Item>
        {cols && <fieldset className="mb-1 pl-11 text-sm"><legend className="sr-only">Collections</legend>{others.map((c) => <label key={c.id} className="flex items-center gap-2 py-1.5"><input type="checkbox" checked={c.items.some((i) => i.videoId === v.id)} onChange={(e) => void (e.target.checked ? lib.addToCollection(c.id, v.id) : lib.removeFromCollection(c.id, v.id))} />{c.name}</label>)}
          <div className="flex flex-wrap gap-2 py-1">{lib.DEFAULT_COLLECTIONS.slice(1).filter((n) => !data.collections.some((c) => c.name === n)).map((n) => <Button key={n} onClick={() => void lib.createCollection(n, 'custom').then((c) => lib.addToCollection(c.id, v.id))}>Add to {n}</Button>)}<Button icon={<Plus size={14} />} onClick={() => void askText('New collection', { yes: 'Create', placeholder: 'Name' }).then((n) => { if (n?.trim()) void lib.createCollection(n, 'custom').then((c) => lib.addToCollection(c.id, v.id)) })}>New collection</Button></div></fieldset>}
        {inside.map((c) => <Item key={c.id} icon={<X size={18} />} onClick={() => void lib.removeFromCollection(c.id, v.id)}>Remove from “{c.name}”</Item>)}
        <Item icon={<MoreHorizontal size={18} />} onClick={() => setEdit(!edit)}>More</Item>
      </div>
      {edit && <div className="mt-2 space-y-3 border-t border-line pt-3">
        <label className="block text-sm">Title<input defaultValue={v.title} onBlur={(e) => void lib.updateVideo(v.id, { title: e.target.value })} className={field} /></label>
        <label className="block text-sm">Category<select defaultValue={v.category} onChange={(e) => void lib.updateVideo(v.id, { category: e.target.value as VideoCategory })} className={field}><option value="other">Other</option><option value="movie">Movie</option><option value="serial">Serial</option></select></label>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void lib.setWatched(v.id, !entry?.completed)} icon={<Check size={14} />}>{entry?.completed ? 'Mark unwatched' : 'Mark watched'}</Button>
          <Button onClick={() => queueIt(true)}>Play next</Button>
          <Button onClick={() => queueIt(false)}>Add to queue</Button>
          {entry && <Button onClick={() => void lib.removeEntry(v.id)}>Remove from history</Button>}
          {entry && !entry.completed && !entry.hidden && <Button onClick={() => void lib.hideFromContinue(v.id)}>Remove from Continue Watching</Button>}
          {!cloudOwn && <Button variant="danger" onClick={() => { void askConfirm(`Delete “${v.title}”?`, { body: `It is removed from your library.${copy?.got ? ` Its copy on this device (${bytes(copy.got)}) is deleted too.` : ''}${cloud ? ' The copy in My Cloud stays.' : ''}${v.source === 'file' ? ' Your original file is not touched.' : ''}`, yes: 'Delete', danger: true }).then((ok) => { if (ok) { if (p.useVideo.getState().video?.id === v.id) p.stop(); void lib.deleteVideo(v.id).finally(onClose) } }) }}>Delete video</Button>}
        </div>
        {cloudOwn && <p className="text-[13px] text-muted">This video is kept in <Link to="/cloud?v=videos" className="text-accent underline">My Cloud</Link>, where it can be deleted.</p>}
      </div>}
    </Modal>
  )
}

/** One card with the save sheet, the details and the ⋯ menu for whichever video was chosen. */
function Sheets({ data, onPlay }: { data: Data; onPlay: (id: string, fromCollection?: string) => void }) {
  const { menu, details, save } = useSheets(), of = (id: string | null) => data.videos.find((v) => v.id === id), m = of(menu), d = of(details), s = of(save)
  useEffect(() => leaveSheets, [])
  return <>{m && <VideoMenu key={m.id} v={m} data={data} onClose={closeSheets} onPlay={onPlay} />}{d && <Details key={d.id} v={d} data={data} onClose={closeSheets} onPlay={(id, c) => { closeSheets(); onPlay(id, c) }} />}{s && <SaveTo key={s.id} v={s} onClose={closeSheets} />}</>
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
          <Button variant="primary" disabled={!c.items.length} onClick={() => onOpen((c.items.find((i) => !byId.get(i.videoId)?.blocked) ?? c.items[0]).videoId, true, c)}>Play all</Button>
          <Button disabled={!next} onClick={() => next && onOpen(next, false, c)}>{c.type === 'serial' ? 'Next episode' : 'Continue'}</Button>
          <Button onClick={() => setAdding(true)} icon={<Plus size={14} />}>Add videos</Button>
          {c.items.length > 0 && <select aria-label="Cover image" value={c.coverVideoId ?? ''} onChange={(e) => void lib.saveCollection({ ...c, coverVideoId: e.target.value || undefined })} className="h-10 max-w-[12rem] rounded-full bg-surface-2 px-3 text-sm"><option value="">Cover: first video</option>{c.items.map((i) => <option key={i.videoId} value={i.videoId}>{byId.get(i.videoId)?.title}</option>)}</select>}
          <Button variant="danger" onClick={() => { void askConfirm(`Delete the collection “${c.name}”?`, { body: 'The videos stay in your library.', yes: 'Delete', danger: true }).then((ok) => { if (ok) { void lib.deleteCollection(c.id); onBack() } }) }}>Delete collection</Button>
        </div>
      </div>
      <ul aria-label="Videos in collection" className="mt-4 space-y-2">
        {c.items.map((it, i) => {
          const v = byId.get(it.videoId); if (!v) return null
          const e = data.history.find((h) => h.videoId === v.id)
          return (
            <li key={v.id} className="card flex flex-wrap items-center gap-2 !p-2">
              <button onClick={() => onOpen(v.id, false, c)} className="flex min-w-0 flex-1 basis-52 items-center gap-3 text-left"><img src={lib.thumb(v)} alt="" className="h-12 w-20 shrink-0 rounded-lg object-cover" /><span className="min-w-0"><span className="line-clamp-2 break-words text-sm font-medium">{v.title}</span><span className="text-xs text-muted">{e?.completed ? 'Watched' : e?.positionSec ? `At ${clock(e.positionSec)}` : 'Unwatched'}{c.lastVideoId === v.id ? ' · last watched' : ''}</span></span><Where v={v} className="ml-auto shrink-0" /></button>
              {c.type === 'serial' && <span className="flex items-center gap-3 text-xs text-muted max-sm:basis-full"><label className="flex items-center gap-1.5">Season<input aria-label={`Season of ${v.title}`} type="number" min={1} placeholder="S" key={`s${it.season}`} defaultValue={it.season} onBlur={(ev) => num(v.id, 'season', ev.target.value)} className={cx(small, 'w-14 text-ink')} /></label><label className="flex items-center gap-1.5">Episode<input aria-label={`Episode number of ${v.title}`} type="number" min={1} placeholder="Ep" key={`e${it.episode}`} defaultValue={it.episode} onBlur={(ev) => num(v.id, 'episode', ev.target.value)} className={cx(small, 'w-16 text-ink')} /></label></span>}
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

const SECTIONS: [Tab, string][] = [['home', 'Home'], ['library', 'Saved videos'], ['downloads', 'Downloads'], ['mylist', 'My List'], ['later', 'Watch Later'], ['favourites', 'Favourite Videos'], ['serials', 'My Serials'], ['movies', 'My Movies'], ['playlists', 'My Playlists'], ['history', 'History']]
const ICONS: Record<Tab, typeof House> = { home: House, history: HistoryIcon, library: Bookmark, later: Clock, downloads: Download, mylist: ListPlus, favourites: Heart, playlists: ListVideo, movies: Clapperboard, serials: Tv }
/** The ⋮ menu's order, as YouTube groups them: what is yours first, then the collections. */
const GROUPS: [string, Tab[]][] = [['You', ['history', 'library', 'later', 'downloads', 'mylist', 'favourites']], ['Collections', ['playlists', 'movies', 'serials']]]
const nameOf = (t: Tab) => SECTIONS.find(([x]) => x === t)![1]
/** Leaves the big player small and shows a section. */
const visit = (t: Tab) => { page.y = 0; useStage.setState({ searching: false }); p.useVideo.setState({ mini: true }); location.hash = `#/streaming?tab=${t}` }
const TYPES: Record<'serials' | 'movies' | 'playlists', CollectionType[]> = { serials: ['serial'], movies: ['movie'], playlists: ['playlist', 'custom'] }
const LISTS: Partial<Record<Tab, [string, string]>> = { mylist: [lib.MY_LIST, 'Choose “Add to My List” from a video’s ⋯ menu.'], later: ['Watch Later', 'Open a video’s menu, then “Add to collection”, and choose Watch Later.'], favourites: ['Favourite Videos', 'Open a video’s menu, then “Add to collection”, and choose Favourite Videos.'] }

function LibraryTab({ data, cards, filter, setFilter, q, setQ }: { data: Data; cards: (v: Video[]) => ReactNode; filter: Filter; setFilter: (f: Filter) => void; q: string; setQ: (q: string) => void }) {
  const copies = useOffline((s) => s.list).filter(mine), files = useCloud((s) => s.files), ids = new Set(files.filter((f) => !f.trashedAt).map((f) => f.id)), l = filtered(filter, { ...data, copies }, (v) => !!v.cloudId && ids.has(v.cloudId)), found = q.trim() ? lib.searchLibrary(l, data.collections, q) : l
  return (
    <>
      <input type="search" aria-label="Search your library" placeholder="Title, collection, season 1 episode 2, genre…" value={q} onChange={(e) => setQ(e.target.value)} className={cx(field, 'mb-3 !rounded-md !py-2.5')} />
      <div role="radiogroup" aria-label="Show" className="hide-scrollbar -mx-3.5 mb-5 flex gap-1.5 overflow-x-auto px-3.5 sm:mx-0 sm:flex-wrap sm:px-0">{FILTERS.map(([id, label]) => <button key={id} role="radio" aria-checked={filter === id} onClick={() => setFilter(id)} className={cx('h-9 shrink-0 whitespace-nowrap !rounded-md px-3 text-[13.5px] font-medium', filter === id ? '!bg-white !text-black' : 'text-muted hover:text-ink')}>{label}</button>)}</div>
      {found.length ? cards(found) : <Empty title={q.trim() ? 'No saved video matches' : 'Nothing here yet'}>{q.trim() ? 'Try another word, or another filter.' : filter === 'offline' ? 'Videos you download to this device appear here.' : filter === 'cloud' ? 'Videos in My Cloud appear here when you’re signed in.' : filter === 'local' ? 'Add a video from this device to see it here.' : 'Videos appear here as soon as there are any.'}</Empty>}
    </>
  )
}

export default function Streaming() {
  useCinema(); useCloudLibrary()
  const settings = useApp((s) => s.settings); const data = useData(); const watching = p.useVideo((s) => !!s.video && isYouTube(s.video))
  const navigate = useNavigate(); const { state: navState, search: where } = useLocation()
  const [params, setParams] = useSearchParams(); const tab = (params.get('tab') ?? 'home') as Tab; const filter = (FILTERS.some(([f]) => f === params.get('f')) ? params.get('f') : 'all') as Filter
  const [q, setQ] = useState(''); const searching = useStage((s) => s.searching), ask = useStage((s) => s.ask), covered = useStage((s) => s.watching); const setSearching = (on: boolean) => useStage.setState({ searching: on }); const [more, setMore] = useState(false); const muted = p.useVideo((s) => s.muted); const volume = p.useVideo((s) => s.volume); const [adding, setAdding] = useState(false); const openId = params.get('c'); const [name, setName] = useState('')
  const openCollection = (id: string) => navigate({ search: `?tab=${tab}&c=${encodeURIComponent(id)}` }, { state: { fromList: true } })
  const closeCollection = () => { if ((navState as { fromList?: boolean } | null)?.fromList) navigate(-1); else setParams({ tab }, { replace: true }) }
  const viewing = data?.collections.find((c) => c.id === openId)
  usePagePublish('collection', viewing ? { entity: { type: 'collection', id: viewing.id, name: viewing.name } } : null)
  // being sent to a section or a search (a link, or the assistant) means wanting to see it, so the player makes room
  useLayoutEffect(() => { if (where) p.useVideo.setState({ mini: true }) }, [where])
  const copies = useOffline((s) => s.list).filter((r) => mine(r) && r.status === 'completed').length
  useLayoutEffect(() => setQ(''), [tab])
  useEffect(() => { if (tab === 'history') void p.save() }, [tab])               // what is playing right now belongs in it too
  useEffect(() => () => useStage.setState({ searching: false }), [])
  if (!settings.streamingEnabled) return <Navigate to="/music" replace />
  if (!data) return null
  const byId = new Map(data.videos.map((v) => [v.id, v])); const entry = (id: string) => data.history.find((h) => h.videoId === id)
  const openVideo = (id: string, autoplay = false, c?: VideoCollection) => {
    const v = byId.get(id)
    if (v && cannotPlay(v, copyOf(id))) { openSheet('details', id); return }                       // its details say why, and what helps
    const file = !!v && !isYouTube(v)
    page.y = window.scrollY
    void p.openVideo(id, { autoplay: autoplay || file, queue: c?.items.map((i) => i.videoId), collectionId: c?.id })
  }
  // Choosing a new video plays it; one that was left part-way waits at that point for you to press play.
  const choose = (id: string) => { const e = entry(id); openVideo(id, !e || e.completed || !e.positionSec) }
  const cards = (videos: Video[]) => <Grid>{videos.map((v) => <VideoCard key={v.id} v={v} entry={entry(v.id)} onOpen={() => choose(v.id)} />)}</Grid>
  const pickVideos = (ids: string[]) => ids.map((id) => byId.get(id)).filter(Boolean) as Video[]
  const watched = pickVideos(data.history.map((h) => h.videoId))
  const section = tab === 'serials' || tab === 'movies' || tab === 'playlists' ? tab : null
  const opened = data.collections.find((c) => c.id === openId)
  const categoryVideos = section && section !== 'playlists' ? data.videos.filter((v) => v.category === (section === 'serials' ? 'serial' : 'movie')) : []
  const showSearch = searching || !!params.get('q')
  const row = 'flex min-h-[44px] w-full items-center justify-between rounded-xl px-3 text-left text-sm'
  const go = (t: Tab) => { setQ(''); setParams(t === 'home' ? {} : { tab: t }, { replace: true }); setMore(false) }
  const inName = (n: string) => data.collections.find((c) => c.name === n)?.items.length ?? 0, kinds = (t: 'serials' | 'movies' | 'playlists') => data.collections.filter((c) => TYPES[t].includes(c.type)).length
  const count = (t: Tab) => (t === 'history' ? watched.length : t === 'library' ? data.videos.length : t === 'downloads' ? copies : t === 'home' ? 0 : t === 'later' || t === 'mylist' || t === 'favourites' ? inName(LISTS[t]![0]) : kinds(t))
  const entryRow = (t: Tab) => { const I = ICONS[t], n = count(t); return <button key={t} aria-label={nameOf(t)} aria-current={tab === t ? 'page' : undefined} onClick={() => go(t)} className={cx(row, 'gap-3.5 text-[15px]', tab === t ? 'bg-accent/15 font-medium' : 'hover:bg-surface-2')}><I size={20} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{nameOf(t)}</span>{tab === t ? <Check size={16} /> : n > 0 && <span className="text-[13px] tabular-nums text-muted">{n}</span>}</button> }
  const list = LISTS[tab], listed = list && data.collections.find((c) => c.name === list[0]), inList = pickVideos(listed?.items.map((i) => i.videoId) ?? [])
  const showCollection = (c: VideoCollection) => navigate(c.type === 'playlist' || c.type === 'custom' ? `/streaming/playlist/${c.id}` : `/streaming?tab=${c.type === 'serial' ? 'serials' : 'movies'}&c=${encodeURIComponent(c.id)}`, { state: { fromList: true } })
  const closeSearch = () => { setSearching(false); if (params.get('q')) setParams({}, { replace: true }) }
  return (
    <>
    {/* Under a full size video the page waits, exactly as it was left. */}
    <div className={covered ? 'hidden' : ''}>
      {!showSearch && <header className="relative z-10 mb-4 flex items-center gap-2">
        <Link to="/music" aria-label="Back to Music" className={cx(round, '!h-10 !w-10')}><ArrowLeft size={18} /></Link>
        <h1 className="min-w-0 flex-1 truncate text-[24px] font-bold tracking-tight sm:text-[28px]">Streaming</h1>
        <button aria-label="Go to search" onClick={openSearch} className={cx(round, '!h-10 !w-10')}><Search size={17} /></button>
        <button aria-label="More options" onClick={() => setMore(true)} className={cx(round, '!h-10 !w-10')}><MoreVertical size={18} /></button>
      </header>}
      <div className={showSearch ? '' : 'hidden'}><SearchPanel collections={data.collections} saved={data.videos} open={showSearch && !covered} focus={ask} onClose={closeSearch} initial={params.get('q') ?? undefined} onPlay={(id) => openVideo(id, true)} onOpenSaved={choose} onSection={(t) => { setSearching(false); go(t as Tab) }} /></div>
      <div className={showSearch ? 'hidden' : ''}>
      {tab !== 'home' && <div className="mb-3 flex items-center gap-2"><h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{SECTIONS.find(([t]) => t === tab)?.[1]}</h2><button onClick={() => go('home')} className="text-sm font-medium text-accent">Back to Home</button></div>}
      <>
        {tab === 'home' && (data.videos.length === 0 ? <Empty title="No videos yet">Tap ⋮ and choose Add video, or tap the search icon to look on YouTube.</Empty> : <Home data={data} watching={watching} onOpen={choose} onCollection={showCollection} />)}
        {tab === 'library' && <LibraryTab data={data} cards={cards} filter={filter} setFilter={(f) => setParams(f === 'all' ? { tab } : { tab, f }, { replace: true })} q={q} setQ={setQ} />}
        {tab === 'downloads' && <Downloads data={data} onPlay={(id) => openVideo(id, true)} />}
        {list && (inList.length ? <><div className="mb-4"><PlayButton onClick={() => openVideo(lib.nextInCollection(listed!, data.history) ?? inList[0].id, true, listed)}>Play</PlayButton></div>{cards(inList)}</> : <Empty title={`Nothing in ${list[0]} yet`}>{list[1]}</Empty>)}
        {section && (opened ? <Collection c={opened} data={data} onBack={closeCollection} onOpen={openVideo} /> : <>
          {section === 'playlists' ? <div className="mb-4"><Link to="/streaming/playlist/new"><Button variant="primary" icon={<Plus size={15} />}>New playlist</Button></Link></div> : <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) void lib.createCollection(name, section === 'serials' ? 'serial' : section === 'movies' ? 'movie' : 'custom').then((c) => { setName(''); openCollection(c.id) }) }} className="mb-4 flex gap-2"><input aria-label="New collection name" value={name} onChange={(e) => setName(e.target.value)} placeholder="New collection name" className={field} /><Button type="submit">Create</Button></form>}
          <Grid>{data.collections.filter((c) => TYPES[section].includes(c.type)).map((c) => {
            const cover = byId.get(c.coverVideoId ?? c.items[0]?.videoId ?? '')
            return <button key={c.id} onClick={() => (section === 'playlists' ? navigate(`/streaming/playlist/${c.id}`) : openCollection(c.id))} className="min-w-0 text-left"><span className="block aspect-video overflow-hidden rounded-2xl bg-surface-2">{cover && <img src={lib.thumb(cover)} alt="" className="h-full w-full object-cover" />}</span><span className="mt-1.5 block truncate text-sm font-medium">{c.name}</span><span className="text-xs text-muted">{c.items.length} video{c.items.length === 1 ? '' : 's'}</span></button>
          })}</Grid>
          {!categoryVideos.length && !data.collections.some((c) => TYPES[section].includes(c.type)) && (section === 'playlists' ? <Empty title="No playlists yet">Make one with New playlist, or save one from a YouTube search.</Empty> : <Empty title={section === 'movies' ? 'No movies yet' : 'No serials yet'}>{`In a video’s ⋯ menu choose More, then set its category to ${section === 'movies' ? 'Movie' : 'Serial'}. You can also make a collection above.`}</Empty>)}
          {categoryVideos.length > 0 && <div className="mt-6"><Section title={section === 'serials' ? 'Serial videos' : 'Movie videos'}>{cards(categoryVideos)}</Section></div>}
        </>)}
        {tab === 'history' && (watched.length ? <>
          <div className="mb-3"><Button variant="danger" onClick={() => { void askConfirm('Clear all watch history?', { body: 'Your videos and collections stay.', yes: 'Clear', danger: true }).then((ok) => { if (ok) void lib.clearWatchHistory() }) }}>Clear history</Button></div>
          <ul className="space-y-2">{watched.map((v) => { const e = entry(v.id)!; return <li key={v.id} className="card flex items-center gap-3 !p-2"><button onClick={() => openVideo(v.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left"><img src={lib.thumb(v)} alt="" className="h-12 w-20 shrink-0 rounded-lg object-cover" /><span className="min-w-0"><span className="line-clamp-2 break-words text-sm font-medium">{v.title}</span><span className="text-xs text-muted">{new Date(e.lastWatchedAt).toLocaleDateString()} · {e.completed ? 'Completed' : lib.percent(e) === null ? `At ${clock(e.positionSec)}` : `${lib.percent(e)}% watched`}</span></span></button><button aria-label={`Remove ${v.title} from history`} onClick={() => void lib.removeEntry(v.id)} className="rounded-full p-2 text-muted"><X size={16} /></button></li> })}</ul>
        </> : <Empty title="Nothing watched yet">Videos you watch appear here.</Empty>)}
      </>
      </div>
      <Modal open={more} onClose={() => setMore(false)} title="Streaming options">
        <button onClick={() => { setMore(false); setAdding(true) }} className={cx(row, 'mb-2 !justify-start gap-3 bg-surface-2 font-medium hover:bg-surface-3')}><Plus size={17} />Add video</button>
        <nav aria-label="Streaming sections">{entryRow('home')}{GROUPS.map(([title, tabs]) => <div key={title} className="mt-2 border-t border-line pt-2"><h3 className="px-3 pb-1 pt-1.5 text-[13px] font-semibold text-muted">{title}</h3>{tabs.map(entryRow)}</div>)}</nav>
        {watching && <div className="mt-3 flex items-center gap-3 border-t border-line pt-3">
          <button className={round} aria-label={muted ? 'Unmute' : 'Mute'} onClick={p.toggleMute}>{muted ? <VolumeX size={17} /> : <Volume2 size={17} />}</button>
          <input type="range" aria-label="Video volume" min={0} max={100} value={muted ? 0 : volume} onChange={(e) => p.setVolume(Number(e.target.value))} className="h-6 min-w-0 flex-1 accent-[var(--accent)]" />
        </div>}
        {recentSearches().length > 0 && <div className="mt-3 border-t border-line pt-3">
          <div className="mb-2 flex items-center justify-between text-sm"><span className="font-medium">Recent searches</span><button onClick={() => { clearRecent(); setMore(false) }} className="font-medium text-accent">Clear recent</button></div>
          <div className="flex flex-wrap gap-1.5">{recentSearches().map((s) => <button key={s} onClick={() => { setMore(false); setParams({ q: s }, { replace: true }) }} className="rounded-full border border-line px-3 py-1 text-[12.5px]">{s}</button>)}</div>
        </div>}
      </Modal>
      <AddVideo open={adding} onClose={() => setAdding(false)} />
    </div>
    <Sheets data={data} onPlay={(id, c) => openVideo(id, true, data.collections.find((x) => x.id === c))} />
    </>
  )
}
