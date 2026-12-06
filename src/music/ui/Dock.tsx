import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, ListMusic, Video, VideoOff, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume1, Volume2, VolumeX, X, Heart, ExternalLink, Loader2, WifiOff, Maximize, Minimize } from 'lucide-react'
import { create } from 'zustand'
import { cx } from '@/components/ui'
import { toggleFavourite } from '../library'
import { installMediaSession, updatePositionState, usePlayer } from '../player'
import { YT_HOST_ID } from '../backends'
import { Artwork, SeekBar, TrackMeta, useOnline, fmt } from './parts'

/** Where the (always visible) YouTube player should sit while the full-screen player is open. */
const useSlot = create<{ rect: { top: number; left: number; width: number; height: number } | null; set: (r: { top: number; left: number; width: number; height: number } | null) => void }>((set) => ({ rect: null, set: (rect) => set({ rect }) }))

const btn = 'grid place-items-center rounded-full transition active:scale-95 disabled:opacity-40'

/** The volume slider is hidden until asked for: a speaker button, or the keyboard's volume keys. It hides itself again. */
const useVolUi = create<{ open: boolean; stamp: number; show: () => void; hide: () => void }>((set) => ({ open: false, stamp: 0, show: () => set({ open: true, stamp: Date.now() }), hide: () => set({ open: false }) }))

function PlayButton({ size = 56 }: { size?: number }) {
  const status = usePlayer((s) => s.status); const toggle = usePlayer((s) => s.toggle)
  const playing = status === 'playing'
  return (
    <button onClick={() => void toggle()} aria-label={playing ? 'Pause' : 'Play'} className={cx(btn, 'bg-ink text-bg shadow-[0_10px_24px_-10px_rgba(32,33,36,.6)]')} style={{ width: size, height: size }}>
      {status === 'loading' ? <Loader2 className="animate-spin" size={size * 0.4} /> : playing ? <Pause size={size * 0.42} fill="currentColor" /> : <Play size={size * 0.42} fill="currentColor" className="translate-x-[1px]" />}
    </button>
  )
}

/**
 * The streaming player lives here and is always mounted while a streamed song plays. By default it is invisible (audio only);
 * "Video" shows it — large inside the full-screen player, or as a small floating card elsewhere.
 */
/** Full-screen video ("theatre"): native fullscreen where the browser allows it, otherwise the video simply fills the screen. */
const useTheatre = create<{ on: boolean; set: (on: boolean) => void }>((set) => ({ on: false, set: (on) => set({ on }) }))

/** Our own controls over the full-screen video (the video's built-in ones are switched off). Tap the picture to show or hide them. */
function TheatreControls({ onExit }: { onExit: () => void }) {
  const cur = usePlayer((s) => s.queue[s.index]); const status = usePlayer((s) => s.status); const s = usePlayer.getState
  const [show, setShow] = useState(true); const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const poke = () => { setShow(true); clearTimeout(timer.current); timer.current = setTimeout(() => setShow(false), 3500) }
  useEffect(() => { poke(); return () => clearTimeout(timer.current) }, [])
  const playing = status === 'playing'
  const stop = (fn: () => void) => (e: { stopPropagation: () => void }) => { e.stopPropagation(); fn(); poke() }
  const round = 'grid place-items-center rounded-full text-white transition active:scale-95'
  return (
    <div className="absolute inset-0 z-[2]" onClick={() => (show ? setShow(false) : poke())} role="group" aria-label="Video controls">
      <div className={cx('absolute inset-0 flex flex-col justify-between bg-gradient-to-b from-black/60 via-transparent to-black/70 px-[max(20px,env(safe-area-inset-left))] py-[max(14px,env(safe-area-inset-top))] transition-opacity duration-300', show ? 'opacity-100' : 'pointer-events-none opacity-0')}>
        <div className="flex items-center gap-3">
          <button onClick={stop(onExit)} aria-label="Exit full screen" className={cx(round, 'h-10 w-10 bg-white/15 backdrop-blur')}><Minimize size={18} /></button>
          <div className="min-w-0 text-white"><div className="truncate text-[15px] font-semibold">{cur?.title}</div><div className="truncate text-[12px] text-white/70">{cur?.artist ?? ''}</div></div>
        </div>
        <div className="mx-auto flex items-center gap-8">
          <button onClick={stop(() => void s().prev())} aria-label="Previous track" className={cx(round, 'h-12 w-12')}><SkipBack size={26} fill="currentColor" /></button>
          <button onClick={stop(() => void s().toggle())} aria-label={playing ? 'Pause' : 'Play'} className={cx(round, 'h-16 w-16 bg-white text-black')}>{status === 'loading' ? <Loader2 className="animate-spin" size={26} /> : playing ? <Pause size={28} fill="currentColor" /> : <Play size={28} fill="currentColor" />}</button>
          <button onClick={stop(() => void s().next())} aria-label="Next track" className={cx(round, 'h-12 w-12')}><SkipForward size={26} fill="currentColor" /></button>
        </div>
        <div onClick={(e) => { e.stopPropagation(); poke() }} className="pb-1 [&_span]:!text-white/80"><SeekBar /></div>
      </div>
    </div>
  )
}

function VideoHost() {
  const cur = usePlayer((s) => s.queue[s.index]); const fullscreen = usePlayer((s) => s.fullscreen); const showVideo = usePlayer((s) => s.showVideo); const setShowVideo = usePlayer((s) => s.setShowVideo)
  const rect = useSlot((s) => s.rect); const theatre = useTheatre((s) => s.on); const setTheatre = useTheatre((s) => s.set); const box = useRef<HTMLDivElement>(null)
  const big = theatre && showVideo && cur?.kind === 'youtube'
  useEffect(() => { if ((!showVideo || cur?.kind !== 'youtube') && theatre) setTheatre(false) }, [showVideo, cur?.kind, theatre, setTheatre])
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
  const inSlot = showVideo && fullscreen && rect && !big
  const floating = showVideo && !inSlot && !big
  return (
    <div className={cx('fixed overflow-hidden bg-black',
      !showVideo && 'pointer-events-none bottom-0 right-0 z-[-1] h-[200px] w-[220px] opacity-0',
      big && 'inset-0 z-[95] h-full w-full',
      inSlot && 'z-[85] rounded-2xl shadow-2xl ring-1 ring-black/10',
      floating && 'bottom-[calc(150px+env(safe-area-inset-bottom))] left-3 z-[55] h-[200px] w-[220px] rounded-2xl shadow-2xl ring-1 ring-black/10 lg:bottom-[92px] lg:left-auto lg:right-24')}
      ref={box} style={inSlot ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height } : undefined} role="region" aria-label="Video" aria-hidden={!showVideo}>
      <div id={YT_HOST_ID} className="pointer-events-none h-full w-full" />
      {big ? <TheatreControls onExit={() => setTheatre(false)} />
        : showVideo && <button onClick={() => void usePlayer.getState().toggle()} aria-label="Play or pause" className="absolute inset-0 z-[1] cursor-pointer" />}
      {floating && <button onClick={() => setShowVideo(false)} aria-label="Hide video" className="absolute right-1.5 top-1.5 z-[2] grid h-6 w-6 place-items-center rounded-full bg-black/60 text-white"><X size={13} /></button>}
    </div>
  )
}

function VideoToggle({ size = 18, className }: { size?: number; className?: string }) {
  const cur = usePlayer((s) => s.queue[s.index]); const showVideo = usePlayer((s) => s.showVideo); const set = usePlayer((s) => s.setShowVideo)
  if (cur?.kind !== 'youtube') return null
  return <button onClick={() => set(!showVideo)} aria-label={showVideo ? 'Hide video' : 'Show video'} aria-pressed={showVideo} title={showVideo ? 'Hide video' : 'Watch video'} className={cx(btn, showVideo ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-surface-2 hover:text-ink', className)}>{showVideo ? <VideoOff size={size} /> : <Video size={size} />}</button>
}

function FullScreenButton({ size = 18, className }: { size?: number; className?: string }) {
  const cur = usePlayer((s) => s.queue[s.index]); const showVideo = usePlayer((s) => s.showVideo); const set = useTheatre((s) => s.set)
  if (cur?.kind !== 'youtube' || !showVideo) return null
  return <button onClick={() => set(true)} aria-label="Full screen" title="Full screen" className={cx(btn, 'text-muted hover:bg-surface-2 hover:text-ink', className)}><Maximize size={size} /></button>
}

function MiniPlayer() {
  const cur = usePlayer((s) => s.queue[s.index]); const status = usePlayer((s) => s.status); const next = usePlayer((s) => s.next); const setFullscreen = usePlayer((s) => s.setFullscreen)
  const position = usePlayer((s) => s.position); const duration = usePlayer((s) => s.duration)
  if (!cur) return null
  const pct = duration ? Math.min(100, (position / duration) * 100) : 0
  return (
    <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 38 }}
      className="pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[56] flex justify-center px-3 lg:bottom-4 lg:left-60 lg:justify-end lg:px-6">
      <motion.div drag="x" dragSnapToOrigin dragElastic={0.7} dragMomentum={false} style={{ touchAction: 'pan-y' }}
        onDragEnd={(_, i) => { if (Math.abs(i.offset.x) > 90 || Math.abs(i.velocity.x) > 600) usePlayer.getState().stop() }}
        className="glass glass-strong pointer-events-auto relative w-full max-w-md overflow-hidden rounded-[22px] lg:max-w-sm" role="region" aria-label="Mini player — swipe left or right to close">
        <div className="flex items-center gap-3 p-2 pr-3">
          <button onClick={() => setFullscreen(true)} aria-label="Open full-screen player" className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <Artwork track={cur} className="h-11 w-11" rounded="rounded-xl" playing={status === 'playing'} />
            <TrackMeta t={cur} sub={status === 'error' ? 'Can’t play — tap for details' : status === 'loading' ? 'Loading…' : cur.artist ?? ''} />
          </button>
          <VideoToggle size={17} className="h-9 w-9" />
          <PlayButton size={40} />
          <button onClick={() => void next()} aria-label="Next track" className={cx(btn, 'h-9 w-9 text-ink hover:bg-surface-2')}><SkipForward size={18} fill="currentColor" /></button>
        </div>
        <div className="absolute inset-x-3 bottom-0 h-[2px] overflow-hidden rounded-full bg-ink/10"><div className="h-full bg-accent transition-[width] duration-500 ease-linear" style={{ width: `${pct}%` }} /></div>
      </motion.div>
    </motion.div>
  )
}

/** Vertical volume slider on the right edge. It adjusts this player's volume (the phone's own system volume is controlled by the phone). */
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
        <motion.div key="vol" role="group" aria-label="Volume" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.18 }}
          className="glass glass-strong fixed right-3 top-1/2 z-[95] flex h-[220px] -translate-y-1/2 flex-col items-center gap-2 rounded-full px-2 py-3">
          <span className="text-[11px] font-medium tabular-nums text-muted">{Math.round(v * 100)}</span>
          <input type="range" aria-label="Volume" min={0} max={100} value={Math.round(v * 100)} onChange={(e) => { set(+e.target.value / 100); show() }}
            className="min-h-0 flex-1 cursor-pointer accent-[var(--accent)]" style={{ writingMode: 'vertical-lr', direction: 'rtl', width: 28 }} />
          <button aria-label={v === 0 ? 'Unmute' : 'Mute'} onClick={() => { set(v === 0 ? 0.7 : 0); show() }} className="text-muted hover:text-ink"><Icon size={17} /></button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function VolumeButton({ className }: { className?: string }) {
  const v = usePlayer((s) => s.volume); const show = useVolUi((s) => s.show)
  const Icon = v === 0 ? VolumeX : v < 0.5 ? Volume1 : Volume2
  return <button onClick={show} aria-label="Show volume" title="Volume" className={cx(btn, 'text-muted hover:bg-surface-2 hover:text-ink', className)}><Icon size={18} /></button>
}

function NowPlaying() {
  const s = usePlayer(); const cur = s.queue[s.index]; const online = useOnline()
  const slotRef = useRef<HTMLDivElement>(null); const setSlot = useSlot((x) => x.set)
  const isYT = cur?.kind === 'youtube'; const showVideo = s.showVideo
  useEffect(() => {
    if (!isYT || !showVideo) { setSlot(null); return }
    const el = slotRef.current; if (!el) return
    const measure = () => { const r = el.getBoundingClientRect(); setSlot({ top: r.top, left: r.left, width: r.width, height: r.height }) }
    measure(); const ro = new ResizeObserver(measure); ro.observe(el); window.addEventListener('resize', measure); window.addEventListener('scroll', measure, true)
    const t = setTimeout(measure, 350)
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); clearTimeout(t); setSlot(null) }
  }, [isYT, showVideo, setSlot, cur?.id])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') s.setFullscreen(false) }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [s])
  if (!cur) return null
  const fav = async () => { const n = await toggleFavourite(cur.id); if (n) usePlayer.getState().patchTrack(n) }
  return (
    <motion.div role="dialog" aria-modal="true" aria-label="Now playing" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 320, damping: 36 }}
      className="fixed inset-0 z-[80] flex flex-col overflow-y-auto bg-bg pb-[max(16px,env(safe-area-inset-bottom))] pt-[max(12px,env(safe-area-inset-top))]">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 opacity-70" style={{ background: 'radial-gradient(120% 60% at 50% 0%, rgba(176,160,226,.45), transparent 60%), radial-gradient(90% 50% at 100% 100%, rgba(226,205,160,.4), transparent 60%)' }} />
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-6">
        <div className="flex items-center justify-between py-1">
          <button onClick={() => s.setFullscreen(false)} aria-label="Minimise player" className={cx(btn, 'h-10 w-10 text-ink hover:bg-surface-2')}><ChevronDown size={24} /></button>
          <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Now playing</div>
          <button onClick={() => s.setQueueOpen(true)} aria-label="Open queue" className={cx(btn, 'h-10 w-10 text-ink hover:bg-surface-2')}><ListMusic size={20} /></button>
        </div>

        <div className="mt-3 flex flex-1 items-center justify-center">
          {isYT && showVideo ? <div ref={slotRef} className="aspect-video w-full rounded-2xl bg-surface-2" aria-hidden />
            : <motion.div animate={{ scale: s.status === 'playing' ? 1 : 0.9 }} transition={{ type: 'spring', stiffness: 220, damping: 22 }} className="w-full max-w-[320px]"><Artwork track={cur} className="aspect-square w-full" rounded="rounded-[28px]" /></motion.div>}
        </div>

        <div className="mt-5 flex items-end justify-between gap-3">
          <div className="min-w-0"><h2 className="truncate text-[22px] font-semibold leading-tight tracking-tight">{cur.title}</h2><p className="truncate text-[15px] text-muted">{cur.artist ?? cur.album ?? ''}</p></div>
          <div className="flex shrink-0 items-center gap-2"><VolumeButton className="h-10 w-10 bg-surface-2" /><FullScreenButton size={18} className="h-10 w-10 bg-surface-2" /><VideoToggle size={18} className="h-10 w-10 bg-surface-2" />
          <button onClick={() => void fav()} aria-label={cur.favourite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={cur.favourite} className={cx(btn, 'h-10 w-10 shrink-0 bg-surface-2', cur.favourite ? 'text-[#c4808f]' : 'text-muted')}><Heart size={18} fill={cur.favourite ? 'currentColor' : 'none'} /></button></div>
        </div>

        {s.error && <div role="alert" className="mt-3 rounded-2xl bg-[#c4808f]/12 px-3.5 py-2.5 text-[13px] text-ink ring-1 ring-[#c4808f]/30">{s.error}{isYT && cur.url && /does not allow|removed|private/.test(s.error) && <a href={cur.url} target="_blank" rel="noopener noreferrer" className="mt-1 flex items-center gap-1 font-medium text-accent underline"><ExternalLink size={13} />Open original link</a>}</div>}
        {!s.error && s.notice && <div role="status" className="mt-3 rounded-2xl bg-surface-2 px-3.5 py-2 text-[12.5px] text-muted">{s.notice}</div>}
        {isYT && !online && <div role="status" className="mt-3 flex items-center gap-2 rounded-2xl bg-surface-2 px-3.5 py-2 text-[12.5px] text-muted"><WifiOff size={14} />This song needs an internet connection.</div>}

        <div className="mt-4"><SeekBar /></div>

        <div className="mt-2 flex items-center justify-between">
          <button onClick={s.toggleShuffle} aria-label="Shuffle" aria-pressed={s.shuffle} className={cx(btn, 'h-11 w-11', s.shuffle ? 'bg-accent/15 text-accent' : 'text-muted hover:text-ink')}><Shuffle size={19} /></button>
          <button onClick={() => void s.prev()} aria-label="Previous track" className={cx(btn, 'h-12 w-12 text-ink hover:bg-surface-2')}><SkipBack size={26} fill="currentColor" /></button>
          <PlayButton size={68} />
          <button onClick={() => void s.next()} aria-label="Next track" className={cx(btn, 'h-12 w-12 text-ink hover:bg-surface-2')}><SkipForward size={26} fill="currentColor" /></button>
          <button onClick={s.cycleRepeat} aria-label={`Repeat: ${s.repeat}`} aria-pressed={s.repeat !== 'off'} className={cx(btn, 'h-11 w-11', s.repeat !== 'off' ? 'bg-accent/15 text-accent' : 'text-muted hover:text-ink')}>{s.repeat === 'one' ? <Repeat1 size={19} /> : <Repeat size={19} />}</button>
        </div>
        <p className="mt-4 text-center text-[11px] text-muted">{isYT ? (showVideo ? 'Tap the video button to go back to audio only.' : 'Audio only — tap the video button to watch.') : 'Plays from this device — works offline.'}</p>
      </div>
    </motion.div>
  )
}

function QueueDrawer() {
  const s = usePlayer(); const open = s.queueOpen
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="bg" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[90] bg-black/30 backdrop-blur-sm" onClick={() => s.setQueueOpen(false)} />
          <motion.aside key="drawer" role="dialog" aria-modal="true" aria-label="Queue" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 340, damping: 38 }}
            className="glass glass-strong fixed inset-x-0 bottom-0 z-[91] mx-auto flex max-h-[78dvh] w-full max-w-lg flex-col rounded-t-[28px] pb-[max(12px,env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between px-5 pb-2 pt-4">
              <div><h2 className="text-lg font-semibold">Up next</h2><p className="text-[12px] text-muted">{s.queue.length} track{s.queue.length === 1 ? '' : 's'}{s.shuffle ? ' · shuffled' : ''}</p></div>
              <div className="flex gap-1"><button onClick={s.clearQueue} className="rounded-full px-3 py-1.5 text-[13px] text-muted hover:bg-surface-2">Clear</button><button onClick={() => s.setQueueOpen(false)} aria-label="Close queue" className={cx(btn, 'h-9 w-9 text-muted hover:bg-surface-2')}><X size={18} /></button></div>
            </div>
            <ul className="flex-1 overflow-y-auto px-2 pb-2">
              {s.queue.map((t, i) => (
                <li key={`${t.id}-${i}`} className={cx('flex items-center gap-1 rounded-2xl px-2 py-1.5', i === s.index && 'bg-accent/10')}>
                  <button onClick={() => void s.jumpTo(i)} className="flex min-w-0 flex-1 items-center gap-3 text-left"><Artwork track={t} className="h-10 w-10" rounded="rounded-lg" playing={i === s.index && s.status === 'playing'} /><TrackMeta t={t} sub={`${t.artist ?? ''}${t.artist && t.durationMs ? ' · ' : ''}${t.durationMs ? fmt(t.durationMs) : ''}`} /></button>
                  <button onClick={() => s.moveInQueue(i, i - 1)} disabled={i === 0} aria-label={`Move ${t.title} up`} className="rounded-full p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30">▲</button>
                  <button onClick={() => s.moveInQueue(i, i + 1)} disabled={i === s.queue.length - 1} aria-label={`Move ${t.title} down`} className="rounded-full p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30">▼</button>
                  <button onClick={() => s.removeFromQueue(i)} disabled={i === s.index} aria-label={`Remove ${t.title} from queue`} className="rounded-full p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30"><X size={15} /></button>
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
  const position = usePlayer((s) => s.position); const status = usePlayer((s) => s.status)
  const [ready, setReady] = useState(false)
  useEffect(() => { setReady(installMediaSession()) }, [])
  useEffect(() => { if (ready && status === 'playing') updatePositionState() }, [ready, status, Math.floor(position / 5000)])  // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <VideoHost />
      <AnimatePresence>{hasTrack && !fullscreen && <MiniPlayer key="mini" />}</AnimatePresence>
      <AnimatePresence>{hasTrack && fullscreen && <NowPlaying key="full" />}</AnimatePresence>
      <QueueDrawer />
      <VerticalVolume />
    </>
  )
}
