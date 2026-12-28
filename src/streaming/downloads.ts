/**
 * The one download manager for videos kept on this device. One at a time, each number is what is really stored. It carries on from the stored
 * bytes when the source can send the rest; a source that can't is started again, and that is said. A finished copy is read back and compared
 * before it is called finished.
 */
import { create } from 'zustand'
import type { OfflineStatus, OfflineVideo, Video } from '@/db/types'
import { useApp } from '@/store/app'
import { useAuth } from '@/lib/auth'
import { bytes, Meter } from '@/cloud/logic'
import { urlOf, useCloud } from '@/cloud/store'
import { lookAt } from '@/cloud/thumbs'
import { addPart, askToKeep, blobOf, dropCopy, dropParts, intact, PART, putRecord, record, records, SPARE, space } from './offline'
import { canDownload, cloudFile, keepFile, mine, pickedFile } from './source'

export interface Live { /** Arrived so far, also what is not stored yet. */ got?: number; speed: number | null; eta: number | null; /** How far reading it back is. */ checked?: number }
export const useOffline = create<{ list: OfflineVideo[]; live: Record<string, Live>; ready: boolean }>(() => ({ list: [], live: {}, ready: false }))
export const BUSY: OfflineStatus[] = ['waiting', 'preparing', 'downloading', 'resuming', 'checking']
export const busy = (r: Pick<OfflineVideo, 'status'>) => BUSY.includes(r.status)
/** What a file is shows in its first bytes. A web page, a program or an archive called “film.mp4” is not stored. */
export function startsAsVideo(b: Uint8Array) { const s = String.fromCharCode(...b.slice(0, 12)); return b.length < 12 || /^.{4}(?:ftyp|moov|mdat|wide|free|skip)/s.test(s) || s.startsWith('\x1a\x45\xdf\xa3') || s.startsWith('OggS') || /^RIFF.{4}AVI /s.test(s) || /^\0\0\x01[\xb3\xba]/.test(s) || b[0] === 0x47 || s.startsWith('FLV') || s.startsWith('\x30\x26\xb2\x75') }
/** Bytes that have arrived. Storing happens in larger pieces, so the record alone runs behind. */
export const arrived = (r: OfflineVideo) => (r.status === 'downloading' ? Math.max(r.got, useOffline.getState().live[r.id]?.got ?? 0) : r.got)
export const copyOf = (id: string) => useOffline.getState().list.find((r) => r.id === id)
/** A finished copy this account may use. */
export const isOffline = (id: string) => { const r = copyOf(id); return !!r && r.status === 'completed' && mine(r) }

const stops = new Map<string, { ctl: AbortController; as: 'you' | 'cancel' | 'network' | 'wifi' | 'account' }>()
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('hobbay-offline')
const show = (r: OfflineVideo) => useOffline.setState((s) => ({ list: s.list.some((x) => x.id === r.id) ? s.list.map((x) => (x.id === r.id ? r : x)) : [r, ...s.list] }))
const live = (id: string, l: Live | null) => useOffline.setState((s) => { const next = { ...s.live }; if (l) next[id] = l; else delete next[id]; return { live: next } })
async function put(r: OfflineVideo) { await putRecord(r); show(r); channel?.postMessage(r.id); return r }
async function patch(id: string, p: Partial<OfflineVideo>) { const r = copyOf(id) ?? await record(id); return r ? put({ ...r, ...p }) : undefined }

const conn = () => (navigator as { connection?: { type?: string } }).connection
/** Whether this is Wi‑Fi or a cable: true, false, or null when the browser doesn't say. */
export const onWifi = (): boolean | null => { const t = conn()?.type; return !t || t === 'unknown' ? null : t !== 'cellular' && t !== 'bluetooth' && t !== 'wimax' }
const held = () => useApp.getState().settings.streamWifiOnly && onWifi() === false
const lockName = (id: string) => `hobbay-offline-${id}`
const elsewhere = async (id: string) => !!(await navigator.locks?.query().catch(() => null))?.held?.some((l) => l.name === lockName(id))

class Stop extends Error { as: 'failed' | 'nospace' | 'network' | 'file' | 'browser'; constructor(as: Stop['as'], message: string) { super(message); this.as = as } }
const full = (e: unknown) => (e as Error)?.name === 'QuotaExceededError' || /quota/i.test((e as Error)?.message ?? '')

async function fits(r: OfflineVideo) {
  const s = await space(), need = r.size - r.got
  if (s.free !== null && need + SPARE > s.free) throw new Stop('nospace', `Not enough space on this device: it needs ${bytes(need)} and Hobbay can use ${bytes(Math.max(0, s.free - SPARE))} more. Delete something, then try again.`)
}

/** Puts a video in line. The same video is never stored twice: asking again carries on with the one there is. */
export async function downloadVideo(v: Video): Promise<{ ok: boolean; id: string; error?: string }> {
  await loadOffline()
  const had = copyOf(v.id)
  if (had && mine(had) && (busy(had) || had.status === 'completed')) return { ok: true, id: v.id }
  const can = canDownload(v); if (!can.ok) return { ok: false, id: v.id, error: can.why }
  const file = pickedFile(v.id), cloud = cloudFile(v)
  if (had && mine(had) && had.got > 0 && had.status !== 'cancelled') { await resumeDownload(v.id); return { ok: true, id: v.id } }
  if (had) await dropCopy(v.id)
  const from = file ? 'file' : cloud ? 'cloud' : 'link'
  await put({
    id: v.id, owner: from === 'cloud' ? cloud!.ownerUid : '', title: v.title, name: file?.name ?? cloud?.name ?? v.file?.name ?? 'video', mime: v.file?.mime || cloud?.mime || file?.type || 'video/mp4', size: file?.size ?? cloud?.size ?? v.file?.size ?? 0,
    got: 0, parts: 0, status: 'waiting', from, cloudId: cloud?.id, url: from === 'link' ? v.sourceUrl : undefined, via: from === 'link' ? v.via : undefined, modifiedAt: file?.lastModified ?? cloud?.modifiedAt ?? Date.now(), at: Date.now(),
    art: v.art, duration: v.durationSec, width: v.file?.width, height: v.file?.height, category: v.category,
  })
  void pump(); return { ok: true, id: v.id }
}

let running = false
async function pump() {
  if (running) return; running = true
  try {
    for (;;) {
      const next = useOffline.getState().list.filter((r) => r.status === 'waiting' && mine(r)).sort((a, b) => a.at - b.at)[0]; if (!next) return
      const go = () => run(next.id)
      if (navigator.locks) { const got = await navigator.locks.request(lockName(next.id), { ifAvailable: true }, async (l) => { if (l) await go(); return !!l }); if (!got) show({ ...next, status: 'downloading' }) }      // another tab has it; its messages keep this one up to date
      else await go()
    }
  } finally { running = false }
}

async function run(id: string) {
  const first = await record(id); if (!first || first.status !== 'waiting') return
  let r = first; const stop: { ctl: AbortController; as: 'you' | 'cancel' | 'network' | 'wifi' | 'account' } = { ctl: new AbortController(), as: 'you' }; stops.set(id, stop); const signal = stop.ctl.signal
  try {
    r = await put({ ...r, status: r.got > 0 ? 'resuming' : 'preparing', error: undefined, why: undefined })
    if (r.from !== 'file' && held()) throw new Stop('network', 'wifi')
    await askToKeep(); if (r.size) await fits(r)
    r = r.from === 'file' ? await fromFile(r, signal) : await fromNet(r, signal)
    if (signal.aborted) throw signal.reason
    // read everything back before calling it finished
    r = await put({ ...r, status: 'checking' })
    if (!await intact(r, (checked) => { live(id, { speed: null, eta: null, checked }) })) { await dropParts(id); r = { ...r, got: 0, parts: 0 }; throw new Stop('failed', 'The stored copy didn’t match the original, so it was thrown away. Try again.') }
    const seen = await lookAt(new File([await blobOf(r)], r.name, { type: r.mime }), 'video')
    if (signal.aborted) throw signal.reason
    await put({ ...r, status: 'completed', doneAt: Date.now(), opens: !!(seen.width || seen.duration), art: r.art ?? (seen.thumb ? await dataUrl(seen.thumb) : undefined), duration: r.duration ?? seen.duration ?? undefined, width: r.width ?? seen.width ?? undefined, height: r.height ?? seen.height ?? undefined })
  } catch (e) {
    r = (await record(id)) ?? r
    if (signal.aborted) {
      if (stop.as === 'cancel') { await dropParts(id); await put({ ...r, got: 0, parts: 0, status: 'cancelled', why: undefined }) }
      else await put({ ...r, status: 'paused', why: stop.as === 'account' ? 'closed' : stop.as })
    } else if (e instanceof Stop && (e.as === 'network' || e.as === 'file' || e.as === 'browser')) {
      await put({ ...r, status: 'paused', why: e.as !== 'network' ? e.as : e.message === 'wifi' ? 'wifi' : 'network' })
      if (e.as === 'network' && navigator.onLine) setTimeout(wake, 30_000)              // the browser won't say when a poor connection is better: try again soon
    }
    else if (full(e) || (e instanceof Stop && e.as === 'nospace')) await put({ ...r, status: 'nospace', error: e instanceof Stop ? e.message : `This device ran out of space after ${bytes(r.got)}. Delete something, then try again: it carries on from there.` }).catch(() => show({ ...r, status: 'nospace', error: 'This device ran out of space.' }))
    else await put({ ...r, status: 'failed', error: e instanceof Error && e.message ? e.message : 'The download failed. Try again.' })
  } finally { stops.delete(id); live(id, null) }
}

/** Copies a file of this device, piece by piece. The original is only read. */
async function fromFile(r: OfflineVideo, signal: AbortSignal): Promise<OfflineVideo> {
  const file = pickedFile(r.id)
  if (!file) throw new Stop('file', '')
  const meter = new Meter(); meter.add(r.got); r = await put({ ...r, status: 'downloading' })
  while (r.got < file.size) {
    if (signal.aborted) throw signal.reason
    let data: ArrayBuffer; try { data = await file.slice(r.got, r.got + PART).arrayBuffer() } catch { throw new Stop('failed', 'This file can’t be read any more. It was moved, changed or deleted on your device.') }
    if (!data.byteLength) throw new Stop('failed', 'This file ended early.')
    r = await addPart(r, new Uint8Array(data)); show(r); meter.add(r.got); live(r.id, meter.read(r.size))
  }
  return r
}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((yes) => { const t = setTimeout(yes, ms); signal.addEventListener('abort', () => { clearTimeout(t); yes() }, { once: true }) })
const said = (status: number, link: boolean) => status === 404 || status === 410 ? (link ? 'The link no longer has this video.' : 'This video is no longer in My Cloud.') : status === 401 || status === 403 ? (link ? 'The link has expired or doesn’t allow this download.' : 'My Cloud refused this download. Sign in again, then retry.') : `The server had a problem (${status}). Try again later.`

/** For sites that let no web page read their files: the live browser on this computer fetches them. Loaded only when one is needed. */
async function throughBrowser(url: string, from: number, signal: AbortSignal): Promise<Response> {
  const live = await import('@/browser/live/client'); if (!live.isLive() && !await live.connect()) throw new Stop('browser', '')
  try { return await live.liveFile(url, from, signal) } catch (e) { const c = (e as { code?: string }).code; if (c === 'lost' || c === undefined && !signal.aborted && !await live.connect()) throw new Stop('browser', ''); if (c && c !== 'unreachable' && c !== 'stopped') throw new Stop('failed', (e as Error).message); throw e }
}

/** Reads from the internet, asking only for what is missing. */
async function fromNet(r: OfflineVideo, signal: AbortSignal): Promise<OfflineVideo> {
  const link = r.from === 'link', address = async (fresh: boolean) => {
    if (link) return r.url!
    if (useAuth.getState().user?.uid !== r.owner) throw new Stop('failed', 'Sign in with the account this video belongs to.')
    const f = useCloud.getState().files.find((x) => x.id === r.cloudId); return urlOf(f?.path ?? `users/${r.owner}/cloud/videos/${r.cloudId}`, fresh)
  }
  let tries = 0, fresh = false, whole = false; const meter = new Meter(); let shown = 0
  for (;;) {
    if (signal.aborted) throw signal.reason
    if (!navigator.onLine) throw new Stop('network', '')
    const from = r.got; let res: Response
    try { res = r.via === 'live' ? await throughBrowser(r.url!, whole ? 0 : from, signal) : await fetch(await address(fresh), { signal, cache: 'no-store', credentials: 'omit', headers: from > 0 && !whole ? { Range: `bytes=${from}-` } : undefined }) }
    catch (e) {
      if (signal.aborted) throw signal.reason
      if (e instanceof Stop) throw e
      if (!navigator.onLine) throw new Stop('network', '')
      // some servers refuse only the "send me the rest" question
      if (from > 0 && !whole) { whole = true; continue }
      if (++tries > 3) { if (from > 0) throw new Stop('network', ''); throw new Stop('failed', link ? 'This website doesn’t let Hobbay download the file, or it can’t be reached.' : 'My Cloud couldn’t be reached for this download. Check your connection and try again.') }
      await wait(700 * 3 ** (tries - 1), signal); continue
    }
    if ((res.status === 401 || res.status === 403 || res.status === 404) && !link && !fresh) { fresh = true; continue }
    if (res.status === 416) { await dropParts(r.id); r = await put({ ...r, got: 0, parts: 0 }); continue }
    if (res.status >= 500 || res.status === 429) { void res.body?.cancel(); if (++tries > (res.status === 429 ? 6 : 3)) throw new Stop('failed', res.status === 429 ? 'The website is busy and asks to wait. Try again in a few minutes.' : said(res.status, link)); await wait(Math.max(700 * 3 ** (Math.min(tries, 4) - 1), Math.min(60, Number(res.headers.get('retry-after')) || 0) * 1000), signal); continue }
    if (!res.ok || !res.body) throw new Stop('failed', said(res.status, link))
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (link && !/^video\/|^application\/(octet-stream|mp4|ogg|x-matroska)$|^binary\/octet-stream$|^$/.test(type)) { void res.body.cancel(); throw new Stop('failed', 'That link doesn’t lead to a video file, so there is nothing to download.') }
    const length = Number(res.headers.get('content-length')) || 0, encoded = !!res.headers.get('content-encoding'), version = res.headers.get('etag') ?? res.headers.get('last-modified') ?? undefined
    const partial = res.status === 206, total = length && !encoded ? (partial ? from + length : length) : 0
    const changed = partial && ((!!r.version && !!version && r.version !== version) || (!!total && !!r.size && total !== r.size))
    if (from > 0 && (!partial || changed)) {                                       // it can't send the rest, or the file is a different one now
      await dropParts(r.id); r = await put({ ...r, got: 0, parts: 0, size: r.from === 'cloud' ? r.size : total, version })
      if (partial) { void res.body.cancel(); continue }
    }
    if (r.from === 'cloud' && total && total !== r.size) { void res.body.cancel(); throw new Stop('failed', 'The file in My Cloud isn’t the size the library says. Try again later.') }
    r = await put({ ...r, size: r.size || total, version: version ?? r.version, status: 'downloading', mime: link && /^video\//.test(type) ? type : r.mime }); if (r.size) await fits(r)
    meter.reset(); meter.add(r.got)
    const reader = res.body.getReader(); let hold: Uint8Array[] = [], held2 = 0
    const flush = async () => { if (!held2) return; const all = new Uint8Array(held2); let at = 0; for (const c of hold) { all.set(c, at); at += c.length } hold = []; held2 = 0; r = await addPart(r, all); show(r) }
    try {
      for (;;) {
        const { done, value } = await reader.read(); if (done) break
        if (link && !r.got && !held2 && !startsAsVideo(value)) throw new Stop('failed', 'That file isn’t a video, so it was not downloaded.')
        hold.push(value); held2 += value.length; tries = 0
        if (r.size && r.got + held2 > r.size) throw new Stop('failed', 'The server sent more than the file’s size. Try again.')
        if (held2 >= PART) await flush()
        if (Date.now() - shown > 200) { shown = Date.now(); meter.add(r.got + held2); live(r.id, { ...meter.read(r.size), got: r.got + held2 }) }
      }
      await flush()
    } catch (e) {
      void reader.cancel().catch(() => undefined)
      if (full(e) || e instanceof Stop) throw e
      await flush()                                                                 // what did arrive is kept
      if (signal.aborted) throw signal.reason
      if (!navigator.onLine) throw new Stop('network', '')
      if (++tries > 3) throw new Stop('network', '')
      await wait(700 * 3 ** (tries - 1), signal); r = await put({ ...r, status: 'resuming' }); continue
    }
    if (!r.size) r = await put({ ...r, size: r.got })
    if (r.got === r.size) return r
    if (++tries > 3) throw new Stop('failed', 'The server keeps ending the download early. Try again later.')
    r = await put({ ...r, status: 'resuming' })
  }
}

/** A small picture as text, so it can be kept beside the video's other details. */
export const dataUrl = (b: Blob) => new Promise<string | undefined>((yes) => { const r = new FileReader(); r.onload = () => yes(String(r.result)); r.onerror = () => yes(undefined); r.readAsDataURL(b) })

const halt = (id: string, as: 'you' | 'cancel' | 'network' | 'wifi' | 'account') => { const s = stops.get(id); if (!s) return false; s.as = as; s.ctl.abort(new DOMException('', 'AbortError')); return true }
export async function pauseDownload(id: string) { if (!halt(id, 'you') && copyOf(id)?.status === 'waiting') await patch(id, { status: 'paused', why: 'you' }) }
/** Carries on, or tries again. `file` is needed when a file of this device was being copied and Hobbay was closed since. */
export async function resumeDownload(id: string, file?: File): Promise<string | null> {
  const r = copyOf(id); if (!r || busy(r) || r.status === 'completed') return null
  if (r.from === 'file') {
    if (file) { if (file.size !== r.size || file.lastModified !== r.modifiedAt) return `That is a different file. Choose “${r.name}” again.`; keepFile(id, file) }
    if (!pickedFile(id)) { await patch(id, { status: 'paused', why: 'file' }); return `Choose “${r.name}” again to finish.` }
  }
  await patch(id, { status: 'waiting', error: undefined, why: undefined }); void pump(); return null
}
export async function cancelDownload(id: string) { if (halt(id, 'cancel')) return; const r = copyOf(id); if (r && r.status !== 'completed') { await dropParts(id); await patch(id, { status: 'cancelled', got: 0, parts: 0, why: undefined, error: undefined }) } }
/** Deletes the copy on this device. The original file, and a copy in the cloud, are not touched. */
export async function deleteCopy(id: string) {
  const s = stops.get(id); if (s) { halt(id, 'cancel'); while (stops.has(id)) await new Promise((r) => setTimeout(r, 20)) }
  await dropCopy(id); useOffline.setState((x) => ({ list: x.list.filter((r) => r.id !== id) })); channel?.postMessage(id)
}
/** Resolves once this download has stopped, one way or another. */
export const downloadEnded = (id: string, tick?: (r: OfflineVideo) => void, signal?: AbortSignal) => new Promise<OfflineVideo | undefined>((yes) => {
  const look = () => { const r = copyOf(id); if (r) tick?.(r); if (signal?.aborted) void pauseDownload(id); if (!r || !busy(r)) { un(); signal?.removeEventListener('abort', look); yes(r) } }
  const un = useOffline.subscribe(look); signal?.addEventListener('abort', look); look()
})

const WEEK = 7 * 86400_000
let first: Promise<void> | null = null
/** Reads the list, and takes up what a refresh or a closed tab interrupted. */
export function loadOffline(): Promise<void> {
  return (first ??= (async () => {
    const tidy = useApp.getState().settings.streamTidy; let list = await records()
    for (const r of list) {
      if (busy(r) && !await elsewhere(r.id)) { Object.assign(r, r.from === 'file' && !pickedFile(r.id) ? { status: 'paused', why: 'file' } : { status: 'waiting' }); await putRecord(r) }
      // only leftovers of what was cancelled or failed; a paused or finished one is never touched
      if (tidy && (r.status === 'cancelled' || r.status === 'failed') && Date.now() - r.at > WEEK) { await dropCopy(r.id); list = list.filter((x) => x !== r) }
    }
    useOffline.setState({ list, ready: true }); void pump()
  })().catch((e) => { first = null; throw e }))
}

const wake = () => { if (held()) return; for (const r of useOffline.getState().list) if (r.status === 'paused' && (r.why === 'network' || r.why === 'wifi') && mine(r)) void resumeDownload(r.id) }
if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => { for (const id of stops.keys()) if (copyOf(id)?.from !== 'file') halt(id, 'network') })
  window.addEventListener('online', wake)
  window.addEventListener('hobbay-live', () => { for (const r of useOffline.getState().list) if (r.status === 'paused' && r.why === 'browser') void resumeDownload(r.id) })
  ;(navigator as { connection?: EventTarget }).connection?.addEventListener?.('change', () => { if (held()) { for (const id of stops.keys()) if (copyOf(id)?.from !== 'file') halt(id, 'wifi') } else if (navigator.onLine) wake() })
  channel?.addEventListener('message', (e: MessageEvent<string>) => { if (!stops.has(e.data)) void record(e.data).then((r) => { if (r) show(r); else useOffline.setState((s) => ({ list: s.list.filter((x) => x.id !== e.data) })) }) })
  let account = useAuth.getState().user?.uid ?? ''
  // another account must not go on filling, or see, the first one's videos
  useAuth.subscribe((s) => { const now = s.user?.uid ?? ''; if (now === account) return; account = now; for (const id of stops.keys()) if (copyOf(id)?.owner) halt(id, 'account'); useOffline.setState((x) => ({ list: [...x.list] })); void pump() })
}
