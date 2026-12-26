/**
 * Saves files to the device. Where this page may read the bytes itself, progress is counted as they arrive: straight to disk when the browser
 * lets a page do that, otherwise in memory up to a limit. Anything else is handed to the browser's own downloader, and said so.
 */
import { create } from 'zustand'
import { explain, owner, still } from './fb'
import { Meter } from './logic'
import { freshId } from './ops'
import { urlOf, whenAccountChanges } from './store'
import type { CloudFile } from './types'

export type DownloadStatus = 'waiting' | 'downloading' | 'completed' | 'browser' | 'failed' | 'cancelled'
export interface Download { id: string; file: CloudFile; got: number; status: DownloadStatus; speed: number | null; eta: number | null; error: string }
export const useDownloads = create<{ list: Download[] }>(() => ({ list: [] }))
export const downloading = (d: Download) => d.status === 'waiting' || d.status === 'downloading'

/** More than this is not kept in memory. */
export const IN_MEMORY = 250 * 1024 * 1024
interface Sink { write(b: Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void> }
type Picker = (o: { suggestedName: string }) => Promise<{ createWritable(): Promise<Sink> }>
const picker = () => (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker
const stops = new Map<string, AbortController>(), sinks = new Map<string, Sink>()
const set = (id: string, p: Partial<Download>) => useDownloads.setState((s) => ({ list: s.list.map((d) => (d.id === id ? { ...d, ...p } : d)) }))

export function click(href: string, name: string) { const a = document.createElement('a'); a.href = href; a.download = name; a.rel = 'noopener'; a.style.display = 'none'; document.body.append(a); a.click(); a.remove() }

/** Reads a file in full, reporting each piece. A refused address is asked for again once. */
export async function fetchFile(f: CloudFile, signal: AbortSignal, onPiece?: (b: Uint8Array) => Promise<void> | void): Promise<Response> {
  let r = await fetch(await urlOf(f.path), { signal }); if (r.status === 403 || r.status === 404) r = await fetch(await urlOf(f.path, true), { signal })
  if (!r.ok) throw new Error(r.status === 404 ? 'This file is no longer in the cloud.' : 'The cloud refused this download. Try again.')
  if (onPiece && r.body) { const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; await onPiece(value) } }
  return r
}

async function run(id: string) {
  const d = useDownloads.getState().list.find((x) => x.id === id); if (!d) return
  const { file } = d, ctl = new AbortController(), sink = sinks.get(id); stops.set(id, ctl); sinks.delete(id)
  try {
    const uid = owner(); if (file.ownerUid !== uid) throw new Error('This file belongs to another account.')
    set(id, { status: 'downloading', got: 0, error: '' })
    if (!sink && file.size > IN_MEMORY) { const url = await urlOf(file.path, true); if (ctl.signal.aborted) throw new DOMException('', 'AbortError'); click(url, file.name); set(id, { status: 'browser' }); return }
    const meter = new Meter(); let got = 0; const parts: BlobPart[] = []; meter.add(0); let shown = 0
    try {
      await fetchFile(file, ctl.signal, async (b) => { still(uid); got += b.length; if (sink) await sink.write(b); else parts.push(b as BlobPart); meter.add(got); if (Date.now() - shown > 90 || got === file.size) { shown = Date.now(); set(id, { got, ...meter.read(file.size) }) } })
    } catch (e) {
      // the bucket doesn't let pages read its files (CORS): the browser itself still can
      if (e instanceof TypeError && navigator.onLine && got === 0) { await sink?.abort().catch(() => undefined); const url = await urlOf(file.path, true); click(url, file.name); set(id, { status: 'browser' }); return }
      throw e instanceof TypeError ? new Error('The connection was lost. Try again.') : e
    }
    if (got !== file.size) throw new Error('The download ended early. Try again.')
    if (sink) await sink.close()
    else { const url = URL.createObjectURL(new Blob(parts, { type: file.mime })); click(url, file.name); setTimeout(() => URL.revokeObjectURL(url), 60_000) }
    set(id, { status: 'completed', got, speed: null, eta: null })
  } catch (e) {
    await sink?.abort().catch(() => undefined)
    set(id, ctl.signal.aborted ? { status: 'cancelled', speed: null, eta: null } : { status: 'failed', error: navigator.onLine ? explain(e) : 'You’re offline. Try again when you’re back.', speed: null, eta: null })
  } finally { stops.delete(id) }
}

let line: Promise<unknown> = Promise.resolve()
/** Call from a click: a large single file asks where to save it, which browsers only allow right then. */
export async function download(files: CloudFile[]): Promise<string[]> {
  owner(); const add = files.map((file): Download => ({ id: freshId(), file, got: 0, status: 'waiting', speed: null, eta: null, error: '' }))
  const ask = picker()
  if (add.length === 1 && add[0].file.size > IN_MEMORY && ask) {
    try { sinks.set(add[0].id, await (await ask.call(window, { suggestedName: add[0].file.name })).createWritable()) } catch (e) { if ((e as Error).name === 'AbortError') return [] }        // the person closed the window; any other trouble goes to the browser's downloader
  }
  useDownloads.setState((s) => ({ list: [...s.list.filter(downloading), ...add] }))
  for (const d of add) line = line.then(() => (useDownloads.getState().list.find((x) => x.id === d.id)?.status === 'waiting' ? run(d.id) : undefined))
  return add.map((d) => d.id)
}
export function cancelDownload(id: string) { const c = stops.get(id); if (c) c.abort(); else set(id, { status: 'cancelled' }) }
export async function retryDownload(d: Download) { useDownloads.setState((s) => ({ list: s.list.filter((x) => x.id !== d.id) })); return download([d.file]) }
export const clearDownloads = () => useDownloads.setState((s) => ({ list: s.list.filter(downloading) }))

whenAccountChanges(() => { for (const c of stops.values()) c.abort(); stops.clear(); useDownloads.setState({ list: [] }) })
