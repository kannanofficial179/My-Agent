import { useCallback, useEffect, useRef, useState } from 'react'
import { getSave, putSave } from '@/db/games'
import { useApp } from '@/store/app'
import { gameSfx } from './sfx'

/** Stopwatch that only counts while `running` and the tab is visible. */
export function useStopwatch(running: boolean, initialMs = 0) {
  const base = useRef(initialMs)
  const startedAt = useRef<number | null>(null)
  const [ms, setMs] = useState(initialMs)
  const getMs = useCallback(() => base.current + (startedAt.current !== null ? performance.now() - startedAt.current : 0), [])
  const bank = useCallback(() => { if (startedAt.current !== null) { base.current += performance.now() - startedAt.current; startedAt.current = null } }, [])
  useEffect(() => {
    if (!running) { bank(); setMs(base.current); return }
    const begin = () => { if (startedAt.current === null && !document.hidden) startedAt.current = performance.now() }
    const vis = () => { if (document.hidden) { bank(); setMs(base.current) } else begin() }
    begin()
    const id = setInterval(() => setMs(getMs()), 250)
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis); bank(); setMs(base.current) }
  }, [running, bank, getMs])
  const reset = useCallback((to = 0) => { base.current = to; startedAt.current = null; setMs(to) }, [])
  return { ms, getMs, reset }
}

/**
 * Debounced autosave to IndexedDB. Flushes when the component unmounts (game switching),
 * when the tab is hidden, and on pagehide. `snapshot` is read lazily at save time.
 */
export function usePersist(key: string, gameId: string, snapshot: () => unknown, deps: unknown[], opts: { enabled: boolean; done?: boolean; label?: string }) {
  const snap = useRef(snapshot); snap.current = snapshot
  const o = useRef(opts); o.current = opts
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autosave = useApp((s) => s.settings.autoSave)

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (!dirty.current || !o.current.enabled) return
    dirty.current = false
    await putSave({ key, gameId, state: snap.current(), status: o.current.done ? 'done' : 'active', updatedAt: Date.now(), label: o.current.label }).catch(() => undefined)
  }, [key, gameId])

  useEffect(() => {
    if (!opts.enabled || !autosave) return
    dirty.current = true
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), 350)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, opts.enabled, opts.done, autosave])

  useEffect(() => {
    const iv = setInterval(() => { if (o.current.enabled && !o.current.done) { dirty.current = true; void flush() } }, 5000)
    const hide = () => { if (document.hidden) { dirty.current = o.current.enabled; void flush() } }
    const leave = () => { dirty.current = o.current.enabled; void flush() }
    document.addEventListener('visibilitychange', hide); window.addEventListener('pagehide', leave)
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', leave); dirty.current = o.current.enabled; void flush() }
  }, [flush])
  return { flush }
}

/** Loads the resumable save for a key before rendering the game. */
export function useLoadedSave<S>(key: string): { loading: boolean; saved: S | null } {
  const [st, setSt] = useState<{ loading: boolean; saved: S | null }>({ loading: true, saved: null })
  useEffect(() => {
    let alive = true
    void getSave(key).then((s) => { if (alive) setSt({ loading: false, saved: s && s.status === 'active' ? (s.state as S) : null }) }).catch(() => alive && setSt({ loading: false, saved: null }))
    return () => { alive = false }
  }, [key])
  return st
}

export function useGamePrefs() {
  const s = useApp((x) => x.settings)
  return { difficulty: s.gameDifficulty, timed: s.timed, hints: s.hints }
}

export { gameSfx }
