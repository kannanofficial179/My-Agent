/** Names, types, sizes and lists. Pure. The limits repeat storage.rules, which is what really enforces them. */
import type { CloudFile, CloudFolder, CloudKind, Sort, View } from './types'

const MB = 1024 * 1024
export const LIMIT: Record<CloudKind, number> = { photo: 100 * MB, video: 2 * 1024 * MB, file: 500 * MB }
/**
 * What Hobbay gives each account, kept by the app before every upload. Google sets no maximum; 5 GB is what it stores for free, for the whole
 * project together (us-central1, us-east1 and us-west1 only), so with several people using a lot the project can still pass it and be charged.
 */
export const ALLOWANCE = 5 * 1024 * MB
export const percent = (used: number, of = ALLOWANCE) => { const p = (used / of) * 100; return p > 0 && p < 0.1 ? '<0.1%' : `${p >= 10 || p === Math.round(p) ? Math.floor(p) : p.toFixed(1)}%` }
const TYPES: Record<CloudKind, RegExp> = {
  photo: /^image\/(jpeg|png|webp|gif|avif|heic|heif|bmp|tiff)$/,
  video: /^video\/(mp4|webm|ogg|quicktime|x-matroska|x-m4v|3gpp|x-msvideo|mpeg|x-ms-wmv)$/,
  file: /^(audio\/[a-z0-9.+-]+|text\/(plain|csv|markdown)|application\/(pdf|zip|json|msword|vnd\.ms-excel|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.[a-z.]+))$/,
}
/** For files the browser gives no type, or its own name for one. */
const BY_END: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff',
  mp4: 'video/mp4', m4v: 'video/x-m4v', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime', mkv: 'video/x-matroska', '3gp': 'video/3gpp', avi: 'video/x-msvideo', mpg: 'video/mpeg', mpeg: 'video/mpeg', wmv: 'video/x-ms-wmv',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', pdf: 'application/pdf', zip: 'application/zip', json: 'application/json', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv',
  doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}
const endOf = (name: string) => /\.([a-z0-9]{1,5})$/i.exec(name)?.[1].toLowerCase() ?? ''
const kindOfMime = (mime: string) => (Object.keys(TYPES) as CloudKind[]).find((k) => TYPES[k].test(mime))

/** What a file is, or null when Hobbay has no place for its type. */
export function kindFor(f: { name: string; type: string }): { kind: CloudKind; mime: string } | null {
  const said = f.type.toLowerCase().split(';')[0].trim()
  const mime = kindOfMime(said) ? said : said && said !== 'application/octet-stream' && !BY_END[endOf(f.name)] ? '' : BY_END[endOf(f.name)] ?? ''
  const kind = kindOfMime(mime); return kind ? { kind, mime } : null
}
/** The type and place for a file, or why it can't be stored. */
export function inspect(f: { name: string; type: string; size: number }): { kind: CloudKind; mime: string } | { error: string } {
  const is = kindFor(f)
  if (!is) return { error: 'This type of file can’t be stored here.' }
  if (!f.size) return { error: 'This file is empty.' }
  if (f.size > LIMIT[is.kind]) return { error: `Too large: the limit is ${bytes(LIMIT[is.kind])} for a ${is.kind}.` }
  return is
}

/** A name that is safe to show and to save as: no folders, control characters or direction tricks. */
export function safeName(raw: string): string {
  let s = raw.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '')
  if (s.length > 180) { const e = endOf(s); s = e ? `${s.slice(0, 179 - e.length)}.${e}` : s.slice(0, 180) }
  return s || 'Untitled'
}
/** "trip.jpg" → "trip (2).jpg" when the name is taken. */
export function uniqueName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((x) => x.toLowerCase())); if (!used.has(name.toLowerCase())) return name
  const e = /\.[a-z0-9]{1,5}$/i.exec(name)?.[0] ?? '', base = e ? name.slice(0, -e.length) : name
  for (let i = 2; ; i++) { const n = `${base} (${i})${e}`; if (!used.has(n.toLowerCase())) return n }
}
/** Keeps the ending when a new name is typed without one. */
export const renamed = (old: string, typed: string) => { const n = safeName(typed), e = endOf(old); return e && endOf(n) !== e ? `${n}.${e}` : n }
/** Makes a plain link save the file under its own name instead of opening it. */
export const saveAs = (name: string) => `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`

export const DIR: Record<CloudKind, string> = { photo: 'photos', video: 'videos', file: 'files' }
export const pathFor = (uid: string, kind: CloudKind, id: string) => `users/${uid}/cloud/${DIR[kind]}/${id}`
export const thumbFor = (uid: string, id: string) => `users/${uid}/cloud/thumbnails/${id}`

export function bytes(n: number): string {
  if (n < 1024) return `${Math.round(n)} B`
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1; do { n /= 1024; i++ } while (n >= 1023.95 && i < 3)
  return `${n >= 100 || Math.abs(n - Math.round(n)) < 0.05 ? Math.round(n) : n.toFixed(1)} ${u[i]}`
}
export const clock = (s: number) => { const t = Math.max(0, Math.floor(s || 0)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}` }
export const left = (s: number) => (s < 5 ? 'a few seconds left' : s < 60 ? `${Math.ceil(s / 5) * 5} s left` : s < 3600 ? `${Math.round(s / 60)} min left` : `${(s / 3600).toFixed(1)} h left`)
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** Speed and time left from what was really moved in the last few seconds; null until there is enough to go on. */
export class Meter {
  private seen: [number, number][] = []
  add(done: number, at = Date.now()) { this.seen.push([at, done]); while (this.seen.length > 2 && at - this.seen[0][0] > 6000) this.seen.shift() }
  reset() { this.seen = [] }
  read(total: number): { speed: number | null; eta: number | null } {
    const a = this.seen[0], b = this.seen.at(-1); if (!a || !b || b[0] - a[0] < 1000 || b[1] <= a[1]) return { speed: null, eta: null }
    const speed = ((b[1] - a[1]) / (b[0] - a[0])) * 1000
    return { speed, eta: b[0] - a[0] >= 2000 ? (total - b[1]) / speed : null }
  }
}

const order: Record<Sort, (a: CloudFile, b: CloudFile) => number> = {
  newest: (a, b) => b.uploadedAt - a.uploadedAt, oldest: (a, b) => a.uploadedAt - b.uploadedAt,
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }), size: (a, b) => b.size - a.size,
}
export interface Ask { view: View; sort?: Sort; q?: string; kind?: CloudKind | 'any'; folder?: string | null; album?: string | null }
export function pick(files: CloudFile[], a: Ask): CloudFile[] {
  const q = (a.q ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  let l = files.filter((f) => (a.view === 'trash' ? !!f.trashedAt : !f.trashedAt))
  if (a.album) l = l.filter((f) => f.albumIds.includes(a.album!))
  else if (a.view === 'photos') l = l.filter((f) => f.kind === 'photo')
  else if (a.view === 'videos') l = l.filter((f) => f.kind === 'video')
  else if (a.view === 'files') l = l.filter((f) => f.kind === 'file')
  else if (a.view === 'favourites') l = l.filter((f) => f.favourite)
  else if (a.view === 'viewed') l = l.filter((f) => f.viewedAt)
  else if (a.view === 'folders' && !q.length) l = l.filter((f) => f.folderId === (a.folder ?? null))
  if (a.kind && a.kind !== 'any') l = l.filter((f) => f.kind === a.kind)
  if (q.length) l = l.filter((f) => { const n = f.name.toLowerCase(); return q.every((w) => n.includes(w)) })
  if (a.view === 'viewed') return l.sort((x, y) => y.viewedAt! - x.viewedAt!)
  if (a.view === 'recent') return l.sort(order.newest).slice(0, 100)
  return l.sort((x, y) => order[a.sort ?? 'newest'](x, y) || order.name(x, y))
}

export interface Usage { total: number; count: number; by: Record<CloudKind, { size: number; count: number }>; trash: { size: number; count: number }; largest: CloudFile[] }
export function usageOf(files: CloudFile[]): Usage {
  const u: Usage = { total: 0, count: 0, by: { photo: { size: 0, count: 0 }, video: { size: 0, count: 0 }, file: { size: 0, count: 0 } }, trash: { size: 0, count: 0 }, largest: [] }
  for (const f of files) { u.total += f.size; const b = f.trashedAt ? u.trash : u.by[f.kind]; b.size += f.size; b.count++; if (!f.trashedAt) u.count++ }
  u.largest = files.filter((f) => !f.trashedAt).sort(order.size).slice(0, 10)
  return u
}

/** From the top folder down to this one. Stops at a loop. */
export function trail(folders: CloudFolder[], id: string | null): CloudFolder[] {
  const out: CloudFolder[] = []
  for (let cur = folders.find((f) => f.id === id && f.kind === 'folder'); cur && !out.includes(cur); cur = folders.find((f) => f.id === cur!.parentId)) out.unshift(cur)
  return out
}
/** Whether the browser says it can play this type. '' is a plain no. */
export const FORMAT: Record<string, string> = { 'video/quicktime': 'MOV', 'video/x-matroska': 'MKV', 'video/x-msvideo': 'AVI', 'video/x-ms-wmv': 'WMV', 'video/mpeg': 'MPEG', 'video/3gpp': '3GP', 'video/mp4': 'MP4', 'video/x-m4v': 'M4V', 'video/webm': 'WebM', 'video/ogg': 'Ogg', 'image/heic': 'HEIC', 'image/heif': 'HEIF', 'image/tiff': 'TIFF' }
export const formatOf = (f: Pick<CloudFile, 'mime' | 'name'>) => FORMAT[f.mime] ?? (endOf(f.name).toUpperCase() || f.mime)
