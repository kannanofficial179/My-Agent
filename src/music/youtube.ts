/**
 * YouTube link handling. We only ever EMBED YouTube's official player; nothing is downloaded or extracted.
 * Parsing is strict: a recognised YouTube host and a well-formed id are required.
 */
export interface YouTubeRef {
  kind: 'video' | 'playlist'
  videoId?: string
  listId?: string
  start?: number
  /** Canonical URL (what we keep as the original reference). */
  url: string
}
export type ParseYT = { ok: true; ref: YouTubeRef } | { ok: false; error: string }

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com', 'youtu.be', 'www.youtu.be'])
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const LIST_ID = /^[A-Za-z0-9_-]{12,60}$/

function seconds(v: string | null): number | undefined {
  if (!v) return undefined
  if (/^\d+$/.test(v)) return +v
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(v)
  if (!m || !(m[1] || m[2] || m[3])) return undefined
  return (+(m[1] ?? 0)) * 3600 + (+(m[2] ?? 0)) * 60 + +(m[3] ?? 0)
}

export function parseYouTubeUrl(input: string): ParseYT {
  const raw = input.trim()
  if (!raw) return { ok: false, error: 'Paste a song link first.' }
  let u: URL
  try { u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`) } catch { return { ok: false, error: 'That doesn’t look like a link.' } }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, error: 'Only web links are supported.' }
  const host = u.hostname.toLowerCase()
  if (!HOSTS.has(host)) return { ok: false, error: 'That link isn’t supported. Paste a link from youtube.com, music.youtube.com or youtu.be.' }

  let videoId: string | undefined
  const list = u.searchParams.get('list') ?? undefined
  const parts = u.pathname.split('/').filter(Boolean)
  if (host.endsWith('youtu.be')) videoId = parts[0]
  else if (parts[0] === 'watch') videoId = u.searchParams.get('v') ?? undefined
  else if (['embed', 'shorts', 'live', 'v'].includes(parts[0] ?? '')) videoId = parts[1]
  const listId = list && LIST_ID.test(list) ? list : undefined
  if (list && !listId && !videoId) return { ok: false, error: 'That playlist id isn’t valid.' }
  // Auto-generated "mix" playlists (RD…) cannot be embedded as playlists; keep the video only.
  const embeddableList = listId && !/^RD/.test(listId) ? listId : undefined

  if (videoId !== undefined && !VIDEO_ID.test(videoId)) return { ok: false, error: 'That video id isn’t valid.' }
  // A pure playlist link — including auto-generated mixes ("RD…"). Its songs are read out and saved one by one (see expandPlaylist).
  if (!videoId && parts[0] === 'playlist' && listId) return { ok: true, ref: { kind: 'playlist', listId, url: `https://www.youtube.com/playlist?list=${listId}` } }
  if (!videoId) return { ok: false, error: 'I couldn’t find a video or playlist in that link.' }
  const start = seconds(u.searchParams.get('t') ?? u.searchParams.get('start'))
  return { ok: true, ref: { kind: 'video', videoId, listId: embeddableList, start, url: `https://www.youtube.com/watch?v=${videoId}${embeddableList ? `&list=${embeddableList}` : ''}` } }
}

export const thumbnailUrl = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

/** Official IFrame Player API error codes → plain language. */
export function youtubeErrorMessage(code: number): string {
  switch (code) {
    case 2: return 'This link has an invalid song id.'
    case 5: return 'The player hit a playback error. Try again.'
    case 100: return 'This video was removed or is private.'
    case 101: case 150: return 'The owner of this song does not allow it to be played in other apps, so I can’t play it here — you can open the original link instead.'
    default: return 'This song could not be played.'
  }
}

export interface LinkMeta { title: string; artist?: string }

/** Tidy a channel name into an artist ("Adele - Topic" → "Adele", "ArtistVEVO" → "Artist"). */
export function cleanArtist(name: string | undefined): string | undefined {
  const n = (name ?? '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim()
  return n || undefined
}

/** Strip "(Official Video)"-style noise and a leading "Artist - " when it repeats the channel name. */
export function cleanTitle(title: string, artist?: string): string {
  let t = title.replace(/\s*[([](official( music)? (video|audio)|lyrics?( video)?|audio|video|hd|4k|full song|visualizer)[)\]]\s*/gi, ' ').replace(/\s+/g, ' ').trim()
  if (artist) { const pre = `${artist} - `; if (t.toLowerCase().startsWith(pre.toLowerCase()) && t.length > pre.length) t = t.slice(pre.length).trim() }
  return t || title.trim()
}

/**
 * Looks up the song name for a pasted link using the public oEmbed endpoint (no API key, no sign-in, CORS-enabled).
 * Only the link itself is sent. Resolves null when offline or the lookup fails — callers fall back to a placeholder.
 */
let active = 0; const waiting: (() => void)[] = []
/** At most 6 name lookups run at once, so pasting a 50-song playlist doesn't fire 50 requests together. */
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 6) await new Promise<void>((r) => waiting.push(r))
  active++
  try { return await fn() } finally { active--; waiting.shift()?.() }
}
export const fetchLinkMeta = (ref: YouTubeRef, timeoutMs = 5000): Promise<LinkMeta | null> => slot(() => lookupMeta(ref, timeoutMs))
async function lookupMeta(ref: YouTubeRef, timeoutMs: number): Promise<LinkMeta | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(ref.url)}`, { signal: ctl.signal })
    if (!res.ok) return null
    const j = (await res.json()) as { title?: unknown; author_name?: unknown }
    if (typeof j.title !== 'string' || !j.title.trim()) return null
    const artist = cleanArtist(typeof j.author_name === 'string' ? j.author_name : undefined)
    return { title: cleanTitle(j.title, artist), artist }
  } catch { return null } finally { clearTimeout(timer) }
}

/** Pulls every link-like token out of pasted text (newlines, spaces, commas — any mix). */
export function extractLinks(text: string): string[] {
  return text.split(/[\s,;]+/).map((x) => x.trim()).filter((x) => /^(https?:\/\/|(www\.|m\.|music\.)?(youtube\.com|youtu\.be))/i.test(x))
}

/** A video reference for one song id. */
export const videoRef = (videoId: string): YouTubeRef => ({ kind: 'video', videoId, url: `https://www.youtube.com/watch?v=${videoId}` })
