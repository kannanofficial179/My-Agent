import { useCallback, useEffect, useRef, useState, type KeyboardEvent as K, type PointerEvent as P, type ReactNode } from 'react'
import { useZoom } from '@/streaming/zoom'
import { SongRing } from '@/components/Loader'
import { createPortal } from 'react-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { Download, HardDriveDownload, Info, ListVideo, Maximize, Minimize, Pause, PictureInPicture2, Play, RotateCcw, RotateCw, Settings, SkipBack, SkipForward, Star, Trash2, Volume1, Volume2, VolumeX, X } from 'lucide-react'
import { cx } from '@/components/ui'
import { usePlayer } from '@/music/player'
import { pause as pauseStreaming } from '@/streaming/player'
import { bytes, clock, formatOf } from '../logic'
import { savePosition, viewed } from '../ops'
import { useCloudVideo } from '../playing'
import { fileOf, keepPosition } from '../local'
import type { Sound } from '../sound'
import { srcOf } from '../media'
import type { CloudFile } from '../types'
import { ParkedGate, useVideoAllowed } from '@/driving/ui/Nudge'
import { useDrivePrefs } from '@/driving/store'
import { act } from './act'
import { Dark, LocalBar, Thumb, type LocalActs } from './bits'
import { Facts } from './Facts'

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2], VOL = 'hobbay-cloud-volume'
const stored = () => { try { const v = JSON.parse(localStorage.getItem(VOL) ?? '') as { v: number; m: boolean }; return { v: Math.min(1, Math.max(0, v.v)), m: !!v.m } } catch { return { v: 1, m: false } } }
type State = 'loading' | 'playing' | 'paused' | 'error'
/** What Streaming adds when it uses this player: where the bytes are, and who is told about the place, the state and the sound. */
export interface Stream {
  where: string; autoplay: boolean; nextWord: string; /** Keeping the video, and how far that is. */ save: { label: string; done: boolean; open(): void }
  src(fresh: boolean): Promise<string>; /** The bytes, when they are on this device. */ blob(): Blob | undefined
  moved(at: number, length: number): void; keep(at: number, length: number, done: boolean): void; state(s: State, error: string): void; sound(volume: number, muted: boolean, rate: number): void
  /** Its settings sheet, and whether the video starts over at its end. */ settings(close: () => void): ReactNode; again(): boolean
  control(c: { play(): void; pause(): void; seek(t: number): void; retry(): void; volume(v: number): void; mute(on: boolean): void; rate(r: number): void } | null): void
}
type IosVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void }

export function VideoPlayer({ file, queue, onGo, onClose, local, stream }: { /** Set by Streaming. */ stream?: Stream; file: CloudFile; queue: CloudFile[]; onGo: (f: CloudFile) => void; onClose: () => void; /** Set for a file of this device: it can be uploaded or taken off the list, and has none of the cloud's own actions. */ local?: LocalActs }) {
  const calm = useReducedMotion(), allowed = useVideoAllowed(), soundGoesOn = useDrivePrefs().videoSound
  const box = useRef<HTMLDivElement>(null), v = useRef<HTMLVideoElement>(null), latest = useRef(file); latest.current = file
  useEffect(() => { if (!allowed && !soundGoesOn) v.current?.pause() }, [allowed, soundGoesOn])
  const [src, setSrc] = useState(''), [state, setState] = useState<State>('loading'), [waiting, setWaiting] = useState(true), [error, setError] = useState(''), [tries, setTries] = useState(0)
  const [time, setTime] = useState(0), [length, setLength] = useState(file.duration ?? 0), [ahead, setAhead] = useState(0), [sound, setSound] = useState(stored), [rate, setRate] = useState(1), [rates, setRates] = useState(false), [settings, setSettings] = useState(false)
  const [bars, setBars] = useState(true), [full, setFull] = useState(false), [side, setSide] = useState<'' | 'queue' | 'info'>(''), [resumed, setResumed] = useState(0), [flash, setFlash] = useState(''), [hover, setHover] = useState<number | null>(null)
  const at = queue.findIndex((f) => f.id === file.id), prev = queue[at - 1], next = queue[at + 1]
  const start = useRef(0), dragging = useRef(false), measuring = useRef(false)

  const st = useRef(stream); st.current = stream; const plain = !!local || !!stream, [over, setOver] = useState(false)
  const tell = (s: State, e = '') => { st.current?.state(s, e); setState(s); setError(e); useCloudVideo.setState({ id: latest.current.id, state: s, error: e }) }
  const save = useCallback((f: CloudFile, done = false, el = v.current) => { if (!el || measuring.current || !Number.isFinite(el.duration) || (!el.currentTime && !done)) return; const end = done || el.duration - el.currentTime < Math.min(15, el.duration * 0.05); if (st.current) st.current.keep(el.currentTime, el.duration, end); else if (local) keepPosition(f.id, end ? 0 : el.currentTime); else void savePosition(f, end ? 0 : el.currentTime, el.duration).catch(() => undefined) }, [!!local])   // eslint-disable-line react-hooks/exhaustive-deps

  // one video at a time, and nothing else making sound
  useEffect(() => { usePlayer.getState().pause(); if (!st.current) pauseStreaming() }, [])
  useEffect(() => {
    let on = true; const f = latest.current
    setSrc(''); setWaiting(true); setTime(tries ? start.current : f.position); setLength(f.duration ?? 0); setAhead(0); tell('loading')
    if (!tries) { start.current = f.position; setResumed(f.position > 3 ? f.position : 0); if (!plain) void viewed(f).catch(() => undefined) }
    setOver(false); (st.current ? st.current.src(tries > 0) : srcOf(f.path, tries > 0)).then((u) => { if (on) setSrc(u) }, (e: Error) => { if (on) { setWaiting(false); tell('error', plain || navigator.onLine ? e.message : 'You’re offline. The video needs a connection.') } })
    const el = v.current!
    const every = setInterval(() => { if (!el.paused) save(f) }, 15_000), hide = () => { if (document.hidden) save(f) }; document.addEventListener('visibilitychange', hide)
    return () => { on = false; clearInterval(every); document.removeEventListener('visibilitychange', hide); save(f, false, el); el.pause() }      // by now the player may already be off the page, so it is named
  }, [file.id, tries, save])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const el = v.current; return () => { el?.removeAttribute('src'); el?.load(); useCloudVideo.setState({ id: null, state: 'loading', error: '' }) } }, [])
  useEffect(() => { if (!resumed) return; const t = setTimeout(() => setResumed(0), 6000); return () => clearTimeout(t) }, [resumed])
  useEffect(() => { const el = v.current!; el.volume = sound.v; el.muted = sound.m; try { localStorage.setItem(VOL, JSON.stringify(sound)) } catch { /* */ } }, [sound])
  useEffect(() => { v.current!.playbackRate = rate }, [rate, src])
  useEffect(() => { st.current?.sound(sound.v, sound.m, rate) }, [sound, rate])
  useEffect(() => { const f = () => { setFull(!!document.fullscreenElement && document.fullscreenElement === box.current); if (!document.fullscreenElement) try { screen.orientation?.unlock() } catch { /* */ } }; document.addEventListener('fullscreenchange', f); return () => { document.removeEventListener('fullscreenchange', f); if (document.fullscreenElement === box.current && box.current) void document.exitFullscreen().catch(() => undefined) } }, [])

  // Chrome plays some videos (Dolby sound, mostly) as a silent picture without an error: once that is seen, Hobbay decodes the sound itself
  const own = useRef<Sound | null>(null), level = useRef(sound); level.current = sound
  const [deaf, setDeaf] = useState(false), [note, setNote] = useState('')
  useEffect(() => { setDeaf(false); setNote('') }, [src])
  useEffect(() => { own.current?.volume(sound.v, sound.m) }, [sound])
  useEffect(() => {
    if (!deaf || !src) return
    let on = true, close: (() => void) | undefined; const el = v.current!, f = latest.current, sorry = (what: string) => `This browser can’t play this video’s sound${what ? ` (${what})` : ''}. ${plain ? 'Open the file' : 'Download it and open it'} in a player such as VLC to hear it.`
    void (async () => {
      try {
        const { openVideo, look, follow } = await import('../sound'); if (!on) return
        const input = openVideo(st.current?.blob() ?? fileOf(f.id) ?? src); close = () => input.dispose()
        const got = await look(input); if (!on) return
        if (got.kind === 'none') setNote('This video has no sound.')
        else if (got.kind === 'unsupported') setNote(sorry(got.name))
        else if (got.kind === 'ours') { const s = await follow(el, got.track, () => { if (on) setNote('The sound stopped because the video could not be read any further.') }); if (!on) { s.stop(); return } own.current = s; s.volume(level.current.v, level.current.m) }
      } catch (e) { console.warn('[video sound]', e); if (on) setNote(sorry('')) }
    })()
    return () => { on = false; own.current?.stop(); own.current = null; close?.() }
  }, [deaf, src])   // eslint-disable-line react-hooks/exhaustive-deps
  /** True once the picture has clearly been decoded and not one byte of sound has. Only Chrome, Edge and Firefox can tell; Safari plays Dolby sound itself. */
  const silent = (el: HTMLVideoElement) => { const x = el as HTMLVideoElement & { webkitAudioDecodedByteCount?: number; webkitVideoDecodedByteCount?: number; mozHasAudio?: boolean }; return x.mozHasAudio !== undefined ? !x.mozHasAudio : x.webkitAudioDecodedByteCount === 0 && (x.webkitVideoDecodedByteCount ?? 0) > 0 }
  const played = useRef(0)
  useEffect(() => { played.current = 0 }, [src])

  // the controls leave when nothing is being pressed while it plays
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wake = useCallback(() => { setBars(true); clearTimeout(timer.current); timer.current = setTimeout(() => { if (v.current && !v.current.paused && !dragging.current && !box.current?.querySelector('[data-bars] :focus-visible')) { setBars(false); setRates(false) } }, 2800) }, [])
  useEffect(() => { wake(); return () => clearTimeout(timer.current) }, [state, wake])

  const show = (t: string) => { setFlash(t); setTimeout(() => setFlash((x) => (x === t ? '' : x)), 650) }
  const play = () => { const el = v.current!; setOver(false); void el.play().catch((e: Error) => { if (e.name === 'NotAllowedError') { setWaiting(false); tell('paused') } }) }
  const toggle = () => { const el = v.current!; if (state === 'error') return; if (el.paused) play(); else el.pause() }
  const seek = (t: number) => { const el = v.current!, d = el.duration || length; const x = Math.max(0, Math.min(d ? d - 0.05 : t, t)); if (el.readyState) el.currentTime = x; else start.current = x; setTime(x); setResumed(0) }
  const by = (s: number) => { seek((v.current?.currentTime ?? 0) + s); show(s > 0 ? `+${s} s` : `−${-s} s`) }
  const volume = (x: number) => { const n = Math.round(Math.max(0, Math.min(1, x)) * 100) / 100; setSound({ v: n, m: n === 0 }) }
  const hands = useRef({ play, seek, volume, retry: () => setTries((n) => n + 1) }); hands.current = { play, seek, volume, retry: () => setTries((n) => n + 1) }
  useEffect(() => {
    if (!st.current) return
    const c = st.current; c.control({ play: () => hands.current.play(), pause: () => v.current?.pause(), seek: (t) => hands.current.seek(t), retry: () => hands.current.retry(), volume: (x) => hands.current.volume(x), mute: (m) => setSound((s) => ({ v: s.v || 0.5, m })), rate: setRate })
    return () => c.control(null)
  }, [])
  const screenful = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else if (box.current?.requestFullscreen) { await box.current.requestFullscreen(); if ((v.current?.videoWidth ?? 0) > (v.current?.videoHeight ?? 0)) await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => undefined) } else (v.current as IosVideo)?.webkitEnterFullscreen?.() } catch { /* the browser said no */ }
  }
  const pip = document.pictureInPictureEnabled && !!HTMLVideoElement.prototype.requestPictureInPicture
  const small = () => void (document.pictureInPictureElement ? document.exitPictureInPicture() : v.current!.requestPictureInPicture()).catch(() => undefined)

  const failed = () => {
    if (!src) return
    const c = v.current?.error?.code, known = v.current?.canPlayType(file.mime)
    start.current = v.current?.currentTime || start.current; setWaiting(false)
    tell('error', !local && !st.current?.blob() && (!navigator.onLine || c === 2) ? 'The connection was lost while loading the video.' : c === 3 || c === 4 ? `This browser can’t play this ${formatOf(file)} video${known ? '. The sound or picture inside it uses a format the browser doesn’t support' : ''}. Hobbay’s player can only play what your browser supports. ${plain ? 'Open the original file in a player such as VLC.' : 'The original is safe: download it and open it in a player such as VLC.'}` : 'The video couldn’t be loaded.')
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement; if (document.querySelector('[role="alertdialog"], [data-video-settings], [aria-label="Upload to My Cloud"], [aria-label="Where should it be saved?"]') || el.matches?.('input:not([type=range]), textarea') || e.ctrlKey || e.metaKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === ' ' && el.closest?.('button')) return
      if (el.getAttribute?.('role') === 'slider' && k.startsWith('arrow')) return
      if (k === ' ' || k === 'k') toggle(); else if (k === 'arrowleft') by(-5); else if (k === 'arrowright') by(5); else if (k === 'j') by(-10); else if (k === 'l') by(10)
      else if (k === 'arrowup') { volume(sound.v + 0.05); show(`Volume ${Math.round(Math.min(1, sound.v + 0.05) * 100)}%`) } else if (k === 'arrowdown') { volume(sound.v - 0.05); show(`Volume ${Math.round(Math.max(0, sound.v - 0.05) * 100)}%`) }
      else if (k === 'm') setSound((s) => ({ ...s, m: !s.m })); else if (k === 'f') void screenful(); else if (k === 'p' && pip) small(); else if (k === 'n' && next) onGo(next); else if (k === 'b' && prev) onGo(prev)
      else if (e.key === '>' || e.key === '<') { const r = RATES[Math.max(0, Math.min(RATES.length - 1, RATES.indexOf(rate) + (e.key === '>' ? 1 : -1)))]; setRate(r); show(`${r}×`) }
      else if (k === 'home') seek(0); else if (/^\d$/.test(k)) seek((length * +k) / 10)
      else if (k === 'escape') { if (document.fullscreenElement) return; if (side) setSide(''); else onClose() } else return
      e.preventDefault(); wake()
    }
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key)
  })

  const zoom = useZoom({ on: true, picture: v, ratio: () => (v.current?.videoWidth && v.current.videoHeight ? v.current.videoWidth / v.current.videoHeight : 16 / 9), of: file.id })

  // a tap shows or hides the controls; two taps on a side jump; a mouse click plays or pauses
  const tapped = useRef({ t: 0, x: 0 }), single = useRef<ReturnType<typeof setTimeout>>(undefined)
  const press = (e: P) => {
    if (e.button || zoom.took()) return
    const r = box.current!.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, two = Date.now() - tapped.current.t < 300; clearTimeout(single.current)
    if (e.pointerType === 'mouse') { if (two) { tapped.current.t = 0; void screenful() } else { tapped.current = { t: Date.now(), x }; single.current = setTimeout(toggle, 220) } return }
    const way = x < 0.35 ? -10 : x > 0.65 ? 10 : 0
    // a skip shows only what it did, not the pause button, and each further tap skips on
    if (two && way) { tapped.current = { t: Date.now(), x }; by(way); setBars(false) }
    else if (two) { tapped.current.t = 0; toggle(); wake() }
    else { tapped.current = { t: Date.now(), x }; single.current = setTimeout(() => (bars ? setBars(false) : wake()), 280) }
  }
  useEffect(() => () => clearTimeout(single.current), [])

  const line = useRef<HTMLDivElement>(null)
  const where = (x: number) => { const r = line.current!.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * (length || 0) }
  const lineKey = (e: K) => { const s = { ArrowLeft: -5, ArrowRight: 5, PageDown: -30, PageUp: 30 }[e.key]; if (s) { e.preventDefault(); e.stopPropagation(); seek(time + s); wake() } }
  const share = length ? Math.min(100, (time / length) * 100) : 0
  const touch = !!window.matchMedia?.('(pointer: coarse)').matches
  const Vol = sound.m || !sound.v ? VolumeX : sound.v < 0.5 ? Volume1 : Volume2
  const fade = cx('transition-opacity', calm ? 'duration-0' : 'duration-300', bars || state !== 'playing' ? 'opacity-100' : 'pointer-events-none opacity-0')

  return createPortal(
    <motion.div ref={box} role="dialog" aria-modal="true" aria-label={`Video: ${file.name}`} data-testid="video-player" data-state={state} data-bars-shown={bars || state !== 'playing'} initial={calm ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}
      onPointerMove={(e) => { if (e.pointerType === 'mouse') wake() }} className={cx('fixed inset-0 z-[80] flex bg-[#0c0b0a] text-white max-sm:portrait:flex-col', !bars && state === 'playing' && 'cursor-none')}>
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        <video ref={v} src={src || undefined} playsInline preload="auto" poster="" className="absolute inset-0 h-full w-full object-contain"
          onLoadedMetadata={(e) => { const el = e.currentTarget; setLength(Number.isFinite(el.duration) ? el.duration : 0); el.playbackRate = rate; if (el.duration === Infinity) { measuring.current = true; el.currentTime = 1e9; return }   // recorded in a browser: its length is only known from its end
            if (start.current > 0 && start.current < el.duration - 1) el.currentTime = start.current; if (!stream || stream.autoplay || tries) play(); else { setWaiting(false); tell('paused') } }}
          onPlaying={() => { setWaiting(false); tell('playing') }} onPause={(e) => { if (e.currentTarget.ended || !e.currentTarget.src) return; if (state !== 'error') tell('paused'); save(file) }} onWaiting={() => setWaiting(true)} onSeeked={() => setWaiting(false)} onCanPlay={() => setWaiting(false)}
          onTimeUpdate={(e) => { if (!deaf && !e.currentTarget.paused && !measuring.current && ++played.current > 2 && silent(e.currentTarget)) setDeaf(true); if (!dragging.current && !measuring.current && e.currentTarget.readyState) { setTime(e.currentTarget.currentTime); start.current = e.currentTarget.currentTime; if (Number.isFinite(e.currentTarget.duration)) st.current?.moved(e.currentTarget.currentTime, e.currentTarget.duration) } }} onDurationChange={(e) => { const el = e.currentTarget; if (!Number.isFinite(el.duration)) return; setLength(el.duration); if (measuring.current) { measuring.current = false; el.currentTime = start.current < el.duration - 1 ? start.current : 0; play() } }}
          onProgress={(e) => { const b = e.currentTarget.buffered, t = e.currentTarget.currentTime; for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.1 && b.end(i) >= t) setAhead(b.end(i)) }}
          onEnded={(e) => { if (measuring.current || !e.currentTarget.ended) return;      /* only its length was being measured */ save(file, true); start.current = 0; if (stream?.again()) { seek(0); play(); return } if (next && !stream) onGo(next); else { tell('paused'); if (stream && next) { setOver(true); setBars(true) } } }} onError={failed} />
        {!allowed && <ParkedGate sound={soundGoesOn} className="absolute inset-0 z-[1] rounded-none" />}
        <div ref={zoom.surface} data-testid="video-surface" className="absolute inset-0 touch-none" onPointerUp={press} />
        {zoom.label && <span role="status" data-testid="zoom-label" className="pointer-events-none absolute left-1/2 top-[18%] z-[1] -translate-x-1/2 rounded-full bg-black/65 px-4 py-1.5 text-[14px] font-medium">{zoom.label}</span>}
        {waiting && state !== 'error' && <span role="status" aria-label="Loading video" className="pointer-events-none absolute inset-0 grid place-items-center"><SongRing plain size={48} /></span>}
        {over && next && <div data-testid="up-next" className="absolute inset-0 z-[1] grid place-items-center bg-black/70 p-6"><div className="w-full max-w-sm text-center"><Thumb f={next} plain className="mx-auto aspect-video w-64 rounded-xl !bg-white/10" /><p className="mt-4 text-[17px] font-medium">{next.name}</p><div className="mt-4 flex justify-center gap-2"><button onClick={() => onGo(next)} className="inline-flex h-11 items-center gap-2 rounded-md bg-white px-5 text-[15px] font-medium text-black"><Play size={17} fill="currentColor" />{stream?.nextWord}</button><button onClick={play} className="inline-flex h-11 items-center gap-2 rounded-md bg-white/15 px-5 text-[15px] font-medium"><RotateCcw size={16} />Watch again</button></div></div></div>}
        {!waiting && !over && state === 'paused' && <button type="button" aria-label="Play" onClick={toggle} className="absolute left-1/2 top-1/2 -ml-8 -mt-8 grid h-16 w-16 place-items-center rounded-full bg-black/55 transition hover:scale-105"><Play size={28} fill="currentColor" className="ml-1" /></button>}
        {flash && <span className="pointer-events-none absolute left-1/2 top-[22%] -translate-x-1/2 rounded-full bg-black/60 px-4 py-2 text-sm font-medium tabular-nums">{flash}</span>}
        {state === 'error' && <div role="alert" className="absolute inset-0 grid place-items-center p-6"><div className="max-w-md text-center"><p className="text-[14.5px] leading-relaxed text-white/85">{error}</p><div className="mt-5 flex justify-center gap-2"><button onClick={() => setTries((n) => n + 1)} className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-5 text-sm font-medium text-black"><RotateCw size={15} />Try again</button>{!plain && <button onClick={() => void act.download([file])} className="inline-flex h-10 items-center gap-2 rounded-full bg-white/15 px-5 text-sm font-medium"><Download size={15} />Download</button>}</div></div></div>}

        <div data-bars className={cx('absolute inset-x-0 top-0 flex items-center gap-1 bg-gradient-to-b from-black/70 to-transparent px-2 pb-10 pt-[max(8px,env(safe-area-inset-top))] sm:px-4', fade)}>
          <Dark label="Close" onClick={onClose}><X size={20} /></Dark>
          <div className="min-w-0 flex-1 px-1"><div className="truncate text-[14.5px] font-medium">{file.name}</div><div className="truncate text-[12px] text-white/60">{[stream ? stream.where : local ? 'On this device' : 'In My Cloud', formatOf(file), file.width && file.height ? `${file.width} × ${file.height}` : '', file.size ? bytes(file.size) : '', queue.length > 1 ? `${at + 1} of ${queue.length}` : ''].filter(Boolean).join(' · ')}</div></div>
          {stream ? <Dark label={stream.save.label} disabled={stream.save.done} onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); stream.save.open() }}>{stream.save.done ? <HardDriveDownload size={19} /> : <Download size={19} />}</Dark> : local ? <LocalBar f={file} acts={local} /> : <Dark label={file.favourite ? 'Remove from favourites' : 'Add to favourites'} on={file.favourite} onClick={() => void act.favourite([file])}><Star size={19} fill={file.favourite ? 'currentColor' : 'none'} /></Dark>}
          {!stream && <Dark label="Video details" on={side === 'info'} onClick={() => setSide(side === 'info' ? '' : 'info')}><Info size={19} /></Dark>}
          {!plain && <><Dark label="Download" onClick={() => void act.download([file])}><Download size={19} /></Dark>
            <Dark label="Delete" onClick={() => void act.trash([file])}><Trash2 size={18} /></Dark></>}
        </div>

        <div data-bars className={cx('absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-12 sm:px-5', fade)}>
          {note && state !== 'error' && <div role="status" data-testid="video-sound-note" className="mb-3 flex items-center gap-2 text-[13px]"><VolumeX size={16} className="shrink-0" /><span>{note}</span></div>}
          {(sound.m || !sound.v) && !note && state !== 'error' && <div className="mb-3 flex items-center gap-3 text-[13px]"><span>The sound is off.</span><button onClick={() => setSound((s) => ({ v: s.v || 0.8, m: false }))} className="font-medium text-[#e9bd74] hover:underline">Turn it on</button></div>}
          {resumed > 0 && state !== 'error' && <div className="mb-3 flex items-center gap-3 text-[13px]"><span>Carrying on from {clock(resumed)}</span><button onClick={() => seek(0)} className="font-medium text-[#e9bd74] hover:underline">Start from the beginning</button></div>}
          <div ref={line} role="slider" tabIndex={0} aria-label="Position in the video" aria-valuemin={0} aria-valuemax={Math.round(length)} aria-valuenow={Math.round(time)} aria-valuetext={`${clock(time)} of ${clock(length)}`} onKeyDown={lineKey} className="group relative h-6 cursor-pointer touch-none"
            onPointerDown={(e) => { if (!length) return; e.currentTarget.setPointerCapture?.(e.pointerId); dragging.current = true; setTime(where(e.clientX)) }} onPointerMove={(e) => { setHover(where(e.clientX)); if (dragging.current) setTime(where(e.clientX)) }} onPointerUp={(e) => { if (dragging.current) { dragging.current = false; seek(where(e.clientX)); wake() } }} onPointerCancel={() => { dragging.current = false }} onPointerLeave={() => setHover(null)}>
            <div className="absolute inset-x-0 top-1/2 -mt-[2px] h-1 overflow-hidden rounded-full bg-white/25 transition-[height,margin] group-hover:-mt-[3px] group-hover:h-1.5"><div className="absolute inset-y-0 left-0 bg-white/35" style={{ width: `${length ? Math.min(100, (ahead / length) * 100) : 0}%` }} /><div className="absolute inset-y-0 left-0 bg-[#e0a64f]" style={{ width: `${share}%` }} /></div>
            <span className="absolute top-1/2 -ml-[7px] -mt-[7px] h-3.5 w-3.5 rounded-full bg-white shadow" style={{ left: `${share}%` }} />
            {hover !== null && length > 0 && <span className="pointer-events-none absolute -top-6 -translate-x-1/2 rounded bg-black/80 px-1.5 py-0.5 text-[11.5px] tabular-nums max-sm:hidden" style={{ left: `${(hover / length) * 100}%` }}>{clock(hover)}</span>}
          </div>
          <div className="mt-1 flex items-center gap-0.5 sm:gap-1">
            <Dark label="Previous video" disabled={!prev} onClick={() => prev && onGo(prev)}><SkipBack size={19} fill="currentColor" /></Dark>
            <Dark label="Back 10 seconds" className="max-sm:hidden" onClick={() => by(-10)}><RotateCcw size={18} /></Dark>
            <Dark label={state === 'playing' ? 'Pause' : 'Play video'} className="bg-white/15" onClick={toggle}>{state === 'playing' ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}</Dark>
            <Dark label="Forward 10 seconds" className="max-sm:hidden" onClick={() => by(10)}><RotateCw size={18} /></Dark>
            <Dark label="Next video" disabled={!next} onClick={() => next && onGo(next)}><SkipForward size={19} fill="currentColor" /></Dark>
            <span data-testid="video-time" className="px-1 text-[12.5px] tabular-nums text-white/85 sm:px-2">{clock(time)} / {length ? clock(length) : '–:––'}</span>
            <span className="flex-1" />
            {/* a phone has its own volume keys */}
            {!touch && <><Dark label={sound.m ? 'Unmute' : 'Mute'} onClick={() => setSound((s) => (s.m && !s.v ? { v: 0.5, m: false } : { ...s, m: !s.m }))}><Vol size={19} /></Dark>
            <input type="range" min={0} max={100} value={sound.m ? 0 : Math.round(sound.v * 100)} onChange={(e) => volume(+e.target.value / 100)} aria-label="Volume" className="h-1 w-20 accent-[#e0a64f] max-sm:hidden" /></>}
            <div className="relative">
              <button type="button" aria-label={`Playback speed: ${rate}×`} aria-expanded={rates} onClick={() => setRates((x) => !x)} className="h-10 rounded-full px-2.5 text-[13px] font-medium tabular-nums hover:bg-white/15">{rate}×</button>
              {rates && <div role="menu" aria-label="Playback speed" className="absolute bottom-11 right-0 rounded-2xl bg-[#1f1c19] p-1.5 shadow-2xl">{RATES.map((r) => <button key={r} role="menuitemradio" aria-checked={r === rate} onClick={() => { setRate(r); setRates(false) }} className={cx('block w-20 rounded-xl px-3 py-1.5 text-left text-[13px] tabular-nums hover:bg-white/10', r === rate && 'text-[#e9bd74]')}>{r}×</button>)}</div>}
            </div>
            {queue.length > 1 && <Dark label="Video queue" on={side === 'queue'} onClick={() => setSide(side === 'queue' ? '' : 'queue')}><ListVideo size={19} /></Dark>}
            {stream && <Dark label="Settings" onClick={() => setSettings(true)}><Settings size={18} /></Dark>}
            {pip && <Dark label="Picture in picture" className="max-sm:hidden" onClick={small}><PictureInPicture2 size={18} /></Dark>}
            <Dark label={full ? 'Leave full screen' : 'Full screen'} onClick={() => void screenful()}>{full ? <Minimize size={19} /> : <Maximize size={19} />}</Dark>
          </div>
        </div>
      </div>
      {settings && stream?.settings(() => setSettings(false))}
      {side && <aside aria-label={side === 'queue' ? 'Video queue' : 'Video details'} className="shrink-0 overflow-auto bg-[#1b1917] p-4 max-sm:portrait:max-h-[45%] sm:w-80 max-sm:landscape:w-64">
        <div className="mb-3 flex items-center justify-between"><h2 className="text-[15px] font-semibold">{side === 'queue' ? 'Up next' : 'Details'}</h2><Dark label="Close panel" onClick={() => setSide('')}><X size={17} /></Dark></div>
        {side === 'info' ? <Facts f={file} dark /> : <ol className="space-y-1">{queue.slice(Math.max(0, at - 20), at + 80).map((f) => <li key={f.id}><button aria-current={f.id === file.id} onClick={() => onGo(f)} className={cx('flex w-full items-center gap-3 rounded-xl p-1.5 text-left hover:bg-white/10', f.id === file.id && 'bg-white/10')}><Thumb f={f} plain className="h-12 w-20 shrink-0 rounded-lg !bg-white/10" /><span className="min-w-0"><span className={cx('line-clamp-2 text-[13px]', f.id === file.id && 'text-[#e9bd74]')}>{f.name}</span><span className="text-[11.5px] text-white/55">{f.duration ? clock(f.duration) : bytes(f.size)}</span></span></button></li>)}</ol>}
      </aside>}
    </motion.div>, document.body)
}
