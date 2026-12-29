import { useVideo } from '@/streaming/player'
import { SongRing } from '@/components/Loader'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence, animate, motion, useMotionValue, type MotionValue } from 'framer-motion'
import { ListMusic, Video, VideoOff, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume1, Volume2, VolumeX, X, ExternalLink, Maximize, Minimize, Captions, ListVideo, Star, MoreHorizontal, Menu, Info, Radio as RadioIcon } from 'lucide-react'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { cx } from '@/components/ui'
import { getTrack, putTrack, toggleFavourite } from '../library'
import { installMediaSession, restoreQueue, setBlendSetting, updatePositionState, usePlayer } from '../player'
import { YT_HOST_ID } from '../backends'
import { findBars } from './focus'
import { Artwork, SeekBar, TrackMeta, fmt } from './parts'
import { posterIn, usePosters } from '../posters'
import { flowFrom, installAutoplay } from '../autoplay'
import { flowName, useFlow } from '../flow'
import { useApp } from '@/store/app'
import { usePagePublish } from '@/agent/page/context'
import { SongInfoSheet, useAbout } from './about/SongInfoSheet'

/** Where the (always visible) YouTube player should sit while the full-screen player is open. */
const useSlot = create<{ rect: { top: number; left: number; width: number; height: number } | null; set: (r: { top: number; left: number; width: number; height: number } | null) => void }>((set) => ({ rect: null, set: (rect) => set({ rect }) }))

const btn = 'grid place-items-center rounded-full transition active:scale-95 disabled:opacity-40'

/** The volume slider is hidden until asked for: a speaker button, or the keyboard's volume keys. It hides itself again. */
const useVolUi = create<{ open: boolean; stamp: number; show: () => void; hide: () => void }>((set) => ({ open: false, stamp: 0, show: () => set({ open: true, stamp: Date.now() }), hide: () => set({ open: false }) }))

/** Play / pause / loading icon that morphs with a small spring, like a video app's main button. */
function PlayGlyph({ state, size }: { state: 'play' | 'pause' | 'loading'; size: number }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span key={state} initial={{ scale: 0.4, rotate: state === 'pause' ? -60 : 60, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} exit={{ scale: 0.4, rotate: state === 'pause' ? 60 : -60, opacity: 0 }} transition={{ type: 'spring', stiffness: 520, damping: 30, duration: 0.18 }} className="grid place-items-center">
        {state === 'loading' ? <SongRing size={size} /> : state === 'pause' ? <Pause size={size} fill="currentColor" /> : <Play size={size} fill="currentColor" className="translate-x-[1px]" />}
      </motion.span>
    </AnimatePresence>
  )
}

function PlayButton({ size = 56 }: { size?: number }) {
  const status = usePlayer((s) => s.status); const toggle = usePlayer((s) => s.toggle)
  const playing = status === 'playing'
  return (
    <button onClick={() => void toggle()} aria-label={playing ? 'Pause' : 'Play'} className={cx(btn, 'bg-ink text-bg shadow-[0_10px_24px_-10px_rgba(32,33,36,.6)]')} style={{ width: size, height: size }}>
      <PlayGlyph state={status === 'loading' ? 'loading' : playing ? 'pause' : 'play'} size={size * 0.42} />
    </button>
  )
}

/** How long the picture may stop to load more before it is covered. */
const BUFFER_GRACE_MS = 1500
/**
 * Whether the video's picture is covered. Paused or not yet started: at once. A short stop to load more (common just after the
 * video is made large) leaves the last frame up, instead of flashing a cover over it and back.
 */
function useCovered(videoId?: string) {
  const playing = usePlayer((s) => s.status === 'playing' && s.videoLive)
  const loading = usePlayer((s) => s.status === 'loading')
  const [seen, setSeen] = useState<string>()                 // the video whose picture is on screen
  const [long, setLong] = useState(false)
  if (playing && seen !== videoId) setSeen(videoId)
  else if (!playing && !loading && seen !== undefined) setSeen(undefined)
  const brief = !playing && loading && !!videoId && seen === videoId
  useEffect(() => { setLong(false); if (!brief) return; const t = setTimeout(() => setLong(true), BUFFER_GRACE_MS); return () => clearTimeout(t) }, [brief])
  return !playing && (!brief || long)
}

/**
 * The streaming player lives here and is always mounted while a streamed song plays. By default it is invisible (audio only);
 * "Video" shows it — large inside the full-screen player, or as a small floating card elsewhere.
 */
/** Full-screen video ("theatre"): native fullscreen where the browser allows it, otherwise the video simply fills the screen. */
const useTheatre = create<{ on: boolean; set: (on: boolean) => void }>((set) => ({ on: false, set: (on) => set({ on }) }))

/** Our own controls over the full-screen video (the video's built-in ones are switched off). Tap the picture to show or hide them. */
function TheatreControls() {
  const cur = usePlayer((s) => s.queue[s.index]); const status = usePlayer((s) => s.status); const s = usePlayer.getState
  const [show, setShow] = useState(true); const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const poke = () => { setShow(true); clearTimeout(timer.current); timer.current = setTimeout(() => setShow(false), 3500) }
  useEffect(() => { poke(); return () => clearTimeout(timer.current) }, [])
  const playing = status === 'playing'; const covered = useCovered(cur?.ytVideoId)
  const captions = usePlayer((x) => x.captions); const queue = usePlayer((x) => x.queue); const index = usePlayer((x) => x.index); const [upNext, setUpNext] = useState(false)
  const coming = queue.map((t, i) => ({ t, i })).filter((x) => x.i !== index && x.t.kind === 'youtube').sort((a, b) => ((a.i - index + queue.length) % queue.length) - ((b.i - index + queue.length) % queue.length)).slice(0, 50)
  const stop = (fn: () => void) => (e: { stopPropagation: () => void }) => { e.stopPropagation(); fn(); poke() }
  const round = 'grid place-items-center rounded-full transition active:scale-95'
  const glass = 'bg-white/15 text-white backdrop-blur hover:bg-white/25'
  return (
    <div className="absolute inset-0 z-[2]" onClick={() => (show ? setShow(false) : poke())} role="group" aria-label="Video controls">
      {covered && <div className="absolute inset-0 grid place-items-center bg-black"><Still id={cur?.ytVideoId} fit="object-contain" />{status === 'loading' || status === 'playing' ? <SongRing size={30} className="relative" /> : null}</div>}
      <div className={cx('absolute inset-0 flex flex-col justify-between bg-gradient-to-b from-black/60 via-transparent to-black/70 px-[max(20px,env(safe-area-inset-left))] py-[max(14px,env(safe-area-inset-top))] transition-opacity duration-300', show ? 'opacity-100' : 'pointer-events-none opacity-0')}>
        <div className="flex items-center gap-3">
          <span onClick={(e) => { e.stopPropagation(); poke() }}><FsToggle dark size={18} className="h-10 w-10" /></span>
          <div className="min-w-0 flex-1 text-white"><div className="truncate text-[15px] font-semibold">{cur?.title}</div><div className="truncate text-[12px] text-white/70">{cur?.artist ?? ''}</div></div>
          <button onClick={stop(() => usePlayer.getState().setCaptions(!captions))} aria-label={captions ? 'Turn captions off' : 'Turn captions on'} aria-pressed={captions} className={cx(round, 'h-10 w-10', captions ? 'bg-white/30 text-white ring-1 ring-white/80' : glass)}><Captions size={18} /></button>
          {coming.length > 0 && <button onClick={stop(() => setUpNext((o) => !o))} aria-label="Up next" aria-pressed={upNext} className={cx('inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition active:scale-95', upNext ? 'bg-white/30 text-white ring-1 ring-white/80' : glass)}><ListVideo size={17} />Up next</button>}
        </div>
        <div className="mx-auto flex items-center gap-6">
          <button onClick={stop(() => void s().prev())} aria-label="Previous track" className={cx(round, 'h-11 w-11 text-white hover:bg-white/15')}><SkipBack size={22} fill="currentColor" /></button>
          <button onClick={stop(() => void s().toggle())} aria-label={playing ? 'Pause' : 'Play'} className={cx(round, 'h-16 w-16 bg-white text-black shadow-[0_10px_30px_-8px_rgba(0,0,0,.6)]')}><PlayGlyph state={status === 'loading' ? 'loading' : playing ? 'pause' : 'play'} size={28} /></button>
          <button onClick={stop(() => void s().next())} aria-label="Next track" className={cx(round, 'h-11 w-11 text-white hover:bg-white/15')}><SkipForward size={22} fill="currentColor" /></button>
        </div>
        <div onClick={(e) => { e.stopPropagation(); poke() }} className="pb-1 [&_span]:!text-white/80"><SeekBar /></div>
      </div>
      <AnimatePresence>
        {upNext && (
          <motion.aside key="next" initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', stiffness: 360, damping: 38 }} onClick={(e) => e.stopPropagation()}
            className="absolute inset-y-0 right-0 z-[3] flex w-[min(340px,78vw)] flex-col bg-black/80 pb-[max(12px,env(safe-area-inset-bottom))] pt-[max(12px,env(safe-area-inset-top))] text-white backdrop-blur-xl" aria-label="Up next">
            <div className="flex items-center justify-between px-4 pb-2"><span className="text-[13px] font-semibold uppercase tracking-[0.12em] text-white/70">Up next</span><button onClick={() => setUpNext(false)} aria-label="Close up next" className={cx(round, 'h-8 w-8', glass)}><X size={15} /></button></div>
            <ul className="flex-1 space-y-1 overflow-y-auto px-2">
              {coming.map(({ t, i }) => (
                <li key={t.id}><button onClick={() => { void usePlayer.getState().jumpTo(i); setUpNext(false) }} className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-white/10 active:bg-white/15">
                  <Artwork track={t} className="h-11 w-11 shrink-0" rounded="rounded-lg" /><div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-medium">{t.title}</div><div className="truncate text-[11.5px] text-white/60">{t.artist ?? ''}</div></div>
                </button></li>
              ))}
            </ul>
          </motion.aside>
        )}
      </AnimatePresence>
    </div>
  )
}

/** The video's own picture, shown while it isn't playing so YouTube's pause screen stays hidden. */
function Still({ id, fit = 'object-cover' }: { id?: string; fit?: string }) {
  const [small, setSmall] = useState(false)
  useEffect(() => setSmall(false), [id])
  if (!id) return null
  return <img src={`https://i.ytimg.com/vi/${id}/${small ? 'hqdefault' : 'maxresdefault'}.jpg`} alt="" draggable={false} className={cx('absolute inset-0 h-full w-full', fit)}
    onError={() => setSmall(true)} onLoad={(e) => { if (!small && e.currentTarget.naturalWidth <= 120) setSmall(true) }} />
}

/** The shape of the picture itself once the cinema bars are cut away. */
const videoShape = (bar: number) => 16 / 9 / (1 - 2 * bar)
function useBars(videoId?: string) {
  const [bar, setBar] = useState(0)
  useEffect(() => { setBar(0); let live = true; if (videoId) void findBars(videoId).then((b) => { if (live) setBar(b) }); return () => { live = false } }, [videoId])
  return bar
}

function VideoHost() {
  const cur = usePlayer((s) => s.queue[s.index]); const fullscreen = usePlayer((s) => s.fullscreen); const showVideo = usePlayer((s) => s.showVideo); const setShowVideo = usePlayer((s) => s.setShowVideo)
  const rect = useSlot((s) => s.rect); const theatre = useTheatre((s) => s.on); const setTheatre = useTheatre((s) => s.set); const box = useRef<HTMLDivElement>(null)
  const covered = useCovered(cur?.kind === 'youtube' ? cur.ytVideoId : undefined)
  const loadingNow = usePlayer((s) => s.status === 'loading' || (s.status === 'playing' && !s.videoLive))
  const needsTap = usePlayer((s) => s.needsTap)
  const bar = useBars(cur?.kind === 'youtube' ? cur.ytVideoId : undefined)
  const big = theatre && showVideo && cur?.kind === 'youtube'
  useEffect(() => { if ((!showVideo || cur?.kind !== 'youtube') && theatre) setTheatre(false) }, [showVideo, cur?.kind, theatre, setTheatre])
  // the full screen button stays out of the picture: a tap brings it up for two seconds
  const [tapped, setTapped] = useState(0)
  useEffect(() => { if (!tapped) return; const t = setTimeout(() => setTapped(0), 2000); return () => clearTimeout(t) }, [tapped])
  useEffect(() => setTapped(0), [cur?.id, showVideo, theatre])
  useEffect(() => {
    if (!big) return
    const el = box.current
    // Native full screen where allowed, turned sideways like a video player; otherwise the video just fills the screen.
    try { void el?.requestFullscreen?.().then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape')).catch(() => {}) } catch { /* fills the screen anyway */ }
    const left = () => { if (!document.fullscreenElement) setTheatre(false) }
    document.addEventListener('fullscreenchange', left)
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setTheatre(false) }; window.addEventListener('keydown', key)
    return () => { try { screen.orientation.unlock() } catch { /* not locked */ } document.removeEventListener('fullscreenchange', left); window.removeEventListener('keydown', key); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}) }
  }, [big, setTheatre])
  if (cur?.kind !== 'youtube') return null
  const inSlot = !!(showVideo && fullscreen && rect && !big)
  const floating = showVideo && !inSlot && !big
  return (
    <div className={cx('fixed overflow-hidden bg-black', needsTap ? '[&_iframe]:!pointer-events-auto' : '[&_iframe]:!pointer-events-none',
      // the player is made taller than its frame, so YouTube's title and bottom strip (and baked-in cinema bars) fall outside it
      !big && showVideo && '[&_iframe]:!absolute [&_iframe]:!left-0 [&_iframe]:!top-1/2 [&_iframe]:!-translate-y-1/2 [&_iframe]:!h-[var(--yt-h)]',
      !showVideo && 'pointer-events-none bottom-0 right-0 z-[-1] h-[200px] w-[220px] opacity-0',
      big && 'inset-0 z-[95] h-full w-full',
      inSlot && 'z-[85] rounded-2xl shadow-2xl ring-1 ring-black/10',
      floating && 'bottom-[calc(150px+env(safe-area-inset-bottom))] left-3 z-[55] w-[220px] rounded-2xl shadow-2xl ring-1 ring-black/10 lg:bottom-[92px] lg:left-auto lg:right-24')}
      ref={box} style={{ '--yt-h': `calc(${100 / (1 - 2 * bar)}% + 120px)`, ...(inSlot ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height } : floating ? { height: 220 / videoShape(bar) } : {}) } as CSSProperties & Record<'--yt-h', string>} role="region" aria-label="Video" aria-hidden={!showVideo}>
      <div id={YT_HOST_ID} className="pointer-events-none h-full w-full" />
      {needsTap ? null : big ? <TheatreControls />
        : showVideo && <button onClick={() => { if (inSlot) setTapped(Date.now()); if (!inSlot || covered) void usePlayer.getState().toggle() }} aria-label={inSlot && !covered ? 'Show video controls' : 'Play or pause'} className="absolute inset-0 z-[1] grid cursor-pointer place-items-center">
          {covered && <span className="absolute inset-0 bg-black"><Still id={cur.ytVideoId} /></span>}{covered && <span className="relative grid h-12 w-12 place-items-center rounded-full bg-white/90 text-black">{loadingNow ? <SongRing size={22} /> : <Play size={22} fill="currentColor" />}</span>}
        </button>}
      {inSlot && !needsTap && !!tapped && <button onClick={() => setTheatre(true)} aria-label="Full screen video" className="absolute right-2 top-2 z-[2] grid h-9 w-9 place-items-center rounded-full bg-black/55 text-white"><Maximize size={16} /></button>}
      {floating && <button onClick={() => setShowVideo(false)} aria-label="Hide video" className="absolute right-1.5 top-1.5 z-[2] grid h-6 w-6 place-items-center rounded-full bg-black/60 text-white"><X size={13} /></button>}
    </div>
  )
}

function VideoToggle({ size = 18, className }: { size?: number; className?: string }) {
  const cur = usePlayer((s) => s.queue[s.index]); const showVideo = usePlayer((s) => s.showVideo); const set = usePlayer((s) => s.setShowVideo)
  if (cur?.kind !== 'youtube') return null
  return <button onClick={() => set(!showVideo)} aria-label={showVideo ? 'Hide video' : 'Show video'} aria-pressed={showVideo} title={showVideo ? 'Hide video' : 'Watch video'} className={cx(btn, showVideo ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-surface-2 hover:text-ink', className)}>{showVideo ? <VideoOff size={size} /> : <Video size={size} />}</button>
}

/** One full-screen toggle, used in the player and over the full-screen video. Like play/pause, its icon swaps with a small animation to show what a tap will do. */
function FsToggle({ size = 18, className, dark }: { size?: number; className?: string; dark?: boolean }) {
  const on = useTheatre((s) => s.on); const set = useTheatre((s) => s.set)
  return (
    <button onClick={() => set(!on)} aria-label={on ? 'Exit full screen' : 'Full screen'} aria-pressed={on} title={on ? 'Exit full screen' : 'Full screen'}
      className={cx(btn, 'overflow-hidden transition-colors', dark ? (on ? 'bg-white/30 text-white ring-1 ring-white/80' : 'bg-white/15 text-white backdrop-blur') : (on ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-surface-2 hover:text-ink'), className)}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={on ? 'min' : 'max'} initial={{ scale: 0.4, rotate: on ? -45 : 45, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} exit={{ scale: 0.4, rotate: on ? 45 : -45, opacity: 0 }} transition={{ duration: 0.16 }} className="grid place-items-center">
          {on ? <Minimize size={size} /> : <Maximize size={size} />}
        </motion.span>
      </AnimatePresence>
    </button>
  )
}

/** Swipe a card left or right to dismiss it. Taps on buttons inside still work: dragging only starts after a few pixels of sideways movement. */
function useSwipeAway(x: MotionValue<number>, onAway: () => void) {
  const st = useRef<{ x0: number; moving: boolean } | null>(null)
  const end = (e: React.PointerEvent) => {
    const s = st.current; st.current = null; if (!s?.moving) return
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId) } catch { /* already released */ }
    if (e.type === 'pointerup' && Math.abs(x.get()) > 90) onAway(); else void animate(x, 0, { type: 'spring', stiffness: 500, damping: 40 })
  }
  return {
    onPointerDown: (e: React.PointerEvent) => { st.current = { x0: e.clientX, moving: false } },
    onPointerMove: (e: React.PointerEvent) => {
      const s = st.current; if (!s) return; const dx = e.clientX - s.x0
      if (!s.moving && Math.abs(dx) > 8) { s.moving = true; try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* unsupported */ } }
      if (s.moving) x.set(dx)
    },
    onPointerUp: end, onPointerCancel: end,
  }
}

function MiniPlayer() {
  const cur = usePlayer((s) => s.queue[s.index]); const status = usePlayer((s) => s.status); const next = usePlayer((s) => s.next); const setFullscreen = usePlayer((s) => s.setFullscreen)
  const position = usePlayer((s) => s.position); const duration = usePlayer((s) => s.duration)
  const swipeX = useMotionValue(0); const swipe = useSwipeAway(swipeX, () => usePlayer.getState().stop())
  if (!cur) return null
  const pct = duration ? Math.min(100, (position / duration) * 100) : 0
  return (
    <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 38 }}
      className="float-chrome pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[56] flex justify-center px-3 lg:bottom-4 lg:left-60 lg:justify-end lg:px-6">
      <motion.div style={{ x: swipeX, touchAction: 'pan-y' }} {...swipe}
        className="glass glass-strong pointer-events-auto relative w-full max-w-md cursor-grab select-none overflow-hidden rounded-[22px] active:cursor-grabbing lg:max-w-sm [&_img]:pointer-events-none" role="region" aria-label="Mini player — swipe left or right to close">
        <div className="flex items-center gap-3 p-2 pr-3">
          <button onClick={() => setFullscreen(true)} aria-label="Open full-screen player" className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <Artwork track={cur} className="h-11 w-11" rounded="rounded-xl" playing={status === 'playing'} />
            <TrackMeta t={cur} sub={status === 'error' ? 'Can’t play — tap for details' : status === 'loading' ? 'Loading…' : cur.artist ?? ''} />
          </button>
          <VideoToggle size={17} className="h-9 w-9 max-[419px]:hidden" />
          <PlayButton size={40} />
          <button onClick={() => void next()} aria-label="Next track" className={cx(btn, 'h-9 w-9 text-ink hover:bg-surface-2')}><SkipForward size={18} fill="currentColor" /></button>
        </div>
        <div className="absolute inset-x-3 bottom-0 h-[2px] overflow-hidden rounded-full bg-ink/10"><div className="h-full bg-accent transition-[width] duration-500 ease-linear" style={{ width: `${pct}%` }} /></div>
      </motion.div>
    </motion.div>
  )
}

/** Vertical volume slider on the right edge. It adjusts this player's volume (the phone's own system volume is controlled by the phone). */
/** A big, finger-friendly vertical slider: tap or drag anywhere on the track. */
function VSlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const track = useRef<HTMLDivElement>(null)
  const at = (e: { clientY: number }) => { const r = track.current!.getBoundingClientRect(); onChange(Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))) }
  return (
    <div ref={track} role="slider" aria-label="Volume" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} tabIndex={0}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); at(e) }} onPointerMove={(e) => { if (e.buttons) at(e) }}
      onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onChange(Math.min(1, value + 0.05)); else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onChange(Math.max(0, value - 0.05)) }}
      className="relative w-full flex-1 cursor-pointer touch-none select-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent/50">
      <div className="absolute inset-x-[17px] inset-y-0 overflow-hidden rounded-full bg-ink/10"><div className="absolute inset-x-0 bottom-0 rounded-full bg-accent" style={{ height: `${value * 100}%` }} /></div>
      <div className="pointer-events-none absolute left-1/2 h-[18px] w-[18px] -translate-x-1/2 translate-y-1/2 rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,.3)] ring-1 ring-black/10" style={{ bottom: `${value * 100}%` }} />
    </div>
  )
}

function VerticalVolume() {
  const open = useVolUi((s) => s.open); const stamp = useVolUi((s) => s.stamp); const show = useVolUi((s) => s.show); const hide = useVolUi((s) => s.hide)
  const v = usePlayer((s) => s.volume); const set = usePlayer((s) => s.setVolume); const hasTrack = usePlayer((s) => !!s.queue[s.index])
  const Icon = v === 0 ? VolumeX : v < 0.5 ? Volume1 : Volume2
  useEffect(() => {   // hide after 2.5 s without interaction
    if (!open) return
    const t = setTimeout(hide, 2500); return () => clearTimeout(t)
  }, [open, stamp, v, hide])
  useEffect(() => {   // keyboards / headsets with volume keys
    if (!hasTrack) return
    const k = (e: KeyboardEvent) => {
      const cur = usePlayer.getState().volume
      if (e.key === 'AudioVolumeUp' || e.key === 'VolumeUp') { set(Math.min(1, cur + 0.1)); show() }
      else if (e.key === 'AudioVolumeDown' || e.key === 'VolumeDown') { set(Math.max(0, cur - 0.1)); show() }
      else if (e.key === 'AudioVolumeMute' || e.key === 'VolumeMute') { set(cur === 0 ? 0.7 : 0); show() }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [hasTrack, set, show])
  return (
    <AnimatePresence>
      {open && hasTrack && (
        <motion.div key="vol" role="group" aria-label="Volume" initial={{ opacity: 0, x: 16, scale: 0.96 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 16, scale: 0.96 }} transition={{ duration: 0.18 }}
          className="glass glass-strong fixed right-3 top-1/2 z-[95] flex h-[250px] w-[58px] -translate-y-1/2 flex-col items-center gap-2.5 rounded-[29px] px-2 pb-3 pt-3.5 shadow-2xl">
          <span className="text-[12px] font-semibold tabular-nums">{Math.round(v * 100)}<span className="text-[9px] font-medium text-muted">%</span></span>
          <VSlider value={v} onChange={(x) => { set(x); show() }} />
          <button aria-label={v === 0 ? 'Unmute' : 'Mute'} onClick={() => { set(v === 0 ? 0.7 : 0); show() }} className={cx('grid h-9 w-9 place-items-center rounded-full transition active:scale-95', v === 0 ? 'bg-accent/15 text-accent' : 'bg-surface-2 text-ink')}><Icon size={17} /></button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** Blurred copy of the cover behind everything: the screen takes on the colours of the song, like Apple Music. */
function Backdrop({ cover, seed }: { cover?: string; seed: string }) {
  const hue = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7)
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-[#1c2428]">
      <div className="absolute inset-0" style={{ background: `radial-gradient(90% 55% at 20% 10%, hsl(${hue} 45% 45% / .85), transparent 70%), radial-gradient(80% 60% at 90% 90%, hsl(${(hue + 50) % 360} 40% 35% / .8), transparent 70%)` }} />
      {cover && <img src={cover} alt="" className="absolute inset-0 h-full w-full scale-150 object-cover opacity-80 blur-[70px] saturate-150" />}
      <div className="absolute inset-0 bg-gradient-to-b from-white/10 via-black/10 to-black/45" />
    </div>
  )
}

/** Thin rounded slider with a round-ended fill (used for position and volume). */
function Slim({ value, onChange, onCommit, label, disabled, tall }: { value: number; onChange: (v: number) => void; onCommit?: (v: number) => void; label: string; disabled?: boolean; tall?: boolean }) {
  const ref = useRef<HTMLDivElement>(null); const last = useRef(value)
  const at = (e: { clientX: number }) => { const r = ref.current!.getBoundingClientRect(); const v = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); last.current = v; onChange(v) }
  return (
    <div ref={ref} role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} aria-disabled={disabled} tabIndex={disabled ? -1 : 0}
      onPointerDown={(e) => { if (disabled) return; e.currentTarget.setPointerCapture(e.pointerId); at(e) }} onPointerMove={(e) => { if (!disabled && e.buttons) at(e) }} onPointerUp={() => { if (!disabled) onCommit?.(last.current) }}
      onKeyDown={(e) => { if (disabled) return; const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.05 : 0; if (d) { const v = Math.min(1, Math.max(0, value + d)); onChange(v); onCommit?.(v) } }}
      className={cx('group relative w-full touch-none select-none outline-none', tall ? 'h-6' : 'h-5', disabled ? 'opacity-50' : 'cursor-pointer')}>
      <div className="absolute inset-x-0 top-1/2 h-[5px] -translate-y-1/2 overflow-hidden rounded-full bg-white/25"><div className="h-full rounded-full bg-white/85" style={{ width: `${value * 100}%` }} /></div>
    </div>
  )
}

function Scrubber() {
  const position = usePlayer((s) => s.position); const duration = usePlayer((s) => s.duration); const seek = usePlayer((s) => s.seek)
  const [drag, setDrag] = useState<number | null>(null)
  const pos = drag ?? position
  return (
    <div className="mt-5">
      <Slim label="Seek" value={duration > 0 ? Math.min(1, pos / duration) : 0} disabled={!duration} onChange={(v) => setDrag(v * duration)} onCommit={(v) => { seek(v * duration); setDrag(null) }} />
      <div className="-mt-0.5 flex justify-between text-[12px] tabular-nums text-white/55"><span>{fmt(pos)}</span><span>{duration ? `-${fmt(Math.max(0, duration - pos))}` : '--:--'}</span></div>
    </div>
  )
}

function NowPlaying() {
  const slotBar = useBars(usePlayer((p) => p.queue[p.index]?.ytVideoId))
  // everything but the position, which changes twice a second and is followed by <Scrubber> alone
  const s = usePlayer(useShallow(({ position: _, ...rest }) => rest)); const cur = s.queue[s.index]; const [menu, setMenu] = useState(false)
  const slotRef = useRef<HTMLDivElement>(null); const setSlot = useSlot((x) => x.set)
  const poster = usePosters((m) => posterIn(m, cur))
  usePagePublish('now-playing', cur ? { selected: { type: 'song', id: cur.id, name: cur.title }, modal: 'now-playing' } : null)
  const isYT = cur?.kind === 'youtube'; const showVideo = s.showVideo
  // The video is laid over this space. It is followed while the space is moving (the player sliding in, a notice pushing it) and
  // then left alone: measuring on every frame for as long as the video plays costs it frames.
  useEffect(() => {
    const el = slotRef.current
    if (!isYT || !showVideo || !el) { setSlot(null); return }
    let frame = 0; let last = ''; let still = 0
    const follow = () => {
      const r = el.getBoundingClientRect()
      const now = `${r.top}|${r.left}|${r.width}|${r.height}`
      if (now !== last) { last = now; still = 0; setSlot({ top: r.top, left: r.left, width: r.width, height: r.height }) } else still++
      frame = still < 30 ? requestAnimationFrame(follow) : 0
    }
    const wake = () => { still = 0; if (!frame) frame = requestAnimationFrame(follow) }
    follow()
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(wake)
    sizes?.observe(el); if (el.parentElement) sizes?.observe(el.parentElement)
    window.addEventListener('resize', wake); window.addEventListener('scroll', wake, true)
    return () => { cancelAnimationFrame(frame); sizes?.disconnect(); window.removeEventListener('resize', wake); window.removeEventListener('scroll', wake, true); setSlot(null) }
  }, [isYT, showVideo, setSlot, cur?.id])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (menu) setMenu(false); else s.setFullscreen(false) } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [s, menu])
  if (!cur) return null
  const fav = async () => { if (!(await getTrack(cur.id))) await putTrack({ ...cur, addedAt: Date.now() }); const n = await toggleFavourite(cur.id); if (n) usePlayer.getState().patchTrack(n) }   // a song played from a search joins the library when it is liked
  const cover = poster ?? cur.artwork ?? (cur.ytVideoId ? `https://i.ytimg.com/vi/${cur.ytVideoId}/mqdefault.jpg` : undefined)
  // live blur is redrawn with every video frame; what is behind these is already blurred, so it is left off while the video shows
  const blur = isYT && showVideo ? '' : 'backdrop-blur-xl'
  const glass = cx('grid place-items-center rounded-full bg-white/20 text-white transition active:scale-95', blur)
  return (
    <motion.div role="dialog" aria-modal="true" aria-label="Now playing" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 320, damping: 36 }}
      className="fixed inset-0 z-[80] flex flex-col overflow-y-auto text-white pb-[max(18px,env(safe-area-inset-bottom))] pt-[calc(env(safe-area-inset-top)+18px)]">
      <Backdrop cover={cover} seed={cur.title} />
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5">
        <button onClick={() => s.setFullscreen(false)} aria-label="Minimise player" className="mx-auto grid h-7 w-24 place-items-center"><span className="h-[5px] w-10 rounded-full bg-white/45" /></button>

        <div className="mt-2 flex flex-1 items-center justify-center">
          {isYT && showVideo ? <div ref={slotRef} className="w-full rounded-2xl" style={{ aspectRatio: String(videoShape(slotBar)) }} aria-hidden />
            : <motion.div animate={{ scale: s.status === 'playing' ? 1 : 0.96 }} transition={{ type: 'spring', stiffness: 220, damping: 22 }} className="w-full max-w-[min(100%,max(9rem,calc(100dvh-24rem)))] drop-shadow-[0_24px_40px_rgba(0,0,0,.35)]"><Artwork hd track={cur} className="aspect-square w-full" rounded="rounded-[14px]" /></motion.div>}
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          <div className="min-w-0"><h2 className="truncate text-[20px] font-semibold leading-tight tracking-tight">{cur.title}</h2><p className="truncate text-[18px] leading-tight text-white/60">{cur.artist ?? cur.album ?? ''}</p></div>
          <div className="relative flex shrink-0 items-center gap-2.5">
            <button onClick={() => void fav()} aria-label={cur.favourite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={cur.favourite} className={cx(glass, 'h-8 w-8', cur.favourite && 'bg-white text-[#c4808f]')}><Star size={15} fill={cur.favourite ? 'currentColor' : 'none'} /></button>
            <button onClick={() => setMenu((v) => !v)} aria-label="More options" aria-expanded={menu} className={cx(glass, 'h-8 w-8')}><MoreHorizontal size={16} /></button>
            {menu && (
              <div role="menu" className="absolute bottom-11 right-0 z-10 w-52 overflow-hidden rounded-2xl bg-[#20282c]/90 py-1.5 text-[14px] shadow-2xl ring-1 ring-white/15 backdrop-blur-2xl">
                {isYT && <button role="menuitem" onClick={() => { s.setShowVideo(!showVideo); setMenu(false) }} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-white/10">{showVideo ? <VideoOff size={16} /> : <Video size={16} />}{showVideo ? 'Hide video' : 'Watch video'}</button>}
                <button role="menuitem" onClick={() => { setMenu(false); void flowFrom(cur) }} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-white/10"><RadioIcon size={16} />More like this</button>
                <button role="menuitem" onClick={() => { useAbout.getState().open(cur); setMenu(false) }} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-white/10"><Info size={16} />About this song</button>
              </div>
            )}
          </div>
        </div>

        {s.error && <div role="alert" className="mt-3 rounded-2xl bg-black/30 px-3.5 py-2.5 text-[13px] ring-1 ring-white/20">{s.error}{isYT && cur.url && /does not allow|removed|private/.test(s.error) && <a href={cur.url} target="_blank" rel="noreferrer" className="ml-1 inline-flex items-center gap-1 underline">Open on YouTube <ExternalLink size={12} /></a>}</div>}

        <Scrubber />

        <div className="mt-3 flex items-center justify-between px-6">
          <button onClick={() => void s.prev()} aria-label="Previous track" className="grid h-16 w-16 place-items-center text-white transition active:scale-90"><SkipBack size={38} fill="currentColor" /></button>
          <button onClick={() => void s.toggle()} aria-label={s.status === 'playing' ? 'Pause' : 'Play'} className="grid h-20 w-20 place-items-center text-white transition active:scale-90"><PlayGlyph state={s.status === 'loading' ? 'loading' : s.status === 'playing' ? 'pause' : 'play'} size={50} /></button>
          <button onClick={() => void s.next()} aria-label="Next track" className="grid h-16 w-16 place-items-center text-white transition active:scale-90"><SkipForward size={38} fill="currentColor" /></button>
        </div>

        <div className="mt-5 grid grid-cols-3 items-center">
          <div>{isYT ? <button onClick={() => s.setCaptions(!s.captions)} aria-label="Captions" aria-pressed={s.captions} className={cx('grid h-10 w-10 place-items-center rounded-full transition active:scale-95', s.captions ? 'bg-white/25 text-white' : 'text-white/60')}><Captions size={20} /></button> : null}</div>
          <div className={cx('mx-auto flex items-center overflow-hidden rounded-full bg-white/15', blur)}>
            <button onClick={s.toggleShuffle} aria-label="Shuffle" aria-pressed={s.shuffle} className={cx('grid h-10 w-12 place-items-center transition active:scale-95', s.shuffle ? 'bg-white/30 text-white' : 'text-white/70')}><Shuffle size={18} /></button>
            <span className="h-5 w-px bg-white/25" />
            <button onClick={s.cycleRepeat} aria-label={`Repeat: ${s.repeat}`} aria-pressed={s.repeat !== 'off'} className={cx('grid h-10 w-12 place-items-center transition active:scale-95', s.repeat !== 'off' ? 'bg-white/30 text-white' : 'text-white/70')}>{s.repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}</button>
          </div>
          <div className="flex justify-end"><button onClick={() => s.setQueueOpen(true)} aria-label="Open queue" className="grid h-10 w-10 place-items-center rounded-full text-white/70 transition active:scale-95"><ListMusic size={21} /></button></div>
        </div>
      </div>
    </motion.div>
  )
}

function QueueDrawer() {
  const s = usePlayer(useShallow(({ position: _, ...rest }) => rest)); const open = s.queueOpen
  const flow = useFlow(), auto = new Set(flow.auto), name = flowName(flow.mood)
  const firstAuto = s.queue.findIndex((t, i) => i > s.index && auto.has(t.id))
  const list = useRef<HTMLUListElement>(null); const [dragging, setDragging] = useState<number | null>(null)
  // Hold the ≡ handle and slide: the song moves to whichever row is under the finger. Listeners sit on the window because rows re-render as they swap.
  const startDrag = (index: number) => (e: React.PointerEvent) => {
    e.preventDefault(); let from = index; setDragging(from)
    const move = (ev: PointerEvent) => {
      const box = list.current; if (!box) return
      const edge = box.getBoundingClientRect()
      if (ev.clientY < edge.top + 36) box.scrollTop -= 12; else if (ev.clientY > edge.bottom - 36) box.scrollTop += 12
      const to = [...box.children].findIndex((row) => { const r = row.getBoundingClientRect(); return ev.clientY >= r.top && ev.clientY < r.bottom })
      if (to >= 0 && to !== from) { usePlayer.getState().moveInQueue(from, to); from = to; setDragging(to) }
    }
    const end = () => { setDragging(null); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end)
  }
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="bg" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[90] bg-black/15" onClick={() => s.setQueueOpen(false)} />
          <motion.aside key="drawer" role="dialog" aria-modal="true" aria-label="Queue" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 340, damping: 38 }}
            className="fixed inset-x-0 bottom-0 z-[91] mx-auto flex max-h-[78dvh] w-full max-w-lg flex-col rounded-t-[28px] border-t border-white/25 bg-[#1c2428]/45 pb-[max(12px,env(safe-area-inset-bottom))] text-white shadow-[0_-20px_50px_-20px_rgba(0,0,0,.45)] backdrop-blur-2xl backdrop-saturate-150 [&_.text-muted]:text-white/65">
            <div className="flex items-center justify-between px-5 pb-2 pt-4">
              <div><h2 className="text-lg font-semibold">Up next</h2><p className="text-[12px] text-muted">{s.queue.length} track{s.queue.length === 1 ? '' : 's'}{s.shuffle ? ' · shuffled' : ''}</p></div>
              <div className="flex gap-1"><button onClick={() => s.clearQueue()} className="rounded-full px-3 py-1.5 text-[13px] text-muted hover:bg-white/15">Clear</button><button onClick={() => s.setQueueOpen(false)} aria-label="Close queue" className={cx(btn, 'h-9 w-9 text-muted hover:bg-white/15')}><X size={18} /></button></div>
            </div>
            <ul ref={list} className="flex-1 overflow-y-auto px-2 pb-2">
              {s.queue.map((t, i) => (
                <li key={`${t.id}-${i}`} className={cx('flex items-center gap-1 rounded-2xl px-2 py-1.5', i === s.index && 'bg-white/20 ring-1 ring-white/20', i === dragging && 'bg-white/30', i === firstAuto && 'relative mt-8')}>
                  {i === firstAuto && <span className="absolute -top-6 left-2 text-[12px] font-medium text-muted">{name ? `${name} songs to follow` : 'Songs that go with this'}</span>}
                  <button onClick={() => void s.jumpTo(i)} className="flex min-w-0 flex-1 items-center gap-3 text-left"><Artwork track={t} className="h-10 w-10" rounded="rounded-lg" playing={i === s.index && s.status === 'playing'} /><TrackMeta t={t} sub={`${t.artist ?? ''}${t.artist && t.durationMs ? ' · ' : ''}${t.durationMs ? fmt(t.durationMs) : ''}`} /></button>
                  <button onClick={() => s.removeFromQueue(i)} disabled={i === s.index} aria-label={`Remove ${t.title} from queue`} className="rounded-full p-1.5 text-muted hover:bg-white/15 disabled:opacity-30"><X size={15} /></button>
                  <button onPointerDown={startDrag(i)} onKeyDown={(e) => { const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1; if (to >= 0 && to < s.queue.length) { e.preventDefault(); s.moveInQueue(i, to) } }} aria-label={`Reorder ${t.title}`} title="Drag to reorder" className="cursor-grab touch-none rounded-full p-2 text-muted hover:bg-white/15 active:cursor-grabbing"><Menu size={18} /></button>
                </li>
              ))}
            </ul>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  )
}

/** Mounted once in the app shell: mini-player, full-screen player, queue and the (normally invisible) streaming player. */
export function MusicDock() {
  const hasTrack = usePlayer((s) => !!s.queue[s.index]); const fullscreen = usePlayer((s) => s.fullscreen)
  const fiveSeconds = usePlayer((s) => Math.floor(s.position / 5000)); const status = usePlayer((s) => s.status)
  const [ready, setReady] = useState(false)
  // one player at a time: an open video used more recently than the music takes this place
  const covered = useVideo((s) => !!s.video && s.front)
  useEffect(() => { setReady(installMediaSession()); void restoreQueue() }, [])
  useEffect(() => { setBlendSetting(() => useApp.getState().settings.musicBlend !== false); return installAutoplay() }, [])
  useEffect(() => { if (ready && status === 'playing') updatePositionState() }, [ready, status, fiveSeconds])  // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <VideoHost />
      <AnimatePresence>{hasTrack && !fullscreen && !covered && <MiniPlayer key="mini" />}</AnimatePresence>
      <AnimatePresence>{hasTrack && fullscreen && <NowPlaying key="full" />}</AnimatePresence>
      <QueueDrawer />
      <SongInfoSheet />
      <VerticalVolume />
    </>
  )
}
