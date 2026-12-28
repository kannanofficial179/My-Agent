/**
 * The line to Hobbay's live browser: a small program on this computer that runs a real Chrome or Edge. It listens on this computer only
 * and needs a key, which is kept in this browser and never synced. Without it Hobbay's ordinary browser is used.
 */
import { create } from 'zustand'
import { setProvider } from '../provider'
import * as b from '../store'
import { BrowserError } from '../types'
import { liveProvider } from './provider'
import type { Box } from './types'

const KEY = 'gm-live-browser', PORT = 47600, LOST = 'The live browser on this computer is not answering. Start it again, then say “continue”.'
interface State {
  /** off: not set up or not running. lost: it was there and stopped answering. */ state: 'off' | 'connecting' | 'on' | 'lost'
  /** Which browser it is, once known. */ name: string; error: string | null
  downloads: { id: string; name: string; from: string }[]
  /** What Bobo is about to use on the page. */ mark: Box | null
}
export const useLive = create<State>(() => ({ state: 'off', name: '', error: null, downloads: [], mark: null }))
const set = useLive.setState
/** The network, replaceable in tests. */
export const liveIO = { fetch: (url: string, init?: RequestInit) => fetch(url, init) }
let link: { port: number; token: string } | null = null, reader: AbortController | null = null, retry: ReturnType<typeof setTimeout> | undefined
const saved = () => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return v && Number.isInteger(v.port) && typeof v.token === 'string' ? v as { port: number; token: string } : null } catch { return null } }
const keep = (v: typeof link) => { link = v; try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY) } catch { /* this visit only */ } }
export const isLive = () => useLive.getState().state === 'on'
/** Only a computer can run it. */
export const canLive = () => typeof navigator !== 'undefined' && !/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)
export const wasPaired = () => !!saved()

async function raw(path: string, body: unknown, signal: AbortSignal, to = link) {
  return liveIO.fetch(`http://127.0.0.1:${to!.port}${path}`, { method: body ? 'POST' : 'GET', headers: { ...(to!.token ? { authorization: `Bearer ${to!.token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal, cache: 'no-store' })
}
/** One command. What comes back is what the browser really did; a fault is thrown with words fit to show. */
export async function call<T>(m: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw new BrowserError('stopped', 'Stopped.')
  if (!link || useLive.getState().state !== 'on') throw new BrowserError('lost', LOST)
  let r: Response, j: T & { fault?: { code: string; message: string } }
  try { r = await raw('/do', m, AbortSignal.any([AbortSignal.timeout(75_000), ...(signal ? [signal] : [])])); j = await r.json() } catch (e) { if (signal?.aborted) throw new BrowserError('stopped', 'Stopped.'); if ((e as Error).name === 'TimeoutError') throw new BrowserError('slow', 'The page took too long to answer.'); lose(); throw new BrowserError('lost', LOST) }
  if (r.status === 401) { turnOff(); throw new BrowserError('lost', 'The live browser no longer knows this copy of Hobbay. Turn it on again in the browser.') }
  if (j.fault) throw new BrowserError(j.fault.code, j.fault.message)
  return j
}
export interface Probe { status: number; url: string; name: string; type: string; size: number; resumes: boolean; /** From the file's own first bytes; empty: not a video. */ kind: string }
export const probeFile = (url: string, signal?: AbortSignal) => call<Probe>({ cmd: 'probe', url }, signal)
/** The bytes of a public video file, from `from` onwards, as an ordinary response. */
export async function liveFile(url: string, from: number, signal: AbortSignal): Promise<Response> {
  if (!link || useLive.getState().state !== 'on') throw new BrowserError('lost', LOST)
  const r = await raw('/file', { url, from }, signal)
  if (r.status === 409) { const f = (await r.json() as { fault: { code: string; message: string } }).fault; throw new BrowserError(f.code, f.message) }
  if (r.status === 401) throw new BrowserError('lost', LOST)
  return r
}
/** The way to the program for AI requests only. While developing, the development server gives one without switching the live browser on. */
let aiLink: { port: number; token: string } | null = null
/** Sends a request to the person's own AI provider from this computer instead of from the page. Null when the program is not there. */
export async function relay(url: string, init: RequestInit): Promise<Response | null> {
  if (!canLive()) return null
  const key = /^Bearer (.+)$/.exec(new Headers(init.headers).get('authorization') ?? '')?.[1], body = { url, key, body: JSON.parse(String(init.body)) }, signal = init.signal ?? AbortSignal.timeout(120_000)
  const by = async (to: typeof link) => { if (!to) return null; try { const r = await raw('/ai', body, signal, to), why = [401, 404, 502].includes(r.status) ? (await r.clone().json().catch(() => null))?.code : ''; return ['unpaired', 'unknown', 'relay'].includes(why) ? null : r } catch (e) { if (signal.aborted) throw e; return null } }
  const r = await by(link ?? saved()) ?? await by(aiLink); if (r || !import.meta.env.DEV || isLive()) return r
  try { const d = await liveIO.fetch('/__hobbay/live', { method: 'POST' }); aiLink = d.ok ? await d.json() as { port: number; token: string } : null } catch { aiLink = null }
  return by(aiLink)
}
function lose() { reader?.abort(); reader = null; if (useLive.getState().state === 'on') { set({ state: 'lost', mark: null }); again() } }
/** Tries again by itself, less and less often, for about two minutes. */
function again(n = 0) { clearTimeout(retry); if (n < 20) retry = setTimeout(() => { if (useLive.getState().state === 'lost') void connect().then((ok) => { if (!ok) again(n + 1) }) }, Math.min(8000, 1000 + n * 700)) }

type Frame = { data: string; w: number; h: number; id: string }
const watchers = new Set<(f: Frame) => void>()
export const onFrame = (f: (x: Frame) => void) => { watchers.add(f); return () => { watchers.delete(f) } }
export function heard(e: { t: string; id?: string; url?: string; title?: string; name?: string; from?: string } & Partial<Frame>) {
  if (e.t === 'frame') for (const w of watchers) w(e as Frame)
  else if (e.t === 'tab') b.followed(e.id!, e.url ?? '', e.title ?? '')
  else if (e.t === 'opened') b.adopted(e.id!, e.url ?? '')
  else if (e.t === 'closed') { if (b.useBrowser.getState().tabs.some((t) => t.id === e.id)) b.closeTab(e.id) }
  else if (e.t === 'download') set({ downloads: [...useLive.getState().downloads, { id: e.id!, name: e.name ?? 'file', from: e.from ?? '' }].slice(-5) })
}
async function listen() {
  reader?.abort(); const ac = new AbortController(); reader = ac; let rest = ''
  try { const r = await raw('/stream', null, ac.signal), from = r.body!.getReader(), text = new TextDecoder(); for (;;) { const { value, done } = await from.read(); if (done) break; rest += text.decode(value, { stream: true }); const lines = rest.split('\n'); rest = lines.pop()!; for (const l of lines) try { heard(JSON.parse(l)) } catch { /* half a line */ } } } catch { /* ended below */ }
  if (reader === ac) lose()
}
let joining: Promise<boolean> | null = null
/** Uses the live browser if it was set up here and is running. Quick when it is not. */
export function connect(): Promise<boolean> {
  if (isLive()) return Promise.resolve(true)
  const v = saved(); if (!v) return Promise.resolve(false)
  return (joining ??= (async () => {
    const was = useLive.getState().state; if (was === 'off') set({ state: 'connecting', error: null })
    try {
      const h = await (await raw('/hello', null, AbortSignal.timeout(2500), v)).json() as { app?: string; paired?: boolean }
      if (h.app !== 'hobbay-browser') throw new Error('other')
      if (!h.paired) { keep(null); set({ state: 'off', error: 'The live browser no longer knows this copy of Hobbay. Turn it on again.' }); return false }
    } catch { set({ state: was === 'lost' ? 'lost' : 'off' }); return false }
    link = v; await b.loadBrowser().catch(() => undefined); b.rest(); setProvider(liveProvider); set({ state: 'on', error: null }); void listen(); if (typeof window !== 'undefined') window.dispatchEvent(new Event('hobbay-live'))
    if (typeof location !== 'undefined' && location.hash.startsWith('#/browser')) b.wake()
    void call<{ name: string; tabs: { id: string }[] }>({ cmd: 'status' }).then((s) => { set({ name: s.name }); const mine = new Set(b.useBrowser.getState().tabs.map((t) => t.id)); for (const t of s.tabs) if (!mine.has(t.id)) void call({ cmd: 'close', tab: t.id }).catch(() => undefined) }).catch(() => undefined)
    return true
  })().finally(() => { joining = null }))
}
/** Sets it up with the code the program shows. While developing Hobbay, the development server starts it and no code is needed. */
export async function turnOn(code?: string): Promise<boolean> {
  set({ state: 'connecting', error: null })
  if (!code && import.meta.env.DEV) try { const r = await liveIO.fetch('/__hobbay/live', { method: 'POST' }); if (r.ok) { const v = await r.json() as { port: number; token: string }; keep(v); set({ state: 'off' }); if (await connect()) return true } } catch { /* fall through to the code */ }
  if (!code) { set({ state: 'off' }); return connect() }
  try {
    const r = await raw('/pair', { code }, AbortSignal.timeout(5000), { port: PORT, token: '' }), j = await r.json() as { token?: string; error?: string }
    if (!j.token) { set({ state: 'off', error: j.error ?? 'That did not work.' }); return false }
    keep({ port: PORT, token: j.token }); set({ state: 'off' }); return await connect()
  } catch { set({ state: 'off', error: 'No live browser is running on this computer. Start it first. If your browser asks to allow access to this device, allow it.' }); return false }
}
/** Back to the ordinary browser. `forget` also gives up the key. */
export function turnOff(forget = true) {
  if (forget && link) void raw('/unpair', {}, AbortSignal.timeout(3000)).catch(() => undefined)
  clearTimeout(retry); reader?.abort(); reader = null; if (forget) keep(null); else link = null
  b.rest(); setProvider(null); set({ state: 'off', mark: null, downloads: [], name: '' }); if (typeof location !== 'undefined' && location.hash.startsWith('#/browser')) b.wake()
}
/** Cookies, sign-ins and tabs of the live browser. The open tabs are closed with it. */
export async function forgetSites() { await call({ cmd: 'wipe' }); b.rest() }
export async function saveDownload(id: string, yes: boolean): Promise<string | null> { set({ downloads: useLive.getState().downloads.filter((d) => d.id !== id) }); return (await call<{ saved: string | null }>({ cmd: 'save', id, keep: yes })).saved }
