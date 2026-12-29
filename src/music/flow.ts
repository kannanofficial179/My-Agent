/**
 * The flow: which song follows which. After a sad song come sad songs, after a kuthu song kuthu.
 *
 * Where the feeling comes from. The sound of a streamed song can't be read by an app, and Spotify closed its mood data to new
 * apps in 2024. But YouTube makes a Mix for every song out of what people really play together, and that keeps the feeling: the
 * Mix of a love-failure song is love-failure songs. Reading it needs no key and no search quota. On top of it come your own
 * library, the words in the songs' names, your corrections, and for files on this device the measured tempo and loudness.
 */
import { create } from 'zustand'
import type { Track } from '@/db/types'
import { getSearchKey, songDetails } from '@/streaming/search'
import { expandPlaylist } from './backends'
import { NOT_A_SONG } from './discover'
import { classifyMood, MODES, modeLabel, similarity, songInfo, trackLanguage, type Mode } from './mood'
import { findArtist } from './request'
import { tempoGap } from './rhythm'
import { fetchLinkMeta, videoRef } from './youtube'

export interface MixSong { id: string; title: string; artist?: string; ms?: number; tags?: string[] }
const KEY = 'gm-music-mix', WEEK = 7 * 86400_000
type Kept = Record<string, { at: number; songs: MixSong[] }>
const read = (): Kept => { try { return (JSON.parse(localStorage.getItem(KEY) ?? 'null') as Kept) ?? {} } catch { return {} } }

/** The songs people play with this one, in the Mix's order. [] when there is none or no internet. */
export async function mixOf(videoId: string): Promise<MixSong[]> {
  const kept = read(), hit = kept[videoId]; if (hit && Date.now() - hit.at < WEEK) return hit.songs
  const ids = (await expandPlaylist(`RD${videoId}`, { limit: 45, timeoutMs: 10_000 })).filter((id) => id !== videoId); if (!ids.length) return []
  const details = getSearchKey() ? await songDetails(ids).catch(() => []) : []          // one small lookup: lengths, and which may play here
  const by = new Map(details.map((d) => [d.id, d]))
  const songs = (await Promise.all(ids.map(async (id): Promise<MixSong | null> => {
    const d = by.get(id); if (d) return d.embeddable && d.durationSec >= 90 && d.durationSec <= 600 ? { id, title: d.title, artist: d.channel, ms: d.durationSec * 1000, tags: d.tags.slice(0, 8) } : null
    if (details.length) return null
    const m = await fetchLinkMeta(videoRef(id)); return m && { id, title: m.title, artist: m.artist }
  }))).filter((s): s is MixSong => !!s && !NOT_A_SONG.test(s.title))
  if (songs.length) try { localStorage.setItem(KEY, JSON.stringify({ ...Object.fromEntries(Object.entries(kept).filter(([, v]) => Date.now() - v.at < WEEK).sort((a, b) => a[1].at - b[1].at).slice(-24)), [videoId]: { at: Date.now(), songs } })) } catch { /* full or private: only a cache */ }
  return songs
}
export const mixTrack = (s: MixSong): Track => ({ id: `yt-${s.id}`, kind: 'youtube', title: s.title.slice(0, 160), artist: findArtist(s.title)?.name ?? s.artist?.slice(0, 120), url: videoRef(s.id).url, ytVideoId: s.id, durationMs: s.ms, tags: s.tags, addedAt: Date.now(), favourite: false, playCount: 0, discovered: true })

const LOUD: Mode[] = ['mass', 'kuthu', 'party', 'workout', 'motivation'], SOFT: Mode[] = ['sad', 'melody', 'romantic', 'relax', 'sleep', 'devotional']
/** The word kuthu also counts for mass and party: the exact name wins a tie. */
export function topMood(t: Track): Mode | null { const all = classifyMood(t), top = all[0]; return top ? (all.find((m) => m.mode === 'kuthu' && m.score >= top.score) ?? top).mode : null }
/** Would this song break the feeling? Only what is known counts: a song nobody can tell anything about is let through. */
export function clashes(mood: Mode | null, t: Track): boolean {
  if (!mood) return false
  if (t.userMoods?.[mood] === 'no') return true
  const its = topMood(t); if (!its || its === mood) return false
  return (SOFT.includes(mood) && LOUD.includes(its)) || (LOUD.includes(mood) && SOFT.includes(its)) || (mood === 'sad' && its === 'feelgood') || (mood === 'feelgood' && its === 'sad') || !!MODES[mood].conflicts?.includes(its)
}
/** The feeling to keep: what is known of the song itself, or else what most of its Mix agrees on. */
export function feeling(t: Track, mix: MixSong[] = []): Mode | null {
  const own = topMood(t); if (own) return own
  const votes = new Map<Mode, number>(); for (const s of mix) { const m = topMood(mixTrack(s)); if (m) votes.set(m, (votes.get(m) ?? 0) + 1) }
  const [first, second] = [...votes].sort((a, b) => b[1] - a[1]); return first && first[1] >= Math.max(3, mix.length * 0.3) && first[1] >= (second?.[1] ?? 0) * 1.5 ? first[0] : null
}

/** A well-known dance song. What is in its Mix is dance music or simply popular now, and popular songs get into every Mix: after a calm song they don't belong. */
export const DANCE = 'zMs-VMzDCtE'
/** Is this a calm song? Known from its mood, or else because its Mix shares little with the dance song's. */
export function isCalm(mood: Mode | null, mix: MixSong[], dance: MixSong[]): boolean {
  if (mood && (SOFT.includes(mood) || LOUD.includes(mood))) return SOFT.includes(mood)
  if (!mix.length || !dance.length) return false
  const ids = new Set([DANCE, ...dance.map((s) => s.id)]), names = new Set(dance.map(nameKey)); return mix.slice(0, 20).filter((s) => ids.has(s.id) || names.has(nameKey(s))).length <= 4
}

/** One name for the many uploads of a song. */
export const nameKey = (t: Pick<Track, 'title' | 'album'>) => songInfo(t).title.split(/[|\-–(:[]/)[0].toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '') || t.title.toLowerCase()
const who = (t?: Track) => (t?.artist ?? '').toLowerCase()

/** The end of a Mix wanders off to whatever is popular. So several are read, and a song counts for more the nearer the top and the more of them it is in. */
export interface Pool { library: Track[]; mixes: { songs: MixSong[]; weight: number }[]; /** songs to leave out: the dance Mix, after a calm song */ against?: MixSong[] }
export interface ArrangeOptions { queue: Track[]; mood: Mode | null; dropped?: Set<string>; heard?: Set<string>; cold?: Set<string>; rng?: () => number }
/** The next `n` songs after `seed`, each chosen to follow the one before it. Pure. */
export function arrange(seed: Track, pool: Pool, n: number, o: ArrangeOptions): Track[] {
  const rng = o.rng ?? Math.random, saved = new Map(pool.library.filter((t) => t.ytVideoId).map((t) => [t.ytVideoId!, t])), mixed = new Map<string, { m: MixSong; s: number }>(), against = new Set(pool.against?.map(nameKey))
  const base = new Map<string, { t: Track; s: number }>(), add = (t: Track, s: number) => { const was = base.get(t.id); if (!was || was.s < s) base.set(t.id, { t, s }) }
  for (const t of pool.library) { const like = similarity(seed, t); if (like > 0) add(t, 0.12 * Math.min(6, like) + (o.mood && topMood(t) === o.mood ? 0.5 : 0)) }
  for (const { songs, weight } of pool.mixes) songs.forEach((m, i) => { const was = mixed.get(m.id), s = weight * Math.max(0.02, 1 - i / 45) ** 1.5; mixed.set(m.id, { m, s: (was?.s ?? 0) + s }) })
  for (const { m, s } of mixed.values()) { const mine = saved.get(m.id); if (mine || !against.has(nameKey(m))) add(mine ?? mixTrack(m), 0.2 + s + (mine ? 0.3 : 0)) }
  const ids = new Set(o.queue.flatMap((t) => [t.id, t.ytVideoId ?? t.id])), names = new Set(o.queue.map(nameKey)), language = trackLanguage(seed)
  let left = [...base.values()].filter(({ t }) => !t.blocked && !ids.has(t.id) && !ids.has(t.ytVideoId ?? '') && !o.dropped?.has(t.id) && !names.has(nameKey(t)) && !clashes(o.mood, t))
    .map(({ t, s }) => { const l = trackLanguage(t); return { t, s: s + (t.favourite ? 0.2 : 0) + (language && l ? (l === language ? 0.2 : -0.7) : 0) - (o.heard?.has(t.id) ? 0.6 : 0) - (o.cold?.has(who(t)) ? 0.6 : 0) + rng() * 0.12 } })
  const out: Track[] = [], tail = [...o.queue.slice(-2)]
  while (out.length < n && left.length) {
    const [older, prev] = tail.length > 1 ? tail.slice(-2) : [undefined, tail[0]]
    const fit = (t: Track) => (who(t) && who(t) === who(prev) ? (who(t) === who(older) ? -0.8 : -0.3) : 0)
      + (prev?.bpm && t.bpm ? 0.3 - 0.6 * tempoGap(prev.bpm, t.bpm) : 0) + (prev?.energy !== undefined && t.energy !== undefined ? 0.15 - 0.6 * Math.abs(prev.energy - t.energy) : 0)
    let best = left[0], top = -Infinity; for (const x of left) { const s = x.s + fit(x.t); if (s > top) { top = s; best = x } }
    const key = nameKey(best.t); out.push(best.t); tail.push(best.t); left = left.filter((x) => x !== best && nameKey(x.t) !== key)
  }
  return out
}

/** What the screen shows: which songs in the queue were added by the flow, and the feeling it is keeping. */
const AUTO = 'gm-music-auto'
export const useFlow = create<{ auto: string[]; mood: Mode | null; busy: boolean }>(() => ({ auto: (() => { try { return (JSON.parse(localStorage.getItem(AUTO) ?? '[]') as string[]) ?? [] } catch { return [] } })(), mood: null, busy: false }))
export const setAuto = (auto: string[]) => { useFlow.setState({ auto }); try { localStorage.setItem(AUTO, JSON.stringify(auto)) } catch { /* only for the look of the list */ } }
export const flowName = (m: Mode | null) => (m && m !== 'surprise' ? modeLabel(m) : null)
