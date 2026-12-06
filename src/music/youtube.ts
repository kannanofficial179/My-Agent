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
  if (!raw) return { ok: false, error: 'Paste a YouTube link first.' }
  let u: URL
  try { u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`) } catch { return { ok: false, error: 'That doesn’t look like a link.' } }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, error: 'Only web links are supported.' }
  const host = u.hostname.toLowerCase()
  if (!HOSTS.has(host)) return { ok: false, error: 'That isn’t a YouTube link. Use a youtube.com or youtu.be address.' }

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
  if (!videoId && parts[0] === 'playlist' && embeddableList) return { ok: true, ref: { kind: 'playlist', listId: embeddableList, url: `https://www.youtube.com/playlist?list=${embeddableList}` } }
  if (!videoId) return { ok: false, error: 'I couldn’t find a video or playlist in that link.' }
  const start = seconds(u.searchParams.get('t') ?? u.searchParams.get('start'))
  return { ok: true, ref: { kind: 'video', videoId, listId: embeddableList, start, url: `https://www.youtube.com/watch?v=${videoId}${embeddableList ? `&list=${embeddableList}` : ''}` } }
}

export const thumbnailUrl = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`

/** Official IFrame Player API error codes → plain language. */
export function youtubeErrorMessage(code: number): string {
  switch (code) {
    case 2: return 'YouTube says this link has an invalid video id.'
    case 5: return 'YouTube’s player hit an HTML5 playback error. Try again.'
    case 100: return 'This video was removed or is private.'
    case 101: case 150: return 'The owner of this video does not allow it to be played in other apps. YouTube blocks embedding, so I can’t play it here — you can open it on YouTube instead.'
    default: return 'YouTube could not play this video.'
  }
}
