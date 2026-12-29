import { create } from 'zustand'
import type { Track } from '@/db/types'
import { createLocalBackend, createYouTubeBackend, type Backend, type BackendFactory, type Handlers } from './backends'
import { checkNetwork, useNetwork } from '@/lib/network'
import { getTrack, logPlay } from './library'
import { posterOf } from './posters'

export type Repeat = 'off' | 'all' | 'one'
export type Status = 'idle' | 'loading' | 'playing' | 'paused' | 'error'

interface PlayerState {
  queue: Track[]
  /** Changes whenever the queue is replaced or cleared, so background work for an old queue stops. */
  queueId: number
  index: number
  status: Status
  position: number
  duration: number
  volume: number
  shuffle: boolean
  repeat: Repeat
  error: string | null
  notice: string | null
  fullscreen: boolean
  /** Songs play as audio only; the video is shown just while this is on. */
  showVideo: boolean
  queueOpen: boolean
  current: () => Track | null
  playTracks: (tracks: Track[], start?: number, o?: { shuffle?: boolean }) => Promise<void>
  jumpTo: (i: number) => Promise<void>
  toggle: () => Promise<void>
  play: () => Promise<void>
  pause: () => void
  stop: () => void
  next: () => Promise<void>
  prev: () => Promise<void>
  seek: (ms: number) => void
  setVolume: (v: number) => void
  /** Temporary output level (0–1) on top of the volume — used for fade-outs. Not saved. */
  setGain: (g: number) => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  enqueue: (t: Track, playNext?: boolean) => void
  /** A song you pick: it plays before the rest of the list, after any you picked earlier. */
  addToQueue: (t: Track) => void
  /** You cleared the queue, so nothing is added to it until you play something else. */
  cleared: boolean
  /** The last song finished, or you pressed Next on it, and nothing follows yet: songs that arrive now start by themselves. */
  ranOut: boolean
  removeFromQueue: (i: number) => void
  moveInQueue: (from: number, to: number) => void
  clearQueue: (rebuilding?: boolean) => void
  setFullscreen: (v: boolean) => void
  setShowVideo: (v: boolean) => void
  captions: boolean
  /** True only while the video itself reports that it is playing (used to keep the embedded player's own UI covered). */
  videoLive: boolean; needsTap: boolean
  /** Playback is held for the internet; it continues from `position` when the connection returns. */
  waiting: boolean
  /** Why the music last stopped without being asked to, for "why did my music stop?". */
  lastStop: { reason: 'network' | 'interrupted' | 'error'; at: number; position: number; title: string } | null
  /** Data the player really holds ahead of the playhead (ms), or null when the source doesn't say. */
  bufferedAhead: () => number | null
  setCaptions: (v: boolean) => void
  setQueueOpen: (v: boolean) => void
  patchTrack: (t: Track) => void
}

const VOL_KEY = 'gm-music-volume'
const readVolume = () => { try { const v = Number(localStorage.getItem(VOL_KEY)); return v >= 0 && v <= 1 && localStorage.getItem(VOL_KEY) !== null ? v : 0.8 } catch { return 0.8 } }

// ------------------------------------------------------------ backends (injectable for tests)
let factories: Record<'local' | 'youtube', BackendFactory> = { local: createLocalBackend, youtube: createYouTubeBackend }
export function setBackendFactories(f: Partial<typeof factories>) { factories = { ...factories, ...f }; backends = {}; active = null }
let backends: Partial<Record<'local' | 'youtube', Backend>> = {}
let active: Backend | null = null
let seq = 0

const shuffled = <T,>(a: T[]): T[] => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]] } return r }
let originalOrder: string[] = []
const online = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)
const playable = (t: Track) => t.kind === 'local' || online()

/** Playback diagnostics (track ids and states only, never names). In the browser console: filter by "[music]". */
const log = (event: string, extra: Record<string, unknown> = {}) => { if (import.meta.env.MODE !== 'test') console.debug('[music]', event, { hidden: typeof document !== 'undefined' && document.hidden, ...extra }) }

// ------------------------------------------------------------ background playback
// What the listener last asked for. A pause that the phone/browser forces when the screen turns off is NOT a user pause,
// so while the user wants music we quietly press play again (a couple of tries) instead of letting the song die.
let intent: 'play' | 'pause' = 'pause'
let gain = 1
/**
 * Smooth transitions. There is one player, so two streamed songs can't sound at once: the end of a song fades out and the next
 * one fades in. Kept apart from `gain`, which belongs to the sleep timer and to talking.
 */
export const FADE_OUT = 3200, FADE_IN = 1400
let blend = 1, blendTimer: ReturnType<typeof setInterval> | undefined, blending = false, fadeIn = false
let blendOn = () => true
export const setBlendSetting = (fn: () => boolean) => { blendOn = fn }
function blendTo(to: number, ms: number, apply: () => void) {
  clearInterval(blendTimer); blending = false
  if (ms <= 0) { if (blend !== to) { blend = to; apply() } return }
  const from = blend, t0 = Date.now(); blending = true
  blendTimer = setInterval(() => { const k = Math.min(1, (Date.now() - t0) / ms); blend = from + (to - from) * k; apply(); if (k >= 1) { clearInterval(blendTimer); blending = false } }, 80)
}
/** Lets the sleep timer end the session when a song or the queue finishes (return true to stop instead of advancing). */
let advanceGuard: ((index: number, length: number) => boolean) | null = null
export const setAdvanceGuard = (fn: typeof advanceGuard) => { advanceGuard = fn }
let hiddenAt = 0; let resumeTries = 0; let resumeWindow = 0
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden) { hiddenAt = Date.now(); resumeTries = 0 } else hiddenAt = 0 })
// Only the pause that arrives right as the screen turns off is the browser's doing. A later one (call, headphones unplugged, another app) stays paused.
const recentlyHidden = () => typeof document !== 'undefined' && hiddenAt > 0 && Date.now() - hiddenAt < 4000
// YouTube pauses its embedded player once the page is hidden. While you still want music, nudge it back every few seconds.
if (typeof document !== 'undefined' && typeof setInterval !== 'undefined') setInterval(() => {
  if (!document.hidden || intent !== 'play' || !active || active.kind !== 'youtube') return
  const s = usePlayer.getState(); if ((s.status === 'playing' || s.status === 'loading') && !s.videoLive) void active.play().catch(() => {})
}, 3000)

/** A silent, looping audio track. While a streamed song plays it makes the phone treat this page as an active media player, so the
 *  lock-screen / notification controls stay available and the page isn't put to sleep. */
function silentWavUrl() {
  const rate = 8000, n = rate, b = new Uint8Array(44 + n); const dv = new DataView(b.buffer)
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i) }
  w(0, 'RIFF'); dv.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); w(36, 'data'); dv.setUint32(40, n, true)
  b.fill(128, 44)
  let bin = ''; for (const x of b) bin += String.fromCharCode(x)
  return `data:audio/wav;base64,${btoa(bin)}`
}
let keep: HTMLAudioElement | null = null
function keepAlive(on: boolean) {
  if (typeof Audio === 'undefined' || /jsdom/i.test(navigator.userAgent)) return
  try {
    if (on) { if (!keep) { keep = new Audio(silentWavUrl()); keep.loop = true } void keep.play()?.catch(() => { /* needs a user gesture first */ }) }
    else keep?.pause()
  } catch { /* unsupported */ }
}

let startTimer: ReturnType<typeof setTimeout> | undefined
let stallTimer: ReturnType<typeof setTimeout> | undefined
const STALL_MS = 3000
/** After this long without internet the music no longer restarts by itself (nobody wants a surprise hours later). */
const RESUME_WITHIN_MS = 30 * 60_000
let lastState: string | null = null

/** Songs you put in the queue yourself, and songs you took out of it. */
const picked = new Set<string>()
export const dropped = new Set<string>()
const pickedAhead = (queue: Track[], index: number) => { let n = 0; while (queue[index + 1 + n] && picked.has(queue[index + 1 + n].id)) n++; return n }

export const usePlayer = create<PlayerState>((set, get) => {
  const loudness = () => get().volume * gain * blend, apply = () => active?.setVolume(loudness())
  /** Called with every report of the position. In the middle of a song it is always at full level, whatever happened before. */
  function shape(ms: number, dur: number) {
    if (get().status !== 'playing') return
    const { queue, index, repeat } = get(), left = dur - ms, follows = repeat === 'all' || (repeat === 'off' && index + 1 < queue.length)
    if (blendOn() && follows && dur > 60_000 && left > 0 && left <= FADE_OUT) { if (!blending && blend > 0.2) blendTo(0.12, left - 200, apply) }
    else if (blend < 1 && (!blending || ms > 2 * FADE_IN)) blendTo(1, blending ? 0 : 300, apply)
  }
  const handlers: Handlers = {
    time: (ms, dur) => { if (get().waiting) return; set((s) => ({ position: ms, duration: dur ?? s.duration })); shape(ms, dur ?? get().duration) },
    state: (st) => {
      log('backend', { state: st, intent, track: get().current()?.id })
      // Sound that nobody asked for (a late YouTube start after pause or stop) is switched off at once.
      if (st === 'playing' && intent !== 'play') { log('unrequested play blocked'); active?.pause(); return }
      lastState = st
      clearTimeout(stallTimer)
      if (st === 'buffering') {
        if (get().status === 'playing') set({ status: 'loading', videoLive: false })     // silence is not "playing"
        if (intent === 'play' && active?.kind === 'youtube') watchStall(seq)
        return
      }
      if (st === 'blocked') { if (intent === 'play') askForTap(); return }
      if (st === 'playing' && fadeIn) { fadeIn = false; blendTo(1, FADE_IN, apply) }
      if (st === 'playing') set({ status: 'playing', error: null, videoLive: true, needsTap: false, ...(get().needsTap ? { notice: null } : {}) })
      else if (st === 'paused') {
        set({ videoLive: false })
        if (intent === 'play' && recentlyHidden() && get().status === 'playing') {      // paused by the phone / YouTube going to the background
          if (Date.now() - resumeWindow > 60_000) { resumeWindow = Date.now(); resumeTries = 0 }
          if (resumeTries++ < 5) { const me = seq; set({ status: 'loading' }); setTimeout(() => { if (me === seq && intent === 'play') void active?.play().catch(() => {}) }, 150 * resumeTries); return }
        }
        if (get().status === 'playing') { intent = 'pause'; note('interrupted') }            // someone else paused us: never restart by ourselves
        set((s) => (s.status === 'loading' ? s : { status: 'paused' }))
      }
      else if (st === 'ended') { set({ videoLive: false }); void onEnded() }
    },
    error: (message) => {
      clearTimeout(stallTimer)
      const stream = active?.kind === 'youtube' && intent === 'play'; const my = seq
      fail(message)
      // A stream failing because the connection dropped is a wait, not a broken song.
      if (stream) void checkNetwork().then((n) => { if (n === 'offline' && my === seq && intent === 'play' && get().status === 'error') hold() })
    },
  }
  function note(reason: 'network' | 'interrupted' | 'error') { const s = get(); set({ lastStop: { reason, at: Date.now(), position: s.position, title: s.current()?.title ?? '' } }) }
  function fail(message: string) { note('error'); set({ status: 'error', error: message, videoLive: false }); syncMediaSession() }
  /** The buffer is empty and there is no internet: stop honestly and remember the place. */
  function hold() {
    note('network'); intent = 'pause'; clearTimeout(startTimer); clearTimeout(stallTimer); active?.pause()
    set({ waiting: true, status: 'paused', videoLive: false, needsTap: false, error: null, notice: 'Waiting for the internet. The music will continue from here.' }); syncMediaSession()
    void checkNetwork()                  // keeps asking until the connection returns
  }
  function watchStall(my: number) {
    clearTimeout(stallTimer)
    stallTimer = setTimeout(() => void checkNetwork().then((n) => {
      if (my !== seq || intent !== 'play' || lastState !== 'buffering') return
      if (n === 'offline') hold(); else watchStall(my)                 // slow but connected: let the player keep loading
    }), STALL_MS)
  }
  /** The connection is back: ask the same player for the rest of the song, from where it stopped. */
  async function recover() {
    const s = get(); const t = s.current()
    if (!s.waiting || !t) return
    if (!s.lastStop || Date.now() - s.lastStop.at > RESUME_WITHIN_MS) { set({ waiting: false, notice: 'The internet is back. Tap play to continue.' }); return }
    const at = s.position
    if (!at) { await startAt(s.index); return }
    const my = ++seq; intent = 'play'; set({ waiting: false, status: 'loading', notice: 'Back online — resuming the stream.' })
    try {
      const b = backendFor(t.kind)
      if (t.ytVideoId) await b.load(t, at); else b.seek(at)
      if (my !== seq || intent !== 'play') return
      await b.play(); syncMediaSession()
    } catch { if (my === seq) hold() }
  }
  useNetwork.subscribe((n, prev) => { if (n.status === 'online' && prev.status !== 'online') void recover() })
  const backendFor = (kind: 'local' | 'youtube') => {
    if (active && active.kind !== kind) { active.pause(); if (active.kind === 'youtube') active.release(), delete backends.youtube }
    const b = (backends[kind] ??= factories[kind](handlers)); b.setVolume(loudness()); active = b; return b
  }

  async function onEnded() {
    const { repeat, index, queue } = get()
    if (advanceGuard?.(index, queue.length)) { intent = 'pause'; set({ status: 'paused', position: 0 }); active?.seek(0); syncMediaSession(); return }
    if (repeat === 'one') { active?.seek(0); await active?.play(); return }
    const upcoming = index + 1 < queue.length ? index + 1 : repeat === 'all' ? 0 : -1
    // The song finished from the buffer while offline: wait at the next one instead of failing.
    if (upcoming >= 0 && !online() && !queue.some(playable)) { set({ index: upcoming, position: 0, duration: queue[upcoming].durationMs ?? 0 }); hold(); return }
    if (upcoming >= 0) { fadeIn = blendOn(); if (fadeIn) { clearInterval(blendTimer); blending = false; blend = 0.12 } await get().next() }
    else { set({ status: 'paused', position: 0, ranOut: true }); active?.seek(0); syncMediaSession() }
  }

  /** The phone refused to start the video by itself: show it, so one real tap on it starts the song. */
  function askForTap() {
    active?.pause()                       // cancels a start that is still pending; the tap itself is still welcome (intent stays "play")
    const visible = typeof document === 'undefined' || !document.hidden
    set({ status: 'paused', needsTap: visible, ...(visible ? { showVideo: true } : {}), notice: visible ? 'Tap the video once to start this song.' : 'Open the app and tap play to start this song.' }); syncMediaSession()
  }

  /** Waits for a stream to really start. Buffering is given time; a stuck player is nudged, then reloaded once, before asking for a tap. */
  function watchStart(my: number) {
    clearTimeout(startTimer); lastState = null
    let secs = 0
    const tick = () => {
      if (my !== seq || intent !== 'play' || get().videoLive || get().position > 0 || get().status === 'error' || get().needsTap) return
      secs++
      const buffering = lastState === 'buffering'
      const t = get().current()
      if (secs === 5 && !buffering) void active?.play().catch(() => {})
      if (secs === 10 && !buffering && t) void active?.load(t, (t.ytStart ?? 0) * 1000).then(() => { if (my === seq && intent === 'play') return active?.play() }).catch(() => {})
      if (secs >= (buffering ? 45 : 18)) { askForTap(); return }
      startTimer = setTimeout(tick, 1000)
    }
    startTimer = setTimeout(tick, 1000)
  }

  async function startAt(i: number, dir: 1 | -1 = 1, from = 0) {
    log('play requested', { track: get().queue[i]?.id, volume: get().volume })
    intent = 'play'
    const my = ++seq
    clearTimeout(stallTimer); set({ waiting: false, ranOut: false }); if (!fadeIn) blendTo(1, 0, apply)
    let q = get().queue; let idx = i
    // Skip tracks that cannot play right now (YouTube while offline).
    let skipped = 0
    while (idx >= 0 && idx < q.length && !playable(q[idx])) { skipped++; idx += dir }
    if (idx < 0 || idx >= q.length) {
      if (get().repeat === 'all' && skipped < q.length) idx = dir === 1 ? q.findIndex(playable) : q.length - 1 - [...q].reverse().findIndex(playable)
      if (idx < 0 || idx >= q.length || !playable(q[idx])) { set({ status: 'error', error: 'You’re offline, and the rest of this queue needs internet to stream.', index: Math.min(Math.max(i, 0), q.length - 1) }); return }
    }
    const t = q[idx]
    set({ videoLive: false, needsTap: false, index: idx, status: 'loading', error: null, notice: skipped ? `Skipped ${skipped} song${skipped === 1 ? '' : 's'} — you’re offline.` : null, position: 0, duration: t.durationMs ?? 0 })
    try {
      const b = backendFor(t.kind)
      await b.load(t, from || (t.kind === 'youtube' ? (t.ytStart ?? 0) * 1000 : 0))
      if (from && t.kind === 'local') b.seek(from)
      if (my !== seq) { if (intent !== 'play') b.pause(); return }
      if (intent !== 'play') { b.pause(); set({ status: 'paused' }); return }      // paused while it was still loading
      await b.play()
      if (my !== seq) return
      // A local file is audible once play() resolves. A stream only counts as playing when its player says so.
      if (t.kind === 'local') set((s) => (s.status === 'loading' ? { status: 'playing' } : s))
      if (typeof document !== 'undefined' && document.hidden && t.kind === 'youtube') for (const ms of [600, 1800, 4000]) setTimeout(() => { if (my === seq && intent === 'play' && !get().videoLive) void active?.play().catch(() => {}) }, ms)   // a song started while the screen is off: nudge it until it really plays
      const fresh = (await getTrack(t.id)) ?? t
      void logPlay(fresh).then(() => getTrack(t.id)).then((u) => { if (u && my === seq) get().patchTrack(u) }).catch(() => { /* history is best-effort */ })
      syncMediaSession()
      if (t.kind === 'youtube') watchStart(my)
    } catch (e) {
      if (my !== seq) return
      const name = (e as { name?: string })?.name
      const message = name === 'NotAllowedError' ? 'Your browser blocked autoplay. Tap play to start the music.' : e instanceof Error ? e.message : 'This track could not be played.'
      set({ status: name === 'NotAllowedError' ? 'paused' : 'error', error: message }); syncMediaSession()
    }
  }

  return {
    cleared: false, ranOut: false,
    queue: [], queueId: 0, index: -1, status: 'idle', position: 0, duration: 0, volume: readVolume(), shuffle: false, repeat: 'off', error: null, notice: null, fullscreen: false, showVideo: false, queueOpen: false,
    current: () => get().queue[get().index] ?? null,
    waiting: false, lastStop: null,
    bufferedAhead() { const end = active?.bufferedMs?.(); return end === null || end === undefined || !get().current() ? null : Math.max(0, end - get().position) },

    async playTracks(tracks, start = 0, o = {}) {
      if (!tracks.length) return
      const useShuffle = o.shuffle ?? get().shuffle
      originalOrder = tracks.map((t) => t.id)
      picked.clear(); dropped.clear()
      set((s) => ({ queueId: s.queueId + 1, cleared: false }))
      if (useShuffle) { const first = tracks[start] ?? tracks[0]; const rest = shuffled(tracks.filter((t) => t.id !== first.id)); set({ queue: [first, ...rest], shuffle: true }); await startAt(0) }
      else { set({ queue: [...tracks], shuffle: false }); await startAt(Math.min(start, tracks.length - 1)) }
    },
    async jumpTo(i) { if (i >= 0 && i < get().queue.length) await startAt(i) },
    async toggle() { const s = get(); if (s.status === 'playing' || s.status === 'loading') s.pause(); else await s.play() },
    async play() {
      const s = get()
      if (s.waiting) {
        set({ waiting: false })
        if (s.current()?.kind === 'youtube' && s.position > 0 && (await checkNetwork()) !== 'offline') { set({ waiting: true }); await recover(); return }
      }
      if (s.index < 0 && s.queue.length) return startAt(0)
      if (!active && s.queue[s.index]) return startAt(s.index, 1, s.position)     // a queue restored after a refresh
      if (s.status === 'error' && s.queue[s.index]) return startAt(s.index)
      intent = 'play'; resumeTries = 0; resumeWindow = Date.now(); set({ needsTap: false, notice: null })
      if (!active) return
      log('resume', { track: s.current()?.id, volume: s.volume })
      try { if (active.kind === 'youtube') set({ status: 'loading', error: null }); await active.play(); if (active.kind === 'local') set({ status: 'playing', error: null }); else watchStart(seq) } catch (e) { set({ error: e instanceof Error ? e.message : 'Could not resume.' }) }
      syncMediaSession()
    },
    pause() { log('pause'); intent = 'pause'; clearTimeout(stallTimer); active?.pause(); set({ needsTap: false, waiting: false, ranOut: false }); set((s) => (s.status === 'playing' || s.status === 'loading' ? { status: 'paused' } : s)); syncMediaSession() },
    stop() { log('stop'); seq++; intent = 'pause'; clearTimeout(stallTimer); active?.pause(); set((s) => ({ queueId: s.queueId + 1 })); fadeIn = false; blendTo(1, 0, apply); set({ waiting: false, ranOut: false, status: 'idle', needsTap: false, position: 0, queue: [], index: -1, error: null, notice: null, fullscreen: false, showVideo: false }); syncMediaSession() },
    async next() {
      const { index, queue, repeat } = get(); if (!queue.length) return
      const n = index + 1 < queue.length ? index + 1 : repeat === 'all' ? 0 : -1
      if (n < 0) { set({ status: 'paused', position: 0, ranOut: true }); active?.pause(); return }
      await startAt(n, 1)
    },
    async prev() {
      const { index, queue, repeat, position } = get(); if (!queue.length) return
      if (position > 3000 || (index === 0 && repeat !== 'all')) { active?.seek(0); set({ position: 0 }); return }
      await startAt(index > 0 ? index - 1 : queue.length - 1, -1)
    },
    seek(ms) { const d = get().duration; const t = Math.max(0, d ? Math.min(ms, d) : ms); blendTo(1, 0, apply); active?.seek(t); set({ position: t }) },
    setGain(g) { gain = Math.min(1, Math.max(0, g)); apply() },
    setVolume(v) { const x = Math.min(1, Math.max(0, v)); active?.setVolume(x * gain * blend); try { localStorage.setItem(VOL_KEY, String(x)) } catch { /* */ } set({ volume: x }) },
    toggleShuffle() {
      const { shuffle, queue, index } = get(); const cur = queue[index]
      if (!shuffle) { originalOrder = queue.map((t) => t.id); const mine = queue.slice(index + 1, index + 1 + pickedAhead(queue, index)); const rest = shuffled(queue.filter((t, i) => i !== index && !mine.includes(t))); set({ shuffle: true, queue: cur ? [cur, ...mine, ...rest] : rest, index: cur ? 0 : -1 }) }
      else { const byId = new Map(queue.map((t) => [t.id, t])); const restored = originalOrder.map((id) => byId.get(id)).filter(Boolean) as Track[]; for (const t of queue) if (!restored.includes(t)) restored.push(t)
        // the songs you queued stay next in line
        const mine = queue.slice(index + 1, index + 1 + pickedAhead(queue, index))
        for (const t of mine) restored.splice(restored.indexOf(t), 1)
        restored.splice(cur ? restored.indexOf(cur) + 1 : 0, 0, ...mine); set({ shuffle: false, queue: restored, index: cur ? restored.findIndex((t) => t.id === cur.id) : -1 }) }
    },
    cycleRepeat() { set((s) => ({ repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off' })) },
    enqueue(t, playNext = false) {
      const { queue, index } = get()
      if (playNext) picked.add(t.id)
      if (!queue.length) { set({ queue: [t] }); return }
      const q = [...queue]; q.splice(playNext ? index + 1 : q.length, 0, t); set({ queue: q }); originalOrder.push(t.id)
    },
    addToQueue(t) {
      const { queue, index } = get(); const at = queue.length ? index + 1 + pickedAhead(queue, index) : 0
      picked.add(t.id); dropped.delete(t.id)
      const q = [...queue]; q.splice(at, 0, t); set({ queue: q }); originalOrder.push(t.id)
    },
    removeFromQueue(i) {
      const { queue, index } = get(); if (i < 0 || i >= queue.length || i === index) return
      dropped.add(queue[i].id)
      const q = queue.filter((_, k) => k !== i); set({ queue: q, index: i < index ? index - 1 : index })
    },
    moveInQueue(from, to) {
      const { queue, index } = get(); if (from < 0 || to < 0 || from >= queue.length || to >= queue.length || from === to) return
      const q = [...queue]; const [x] = q.splice(from, 1); q.splice(to, 0, x)
      let idx = index; if (from === index) idx = to; else if (from < index && to >= index) idx = index - 1; else if (from > index && to <= index) idx = index + 1
      set({ queue: q, index: idx })
    },
    clearQueue(rebuilding) { const cur = get().current(); picked.clear(); set({ queue: cur ? [cur] : [], index: cur ? 0 : -1, cleared: !rebuilding }) },
    setFullscreen: (v) => set({ fullscreen: v }),
    setShowVideo: (v) => set({ showVideo: v }),
    captions: false, videoLive: false, needsTap: false,
    setCaptions(v) { set({ captions: v }); active?.captions?.(v) },
    setQueueOpen: (v) => set({ queueOpen: v }),
    patchTrack(t) { set((s) => ({ queue: s.queue.map((x) => (x.id === t.id ? t : x)) })) },
  }
})

// ------------------------------------------------------------ the queue survives a refresh (paused, never auto-started)
const QUEUE_KEY = 'gm-music-queue'
let savedAt = 0
usePlayer.subscribe((s, prev) => {
  const moved = s.queue !== prev.queue || s.index !== prev.index || s.status !== prev.status
  if (!moved && Date.now() - savedAt < 5000) return
  savedAt = Date.now()
  try {
    if (!s.queue.length) localStorage.removeItem(QUEUE_KEY)
    else { const from = Math.max(0, s.index - 50); localStorage.setItem(QUEUE_KEY, JSON.stringify({ queue: s.queue.slice(from, from + 200).map(({ artwork: _a, ...t }) => t), index: s.index - from, position: s.position })) }
  } catch { /* storage full or unavailable */ }
})
export async function restoreQueue() {
  try {
    const d = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? 'null') as { queue: Track[]; index: number; position: number } | null
    if (!d?.queue?.length) return
    const queue = await Promise.all(d.queue.map(async (t) => (await getTrack(t.id)) ?? t))
    if (usePlayer.getState().queue.length) return                      // something was started meanwhile
    const index = Math.min(Math.max(d.index, 0), queue.length - 1)
    usePlayer.setState({ queue, index, position: d.position || 0, duration: queue[index].durationMs ?? 0, status: 'paused' })
  } catch { /* a damaged save is ignored */ }
}

// ------------------------------------------------------------ MediaSession (lock-screen / notification controls)
const art = (t: Track): MediaImage[] => posterOf(t) ? [{ src: posterOf(t)!, sizes: '500x750' }]
  : t.artwork ? [{ src: t.artwork, sizes: '512x512' }]
  : t.ytVideoId ? [{ src: `https://i.ytimg.com/vi/${t.ytVideoId}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' }, { src: `https://i.ytimg.com/vi/${t.ytVideoId}/mqdefault.jpg`, sizes: '320x180', type: 'image/jpeg' }]
  : [{ src: `${import.meta.env.BASE_URL}icon-512.png`, sizes: '512x512', type: 'image/png' }]
// Keep the lock-screen card, the keep-alive track and play/pause state in step with the player.
usePlayer.subscribe((s, prev) => {
  if (s.status !== prev.status || s.index !== prev.index || s.queue[s.index]?.id !== prev.queue[prev.index]?.id) {
    // stay "active" through the gap between two songs too: if the silent track stops while the next song loads, the phone puts the page to sleep and the music dies
    keepAlive((s.status === 'playing' || (s.status === 'loading' && intent === 'play')) && s.current()?.kind === 'youtube'); syncMediaSession()
  }
})
function syncMediaSession() {
  try {
    const ms = navigator.mediaSession; if (!ms) return
    const s = usePlayer.getState(); const t = s.current()
    ms.playbackState = s.status === 'playing' || (s.status === 'loading' && intent === 'play') ? 'playing' : s.status === 'paused' ? 'paused' : 'none'
    if (!t) { ms.metadata = null; return }
    if (typeof MediaMetadata !== 'undefined') ms.metadata = new MediaMetadata({ title: t.title, artist: t.artist ?? 'Hobbay Music', album: t.album ?? '', artwork: art(t) })
  } catch { /* unsupported */ }
}
export function installMediaSession() {
  try {
    const ms = navigator.mediaSession; if (!ms) return false
    const set = (a: MediaSessionAction, fn: MediaSessionActionHandler) => { try { ms.setActionHandler(a, fn) } catch { /* action unsupported */ } }
    set('play', () => void usePlayer.getState().play()); set('pause', () => usePlayer.getState().pause())
    set('previoustrack', () => void usePlayer.getState().prev()); set('nexttrack', () => void usePlayer.getState().next())
    set('seekto', (d) => { if (d.seekTime !== undefined && d.seekTime !== null) usePlayer.getState().seek(d.seekTime * 1000) })
    set('seekforward', (d) => usePlayer.getState().seek(usePlayer.getState().position + (d.seekOffset ?? 10) * 1000)); set('seekbackward', (d) => usePlayer.getState().seek(usePlayer.getState().position - (d.seekOffset ?? 10) * 1000))
    set('stop', () => usePlayer.getState().stop())
    return true
  } catch { return false }
}
export function updatePositionState() {
  try { const s = usePlayer.getState(); if (s.duration > 0 && navigator.mediaSession?.setPositionState) navigator.mediaSession.setPositionState({ duration: s.duration / 1000, position: Math.min(s.position, s.duration) / 1000, playbackRate: 1 }) } catch { /* */ }
}
