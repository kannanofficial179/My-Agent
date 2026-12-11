/**
 * The one place that knows whether the app is up to date. It owns the service worker, so nothing else polls or reloads.
 *
 * A new build is "available" only when the website serves a later `version.json`. "Update app" lets the browser download it;
 * the new service worker then waits until "Update now". The page reloads only from that press.
 */
import { createStore } from 'zustand/vanilla'
import { fetchPublished, isNewer, running, within, UpdateError, type Build } from './build'

export type Phase = 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'ready' | 'installing' | 'restarting' | 'error' | 'offline'

export interface UpdateState {
  phase: Phase
  /** The newer published build, once a check has found one. */
  available: Build | null
  /** When a check last got an answer. Failed checks don't move it. */
  lastChecked: number | null
  error: string | null
  /** True when the app's files are saved on this device; null while that isn't known. */
  offlineReady: boolean | null
}

export interface Notice { kind: 'available' | 'offline-ready' | 'updated'; build?: Build }

export interface UpdaterDeps {
  current: Build
  production: boolean
  base: string
  fetch?: typeof fetch
  serviceWorker?: ServiceWorkerContainer
  online: () => boolean
  reload: () => void
  now: () => number
  checkTimeoutMs: number
  downloadTimeoutMs: number
  installTimeoutMs: number
}

const LAST = 'hobbay-update-checked'
const TOLD = 'hobbay-update-told'
const APPLYING = 'hobbay-update-applying'
const AUTO_EVERY = 30 * 60_000

const read = (box: () => Storage, key: string) => { try { return box().getItem(key) } catch { return null } }
const write = (box: () => Storage, key: string, v: string | null) => { try { if (v === null) box().removeItem(key); else box().setItem(key, v) } catch { /* storage unavailable */ } }
const local = () => localStorage
const session = () => sessionStorage

/** Resolves when the worker reaches one of `done`; fails if the browser throws it away or takes too long. */
function reach(w: ServiceWorker, done: ServiceWorkerState[], ms: number, failed: string, slow: string): Promise<void> {
  let listen: (() => void) | undefined
  const p = new Promise<void>((resolve, reject) => {
    listen = () => { if (done.includes(w.state)) resolve(); else if (w.state === 'redundant') reject(new UpdateError(failed)) }
    w.addEventListener('statechange', listen)
    listen()
  })
  return within(p, ms, slow).finally(() => { if (listen) w.removeEventListener('statechange', listen) })
}

export function createUpdater(deps: UpdaterDeps) {
  const stored = Number(read(local, LAST)) || null
  const store = createStore<UpdateState>(() => ({ phase: 'idle', available: null, lastChecked: stored, error: null, offlineReady: null }))
  const set = (p: Partial<UpdateState>) => store.setState(p)
  const phase = () => store.getState().phase

  let reg: ServiceWorkerRegistration | undefined
  let notice: (n: Notice) => void = () => {}
  let pending: Promise<void> | null = null
  let quiet = false
  let attempted = 0
  /** Another tab of the app already switched to the new version: this one only has to reload. */
  let switched = false

  const registration = async () => (reg ??= await deps.serviceWorker?.getRegistration())
  const fail = (e: unknown, fallback: string) => {
    const message = e instanceof UpdateError ? e.message : fallback
    console.warn('[update]', message, e instanceof UpdateError ? '' : e)
    set(deps.online() ? { phase: 'error', error: message } : { phase: 'offline', error: null })
  }

  /** An update the person started: a slower check that finishes now must not overwrite it. */
  const updating = () => ['downloading', 'installing', 'restarting'].includes(phase())

  async function runCheck(before: Phase) {
    attempted = deps.now()
    try {
      const published = await fetchPublished({ fetch: deps.fetch, base: deps.base, timeoutMs: deps.checkTimeoutMs, now: attempted })
      const lastChecked = deps.now(); write(local, LAST, String(lastChecked))
      if (updating()) { set({ lastChecked }); return }
      if (!isNewer(published, deps.current)) { set({ phase: 'up-to-date', available: null, lastChecked, error: null }); return }
      const r = await registration()
      if (updating()) return
      set({ phase: switched || r?.waiting ? 'ready' : 'available', available: published, lastChecked, error: null })
      if (quiet && read(local, TOLD) !== published.builtAt) { write(local, TOLD, published.builtAt); notice({ kind: 'available', build: published }) }
    } catch (e) {
      // A check nobody asked for never replaces what is on screen with an error.
      if (updating()) return
      if (quiet) set({ phase: before }); else fail(e, 'The check didn’t finish. Try again.')
    }
  }

  /** `silent` is for the checks the app makes on its own. */
  function check({ silent = false } = {}): Promise<void> {
    if (pending) { if (!silent) { quiet = false; set({ phase: 'checking', error: null }) } return pending }
    const before = phase()
    if (!deps.production || ['downloading', 'ready', 'installing', 'restarting'].includes(before)) return Promise.resolve()
    if (!deps.online()) { if (!silent) set({ phase: 'offline', error: null }); return Promise.resolve() }
    quiet = silent
    if (!silent) set({ phase: 'checking', error: null })
    pending = runCheck(before).finally(() => { pending = null })
    return pending
  }

  async function download(): Promise<void> {
    if (phase() !== 'available') return
    if (!deps.online()) { set({ phase: 'offline' }); return }
    set({ phase: 'downloading', error: null })
    try {
      const r = await registration()
      if (!r) { restart(); return }   // no offline copy on this device: reloading fetches the new files
      if (!r.waiting) {
        await within(Promise.resolve(r.update()), deps.checkTimeoutMs, 'The download didn’t start. Try again.')
        const w = r.installing ?? r.waiting
        if (!w) throw new UpdateError('The new files aren’t reachable yet. Wait a minute, then check again.')
        await reach(w, ['installed', 'activating', 'activated'], deps.downloadTimeoutMs, 'The download failed. Your current version still works.', 'The download is taking too long. Your current version still works.')
      }
      set({ phase: 'ready' })
    } catch (e) { fail(e, 'The download failed. Your current version still works.') }
  }

  function restart() {
    const target = store.getState().available
    if (target) write(session, APPLYING, target.builtAt)
    set({ phase: 'restarting', error: null })
    setTimeout(deps.reload, 450)   // long enough to read "Restarting"
  }

  async function install(): Promise<void> {
    if (phase() !== 'ready') return
    set({ phase: 'installing', error: null })
    try {
      const w = switched ? null : (await registration())?.waiting
      if (w) {
        const done = reach(w, ['activated'], deps.installTimeoutMs, 'The new version couldn’t be installed. Your current version still works.', 'The new version didn’t take over. Close every window of the app, then open it again.')
        w.postMessage({ type: 'SKIP_WAITING' })
        await done
      }
      restart()
    } catch (e) { fail(e, 'The new version couldn’t be installed. Your current version still works.') }
  }

  /** Registers the service worker and watches for new builds. Returns the clean-up. */
  function start(onNotice: (n: Notice) => void = () => {}): () => void {
    notice = onNotice
    const applied = read(session, APPLYING)
    if (applied) {
      write(session, APPLYING, null)
      if (!isNewer({ ...deps.current, builtAt: applied }, deps.current)) notice({ kind: 'updated', build: deps.current })
      else set({ phase: 'error', error: 'The app restarted but is still the old version. Close every window of the app, then open it again.' })
    }
    if (!deps.production) { set({ offlineReady: false }); return () => {} }

    let stopped = false
    const cleanups: (() => void)[] = []
    const listen = (target: EventTarget, type: string, h: () => void) => { target.addEventListener(type, h); cleanups.push(() => target.removeEventListener(type, h)) }
    const auto = () => { if (document.visibilityState === 'visible' && deps.now() - attempted >= AUTO_EVERY) void check({ silent: true }) }
    listen(document, 'visibilitychange', auto)
    listen(window, 'online', () => { if (phase() === 'offline') set({ phase: 'idle' }); attempted = 0; auto() })
    listen(window, 'offline', () => { if (['idle', 'up-to-date', 'error'].includes(phase())) set({ phase: 'offline', error: null }) })

    const sw = deps.serviceWorker
    if (!sw) set({ offlineReady: false })
    else {
      const first = !sw.controller
      if (!first) listen(sw, 'controllerchange', () => { if (!['installing', 'restarting'].includes(phase())) { switched = true; set({ phase: 'ready' }) } })
      void (async () => {
        try {
          const r = await sw.register(`${deps.base}sw.js`, { scope: deps.base })
          if (stopped) return
          reg = r
          // The browser also finds new versions by itself; ask the website what was found.
          const watch = (w: ServiceWorker | null) => {
            if (!w) return
            const h = () => { if (w.state === 'installed' && sw.controller && phase() !== 'downloading') void check({ silent: true }) }
            listen(w, 'statechange', h)
          }
          listen(r, 'updatefound', () => watch(r.installing))
          watch(r.installing)
          await sw.ready
          if (stopped) return
          set({ offlineReady: true })
          if (first) notice({ kind: 'offline-ready' })
        } catch (e) {
          console.warn('[update] service worker registration failed', e)
          if (!stopped) set({ offlineReady: false })
        }
      })()
    }

    const t = setTimeout(auto, 4000)
    return () => { stopped = true; clearTimeout(t); cleanups.forEach((c) => c()) }
  }

  return { store, check, download, install, start }
}

export const updater = createUpdater({
  current: running,
  production: import.meta.env.PROD,
  base: import.meta.env.BASE_URL,
  serviceWorker: typeof navigator === 'undefined' ? undefined : navigator.serviceWorker,
  online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  reload: () => location.reload(),
  now: () => Date.now(),
  checkTimeoutMs: 10_000,
  downloadTimeoutMs: 180_000,
  installTimeoutMs: 15_000,
})
