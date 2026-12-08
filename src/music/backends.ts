import type { Track } from '@/db/types'
import { getAudioBlob } from './library'
import { youtubeErrorMessage } from './youtube'

export type BackendState = 'playing' | 'paused' | 'buffering' | 'ended' | 'blocked'
export interface Handlers {
  time(ms: number, durationMs?: number): void
  state(s: BackendState): void
  error(message: string): void
}
export interface Backend {
  readonly kind: 'local' | 'youtube'
  load(track: Track, startMs?: number): Promise<void>
  play(): Promise<void>
  pause(): void
  seek(ms: number): void
  setVolume(v: number): void
  release(): void
  /** Subtitles on/off, where the source offers them. */
  captions?(on: boolean): void
  /** How far into the song the player really holds data (ms), when the source can tell. */
  bufferedMs?(): number | null
}
export type BackendFactory = (h: Handlers) => Backend

// ---------------------------------------------------------------- local audio (HTMLAudioElement)
export function createLocalBackend(h: Handlers): Backend {
  const a = new Audio()
  a.preload = 'auto'
  let url: string | null = null
  const dur = () => (Number.isFinite(a.duration) ? Math.round(a.duration * 1000) : undefined)
  a.addEventListener('timeupdate', () => h.time(Math.round(a.currentTime * 1000), dur()))
  a.addEventListener('durationchange', () => h.time(Math.round(a.currentTime * 1000), dur()))
  a.addEventListener('playing', () => h.state('playing'))
  a.addEventListener('pause', () => { if (!a.ended) h.state('paused') })
  a.addEventListener('waiting', () => h.state('buffering'))
  a.addEventListener('ended', () => h.state('ended'))
  a.addEventListener('error', () => h.error('This audio file could not be played. It may be damaged or in a format this browser can’t decode.'))
  const free = () => { if (url) { URL.revokeObjectURL(url); url = null } }
  return {
    kind: 'local',
    async load(t, startMs = 0) {
      const blob = await getAudioBlob(t)
      if (!blob) throw new Error('The audio file for this track is not on this device (for example after restoring a backup). Please import it again.')
      free(); url = URL.createObjectURL(blob); a.src = url
      if (startMs > 0) a.currentTime = startMs / 1000
    },
    async play() { await a.play() },
    pause() { a.pause() },
    bufferedMs: () => dur() ?? null,                       // the whole file is on the device
    seek(ms) { a.currentTime = Math.max(0, ms / 1000) },
    setVolume(v) { a.volume = Math.min(1, Math.max(0, v)) },
    release() { a.pause(); a.removeAttribute('src'); try { a.load() } catch { /* jsdom */ } free() },
  }
}

// ---------------------------------------------------------------- YouTube (official IFrame Player API)
interface YTPlayer {
  playVideo(): void; pauseVideo(): void; unMute?(): void; seekTo(s: number, allowSeekAhead: boolean): void; setVolume(v: number): void
  getCurrentTime(): number; getDuration(): number; destroy(): void
  getVideoLoadedFraction?(): number
  loadVideoById(o: { videoId: string; startSeconds?: number }): void
  loadPlaylist(o: { listType: 'playlist'; list: string; index?: number }): void
}
interface YTNamespace { Player: new (el: string | HTMLElement, o: Record<string, unknown>) => YTPlayer; PlayerState: { ENDED: 0; PLAYING: 1; PAUSED: 2; BUFFERING: 3 } }
declare global { interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void } }

let apiPromise: Promise<YTNamespace> | null = null
/** Loads https://www.youtube.com/iframe_api (YouTube's official script) the first time a YouTube track plays. */
export function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  return (apiPromise ??= new Promise<YTNamespace>((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT!) }
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.async = true
    s.onerror = () => { apiPromise = null; reject(new Error('YouTube’s player could not be loaded. YouTube tracks need an internet connection.')) }
    document.head.appendChild(s)
  }))
}

export const YT_HOST_ID = 'gm-youtube-player'

/**
 * Reads the song ids out of a playlist (or an auto-generated mix) with a short-lived, invisible player.
 * Resolves [] when offline, blocked, or nothing loads in time. Order is the playlist's own order; capped at `limit`.
 */
export async function expandPlaylist(listId: string, opts: { limit?: number; timeoutMs?: number } = {}): Promise<string[]> {
  const limit = opts.limit ?? 100; const timeoutMs = opts.timeoutMs ?? 15000
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return []
  let YT: YTNamespace; try { YT = await loadYouTubeApi() } catch { return [] }
  return new Promise<string[]>((resolve) => {
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;right:0;bottom:0;width:220px;height:200px;opacity:0;pointer-events:none;z-index:-1'
    const el = document.createElement('div'); host.appendChild(el); document.body.appendChild(host)
    let p: (YTPlayer & { getPlaylist?: () => string[] | null }) | null = null; let done = false
    const finish = (ids: string[]) => { if (done) return; done = true; clearTimeout(timer); try { p?.destroy() } catch { /* */ } host.remove(); resolve(ids.slice(0, limit)) }
    const timer = setTimeout(() => finish([]), timeoutMs)
    try {
      p = new YT.Player(el, { width: '100%', height: '100%', playerVars: { listType: 'playlist', list: listId, autoplay: 0, origin: window.location.origin },
        events: {
          onReady: () => { const tryRead = (n: number) => { const ids = p?.getPlaylist?.() ?? []; if (ids.length || n <= 0) finish([...new Set(ids)]); else setTimeout(() => tryRead(n - 1), 800) }; setTimeout(() => tryRead(6), 800) },
          onError: () => finish([]),
        } }) as unknown as typeof p
    } catch { finish([]) }
  })
}

export function createYouTubeBackend(h: Handlers): Backend {
  let player: YTPlayer | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let volume = 80
  const poll = () => { if (player) { try { h.time(Math.round(player.getCurrentTime() * 1000), Math.round(player.getDuration() * 1000) || undefined) } catch { /* not ready */ } } }
  const startPoll = () => { if (!timer) timer = setInterval(poll, 500) }
  const stopPoll = () => { if (timer) { clearInterval(timer); timer = null } }
  const onState = (e: { data: number }) => {
    const S = window.YT!.PlayerState
    if (e.data === S.PLAYING) { startPoll(); h.state('playing') } else if (e.data === S.PAUSED) { stopPoll(); poll(); h.state('paused') }
    else if (e.data === S.BUFFERING) h.state('buffering'); else if (e.data === S.ENDED) { stopPoll(); h.state('ended') }
  }
  return {
    kind: 'youtube',
    async load(t, startMs = 0) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('YouTube tracks need an internet connection. Your local music still plays offline.')
      const YT = await loadYouTubeApi()
      const host = document.getElementById(YT_HOST_ID)
      if (!host) throw new Error('The YouTube player must stay visible to play. Open the player and try again.')
      const start = Math.floor(startMs / 1000)
      if (player) {
        if (t.ytVideoId) player.loadVideoById({ videoId: t.ytVideoId, startSeconds: start })
        else if (t.ytListId) player.loadPlaylist({ listType: 'playlist', list: t.ytListId })
        return
      }
      await new Promise<void>((resolve) => {
        // No YouTube controls, logo, title or fullscreen button: only this app's own player controls are shown.
        const vars: Record<string, unknown> = { playsinline: 1, rel: 0, autoplay: 1, start, origin: window.location.origin, controls: 0, disablekb: 1, fs: 0, modestbranding: 1, iv_load_policy: 3, cc_load_policy: 0 }
        if (!t.ytVideoId && t.ytListId) { vars.listType = 'playlist'; vars.list = t.ytListId } else if (t.ytListId) { vars.list = t.ytListId }
        player = new YT.Player(host, {
          width: '100%', height: '100%', videoId: t.ytVideoId, playerVars: vars,
          events: { onReady: () => { try { player?.setVolume(volume) } catch { /* */ } resolve() }, onStateChange: onState, onAutoplayBlocked: () => h.state('blocked'), onError: (e: { data: number }) => h.error(youtubeErrorMessage(e.data)) },
        })
      })
    },
    async play() { player?.unMute?.(); player?.setVolume(volume); player?.playVideo() },      // browsers can leave an embedded player muted
    pause() { player?.pauseVideo() },
    bufferedMs() { try { const f = player?.getVideoLoadedFraction?.(); const d = player?.getDuration(); return f !== undefined && d ? Math.round(f * d * 1000) : null } catch { return null } },
    seek(ms) { player?.seekTo(ms / 1000, true) },
    setVolume(v) { volume = Math.round(Math.min(1, Math.max(0, v)) * 100); try { player?.setVolume(volume) } catch { /* */ } },
    captions(on) { try { const p = player as unknown as { loadModule?: (m: string) => void; unloadModule?: (m: string) => void; setOption?: (m: string, o: string, v: unknown) => void }; if (on) { p.loadModule?.('captions'); p.setOption?.('captions', 'reload', true) } else p.unloadModule?.('captions') } catch { /* no captions for this song */ } },
    release() { stopPoll(); try { player?.pauseVideo(); player?.destroy() } catch { /* */ } player = null },
  }
}
