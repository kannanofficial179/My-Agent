import { create } from 'zustand'
import type { Video } from '@/db/types'
import { useApp } from '@/store/app'
import { loadYouTubeApi } from '@/music/backends'
import { usePlayer } from '@/music/player'
import { useNetwork } from '@/lib/network'
import { setListed } from './listed'
import { copyOf, loadOffline } from './downloads'
import { isYouTube } from './source'
import { CHANGED, getCollection, getEntry, getVideo, saveCollection, saveProgress, updateVideo } from './library'

/** The one video player. The page hands it a visible element; nothing plays unless someone asks. */
export type VideoStatus = 'idle' | 'loading' | 'ready' | 'playing' | 'buffering' | 'paused' | 'ended' | 'error'
interface YTVideo {
  playVideo(): void; pauseVideo(): void; seekTo(s: number, ahead: boolean): void; getCurrentTime(): number; getDuration(): number
  setVolume(v: number): void; getVolume(): number; mute(): void; unMute(): void; isMuted(): boolean
  setPlaybackRate(r: number): void; getAvailablePlaybackRates(): number[]
  getPlaybackQuality?(): string; getOption?(m: string, o: string): unknown; setOption?(m: string, o: string, v: unknown): void
  cueVideoById(o: { videoId: string; startSeconds?: number }): void; loadVideoById(o: { videoId: string; startSeconds?: number }): void; destroy(): void
}
export interface Language { code: string; name: string }
/** Captions other than the video's usual ones: one of its own languages, or a translation. */
export interface CaptionPick { code: string; translate: boolean }
/** When to pause by itself: a time, or the end of this video. */
export type Sleep = number | 'end'
/** What was chosen for every video, kept on this device. */
interface Kept { autoplay: boolean; skipBy: number; captionSize: number; pick: CaptionPick | null }
const KEPT = 'hobbay-video-choices'
const kept = (): Kept => {
  let k: Partial<Kept> = {}; try { k = (JSON.parse(localStorage.getItem(KEPT) ?? '{}') ?? {}) as Partial<Kept> } catch { /* nothing kept */ }
  return { autoplay: k.autoplay !== false, skipBy: [5, 10, 15, 20, 30, 60].includes(k.skipBy!) ? k.skipBy! : 10, captionSize: [-1, 0, 1, 2, 3].includes(k.captionSize!) ? k.captionSize! : 0, pick: k.pick?.code ? { code: String(k.pick.code), translate: !!k.pick.translate } : null }
}
interface State extends Kept {
  sleep: Sleep | null; /** What YouTube is showing now; it can't be chosen from here. */ quality: string
  tracks: Language[]; languages: Language[]; /** Counts caption changes: YouTube writes the language on the picture for a moment after each. */ relabelled: number
  video: Video | null; queue: string[]; collectionId: string | null; status: VideoStatus; position: number; duration: number
  error: string | null; notice: string | null; rate: number; rates: number[]; volume: number; muted: boolean; repeat: boolean; captions: boolean
  /** The video, not the music, was used last: it is the one that gets the mini player. */
  /** the videos you came from, oldest first */ past: { id: string; queue: string[]; collectionId: string | null }[]; front: boolean
  /** This video has shown a moving picture since it was opened. Until then its still picture stays up. */
  begun: boolean
  /** Counts jumps within the playing video; 0 when it last started for another reason (opened, resumed, reloaded). */ jumped: number
  /** Shrunk to the mini player, with the page it was opened from back in view. */ mini: boolean
  /** For a file video: whether it was asked to start, not only to be opened. */ wants: boolean
}
export const useVideo = create<State>(() => ({ ...kept(), sleep: null, quality: '', tracks: [], languages: [], relabelled: 0, video: null, past: [], queue: [], collectionId: null, status: 'idle', position: 0, duration: 0, error: null, notice: null, rate: 1, rates: [1], volume: 100, muted: false, repeat: false, captions: false, front: false, begun: false, jumped: 0, mini: false, wants: false }))
const set = useVideo.setState
const get = useVideo.getState

/** Videos that are files play in Hobbay's file player. While it is on screen it answers to the same buttons and words as the YouTube one. */
export interface Film { play(): void; pause(): void; seek(t: number): void; retry(): void; volume(v: number): void; mute(on: boolean): void; rate(r: number): void }
let film: Film | null = null
export const holdFilm = (f: Film | null) => { film = f }
export const filmOpen = () => { const v = get().video; return !!v && !isYouTube(v) }

// Music starting always silences the video (a video starting silences the music in onState and play).
usePlayer.subscribe((s, prev) => {
  if (s.status === prev.status || (s.status !== 'loading' && s.status !== 'playing')) return
  setListed([])
  set({ front: false })
  if (get().video) pause()
})

const SAVE_EVERY_MS = 10_000
let yt: YTVideo | null = null
let ready = false
let host: HTMLElement | null = null
let wantPlay = false
let startAt = 0
let timer: ReturnType<typeof setInterval> | undefined
let savedAt = 0
let building = false
/** Only positions that came from real playback or a seek are saved; merely opening a video leaves history alone. */
let touched = false
/** Seconds really played since the last forward jump (Infinity when there was none). */
let sinceJump = Infinity

const errorText = (code: number) => code === 100 ? 'This video was removed or is private.' : code === 101 || code === 150 ? 'The owner doesn’t allow this video to play inside other apps. You can open it on YouTube instead.' : code === 2 ? 'This video link is invalid.' : 'The video couldn’t be played.'

export function save() {
  const s = get()
  if (!touched || !s.video || !s.position || s.status === 'error') return Promise.resolve()
  savedAt = Date.now()
  return saveProgress(s.video.id, s.position, s.duration, sinceJump < Math.min(30, s.duration / 2))
}
function tick() {
  if (!yt || !ready || !touched) return
  try {
    const at = yt.getCurrentTime()
    // for a moment after a jump YouTube still tells the old place; the line must not leap back to it
    if (aim && (Math.abs(at - aim.to) < 3 || Date.now() - aim.at > 10_000)) aim = null
    set({ position: aim ? aim.to : at, duration: yt.getDuration() || get().duration, muted: yt.isMuted() })
  } catch { return }
  if (get().status === 'playing') sinceJump += 1
  if (get().status === 'playing' && Date.now() - savedAt >= SAVE_EVERY_MS) void save()
}
let aim: { to: number; at: number } | null = null
const stopTimer = () => { clearInterval(timer); timer = undefined }

/** How long a video may sit loading before it is reloaded. */
export const STALL_MS = 20_000
let stall: ReturnType<typeof setTimeout> | undefined, starting: ReturnType<typeof setTimeout> | undefined
/** Reloads tried since the video last really played: one, then it is reported instead of looping. */
let reloads = 0
/** The video that lost the connection, to carry on with when it returns. */
let waitingFor = ''
function watchStall() {
  clearTimeout(stall)
  stall = setTimeout(() => {
    const s = get()
    if (!wantPlay || !s.video || (s.status !== 'buffering' && s.status !== 'loading')) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { waitingFor = s.video.id; set({ status: 'paused', notice: 'Waiting for the internet. The video will continue from here.' }); return }
    if (reloads++ < 1) { set({ notice: 'The video stalled, so I’m reloading it from the same place.' }); retry(); watchStall(); return }
    wantPlay = false; destroy(); set({ status: 'error', notice: null, error: 'The video is not loading. Check your connection and try again.' })
  }, STALL_MS)
}
useNetwork.subscribe((n, prev) => {
  if (n.status !== 'online' || prev.status === 'online' || !waitingFor) return
  const id = waitingFor; waitingFor = ''
  if (get().video?.id === id && get().status === 'paused') { retry(); play() }
})

/** At the end of a video: whether anything may follow. A timer set for the end of the video is used up by it. */
export function goesOn() { if (get().sleep !== 'end') return true; set({ sleep: null }); return false }

function onState(code: number) {
  if (code === 3 && !wantPlay) return                                  // jumping about in a paused video: it stays paused
  if (code === 3) watchStall(); else clearTimeout(stall)
  if (code === 1) {
    reloads = 0; waitingFor = ''
    usePlayer.getState().pause()                                       // never two sounds at once
    touched = true; wantPlay = true; clearTimeout(starting)
    if (!savedAt) savedAt = Date.now() - SAVE_EVERY_MS + 3000              // in the history after three seconds, then now and again
    const d = yt?.getDuration() ?? 0; const v = get().video
    set({ status: 'playing', begun: true, error: null, notice: null, rates: yt?.getAvailablePlaybackRates() ?? [1], duration: d || get().duration })
    if (!timer) timer = setInterval(tick, 1000)
    if (v && d && (v.durationSec !== Math.floor(d) || v.blocked)) void updateVideo(v.id, { durationSec: Math.floor(d), blocked: false })
  } else if (code === 2) { tick(); stopTimer(); set({ status: 'paused' }); void save() }
  else if (code === 3) set({ status: 'buffering' })
  else if (code === 0) {
    stopTimer(); set({ status: 'ended', position: get().duration })
    const more = goesOn()
    void save().then(() => { if (more && get().repeat) { seek(0); play() } else if (more && get().autoplay) void step(1, true) })
  }
}

async function build() {
  if (yt || building || !host || !get().video || filmOpen()) return
  building = true
  try {
    const YT = await loadYouTubeApi()
    const el = host; const v = get().video
    if (!el || !v) return
    const mount = document.createElement('div'); el.replaceChildren(mount)
    // The app's own buttons, outside the picture, are the controls.
    yt = new YT.Player(mount, {
      width: '100%', height: '100%', videoId: v.youtubeVideoId,
      playerVars: { playsinline: 1, rel: 0, autoplay: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, start: Math.floor(startAt), origin: window.location.origin },
      events: {
        onReady: () => {
          ready = true
          // a fresh player starts with its own settings; what was chosen here still holds
          const { muted, rate, captions } = get()
          if (muted) yt?.mute()
          if (rate !== 1) yt?.setPlaybackRate(rate)
          if (captions) setCaptions(true)
          set({ status: wantPlay ? 'loading' : 'ready', volume: yt?.getVolume() ?? 100 }); if (get().video?.id !== v.id) cue(); else if (wantPlay) play()
        },
        onStateChange: (e: { data: number }) => onState(e.data),
        onPlaybackRateChange: (e: { data: number }) => set({ rate: e.data }),
        onPlaybackQualityChange: (e: { data: string }) => set({ quality: e.data }),
        onApiChange: () => dressCaptions(),
        onAutoplayBlocked: () => set({ status: 'paused', notice: 'Your browser needs one tap on the video to start it.' }),
        onError: (e: { data: number }) => {
          const failed = get().video
          // Take the embed's own error screen away; the app shows its own.
          destroy(); set({ status: 'error', error: errorText(e.data) })
          if (failed && [100, 101, 150].includes(e.data)) { void updateVideo(failed.id, { blocked: true }); set({ video: { ...failed, blocked: true } }) }
        },
      },
    }) as unknown as YTVideo
  } catch { set({ status: 'error', error: 'The video player couldn’t load. Videos need an internet connection.' }) }
  finally { building = false }
}
function cue() {
  const v = get().video; if (!yt || !ready || !v) return
  const o = { videoId: v.youtubeVideoId, startSeconds: startAt }
  if (wantPlay) { set({ status: 'loading' }); watchStall(); yt.loadVideoById(o) } else { yt.cueVideoById(o); set({ status: 'ready' }) }
}
function destroy() { stopTimer(); try { yt?.destroy() } catch { /* already gone */ } yt = null; ready = false }

export function attach(el: HTMLElement) { host = el; void build() }
export function detach() {
  if (filmOpen()) { destroy(); host = null; return }
  tick(); void save(); wantPlay = false; destroy(); host = null
  startAt = get().position
  set({ status: get().video ? 'ready' : 'idle' })
}

/** Whether the video that is open plays from a copy on this device. */
export const playingOffline = () => { const v = get().video; return !!v && copyOf(v.id)?.status === 'completed' }

/** Open a saved video at the place it was left, full size unless `mini`. It plays only when `autoplay` is asked for. */
export async function openVideo(id: string, o: { autoplay?: boolean; queue?: string[]; collectionId?: string | null; mini?: boolean; /** going back: the video left isn't one to go back to */ back?: boolean } = {}): Promise<{ video: Video; from: number } | null> {
  const video = await getVideo(id); if (!video) return null
  tick(); await save()
  const e = await getEntry(id)
  const from = e && !e.completed ? e.positionSec : 0
  if (!isYouTube(video)) await loadOffline().catch(() => undefined)
  if (film && get().video?.id === id) { if (o.autoplay) film.play(); return { video, from: get().position } }
  // it is already open: carry on where it is instead of loading it again
  if (yt && ready && get().video?.id === id && get().status !== 'error' && get().status !== 'ended') {
    set({ front: true, mini: !!o.mini, ...(o.queue ? { queue: o.queue } : {}), ...(o.collectionId !== undefined ? { collectionId: o.collectionId } : {}) })
    if (o.autoplay) play()
    return { video, from: get().position }
  }
  const keep = get().queue.includes(id), left = get().video
  const past = o.back ? get().past.slice(0, get().past.map((x) => x.id).lastIndexOf(id)) : left && left.id !== id ? [...get().past, { id: left.id, queue: get().queue, collectionId: get().collectionId }].slice(-30) : get().past
  const collectionId = o.collectionId !== undefined ? o.collectionId : keep ? get().collectionId : null
  clearTimeout(stall); reloads = 0; waitingFor = ''
  startAt = from; aim = null; wantPlay = !!o.autoplay; savedAt = 0; touched = false; sinceJump = Infinity; stopTimer()
  set({ front: true, past, mini: !!o.mini, video, queue: o.queue ?? (keep ? get().queue : [id]), collectionId, position: from, duration: e?.durationSec || video.durationSec || 0, status: isYouTube(video) && !o.autoplay ? 'ready' : 'loading', begun: false, jumped: 0, error: null, notice: null, wants: !!o.autoplay, rate: 1, tracks: [], quality: '' })
  if (collectionId) { const c = await getCollection(collectionId); if (c) await saveCollection({ ...c, lastVideoId: id }) }
  if (!isYouTube(video)) destroy()
  else if (yt) cue(); else void build()
  return { video, from }
}
export function play() {
  usePlayer.getState().pause()
  set({ front: true })
  if (filmOpen()) { if (film) film.play(); else set({ wants: true }); return }
  wantPlay = true; if (get().status !== 'playing' && get().status !== 'buffering') set({ jumped: 0 })
  if (get().status === 'error') { retry(); return }
  if (!yt || !ready) { if (get().status === 'ready' || get().status === 'idle') set({ status: 'loading' }); void build(); return }
  set({ error: null }); yt.playVideo()
  // a browser that silently refuses to start leaves the play button, not an endless spinner
  clearTimeout(starting); starting = setTimeout(() => { if (get().status === 'loading') set({ status: 'ready' }) }, 8000)
}
export function pause() { if (filmOpen()) { film?.pause(); return } wantPlay = false; waitingFor = ''; clearTimeout(stall); clearTimeout(starting); if (ready) yt?.pauseVideo(); const s = get().status; if (s === 'loading') set({ status: 'ready' }); else if (s === 'buffering') set({ status: 'paused' }) }
export function stop() { clearTimeout(stall); clearTimeout(starting); waitingFor = ''; reloads = 0; tick(); void save(); wantPlay = false; startAt = 0; destroy(); set({ video: null, past: [], queue: [], collectionId: null, status: 'idle', position: 0, duration: 0, error: null, notice: null, sleep: null, tracks: [], quality: '' }) }
export function seek(sec: number) { const d = get().duration; const t = Math.max(0, d ? Math.min(sec, d - 1) : sec); if (filmOpen()) { film?.seek(t); set({ position: t }); return } startAt = t; touched = true; if (t > get().position) sinceJump = 0; set({ position: t, jumped: get().status === 'playing' || get().status === 'buffering' ? get().jumped + 1 : 0 }); aim = { to: t, at: Date.now() }; if (ready) yt?.seekTo(t, true) }
export function setVolume(v: number) { film?.volume(v / 100); if (ready) { yt?.setVolume(v); if (v > 0) yt?.unMute() } set({ volume: v, muted: v === 0 }) }
export function toggleMute() { if (film) { film.mute(!get().muted); return } const m = get().muted; if (!ready || !yt) { set({ muted: !m }); return } if (m) yt.unMute(); else yt.mute(); set({ muted: !m }) }
export function setRate(r: number) { film?.rate(r); if (ready) yt?.setPlaybackRate(r); else if (!film) set({ rate: r }) }
export const readQuality = () => { if (ready) set({ quality: yt?.getPlaybackQuality?.() ?? '' }) }
export function setCaptions(on: boolean) {
  const y = yt as unknown as { loadModule?: (m: string) => void; unloadModule?: (m: string) => void } | null
  if (ready) { if (on) y?.loadModule?.('captions'); else y?.unloadModule?.('captions') }
  set({ captions: on })
  // YouTube doesn't always say when the list is there (not when it had been read before), so it is looked for as well
  if (on) for (const ms of [0, 600, 1500, 3000]) setTimeout(() => { if (!get().tracks.length) dressCaptions() }, ms)
}
/** YouTube has told which captions this video has: read them and put on what was chosen. */
let usual = ''
function dressCaptions(relabel = false) {
  if (!ready || !yt?.getOption || !get().captions) return
  type T = { languageCode: string; languageName?: string; displayName?: string }
  const list = (o: string) => { try { return ((yt?.getOption?.('captions', o) as T[] | undefined) ?? []).map((t) => ({ code: t.languageCode, name: t.displayName || t.languageName || t.languageCode })) } catch { return [] } }
  const tracks = list('tracklist').filter((t, i, l) => l.findIndex((x) => x.code === t.code) === i), languages = list('translationLanguages'), { pick, captionSize } = get()
  if (!get().tracks.length) usual = (yt.getOption('captions', 'track') as T | undefined)?.languageCode ?? ''          // before anything is put on
  set({ tracks, languages: languages.length ? languages : get().languages })
  if (!tracks.length) return
  yt.setOption?.('captions', 'fontSize', captionSize)
  const own = (code: string) => tracks.find((t) => t.code === code) ?? tracks.find((t) => t.code.split('-')[0] === code.split('-')[0]), base = (usual ? own(usual) : undefined) ?? own('en') ?? tracks[0]
  // a translation into a language the video already has is better taken from the video itself
  const exact = pick && own(pick.code), to = exact ? { languageCode: exact.code } : pick?.translate ? { languageCode: base.code, translationLanguage: { languageCode: pick.code, languageName: languages.find((l) => l.code === pick.code)?.name ?? pick.code } } : relabel ? { languageCode: base.code } : null
  if (to) { yt.setOption?.('captions', 'track', to); set({ relabelled: get().relabelled + 1 }) }
}
const keep = (c: Partial<Kept>) => { set(c); const { autoplay, skipBy, captionSize, pick } = get(); try { localStorage.setItem(KEPT, JSON.stringify({ autoplay, skipBy, captionSize, pick })) } catch { /* it still holds until the app is closed */ } }
/** Turns captions on in this language; null is the video's usual ones. */
export function pickCaptions(pick: CaptionPick | null) { const had = !!get().pick; keep({ pick }); if (!get().captions) setCaptions(true); else dressCaptions(had) }
export function setCaptionSize(n: number) { keep({ captionSize: n }); if (ready && get().captions) yt?.setOption?.('captions', 'fontSize', n) }
export const setAutoplay = (on: boolean) => keep({ autoplay: on })
export const setSkipBy = (n: number) => keep({ skipBy: n })

let sleeper: ReturnType<typeof setInterval> | undefined
export function setSleep(at: Sleep | null) {
  clearInterval(sleeper); set({ sleep: at }); if (typeof at !== 'number') return
  // looked at by the clock, so a phone that slept in between still stops on time
  sleeper = setInterval(() => {
    if (get().sleep !== at) { clearInterval(sleeper); return }
    if (Date.now() < at) return
    clearInterval(sleeper); set({ sleep: null }); pause(); useApp.getState().notify({ title: 'Sleep timer: the video is paused', kind: 'info' })
  }, 1000)
}
export const toggleRepeat = () => set({ repeat: !get().repeat })

// ------------------------------------------------------------ queue (changing it never restarts what is playing)
/** Add to the end, or straight after the current video. A video is in the queue only once. */
export async function enqueue(id: string, next = false): Promise<'added' | 'current' | 'already' | 'opened'> {
  const s = get()
  if (!s.video) return (await openVideo(id, { mini: true })) ? 'opened' : 'already'
  if (s.video.id === id) return 'current'
  if (!next && s.queue.includes(id)) return 'already'
  const q = s.queue.filter((x) => x !== id)
  q.splice(next ? q.indexOf(s.video.id) + 1 : q.length, 0, id)
  set({ queue: q }); return 'added'
}
export const removeQueued = (id: string) => { if (id !== get().video?.id) set({ queue: get().queue.filter((x) => x !== id) }) }
export function moveQueued(id: string, by: 1 | -1) {
  const q = [...get().queue]; const i = q.indexOf(id); const j = i + by
  if (i < 0 || j < 0 || j >= q.length) return
  ;[q[i], q[j]] = [q[j], q[i]]; set({ queue: q })
}
export const clearQueue = () => { const v = get().video; set({ queue: v ? [v.id] : [], collectionId: null }) }
export function shuffleQueue() {
  const s = get(); const at = s.queue.indexOf(s.video?.id ?? ''); const rest = s.queue.slice(at + 1)
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]] }
  set({ queue: [...s.queue.slice(0, at + 1), ...rest] })
}
export function retry() { if (filmOpen()) { film?.retry(); return } destroy(); startAt = get().position; set({ jumped: 0, status: wantPlay ? 'loading' : 'ready', error: null }); void build() }
export async function step(by: 1 | -1, autoplay = true): Promise<Video | null> {
  const s = get(); let i = s.queue.indexOf(s.video?.id ?? '') + by
  while (s.queue[i] && (await getVideo(s.queue[i]))?.blocked) i += by          // skip what can't play here
  const next = s.queue[i]
  return next ? (await openVideo(next, { autoplay, queue: s.queue, collectionId: s.collectionId, mini: s.mini }))?.video ?? null : null
}

usePlayer.subscribe((m, prev) => { if (m.status !== prev.status && (m.status === 'loading' || m.status === 'playing')) pause() })
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => { tick(); void save() })
  // a video renamed while it plays is renamed in the player too
  window.addEventListener(CHANGED, () => { const id = get().video?.id; if (id) void getVideo(id).then((v) => { const now = get().video; if (v && now?.id === id && v.title !== now.title) set({ video: { ...now, title: v.title } }) }, () => undefined) })
  document.addEventListener('visibilitychange', () => { if (document.hidden) { tick(); void save() } })
}
