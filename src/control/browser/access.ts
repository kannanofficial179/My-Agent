/**
 * Chromium Access: whether Bobo may use real Chrome through the companion, and the only way to turn that on or off.
 * ENABLED is only ever set after the companion has authenticated and reported its permission and Chrome as present.
 * A refresh starts at DISCONNECTED: the old session is gone, and a new one needs a press from the person.
 */
import { create } from 'zustand'
import { getSettingsRaw, saveSettingsRaw } from '@/db/db'
import { setActivity } from '@/agent/activity'
import { activePlan, setPaused, stopNow } from '../engine'
import { useControl } from '../store'
import { Bridge, pair as pairWith, type BridgeOptions, type CompanionStatus, type EndReason, type Seen } from './bridge'
import { idbKeys } from './keys'
import { BrowserError } from './types'

export type AccessStatus = 'DISABLED' | 'WARNING_REQUIRED' | 'WAITING_FOR_CONSENT' | 'ENABLING' | 'ENABLED' | 'PAUSED' | 'STOPPING' | 'EMERGENCY_STOPPED' | 'DISCONNECTED' | 'ERROR'
export interface SafetyEvent { at: number; text: string }
/** Enough to carry on after an interruption: what was asked and what was done. Never page contents or typed text. */
export interface LastTask { goal: string; done: string[]; host: string; at: number; question?: string }
interface Saved { status: AccessStatus; consentAt: number | null; events: SafetyEvent[]; browser: string; last: LastTask | null }

interface State extends Saved {
  loaded: boolean
  pairedAt: number | null
  problem: { code: string; text: string } | null
  companion: CompanionStatus | null
  expires: number | null
  /** The approval the phone is waiting for. */
  approval: string | null
  /** Live facts about the running task, for the overlay. */
  site: string; todo: string[]
  /** Counts emergency stops, so everything that must halt can listen for one. */
  stops: number
}
const KEY = 'chromiumAccess'
export const useAccess = create<State>(() => ({ loaded: false, status: 'DISABLED', consentAt: null, events: [], browser: '', last: null, pairedAt: null, problem: null, companion: null, expires: null, approval: null, site: '', todo: [], stops: 0 }))
const set = (p: Partial<State>) => useAccess.setState(p)
const get = () => useAccess.getState()

let options: BridgeOptions = { keys: idbKeys }
/** Tests point this at a companion on another port. */
export const configureBridge = (o: Partial<BridgeOptions>) => { options = { ...options, ...o } }
let bridge: Bridge | null = null
const watchers = new Set<(p: Seen) => void>()
/** What the person is looking at in Chrome, while a learning session they started is running. */
export const onSeen = (f: (p: Seen) => void) => { watchers.add(f); return () => { watchers.delete(f) } }
/** Goes up at every stop, so work that was started before it can tell it is out of date. */
let epoch = 0

const save = async () => { const { status, consentAt, events, browser, last } = get(); try { await saveSettingsRaw({ [KEY]: { status, consentAt, events, browser, last } satisfies Saved }) } catch { /* storage unavailable: nothing is remembered, which is the safe side */ } }
export function record(text: string) { set({ events: [{ at: Date.now(), text }, ...get().events].slice(0, 40) }); useControl.getState().say(text); void save() }
export const setLast = (last: LastTask | null) => { set({ last }); void save() }
export const setBrowser = (browser: string) => { set({ browser }); void save() }

export async function loadAccess() {
  if (get().loaded) return
  let s: Partial<Saved> = {}, p: { at: number } | undefined
  try { s = ((await getSettingsRaw())[KEY] as Partial<Saved>) ?? {} } catch { /* first run */ }
  try { p = await options.keys.get() } catch { /* no key storage: cannot be paired */ }
  if (get().loaded) return
  // the consent belongs to this device's pairing: settings restored from a backup elsewhere do not carry it over
  const agreed = !!p && !!s.consentAt, was = s.status
  const status: AccessStatus = was === 'EMERGENCY_STOPPED' ? was : agreed && was !== 'DISABLED' ? 'DISCONNECTED' : 'DISABLED'
  set({ loaded: true, status, consentAt: status === 'DISCONNECTED' ? s.consentAt! : null, events: Array.isArray(s.events) ? s.events : [], browser: s.browser ?? '', last: s.last ?? null, pairedAt: p?.at ?? null })
  void save()
}

export const enabled = () => (get().status === 'ENABLED' || get().status === 'PAUSED') && !!bridge?.alive
export function activeBridge(): Bridge { if (!enabled() || !bridge) throw new BrowserError('disconnected', 'Chrome is not connected.'); return bridge }

// ---------- turning it on
export const askToEnable = () => { if (['DISABLED', 'EMERGENCY_STOPPED', 'ERROR', 'DISCONNECTED', 'WARNING_REQUIRED'].includes(get().status)) set({ status: 'WARNING_REQUIRED', problem: null }) }
export const acknowledge = (yes: boolean) => { const s = get().status; if (s === 'WARNING_REQUIRED' || s === 'WAITING_FOR_CONSENT') set({ status: yes ? 'WAITING_FOR_CONSENT' : 'WARNING_REQUIRED' }) }
/** Closing the warning without agreeing leaves everything off. */
export function declineConsent() { if (get().status === 'WARNING_REQUIRED' || get().status === 'WAITING_FOR_CONSENT') { set({ status: 'DISABLED', consentAt: null }); void save() } }
export async function acceptConsent() {
  if (get().status !== 'WAITING_FOR_CONSENT') return
  set({ consentAt: Date.now() }); record('You read the warning and turned on Chromium Access')
  await connect()
}

const PROBLEMS: Record<string, AccessStatus> = { not_paired: 'DISCONNECTED', no_companion: 'DISCONNECTED', lost: 'DISCONNECTED', timeout: 'DISCONNECTED' }
export async function connect(): Promise<boolean> {
  if (!get().consentAt) { askToEnable(); return false }
  if (get().status === 'ENABLING' || enabled()) return enabled()
  const mine = ++epoch; set({ status: 'ENABLING', problem: null, companion: null })
  try {
    const r = await Bridge.connect(options, {
      ended: (why) => { if (bridge === r.bridge) ended(why) },
      paused: (p) => { set({ status: p ? 'PAUSED' : 'ENABLED' }); if (isBrowserRun()) setPaused(p) },
      approval: (t) => set({ approval: t }),
      seen: (p) => { for (const f of watchers) f(p) },
    })
    if (mine !== epoch) { void r.bridge.close('bye'); return false }      // stopped or switched off while connecting
    set({ companion: r.status, expires: r.expires })
    const bad = !r.status.accessibility ? ['no_permission', 'The companion is running, but its Accessibility permission is off. Turn it on in Android Settings, Accessibility, Hobbay Companion.'] : !r.status.chrome ? ['no_chrome', 'The companion is connected, but Google Chrome is not installed or is disabled on this phone.'] : null
    if (bad) { void r.bridge.close('bye'); set({ status: 'ERROR', problem: { code: bad[0], text: bad[1] } }); void save(); return false }
    bridge = r.bridge; set({ status: 'ENABLED' }); record('Connected to Google Chrome through the companion')
    return true
  } catch (e) {
    if (mine !== epoch) return false
    const x = e instanceof BrowserError ? e : new BrowserError('failed', 'The connection could not be made on this browser.')
    if (x.code === 'security') { await emergencyStop('The connection failed a security check'); return false }
    set({ status: PROBLEMS[x.code] ?? 'ERROR', problem: { code: x.code, text: x.message } }); void save()
    return false
  }
}
export async function pairDevice(code: string): Promise<{ ok: boolean; message: string }> {
  try { await pairWith(code, options) } catch (e) { const x = e as BrowserError; return { ok: false, message: x instanceof BrowserError ? x.message : 'Pairing did not work on this browser.' } }
  set({ pairedAt: Date.now(), problem: null }); record('Paired with Hobbay Companion')
  return { ok: true, message: 'Paired.' }
}

// ---------- turning it off
const isBrowserRun = () => !!activePlan()?.steps.some((s) => s.kind === 'browser.task')
function ended(why: EndReason) {
  epoch++; bridge = null
  const base = { companion: null, expires: null, approval: null }
  if (why === 'security') { void emergencyStop('The connection failed a security check'); return }
  if (why === 'stopped') { stopNow('Stopped on the phone'); set({ ...base, status: 'EMERGENCY_STOPPED', consentAt: null, last: null, stops: get().stops + 1 }); record('Emergency stop, pressed on the phone'); return }
  if (why === 'revoked') { void options.keys.clear(); set({ ...base, status: 'DISABLED', consentAt: null, pairedAt: null }); record('The pairing was removed on the phone'); return }
  if (why === 'no_permission') { set({ ...base, status: 'ERROR', problem: { code: why, text: 'The companion’s Accessibility permission was switched off, so Chrome control ended.' } }); record('Accessibility permission was switched off'); return }
  set({ ...base, status: 'DISCONNECTED', problem: { code: why, text: why === 'expired' ? 'The session ended because its time was up. Connect again when you need it.' : why === 'replaced' ? 'Another Hobbay window connected to the companion.' : 'The connection to the companion was lost.' } }); record(why === 'expired' ? 'Session expired' : 'Connection to the companion lost')
}

/** Stops first and explains afterwards. Nothing here waits for a model, a page or the network. */
export function emergencyStop(reason = 'Emergency stop'): Promise<void> {
  epoch++
  const b = bridge; bridge = null
  stopNow('Browser control stopped for safety')                      // aborts the run, its queued steps, its AI request and any open question
  const cut = b?.close('estop')                                      // tells the phone, then drops the session and its keys
  setActivity('Browser control stopped for safety')
  set({ status: 'EMERGENCY_STOPPED', consentAt: null, companion: null, expires: null, approval: null, problem: null, last: null, site: '', todo: [], stops: get().stops + 1 })
  record(reason)
  return cut ?? Promise.resolve()
}
async function endSession(word: 'bye' | 'unpair') {
  epoch++; const b = bridge; bridge = null
  set({ status: 'STOPPING' }); if (isBrowserRun()) stopNow('Chrome control was turned off')
  await b?.close(word)
}
/** Off until it is turned on again, warning included. The pairing is kept. */
export async function disableAccess() { await endSession('bye'); set({ status: 'DISABLED', consentAt: null, companion: null, expires: null, approval: null, problem: null, last: null, site: '', todo: [] }); record('Chromium Access turned off') }
/** Ends this session only. */
export async function disconnect() { await endSession('bye'); set({ status: 'DISCONNECTED', companion: null, expires: null, approval: null, problem: null }); record('Disconnected from Chrome') }
export async function revoke() { await endSession('unpair'); await options.keys.clear().catch(() => undefined); set({ status: 'DISABLED', consentAt: null, pairedAt: null, companion: null, expires: null, approval: null, problem: null, last: null }); record('Pairing removed from this Hobbay') }
