import type { Offer, Sink } from './protocol'
import { cleanName } from './protocol'

/**
 * Saving straight to disk where the browser allows it (Chrome / Edge on desktop and Android's File System Access subset).
 * The browser's own dialog picks the place — Hobbay can never write to a folder silently. Data goes to a temporary swap file and
 * only replaces/creates the real file when `close()` succeeds, so a failed or cancelled transfer leaves no corrupt partial file.
 */
interface FsWritable { write(d: BufferSource): Promise<void>; close(): Promise<void>; abort(): Promise<void> }
interface FsFile { name: string; createWritable(o?: { keepExistingData?: boolean }): Promise<FsWritable> }
interface FsDir { getFileHandle(n: string, o?: { create?: boolean }): Promise<FsFile>; kind: 'directory' }
declare global { interface Window { showSaveFilePicker?: (o?: { suggestedName?: string }) => Promise<FsFile>; showDirectoryPicker?: (o?: { mode?: 'readwrite' }) => Promise<FsDir> } }

export const diskSupported = () => typeof window !== 'undefined' && !!window.showSaveFilePicker && !!window.showDirectoryPicker && window.isSecureContext
const sink = (w: FsWritable, label: string): Sink => ({ label, write: (c) => w.write(c as BufferSource), close: () => w.close(), abort: () => w.abort() })
const unique = async (dir: FsDir, name: string) => {
  const dot = name.lastIndexOf('.'); const base = dot > 0 ? name.slice(0, dot) : name; const ext = dot > 0 ? name.slice(dot) : ''
  for (let i = 0; i < 100; i++) { const n = i ? `${base} (${i})${ext}` : name; try { await dir.getFileHandle(n); } catch { return n } }   // a free name: the lookup fails
  return `${base} (${Date.now()})${ext}`
}
export type DiskChoice = { ok: true; sinks: (Sink | null)[]; where: string } | { ok: false; reason: 'unsupported' | 'cancelled' | 'failed'; message: string }
/** Must be called straight from the Accept button's click: browsers only show save dialogs after a tap or click. */
export async function chooseSinks(offer: Offer): Promise<DiskChoice> {
  if (!diskSupported()) return { ok: false, reason: 'unsupported', message: 'This browser can’t save straight to a folder, so files are kept in Hobbay and downloaded afterwards.' }
  const files = offer.parts.map((p, i) => ({ p, i })).filter(({ p }) => p.role === 'file'); const sinks: (Sink | null)[] = offer.parts.map(() => null)
  try {
    if (files.length === 1) {
      const h = await window.showSaveFilePicker!({ suggestedName: cleanName(files[0].p.name) }); sinks[files[0].i] = sink(await h.createWritable({ keepExistingData: false }), h.name)
      return { ok: true, sinks, where: h.name }
    }
    const dir = await window.showDirectoryPicker!({ mode: 'readwrite' })
    for (const { p, i } of files) { const name = await unique(dir, cleanName(p.name)); const h = await dir.getFileHandle(name, { create: true }); sinks[i] = sink(await h.createWritable({ keepExistingData: false }), name) }
    return { ok: true, sinks, where: 'the folder you chose' }
  } catch (e) {
    for (const k of sinks) void k?.abort().catch(() => undefined)
    return (e as { name?: string })?.name === 'AbortError' ? { ok: false, reason: 'cancelled', message: 'No save location was chosen.' } : { ok: false, reason: 'failed', message: 'The browser wouldn’t let Hobbay save there. Files will be kept in Hobbay instead.' }
  }
}
