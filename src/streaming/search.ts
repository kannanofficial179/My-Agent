/**
 * Search through the official YouTube Data API v3 only. The app has no server on every host, so each person uses their own
 * restricted key: it is typed into Settings, kept on this device, and is never part of the source code or backups.
 */
export type Kind = 'video' | 'playlist' | 'channel'
export interface Result { kind: Kind; id: string; title: string; channel: string; channelId: string; thumbnail: string; published?: string; durationSec?: number; embeddable?: boolean; description?: string; views?: number }
export interface Page { items: Result[]; next?: string; cached: boolean }

const KEY = 'gm-yt-key'
const CACHE = 'gm-yt-cache'
const RECENT = 'gm-yt-recent'
const COUNT = 'gm-yt-count'
export const DAILY_SEARCHES = 100
export const TTL = 24 * 3600_000

export const read = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d } catch { return d } }
export const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* full or private: caching is optional */ } }

export const getSearchKey = () => read<string>(KEY, '')
export const setSearchKey = (k: string) => (k.trim() ? write(KEY, k.replace(/[\s"']/g, '')) : localStorage.removeItem(KEY))
export const recentSearches = () => read<string[]>(RECENT, [])
export const clearRecent = () => localStorage.removeItem(RECENT)
/** Google resets quota at midnight Pacific time. This counts only searches made on this device. */
const quotaDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date())
export const searchesToday = () => { const c = read<{ day: string; n: number }>(COUNT, { day: '', n: 0 }); return c.day === quotaDay() ? c.n : 0 }
export const countSearch = () => write(COUNT, { day: quotaDay(), n: searchesToday() + 1 })

export class SearchError extends Error { constructor(message: string, readonly kind: 'quota' | 'network' | 'refused' = 'refused') { super(message) } }
const REST = 'gm-yt-rest'
const PAUSE = 10 * 60_000
const SPENT = 'Today’s YouTube search quota is used up. It resets at midnight Pacific time.'
const BUSY = 'YouTube asked Hobbay to slow down. Searching starts again in a few minutes.'
/** Which key a refusal was for, without keeping the key itself. */
const mark = (key: string) => `${key.length}.${key.slice(-4)}`
/** After YouTube refuses for quota or speed, automatic searches stop until that can have changed (or you change the key). A search you ask for again is still tried. */
function resting(path: string, key: string): string | null {
  const r = read<Record<string, { key: string; day: string; until: number }>>(REST, {})[path]
  if (!r || r.key !== mark(key)) return null
  if (r.day) return r.day === quotaDay() ? SPENT : null
  return Date.now() < r.until ? BUSY : null
}
export async function request<T>(path: string, params: Record<string, string>, asked = false): Promise<T> {
  const key = getSearchKey()
  if (!key) throw new SearchError('Add your YouTube Data API key in Settings → Modules to search.')
  const wait = asked ? null : resting(path, key)
  if (wait) throw new SearchError(wait, 'quota')
  let res: Response
  try { res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key })}`) } catch { throw new SearchError('Search couldn’t reach Google. Check your internet connection.', 'network') }
  const body = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; errors?: { reason?: string }[] } }
  if (!res.ok) {
    const reason = body.error?.errors?.[0]?.reason ?? ''
    if (res.status === 429 || /quota|rateLimit/i.test(reason)) {
      const daily = /quota/i.test(reason)
      write(REST, { ...read<object>(REST, {}), [path]: { key: mark(key), day: daily ? quotaDay() : '', until: daily ? 0 : Date.now() + PAUSE } })
      throw new SearchError(daily ? SPENT : BUSY, 'quota')
    }
    throw new SearchError(`Google refused the request (${res.status}). ${body.error?.message ?? 'Check the key and that YouTube Data API v3 is enabled.'}`, res.status >= 500 ? 'network' : 'refused')
  }
  return body
}

export const isoSeconds = (iso = '') => { const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso); return m ? (+(m[1] ?? 0)) * 86400 + (+(m[2] ?? 0)) * 3600 + (+(m[3] ?? 0)) * 60 + +(m[4] ?? 0) : 0 }
const decode = (s = '') => s.replace(/&#39;/g, '’').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
export interface Snippet { title?: string; channelTitle?: string; channelId?: string; publishedAt?: string; description?: string; thumbnails?: { medium?: { url?: string }; default?: { url?: string } }; resourceId?: { videoId?: string }; videoOwnerChannelTitle?: string }
export const base = (kind: Kind, id: string, s: Snippet): Result => ({ kind, id, title: decode(s.title), channel: decode(s.channelTitle), channelId: s.channelId ?? '', thumbnail: s.thumbnails?.medium?.url ?? s.thumbnails?.default?.url ?? '', published: s.publishedAt?.slice(0, 10), description: decode(s.description) })

/** Durations and "may it be embedded?" come from a cheap second call (1 quota unit for 50 videos). */
async function details(items: Result[]): Promise<Result[]> {
  const ids = items.filter((i) => i.kind === 'video').map((i) => i.id)
  if (!ids.length) return items
  const r = await request<{ items: { id: string; contentDetails: { duration: string }; status: { embeddable: boolean }; statistics?: { viewCount?: string } }[] }>('videos', { part: 'contentDetails,status,statistics', id: ids.join(',') })
  const by = new Map(r.items.map((v) => [v.id, v]))
  return items.map((i) => { const v = by.get(i.id); return v ? { ...i, durationSec: isoSeconds(v.contentDetails.duration), embeddable: v.status.embeddable, views: v.statistics?.viewCount ? Number(v.statistics.viewCount) : undefined } : i })
}

export async function search(q: string, o: { type: Kind | 'all'; embeddable?: boolean; channelId?: string; pageToken?: string; order?: 'relevance' | 'date' | 'viewCount'; length?: 'short' | 'medium' | 'long'; language?: string }): Promise<Page> {
  const query = q.trim().slice(0, 120)
  if (!query && !o.channelId) return { items: [], cached: true }
  const params: Record<string, string> = { part: 'snippet', maxResults: '12' }
  if (query) params.q = query
  // The API only accepts the embeddable filter together with type=video.
  params.type = o.embeddable ? 'video' : o.type === 'all' ? 'video,playlist,channel' : o.type
  if (o.embeddable) params.videoEmbeddable = 'true'
  if (o.channelId) { params.channelId = o.channelId; params.type = 'video'; params.order = 'date' }
  if (o.order && o.order !== 'relevance') params.order = o.order
  // length, like "playable", is a video-only filter
  if (o.length) { params.videoDuration = o.length; params.type = 'video' }
  if (o.language) params.relevanceLanguage = o.language
  if (o.pageToken) params.pageToken = o.pageToken

  const cacheKey = JSON.stringify(params)
  const cache = read<Record<string, { at: number; page: Page }>>(CACHE, {})
  const hit = cache[cacheKey]
  if (hit && Date.now() - hit.at < TTL) return { ...hit.page, cached: true }

  countSearch()
  const r = await request<{ nextPageToken?: string; items: { id: { videoId?: string; playlistId?: string; channelId?: string }; snippet: Snippet }[] }>('search', params)
  const items = await details(r.items.map((i) => base(i.id.videoId ? 'video' : i.id.playlistId ? 'playlist' : 'channel', i.id.videoId ?? i.id.playlistId ?? i.id.channelId ?? '', i.snippet)))
  const page: Page = { items, next: r.nextPageToken, cached: false }
  const kept = Object.entries(cache).filter(([, v]) => Date.now() - v.at < TTL).slice(-20)
  write(CACHE, { ...Object.fromEntries(kept), [cacheKey]: { at: Date.now(), page } })
  if (query && !o.pageToken) write(RECENT, [query, ...recentSearches().filter((x) => x !== query && !query.startsWith(x))].slice(0, 8))
  return page
}

export async function channelInfo(id: string) {
  const r = await request<{ items: { snippet: Snippet; statistics: { subscriberCount?: string; videoCount?: string } }[] }>('channels', { part: 'snippet,statistics', id })
  const c = r.items[0]
  return c ? { title: decode(c.snippet.title), description: decode(c.snippet.description), thumbnail: c.snippet.thumbnails?.medium?.url ?? '', subscribers: c.statistics.subscriberCount, videos: c.statistics.videoCount } : null
}

/**
 * Every video of a playlist (1 quota unit per 50, plus 1 to check which may be embedded). Private or deleted entries are
 * counted, not silently dropped.
 */
export async function playlistVideos(id: string, onProgress?: (read: number) => void): Promise<{ videos: Result[]; unavailable: number; more: boolean }> {
  const videos: Result[] = []; let unavailable = 0; let token = ''
  for (let page = 0; page < MAX_PAGES; page++) {
    const r = await request<{ nextPageToken?: string; items: { snippet: Snippet }[] }>('playlistItems', { part: 'snippet', maxResults: '50', playlistId: id, ...(token ? { pageToken: token } : {}) })
    const batch: Result[] = []
    for (const { snippet } of r.items) {
      const vid = snippet.resourceId?.videoId
      if (!vid || /^(private|deleted) video$/i.test(snippet.title ?? '')) unavailable++
      else batch.push({ ...base('video', vid, snippet), channel: decode(snippet.videoOwnerChannelTitle) })
    }
    videos.push(...(await details(batch)))
    onProgress?.(videos.length + unavailable)
    token = r.nextPageToken ?? ''
    if (!token) break
  }
  return { videos, unavailable, more: !!token }
}
const MAX_PAGES = 100

export interface MusicVideo { id: string; title: string; channel: string; description: string; tags: string[]; audioLanguage?: string; durationSec: number; embeddable: boolean }
/** The published details of up to 50 videos: one small lookup, not a search. */
export async function songDetails(ids: string[], asked = false): Promise<MusicVideo[]> {
  const d = await request<{ items: { id: string; snippet: Snippet & { tags?: string[]; defaultAudioLanguage?: string }; contentDetails: { duration: string }; status: { embeddable: boolean } }[] }>('videos', { part: 'snippet,contentDetails,status', id: ids.slice(0, 50).join(',') }, asked)
  return d.items.map((v) => ({ id: v.id, title: decode(v.snippet.title), channel: decode(v.snippet.channelTitle), description: decode(v.snippet.description).slice(0, 1200), tags: (v.snippet.tags ?? []).slice(0, 20), audioLanguage: v.snippet.defaultAudioLanguage, durationSec: isoSeconds(v.contentDetails.duration), embeddable: v.status.embeddable }))
}
const SONGS_CACHE = 'gm-yt-songs'
/**
 * Music videos with the published details needed to check language and credits (101 quota units, cached a day).
 * `fresh` searches again instead of reusing today's answer. `any` also returns uploads outside the Music category and
 * ones that can't be embedded, so the caller can say why a song can't be played — check `embeddable` before using one.
 */
export async function musicVideos(q: string, o: { fresh?: boolean; any?: boolean; asked?: boolean } = {}): Promise<MusicVideo[]> {
  const id = `${o.any ? 'any:' : ''}${q.toLowerCase()}`
  const cache = read<Record<string, { at: number; items: MusicVideo[] }>>(SONGS_CACHE, {})
  const hit = o.fresh ? undefined : cache[id]
  if (hit && Date.now() - hit.at < TTL) return hit.items
  countSearch()
  const r = await request<{ items: { id: { videoId?: string } }[] }>('search', { part: 'id', q, type: 'video', ...(o.any ? {} : { videoCategoryId: '10', videoEmbeddable: 'true' }), maxResults: '50' }, o.fresh || o.asked)
  const ids = r.items.map((i) => i.id.videoId).filter(Boolean)
  if (!ids.length) return []
  const items = await songDetails(ids as string[], o.asked)
  write(SONGS_CACHE, { ...Object.fromEntries(Object.entries(cache).filter(([, c]) => Date.now() - c.at < TTL).slice(-6)), [id]: { at: Date.now(), items } })
  return items
}
