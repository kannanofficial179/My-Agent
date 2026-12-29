/**
 * What to watch after this video. YouTube no longer gives other apps its own list (`relatedToVideoId` ended in August 2023),
 * so this follows what YouTube says it goes by, with what the official API does offer:
 *   the video being watched (the main signal) → its title, tags, category and language; one search, and its channel's uploads
 *   what you have watched                     → the channels and subjects in this device's history
 *   what others are watching                  → the most popular videos of the same category in your country
 *   variety                                   → not copy after copy of the same film, nor one channel over and over
 * "People who watched A also watched B" is known only to YouTube and can't be had. One search a day per video, plus about ten
 * of the 10,000 small lookups.
 */
import type { Video, WatchEntry } from '@/db/types'
import { base, countSearch, isoSeconds, read, request, TTL, write, type Result, type Snippet } from './search'

export interface Candidate extends Result { from: 'search' | 'channel' | 'taste' | 'popular' | 'saved'; place: number; tags?: string[]; categoryId?: string; audio?: string }
export interface Now { id: string; title: string; channelId?: string; durationSec?: number; tags?: string[]; categoryId?: string; audio?: string }
/** What the history says: videos seen, how far, and the words and channels of the latest ones. */
export interface Taste { done: Set<string>; begun: Set<string>; words: Set<string>; channels: Set<string> }
type About = Pick<Video, 'youtubeVideoId' | 'title'> & { channel?: string; durationSec?: number }

const LANGUAGES: Record<string, string> = { tamil: 'ta', telugu: 'te', hindi: 'hi', malayalam: 'ml', kannada: 'kn', bengali: 'bn', marathi: 'mr', punjabi: 'pa', english: 'en', korean: 'ko', japanese: 'ja' }
/** Words that say what sort of upload it is, not what it is about. */
const PLAIN = new Set([...Object.keys(LANGUAGES), ...'the and with from for official video videos full length movie movies film films cinema hd uhd 4k 2k 1080p 720p latest new super hit blockbuster scene scenes trailer teaser song songs lyric lyrics lyrical audio dubbed subtitles online part episode ep'.split(' ')])
const split = (s: string) => s.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)
const telling = (s: string) => split(s).filter((w) => w.length > 1 && !PLAIN.has(w) && !/^\d+$/.test(w))
const parts = (title: string) => title.split(/[|•–—:()[\]{}]| - /).map((t) => t.trim()).filter(Boolean)

/** Its number in a series: "Episode 12", "Part 3". */
const EPISODE = /\b(?:ep(?:isode)?|part|day|chapter|lecture)\s*[-.:#]?\s*(\d{1,4})\b/i
export const episodeOf = (title: string) => { const m = EPISODE.exec(title); return m ? Number(m[1]) : null }
const nameOf = (title: string) => { for (const p of parts(title)) { const w = telling(p); if (w.length) return w } return [] }
/** The number in a name, which tells a sequel from the first film ("KGF 2"). Years and episode numbers are not that. */
const sequel = (title: string) => { const p = parts(title.replace(EPISODE, ' ')).find((t) => telling(t).length); return split(p ?? '').find((w) => /^\d{1,2}$/.test(w)) ?? '' }
/** Another upload of the very same film or song, whatever else its title says. */
export function sameWork(now: string, other: string): boolean {
  const a = nameOf(now), b = nameOf(other); if (!a.length || !a.every((w, i) => b[i] === w) || sequel(now) !== sequel(other)) return false
  const known = new Set(telling(now)); return a.length > 1 || b.slice(a.length).every((w) => known.has(w))
}
const languageOf = (v: { title: string; audio?: string }) => LANGUAGES[split(v.title).find((w) => LANGUAGES[w]) ?? ''] ?? v.audio?.slice(0, 2).toLowerCase()
const lengthOf = (sec?: number) => (!sec ? 0 : sec < 240 ? 1 : sec < 2400 ? 2 : 3)

/**
 * The words to search with. With three or more parts ("Name | Full Movie | Actors") the name is left out, so the answer isn't
 * only the same video; an episode keeps it, because there the same name is the point.
 */
export function relatedQuery(title: string, channel = '') {
  const clean = parts(title.replace(/#\S+/g, ' '))
    .map((t) => t.replace(/\b(official|video|hd|uhd|4k|1080p|720p)\b/gi, ' ').replace(/[^\p{L}\p{M}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter((t) => t && !/^\d{4}$/.test(t))
  const words = (clean.length >= 3 && episodeOf(title) === null ? clean.slice(1) : clean).join(' ').split(' ').filter(Boolean).slice(0, 9)
  return (words.join(' ') || channel).slice(0, 120)
}

const FROM = { search: 1.5, channel: 1.1, taste: 0.8, saved: 0.7, popular: 0.3 }
/** Best first, then spread out. Pure. `copies`: how many other uploads of the same film or song may be in the list. */
export function rank(now: Now, all: Candidate[], taste: Taste, { copies = 1, at = Date.now() }: { copies?: number; at?: number } = {}): Candidate[] {
  const once = new Map<string, Candidate>(); for (const c of all) if (c.id !== now.id && c.title && c.embeddable !== false && !once.has(c.id)) once.set(c.id, c)
  // a finished film isn't offered again; music is
  const list = [...once.values()].filter((c) => !taste.done.has(c.id) || c.categoryId === '10')
  const about = new Set([...telling(now.title), ...(now.tags ?? []).flatMap(telling)]), words = new Map(list.map((c) => [c.id, new Set([...telling(c.title), ...(c.tags ?? []).flatMap(telling)])]))
  // a word many candidates share says little; a rare one, such as an actor's name, says a lot
  const seen = new Map<string, number>(); for (const w of words.values()) for (const x of w) seen.set(x, (seen.get(x) ?? 0) + 1)
  const shared = (w: Set<string>, others: Set<string>) => [...w].reduce((n, x) => n + (others.has(x) ? Math.log(1 + list.length / seen.get(x)!) : 0), 0)
  const topic = new Map(list.map((c) => [c.id, shared(words.get(c.id)!, about)])), liked = new Map(list.map((c) => [c.id, shared(words.get(c.id)!, taste.words)]))
  const topTopic = Math.max(1e-9, ...topic.values()), topLiked = Math.max(1e-9, ...liked.values())
  const episode = episodeOf(now.title), language = languageOf(now), again = (c: Candidate) => sameWork(now.title, c.title)
  const score = (c: Candidate) => {
    const theirs = languageOf(c), age = c.published ? Math.max(0, at - Date.parse(c.published)) / 86400_000 : 3650
    return 3 * topic.get(c.id)! / topTopic + 1.3 * liked.get(c.id)! / topLiked
      + FROM[c.from] * (1 - Math.min(c.place, 50) / 100) + (taste.channels.has(c.channelId) ? 0.5 : 0)
      + 0.8 * Math.min(1, Math.log10((c.views ?? 0) + 1) / 8) + 0.4 * Math.exp(-age / 365)
      + (language && theirs ? (language === theirs ? 0.8 : -0.8) : 0) + (lengthOf(now.durationSec) && lengthOf(now.durationSec) === lengthOf(c.durationSec) ? 0.7 : 0) + (now.categoryId && now.categoryId === c.categoryId ? 0.4 : 0)
      + (episode !== null && again(c) && episodeOf(c.title) === episode + 1 ? 6 : 0) - (taste.begun.has(c.id) ? 1 : 0)
  }
  const left = list.map((c) => ({ c, s: score(c), copy: again(c) && (episode === null || episodeOf(c.title) === null || episodeOf(c.title) === episode) }))
  const out: Candidate[] = [], channels = new Map<string, number>(); let used = 0
  while (left.length) {
    let best = -1, top = -Infinity
    left.forEach((x, i) => {
      if (x.copy && (used >= copies || out.length < 3)) return
      // each further video of one channel, or of one film, has to be that much better than the rest
      const near = out.slice(-4).some((o) => sameWork(o.title, x.c.title)) && episode === null ? 2 : 0
      const s = x.s - 0.7 * (channels.get(x.c.channelId || x.c.channel) ?? 0) - near
      if (s > top) { top = s; best = i }
    })
    if (best < 0) { if (used >= copies || out.length) break; best = 0 }          // nothing but copies: better one than an empty list
    const [{ c, copy }] = left.splice(best, 1); out.push(c); if (copy) used++
    const key = c.channelId || c.channel; channels.set(key, (channels.get(key) ?? 0) + 1)
  }
  return out
}

interface Item { id: string; snippet?: Snippet & { tags?: string[]; categoryId?: string; defaultAudioLanguage?: string }; contentDetails?: { duration?: string }; status?: { embeddable?: boolean }; statistics?: { viewCount?: string } }
const PARTS = 'snippet,contentDetails,status,statistics'
async function lookUp(ids: string[]): Promise<Map<string, Item>> {
  const groups: string[][] = []; for (let i = 0; i < ids.length; i += 50) groups.push(ids.slice(i, i + 50))
  const pages = await Promise.all(groups.map((g) => request<{ items?: Item[] }>('videos', { part: PARTS, id: g.join(',') })))
  return new Map(pages.flatMap((p) => p.items ?? []).map((v) => [v.id, v]))
}
const facts = (v?: Item) => (v ? { tags: v.snippet?.tags?.slice(0, 25), categoryId: v.snippet?.categoryId, audio: v.snippet?.defaultAudioLanguage, durationSec: isoSeconds(v.contentDetails?.duration) || undefined, embeddable: v.status?.embeddable, views: v.statistics?.viewCount ? Number(v.statistics.viewCount) : undefined } : {})
const country = () => { try { if (/Kolkata|Calcutta/.test(Intl.DateTimeFormat().resolvedOptions().timeZone)) return 'IN'; return new Intl.Locale(navigator.language).region ?? 'IN' } catch { return 'IN' } }
/** A channel's newest videos: its uploads are a playlist with nearly the same id. */
const uploads = async (channelId: string, from: Candidate['from'], n: number): Promise<Candidate[]> => {
  const r = await request<{ items?: { snippet: Snippet }[] }>('playlistItems', { part: 'snippet', maxResults: String(n), playlistId: `UU${channelId.slice(2)}` })
  return (r.items ?? []).flatMap(({ snippet: s }, place) => (s.resourceId?.videoId ? [{ ...base('video', s.resourceId.videoId, { ...s, channelTitle: s.videoOwnerChannelTitle ?? s.channelTitle }), channelId, from, place }] : []))
}

const CACHE = 'gm-yt-upnext'
type Kept = Record<string, { at: number; items: Result[]; next?: string }>
/** A page of what to watch next. The first is mixed from every source; later ones carry on the search. Kept for a day. */
export async function relatedVideos(v: About, { page = '', history = [], saved = [] }: { page?: string; history?: WatchEntry[]; saved?: Video[] } = {}): Promise<{ items: Result[]; next?: string }> {
  const slot = `${v.youtubeVideoId}|${page}`, cache = read<Kept>(CACHE, {}), hit = cache[slot], q = relatedQuery(v.title, v.channel)
  const byId = new Map(saved.map((s) => [s.id, s.youtubeVideoId])), ids = (l: WatchEntry[]) => l.map((h) => byId.get(h.videoId)).filter((x) => !!x) as string[]
  const done = new Set(ids(history.filter((h) => h.completed)))
  if (hit && Date.now() - hit.at < TTL) return { items: hit.items.filter((i) => !done.has(i.id)), next: hit.next }

  const lately = ids([...history].sort((a, b) => b.lastWatchedAt - a.lastWatchedAt)).filter((id) => id !== v.youtubeVideoId).slice(0, 12)
  const known = await lookUp([v.youtubeVideoId, ...lately]).catch(() => new Map<string, Item>())
  const self = known.get(v.youtubeVideoId), channelId = self?.snippet?.channelId, seen = lately.map((id) => known.get(id)).filter((x) => !!x)
  const now: Now = { id: v.youtubeVideoId, title: v.title, channelId, ...facts(self) }; now.durationSec ??= v.durationSec
  const favourites = [...seen.reduce((m, x) => { const c = x.snippet?.channelId; return c && c !== channelId ? m.set(c, (m.get(c) ?? 0) + 1) : m }, new Map<string, number>())].sort((a, b) => b[1] - a[1]).map(([c]) => c)
  const taste: Taste = { done, begun: new Set(ids(history.filter((h) => !h.completed && h.positionSec > 0))), channels: new Set(favourites), words: new Set(seen.flatMap((x) => [...telling(x.snippet?.title ?? ''), ...(x.snippet?.tags ?? []).slice(0, 10).flatMap(telling)])) }

  const find = async () => {
    if (!q) return { items: [] as Candidate[], next: undefined }
    countSearch()
    const r = await request<{ nextPageToken?: string; items?: { id: { videoId?: string }; snippet: Snippet }[] }>('search', { part: 'snippet', q, type: 'video', videoEmbeddable: 'true', maxResults: '50', ...(page ? { pageToken: page } : {}) })
    return { items: (r.items ?? []).filter((i) => i.id?.videoId).map((i, place): Candidate => ({ ...base('video', i.id.videoId!, i.snippet), from: 'search', place })), next: r.nextPageToken }
  }
  const popular = async (): Promise<Candidate[]> => (now.categoryId ? ((await request<{ items?: Item[] }>('videos', { part: 'snippet', chart: 'mostPopular', regionCode: country(), videoCategoryId: now.categoryId, maxResults: '20' })).items ?? []).map((x, place) => ({ ...base('video', x.id, x.snippet ?? {}), from: 'popular', place })) : [])
  // one of them failing (the day's searches used up, a category without a chart) leaves the others
  const [searched, ...rest] = await Promise.allSettled([find(), ...(page ? [] : [channelId ? uploads(channelId, 'channel', 25) : Promise.resolve([]), ...favourites.slice(0, 2).map((c) => uploads(c, 'taste', 12)), popular()])])
  const others = (rest as PromiseSettledResult<Candidate[]>[]).flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  const mine: Candidate[] = page ? [] : saved.filter((s) => s.youtubeVideoId && !s.blocked).slice(0, 30).map((s, place) => ({ kind: 'video', id: s.youtubeVideoId, title: s.title, channel: s.channel ?? '', channelId: '', thumbnail: `https://i.ytimg.com/vi/${s.youtubeVideoId}/mqdefault.jpg`, durationSec: s.durationSec, from: 'saved', place }))
  if (searched.status === 'rejected' && !others.length) throw searched.reason
  const found = [...(searched.status === 'fulfilled' ? searched.value.items : []), ...others, ...mine]
  const more = await lookUp([...new Set(found.map((c) => c.id))]).catch(() => new Map<string, Item>())
  const full = found.map((c) => { const x = more.get(c.id); return x ? { ...c, ...Object.fromEntries(Object.entries(facts(x)).filter(([, y]) => y !== undefined)), channelId: c.channelId || x.snippet?.channelId || '' } : c })
  const items = rank(now, full, taste, { copies: page ? 0 : 1 }).slice(0, 48).map(({ from: _f, place: _p, tags: _t, categoryId: _c, audio: _a, description: _d, ...r }): Result => r)
  const next = searched.status === 'fulfilled' ? searched.value.next : undefined
  // an incomplete answer isn't kept, so the next visit tries again
  if (searched.status === 'fulfilled') write(CACHE, { ...Object.fromEntries(Object.entries(cache).filter(([, c]) => Date.now() - c.at < TTL).slice(-11)), [slot]: { at: Date.now(), items, next } })
  return { items, next }
}
