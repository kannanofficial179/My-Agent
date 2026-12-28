import { z } from 'zod'
import type { Note, Playlist, SoundtrackEntry, Task, Track, Video, VideoCollection, GameRecord } from '@/db/types'
import type { PersonalRule, Routine } from '@/life/types'
import { newId } from '@/lib/game'
import { importPgn } from '@/lib/pgn'
import { usePA } from '@/pa/store'
import { useLife } from '@/life/store'
import * as lib from '@/music/library'
import * as streaming from '@/streaming/library'
import { putGame } from '@/db/db'
import { cleanName, newTransferId, type Offer, type PartMeta, type ShareKind } from './protocol'
import { saveSharedFile, hasReceivedRoot, type SharedFile } from './history'
import type { Received } from './protocol'

/** What gets shared and how it is read back. Every incoming item is validated and re-created with a new id: nothing overwrites anything. */
const str = (n: number) => z.string().max(n)
const SCHEMAS = {
  tasks: z.object({ title: str(200).min(1), details: str(4000).optional(), due: str(10).optional(), dueTime: str(5).optional(), priority: z.enum(['low', 'normal', 'high']).default('normal'), deadline: z.boolean().default(false) }),
  notes: z.object({ title: str(200), body: str(100_000), images: z.array(z.string().regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/).max(600_000)).max(6).optional() }),
  routines: z.object({ name: str(120).min(1), description: str(1000).default(''), category: str(60).default('Custom'), start: str(5), end: str(5).optional(), durationMin: z.number().optional(), repeat: z.enum(['daily', 'weekdays', 'weekly', 'custom']).default('daily'), days: z.array(z.number().int().min(0).max(6)).max(7).default([]), reminderOn: z.boolean().default(false), reminderLeadMin: z.number().default(0), priority: z.enum(['low', 'normal', 'high']).default('normal'), target: z.object({ count: z.number(), unit: str(30) }).optional() }),
  rules: z.object({ title: str(200).min(1), description: str(2000).default(''), category: str(60).default('Custom'), frequency: z.enum(['daily', 'weekdays', 'weekly', 'custom']).default('daily'), days: z.array(z.number().int().min(0).max(6)).max(7).default([]), startDate: str(10).optional(), endDate: str(10).optional(), reminderOn: z.boolean().default(false), reminderTime: str(5).optional(), priority: z.enum(['low', 'normal', 'high']).default('normal'), target: z.object({ count: z.number(), unit: str(30) }).optional() }),
  track: z.object({ title: str(300).min(1), artist: str(200).optional(), album: str(200).optional(), kind: z.enum(['youtube', 'local']), ytVideoId: z.string().regex(/^[\w-]{11}$/).optional(), durationMs: z.number().optional(), file: z.number().int().min(0).max(200).optional() }),
  video: z.object({ youtubeVideoId: z.string().regex(/^[\w-]{11}$/), title: str(300), channel: str(200).optional(), category: z.enum(['movie', 'serial', 'other']).catch('other'), season: z.number().optional(), episode: z.number().optional() }),
}
const Envelope = z.object({ app: z.literal('hobbay'), v: z.literal(1), kind: z.enum(['song', 'playlist', 'tasks', 'notes', 'routines', 'rules', 'chess', 'videos', 'files']), title: str(200), items: z.array(z.unknown()).max(500), extra: z.record(z.string(), z.unknown()).optional() })

export interface Prepared { offer: Offer; blobs: Blob[]; retry?: { kind: ShareKind; ids: string[] } }
export const MAX_ITEMS = 500
const json = (o: unknown) => new Blob([JSON.stringify(o)], { type: 'application/json' })

export function prepare(kind: ShareKind, title: string, items: unknown[], opts: { files?: { name: string; blob: Blob }[]; extra?: Record<string, unknown>; summary?: string; retry?: Prepared['retry'] } = {}): Prepared {
  const files = opts.files ?? []
  const parts: PartMeta[] = []; const blobs: Blob[] = []
  if (kind !== 'files') { const b = json({ app: 'hobbay', v: 1, kind, title, items, ...(opts.extra ? { extra: opts.extra } : {}) }); parts.push({ name: 'content.json', mime: 'application/json', size: b.size, role: 'content' }); blobs.push(b) }
  for (const f of files) { parts.push({ name: cleanName(f.name), mime: f.blob.type || 'application/octet-stream', size: f.blob.size, role: 'file' }); blobs.push(f.blob) }
  const count = kind === 'files' ? files.length : items.length
  const noun = { song: 'song', playlist: 'playlist', tasks: 'task', notes: 'note', routines: 'routine', rules: 'rule', chess: 'chess position', videos: 'video', files: 'file' }[kind]
  const sensitive = kind === 'notes' || kind === 'rules' || kind === 'routines' || kind === 'files'
  const offer: Offer = { id: newTransferId(), kind, title: title.slice(0, 120), summary: opts.summary ?? `${count} ${noun}${count === 1 ? '' : 's'}`, count, sensitive, parts, totalBytes: blobs.reduce((n, b) => n + b.size, 0) }
  return { offer, blobs, retry: opts.retry }
}

// -------------------------------------------------------------- building from what is on this device
export const fromTasks = (ts: Task[]) => prepare('tasks', ts.length === 1 ? ts[0].title : `${ts.length} tasks`, ts.map((t) => ({ title: t.title, details: t.details, due: t.due, dueTime: t.dueTime, priority: t.priority, deadline: t.deadline })), { retry: { kind: 'tasks', ids: ts.map((t) => t.id) } })
export const fromNotes = (ns: Note[]) => prepare('notes', ns.length === 1 ? ns[0].title || 'Untitled note' : `${ns.length} notes`, ns.map((n) => ({ title: n.title, body: n.body, images: n.images })), { retry: { kind: 'notes', ids: ns.map((n) => n.id) } })
export const fromRoutines = (rs: Routine[]) => prepare('routines', rs.length === 1 ? rs[0].name : `${rs.length} routines`, rs.map(({ name, description, category, start, end, durationMin, repeat, days, reminderOn, reminderLeadMin, priority, target }) => ({ name, description, category, start, end, durationMin, repeat, days, reminderOn, reminderLeadMin, priority, target })), { retry: { kind: 'routines', ids: rs.map((r) => r.id) } })
export const fromRules = (rs: PersonalRule[]) => prepare('rules', rs.length === 1 ? rs[0].title : `${rs.length} rules`, rs.map(({ title, description, category, frequency, days, startDate, endDate, reminderOn, reminderTime, priority, target }) => ({ title, description, category, frequency, days, startDate, endDate, reminderOn, reminderTime, priority, target })), { retry: { kind: 'rules', ids: rs.map((r) => r.id) } })
/** Only YouTube videos can be shared: a person's own files are never sent along. */
export const fromVideos = (all: Video[], collection?: VideoCollection, vs = all.filter((v) => v.youtubeVideoId)) => prepare('videos', collection?.name ?? (vs.length === 1 ? vs[0].title : `${vs.length} videos`), vs.map((v) => { const it = collection?.items.find((i) => i.videoId === v.id); return { youtubeVideoId: v.youtubeVideoId, title: v.title, channel: v.channel, category: v.category, season: it?.season, episode: it?.episode } }), { extra: collection ? { name: collection.name, type: collection.type, description: collection.description } : undefined, retry: { kind: 'videos', ids: collection ? [collection.id] : vs.map((v) => v.id) } })
export function fromGame(g: Pick<GameRecord, 'id' | 'pgn' | 'fen' | 'startFen' | 'white' | 'black'>, title = 'Chess position') {
  return prepare('chess', title, [{ pgn: g.pgn || undefined, fen: g.fen, startFen: g.startFen, white: g.white.name, black: g.black.name }], { summary: `${g.white.name} vs ${g.black.name}`, retry: { kind: 'chess', ids: [g.id] } })
}
/** Songs and playlists. Audio files are included only when `withAudio` is true and the person owns them (local files); YouTube songs are shared as links. */
export async function fromMusic(name: string, tracks: Track[], o: { playlist?: Playlist; withAudio?: boolean } = {}): Promise<Prepared> {
  const files: { name: string; blob: Blob }[] = []
  const items = [] as unknown[]
  for (const t of tracks) {
    let file: number | undefined
    if (o.withAudio && t.kind === 'local') { const b = await lib.getAudioBlob(t); if (b) { file = files.length + 1; files.push({ name: t.fileName ?? `${t.title}.audio`, blob: new Blob([b], { type: t.mime ?? b.type }) }) } }
    items.push({ title: t.title, artist: t.artist, album: t.album, kind: t.kind, ytVideoId: t.kind === 'youtube' ? t.ytVideoId : undefined, durationMs: t.durationMs, file })
  }
  const p = o.playlist
  const art = p?.art?.url ?? tracks.find((t) => t.artwork)?.artwork
  const kind: ShareKind = p ? 'playlist' : 'song'
  return prepare(kind, p ? p.name : tracks.length === 1 ? tracks[0].title : name, items, { files, extra: p ? { name: p.name, description: p.description, art: art && art.length < 70_000 ? art : undefined, favourite: undefined } : undefined, summary: p ? `${tracks.length} song${tracks.length === 1 ? '' : 's'}${files.length ? ` · ${files.length} audio file${files.length === 1 ? '' : 's'}` : ''}` : undefined, retry: p ? { kind: 'playlist', ids: [p.id] } : { kind: 'song', ids: tracks.map((t) => t.id) } })
}
export const fromFiles = (fs: File[]) => prepare('files', fs.length === 1 ? fs[0].name : `${fs.length} files`, [], { files: fs.map((f) => ({ name: f.name, blob: f })) })

// -------------------------------------------------------------- reading what arrived
export interface ImportItem { key: string; label: string; detail?: string; status: 'new' | 'duplicate' | 'unavailable'; checked: boolean; note?: string; saved?: string }
export interface ImportPlan { kind: ShareKind; title: string; items: ImportItem[]; raw: unknown[]; extra?: Record<string, unknown>; files: { meta: PartMeta; blob: Blob; root: string; saved?: string }[]; duplicateFiles: Set<string> }
const lower = (s?: string) => (s ?? '').trim().toLowerCase()

export async function plan(r: Received): Promise<ImportPlan> {
  const files = r.parts.filter((p) => p.meta.role === 'file')
  if (r.offer.kind === 'files') {
    const dup = new Set<string>(); for (const f of files) if (await hasReceivedRoot(f.root)) dup.add(f.root)
    return { kind: 'files', title: r.offer.title, items: files.map((f, i) => f.saved ? { key: String(i), label: f.meta.name, detail: `${(f.meta.size / 1024).toFixed(f.meta.size > 1_000_000 ? 0 : 1)} KB`, status: 'new' as const, checked: false, saved: f.saved, note: `Saved to your device as “${f.saved}”` } : ({ key: String(i), label: f.meta.name, detail: `${f.meta.mime || 'file'} · ${(f.meta.size / 1024).toFixed(f.meta.size > 1_000_000 ? 0 : 1)} KB`, status: dup.has(f.root) ? 'duplicate' : 'new', checked: !dup.has(f.root), note: dup.has(f.root) ? 'Already received before' : undefined })), raw: [], files, duplicateFiles: dup }
  }
  const content = r.parts.find((p) => p.meta.role === 'content'); if (!content) throw new Error('The shared content was empty.')
  const env = Envelope.parse(JSON.parse(await content.blob.text()))
  if (env.kind !== r.offer.kind) throw new Error('The content did not match what was announced.')
  const items: ImportItem[] = []; const raw: unknown[] = []
  const add = (it: ImportItem, v: unknown) => { items.push(it); raw.push(v) }
  const pa = usePA.getState(); const life = useLife.getState()
  for (const [i, x] of env.items.entries()) {
    const key = String(i)
    switch (env.kind) {
      case 'tasks': { const t = SCHEMAS.tasks.parse(x); const dup = pa.tasks.some((o) => lower(o.title) === lower(t.title) && (o.due ?? '') === (t.due ?? '')); add({ key, label: t.title, detail: [t.due, t.priority !== 'normal' ? `${t.priority} priority` : ''].filter(Boolean).join(' · ') || undefined, status: dup ? 'duplicate' : 'new', checked: !dup, note: dup ? 'You already have this task' : undefined }, t); break }
      case 'notes': { const n = SCHEMAS.notes.parse(x); const dup = pa.notes.some((o) => lower(o.title) === lower(n.title) && o.body.trim() === n.body.trim()); add({ key, label: n.title || 'Untitled note', detail: n.body.slice(0, 120), status: dup ? 'duplicate' : 'new', checked: !dup, note: dup ? 'You already have this note' : undefined }, n); break }
      case 'routines': { const v = SCHEMAS.routines.parse(x); const dup = life.routines.some((o) => lower(o.name) === lower(v.name) && o.start === v.start); add({ key, label: v.name, detail: `${v.start}${v.end ? `–${v.end}` : ''} · ${v.repeat}`, status: dup ? 'duplicate' : 'new', checked: !dup, note: dup ? 'You already have this routine' : undefined }, v); break }
      case 'rules': { const v = SCHEMAS.rules.parse(x); const dup = life.rules.some((o) => lower(o.title) === lower(v.title)); add({ key, label: v.title, detail: v.frequency, status: dup ? 'duplicate' : 'new', checked: !dup, note: dup ? 'You already have this rule' : undefined }, v); break }
      case 'song': case 'playlist': {
        const t = SCHEMAS.track.parse(x); const hasFile = t.file !== undefined && !!r.parts[t.file]
        const lacks = t.kind === 'local' && !hasFile
        const have = t.ytVideoId ? (await lib.listTracks()).some((o) => o.ytVideoId === t.ytVideoId) : false
        add({ key, label: t.title, detail: [t.artist, t.album].filter(Boolean).join(' · ') || undefined, status: lacks ? 'unavailable' : have ? 'duplicate' : 'new', checked: !lacks && !have || (lacks && env.kind === 'playlist'), note: lacks ? 'Audio file wasn’t shared — it will be listed as unavailable' : have ? 'Already in your library' : undefined }, t); break
      }
      case 'videos': { const v = SCHEMAS.video.parse(x); const dup = (await streaming.listVideos()).some((o) => o.youtubeVideoId === v.youtubeVideoId); add({ key, label: v.title, detail: v.channel, status: dup ? 'duplicate' : 'new', checked: !dup, note: dup ? 'Already saved' : undefined }, v); break }
      case 'chess': { const g = z.object({ pgn: z.string().max(200_000).optional(), fen: z.string().max(100).optional(), startFen: z.string().max(100).optional(), white: str(60).optional(), black: str(60).optional() }).parse(x); add({ key, label: `${g.white ?? 'White'} vs ${g.black ?? 'Black'}`, detail: g.fen, status: 'new', checked: true }, g); break }
    }
  }
  return { kind: env.kind, title: env.title, items, raw, extra: env.extra, files, duplicateFiles: new Set() }
}

export interface ImportOutcome { saved: number; skipped: number; unavailable: number; notes: string[] }
/** Saves only the ticked items, each as a new row. Returns exactly what was saved. */
export async function commit(p: ImportPlan, received: Received, chosen: Set<string>, from: string): Promise<ImportOutcome> {
  const out: ImportOutcome = { saved: 0, skipped: 0, unavailable: 0, notes: [] }
  const pa = usePA.getState(); const life = useLife.getState()
  if (p.kind === 'files') {
    for (const [i, f] of p.files.entries()) {
      if (!chosen.has(String(i))) { out.skipped++; continue }
      const row: SharedFile = { id: newId(), blob: new Blob([f.blob], { type: 'application/octet-stream' }), name: cleanName(f.meta.name), mime: f.meta.mime, size: f.blob.size, root: f.root, at: Date.now(), from }
      await saveSharedFile(row); out.saved++
    }
    return out
  }
  const picked = p.raw.map((v, i) => ({ v, i })).filter(({ i }) => chosen.has(String(i)))
  out.skipped = p.raw.length - picked.length
  try {
    if (p.kind === 'tasks') for (const { v } of picked) { const t = SCHEMAS.tasks.parse(v); await pa.addTask({ title: t.title, details: t.details, due: t.due, dueTime: t.dueTime, priority: t.priority, deadline: t.deadline }); out.saved++ }
    else if (p.kind === 'notes') for (const { v } of picked) { const n = SCHEMAS.notes.parse(v); await pa.addNote({ title: n.title, body: n.body, images: n.images }); out.saved++ }
    else if (p.kind === 'routines') for (const { v } of picked) { const r = SCHEMAS.routines.parse(v); await life.addRoutine({ ...r, status: 'active' }); out.saved++ }
    else if (p.kind === 'rules') for (const { v } of picked) { const r = SCHEMAS.rules.parse(v); await life.addRule({ ...r, status: 'active' }); out.saved++ }
    else if (p.kind === 'videos') {
      const ids: string[] = []
      for (const { v } of picked) { const x = SCHEMAS.video.parse(v); const saved = await streaming.saveResult({ id: x.youtubeVideoId, title: x.title, channel: x.channel }, x.category); ids.push(saved.id); out.saved++ }
      const e = p.extra as { name?: string; type?: VideoCollection['type'] } | undefined
      if (e?.name && ids.length) { const existing = (await streaming.listCollections()).some((c) => lower(c.name) === lower(e.name)); await streaming.createCollection(existing ? `${e.name} (shared)` : e.name, e.type ?? 'custom', ids) }
    } else if (p.kind === 'chess') {
      for (const { v } of picked) {
        const g = v as { pgn?: string; fen?: string; startFen?: string; white?: string; black?: string }
        const parsed = g.pgn ? importPgn(g.pgn).games[0] : undefined
        if (parsed) await putGame({ ...parsed, id: newId() })
        else if (g.fen) { const t = Date.now(); await putGame({ id: newId(), createdAt: t, updatedAt: t, mode: 'local', status: 'active', white: { name: g.white ?? 'White', kind: 'human' }, black: { name: g.black ?? 'Black', kind: 'human' }, playerColor: null, startFen: g.fen, fen: g.fen, sans: [], pgn: '', result: '*', reason: null, rated: false, timeControl: null, clocks: null, durationMs: 0 } as GameRecord) }
        else continue
        out.saved++
      }
    } else {
      const ids: string[] = []; const expected: SoundtrackEntry[] = []
      for (const { v } of picked) {
        const t = SCHEMAS.track.parse(v)
        if (t.ytVideoId) { const r = await lib.addYouTubeTrack({ url: `https://www.youtube.com/watch?v=${t.ytVideoId}`, title: t.title, artist: t.artist }); if (r.ok) { ids.push(r.value.id); out.saved++ } else { out.unavailable++; expected.push({ title: t.title, singers: t.artist, movie: t.album, status: 'SOURCE_NOT_FOUND', reason: r.error }) } }
        else if (t.file !== undefined && received.parts[t.file]) { const part = received.parts[t.file]; const r = await lib.importLocalFile(new File([part.blob], part.meta.name, { type: part.meta.mime }), { probe: false }); if (r.ok) { ids.push(r.value.id); out.saved++ } else { out.unavailable++; expected.push({ title: t.title, singers: t.artist, movie: t.album, status: 'SOURCE_NOT_FOUND', reason: r.error }) } }
        else { out.unavailable++; expected.push({ title: t.title, singers: t.artist, movie: t.album, status: 'SOURCE_NOT_FOUND', reason: 'The audio file was not shared.' }) }
      }
      if (p.kind === 'playlist') {
        const e = (p.extra ?? {}) as { name?: string; description?: string; art?: string }
        const taken = new Set((await lib.listPlaylists()).map((x) => lower(x.name))); let name = e.name || p.title || 'Shared playlist'; if (taken.has(lower(name))) name = `${name} (shared)`
        const made = await lib.createPlaylist(name, ids)
        if (made.ok) { await lib.putPlaylist({ ...made.value, description: e.description, expected: expected.length ? expected : undefined, ...(e.art && /^(data:image\/(png|jpe?g|webp);base64,|https:\/\/)/.test(e.art) ? { art: { url: e.art, source: 'Shared with you' } } : {}) }); out.notes.push(`Playlist “${name}” created.`) }
      }
    }
  } catch (e) { out.notes.push(e instanceof Error ? e.message : 'Some items could not be saved.') }
  return out
}
