/**
 * The page lock. Settings stay on this device (a fingerprint key only works where it was made); what is unlocked is kept
 * in memory alone, so a refresh or a new tab always starts locked.
 *
 * This keeps someone using your device from opening pages. It is not encryption: the data itself is stored as before.
 */
import { create } from 'zustand'
import type { LockId, ModuleId } from './modules'

const KEY = 'hobbay-privacy'
export const AUTO_LOCK = [{ value: 0, label: 'Immediately' }, { value: 30, label: 'After 30 seconds' }, { value: 60, label: 'After 1 minute' }, { value: 300, label: 'After 5 minutes' }] as const

interface Pin { salt: string; hash: string; iterations: number }
export interface LockConfig { modules: ModuleId[]; autoLock: number; pin?: Pin; credential?: string; fails: number; until: number }
const EMPTY: LockConfig = { modules: [], autoLock: 0, fails: 0, until: 0 }

function load(): LockConfig {
  try { const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<LockConfig> | null; return raw ? { ...EMPTY, ...raw, modules: raw.modules ?? [] } : EMPTY } catch { return EMPTY }
}

interface LockState {
  config: LockConfig
  open: Partial<Record<LockId, true>>
  /** When something was last locked: older Bobo messages stay hidden until it is unlocked again. */
  lockedAt: number
}
export const useLock = create<LockState>(() => ({ config: load(), open: {}, lockedAt: Date.now() }))

function save(patch: Partial<LockConfig>) {
  const config = { ...useLock.getState().config, ...patch }
  localStorage.setItem(KEY, JSON.stringify(config))
  useLock.setState({ config })
}
export const reloadLock = () => { useLock.setState({ config: load(), open: {}, lockedAt: Date.now() }) }

/** Whether this needs authentication right now. */
export function isLocked(id: LockId, s: LockState = useLock.getState()): boolean {
  if (!s.config.pin || s.open[id]) return false
  return id === 'privacy' || s.config.modules.includes(id)
}
export const lockedOf = (ids: readonly LockId[], s?: LockState) => ids.filter((id) => isLocked(id, s))
export const useLocked = (ids: readonly LockId[]) => useLock((s) => lockedOf(ids, s).join(' ')) !== ''

// ---------------------------------------------------------------- unlocking and locking again
const timers = new Map<LockId, ReturnType<typeof setTimeout>>()
const cancel = (id: LockId) => { clearTimeout(timers.get(id)); timers.delete(id) }

export function unlock(ids: readonly LockId[]) {
  ids.forEach(cancel)
  useLock.setState((s) => ({ open: { ...s.open, ...Object.fromEntries(ids.map((i) => [i, true])) } }))
}
function close(ids: LockId[]) {
  ids.forEach(cancel)
  useLock.setState((s) => {
    const open = { ...s.open }; let any = false
    for (const id of ids) if (open[id]) { delete open[id]; any = true }
    return any ? { open, lockedAt: Date.now() } : s
  })
}
export function lockAll() { close(Object.keys(useLock.getState().open) as LockId[]) }

/** A protected page is on screen. */
export function enter(ids: readonly LockId[]) { ids.forEach(cancel) }
/** It left the screen. Even "immediately" waits one tick, so moving between tabs of the same module does not lock it. */
export function leave(ids: readonly LockId[]) {
  for (const id of ids) {
    if (!useLock.getState().open[id]) continue
    cancel(id); timers.set(id, setTimeout(() => close([id]), useLock.getState().config.autoLock * 1000))
  }
}

/** Locks after the app has been in the background for the chosen time. Returns a function that stops watching. */
export function watchVisibility(): () => void {
  let hiddenAt = 0; let picking = false
  // choosing a file hides the page on phones; locking then would throw the chosen file away
  const click = (e: Event) => { if (e.target instanceof HTMLInputElement && e.target.type === 'file') picking = true }
  const change = () => {
    const wait = useLock.getState().config.autoLock * 1000
    if (document.hidden) { if (picking) return; hiddenAt = Date.now(); if (!wait) lockAll(); return }
    if (hiddenAt && Date.now() - hiddenAt >= wait) lockAll()
    hiddenAt = 0; picking = false
  }
  const other = (e: StorageEvent) => { if (e.key === KEY) reloadLock() }
  document.addEventListener('visibilitychange', change); document.addEventListener('click', click, true); window.addEventListener('storage', other)
  return () => { document.removeEventListener('visibilitychange', change); document.removeEventListener('click', click, true); window.removeEventListener('storage', other) }
}

// ---------------------------------------------------------------- PIN
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
async function derive(pin: string, salt: string, iterations: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations }, key, 256))
}
export const pinProblem = (pin: string) => (/^\d{4,12}$/.test(pin) ? '' : 'Use 4 to 12 digits.')

export async function setPin(pin: string) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16))); const iterations = 210_000
  save({ pin: { salt, iterations, hash: await derive(pin, salt, iterations) }, fails: 0, until: 0 })
}

/** Five wrong tries start a wait that doubles each time, and survives a refresh. */
export async function checkPin(pin: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { config } = useLock.getState()
  const wait = Math.ceil((config.until - Date.now()) / 1000)
  if (wait > 0) return { ok: false, message: `Too many wrong tries. Wait ${wait} seconds.` }
  if (!config.pin) return { ok: false, message: 'No PIN is set.' }
  if ((await derive(pin, config.pin.salt, config.pin.iterations)) === config.pin.hash) { save({ fails: 0, until: 0 }); return { ok: true } }
  const fails = config.fails + 1
  const delay = fails % 5 ? 0 : 30_000 * 2 ** (fails / 5 - 1)
  save({ fails, until: delay ? Date.now() + delay : 0 })
  return { ok: false, message: delay ? `Wrong PIN. Wait ${delay / 1000} seconds before trying again.` : 'Wrong PIN.' }
}

// ---------------------------------------------------------------- settings
export function setModule(id: ModuleId, on: boolean) {
  const rest = useLock.getState().config.modules.filter((m) => m !== id)
  save({ modules: on ? [...rest, id] : rest })
  if (on) close([id])
}
export const setAutoLock = (seconds: number) => save({ autoLock: seconds })
export const setCredential = (credential: string | undefined) => save({ credential })
/** Removes the PIN, the device key reference and every page lock. */
export function removeLock() {
  timers.forEach((t) => clearTimeout(t)); timers.clear()
  localStorage.removeItem(KEY); useLock.setState({ config: EMPTY, open: {} })
}
