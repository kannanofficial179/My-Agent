import { create } from 'zustand'
import { usePlayer, setAdvanceGuard } from './player'

/**
 * Sleep timer. Clear rules (also shown in the UI):
 *  - A countdown keeps running while the music is paused (it is a clock, not a play-time budget).
 *  - "After this song" / "after the queue" wait for that song / the last queued song to finish.
 *  - The volume fades out over the last seconds, then playback stops and the volume is restored.
 * It runs inside the app, so it is checked every second and whenever the app comes back to the foreground. A phone may freeze a
 * background page; the timer then fires as soon as the page runs again (native Android scheduling is not part of the web app).
 */
export type SleepKind = 'time' | 'track' | 'queue'
export interface SleepTimer { kind: SleepKind; endsAt?: number; startedAt: number; fadeMs: number; trackId?: string }
const KEY = 'hobbay-sleep-timer'
export const FADE_MS = 15_000

const read = (): SleepTimer | null => { try { const t = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SleepTimer | null; return t && (t.kind !== 'time' || (t.endsAt ?? 0) > Date.now()) ? t : null } catch { return null } }
const write = (t: SleepTimer | null) => { try { if (t) localStorage.setItem(KEY, JSON.stringify(t)); else localStorage.removeItem(KEY) } catch { /* storage unavailable */ } }

interface SleepState {
  timer: SleepTimer | null
  now: number
  start: (kind: SleepKind, minutes?: number, o?: { endsAt?: number; fadeMs?: number }) => SleepTimer
  extend: (minutes: number) => SleepTimer | null
  cancel: () => boolean
  remainingMs: () => number | null
  tick: () => void
}

export const useSleep = create<SleepState>((set, get) => ({
  timer: read(), now: Date.now(),
  start(kind, minutes = 30, o = {}) {
    const startedAt = Date.now()
    const t: SleepTimer = { kind, startedAt, fadeMs: o.fadeMs ?? FADE_MS, ...(kind === 'time' ? { endsAt: o.endsAt ?? startedAt + minutes * 60_000 } : {}), ...(kind === 'track' ? { trackId: usePlayer.getState().current()?.id } : {}) }
    usePlayer.getState().setGain(1); write(t); set({ timer: t, now: startedAt }); return t
  },
  extend(minutes) {
    const cur = get().timer; if (!cur) return null
    const t: SleepTimer = cur.kind === 'time' ? { ...cur, endsAt: (cur.endsAt ?? Date.now()) + minutes * 60_000 } : { kind: 'time', startedAt: Date.now(), fadeMs: cur.fadeMs, endsAt: Date.now() + minutes * 60_000 }
    usePlayer.getState().setGain(1); write(t); set({ timer: t }); return t
  },
  cancel() { const had = !!get().timer; usePlayer.getState().setGain(1); write(null); set({ timer: null }); return had },
  remainingMs() { const t = get().timer; return t?.kind === 'time' ? Math.max(0, (t.endsAt ?? 0) - Date.now()) : null },
  tick() {
    const t = get().timer; set({ now: Date.now() }); if (!t || t.kind !== 'time') return
    const left = (t.endsAt ?? 0) - Date.now(); const p = usePlayer.getState()
    if (left <= 0) { p.stop(); p.setGain(1); write(null); set({ timer: null }); return }
    if (left < t.fadeMs && p.status === 'playing') p.setGain(Math.max(0.05, left / t.fadeMs))
  },
}))

// "after this song" / "after the playlist": the player asks before it advances
setAdvanceGuard((index, length) => {
  const t = useSleep.getState().timer; if (!t) return false
  if (t.kind === 'track' || (t.kind === 'queue' && index >= length - 1)) { useSleep.getState().cancel(); return true }
  return false
})

if (typeof window !== 'undefined') {
  setInterval(() => useSleep.getState().tick(), 1000)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) useSleep.getState().tick() })
}

export const fmtRemaining = (ms: number) => { const s = Math.ceil(ms / 1000); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}:${String(s % 60).padStart(2, '0')}` }
