import { create } from 'zustand'
import type { Track } from '@/db/types'
import { getSearchKey, musicVideos, type MusicVideo } from '@/streaming/search'
import * as lib from './library'
import { MODES, modeLabel, type Lang } from './mood'
import { usePlayer } from './player'
import { findArtist, type Role, type Wanted } from './request'
import { findSongs } from './search'

/**
 * Finds songs on YouTube (official Data API, the user's own key) for the one existing player. A video is queued only when its
 * published details support the request; nothing is downloaded and nothing is padded with unrelated songs.
 */
export const TARGET = 20
export const canDiscover = () => !!getSearchKey() && (typeof navigator === 'undefined' || navigator.onLine !== false)

const CODE: Record<Lang, string> = { tamil: 'ta', hindi: 'hi', telugu: 'te', malayalam: 'ml', english: 'en' }
const SCRIPT: Partial<Record<Lang, RegExp>> = { tamil: /[஀-௿]/, hindi: /[ऀ-ॿ]/, telugu: /[ఀ-౿]/, malayalam: /[ഀ-ൿ]/ }
const NAMED = /\b(tamil|hindi|telugu|malayalam|english|kannada|punjabi|bengali|marathi)\b/gi

/** True only with positive evidence for the language and none for another. English is not assumed from Latin letters. */
export function speaks(v: Pick<MusicVideo, 'title' | 'tags' | 'description' | 'audioLanguage' | 'channel'>, lang: Lang): boolean {
  const audio = v.audioLanguage?.slice(0, 2).toLowerCase()
  const head = `${v.title} ${v.channel}`
  const named = new Set((`${head} ${v.tags.join(' ')}`.match(NAMED) ?? []).map((x) => x.toLowerCase()))
  if (audio && audio !== 'zx' && audio !== CODE[lang]) return false
  if (named.size && !named.has(lang)) return false
  if (Object.entries(SCRIPT).some(([l, re]) => l !== lang && re!.test(v.title))) return false
  // A title naming two languages ("Tamil Hindi mashup") is not a song in either.
  if (named.size > 1) return false
  if (audio === CODE[lang]) return true
  return named.has(lang) || !!SCRIPT[lang]?.test(v.title) || new RegExp(`\\b${lang}\\b`, 'i').test(v.description)
}

const CREDIT: Record<Role, RegExp> = { composer: /^[^\n:]*\b(music|composer|composed)\b[^\n:]{0,30}[:\-–]\s*(.+)$/gim, singer: /^[^\n:]*\b(singers?|vocals?|sung by)\b[^\n:]{0,20}[:\-–]\s*(.+)$/gim }
/** Is this artist really on this song in that role? Description credits win; without any, the name must be in the title or tags. */
export function featuring(v: Pick<MusicVideo, 'title' | 'tags' | 'description' | 'channel'>, artist: string, role?: Role): boolean {
  const known = findArtist(artist)
  const re = known?.re ?? new RegExp(artist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'i')
  const as = role ?? known?.role
  if (as) {
    const credits = [...v.description.matchAll(CREDIT[as])].map((m) => m[2])
    if (credits.length) return credits.some((c) => re.test(c))
  }
  return re.test(`${v.title} ${v.tags.join(' ')} ${v.channel}`)
}

export const NOT_A_SONG = /\b(jukebox|juke box|all songs|songs? collection|collections?|back ?to ?back|non[ -]?stop|mashup|playlist|top ?\d+|best of|hits of|\d+ songs|full movie|trailer|teaser|promo|reaction|interview|status|shorts|karaoke|making of|live concert)\b|\bhits\b\s*(\||$)/i
export const isSong = (v: Pick<MusicVideo, 'title' | 'durationSec' | 'embeddable'>) => v.embeddable && v.durationSec >= 90 && v.durationSec <= 600 && !NOT_A_SONG.test(v.title)

const text = (v: MusicVideo) => `${v.title} ${v.tags.join(' ')}`
export function fits(v: MusicVideo, w: Wanted & { role?: Role }): boolean {
  if (!isSong(v)) return false
  if (w.language && !speaks(v, w.language)) return false
  if (w.artist && !featuring(v, w.artist, w.role)) return false
  if (w.mode && w.mode !== 'surprise' && !new RegExp(MODES[w.mode].words.source, 'i').test(text(v))) return false
  if (w.genre && !new RegExp(`\\b${w.genre}\\b`, 'i').test(text(v))) return false
  return true
}

export function toTrack(v: MusicVideo, w: Wanted): Track {
  const artist = w.artist ?? findArtist(`${v.title} ${v.description.slice(0, 600)}`)?.name
  return { id: `yt-${v.id}`, kind: 'youtube', title: v.title.slice(0, 160), artist, url: `https://www.youtube.com/watch?v=${v.id}`, ytVideoId: v.id, durationMs: v.durationSec * 1000, language: w.language, tags: w.mode && w.mode !== 'surprise' ? [w.mode] : undefined, genre: w.genre, addedAt: Date.now(), favourite: false, playCount: 0, discovered: true }
}

export const radioName = (w: Wanted) => [w.artist, w.language && w.language[0].toUpperCase() + w.language.slice(1), w.mode && w.mode !== 'surprise' ? modeLabel(w.mode) : '', w.genre].filter(Boolean).join(' ')
const queries = (w: Wanted & { era?: 'old' | 'latest' }) => {
  const q = [w.era, w.artist, w.language, w.mode && w.mode !== 'surprise' ? modeLabel(w.mode) : '', w.genre].filter(Boolean).join(' ')
  return [`${q} songs`, `${q} video song`, `${q} lyrical song`]
}
const songKey = (title: string) => title.split(/[|\-–(:[]/)[0].toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') || title.toLowerCase()

/** A newer music request always wins: older searches see a different ticket and drop their results. */
let latest = 0
export const claim = () => ++latest
export const stale = (ticket: number) => ticket !== latest

export interface Radio { name: string; found: number; prepared: number; target: number; preparing: boolean; queueId: number; error?: string }
export const useRadio = create<{ radio: Radio | null }>(() => ({ radio: null }))

/** One batch of verified songs, skipping those already queued, blocked, or (when there is enough else) just heard. */
export async function findBatch(w: Wanted & { role?: Role; era?: 'old' | 'latest' }, round: number, have: Track[], o: { avoidHeard?: boolean } = {}): Promise<{ tracks: Track[]; found: number }> {
  const videos = await musicVideos(queries(w)[round])
  const all = await lib.listTracks()
  const heard = new Set((await lib.listHistory(200)).map((h) => h.trackId))
  const saved = new Map(all.filter((t) => t.ytVideoId).map((t) => [t.ytVideoId!, t]))
  const ids = new Set(have.map((t) => t.ytVideoId)); const names = new Set(have.map((t) => songKey(t.title)))
  const out: { t: Track; heard: boolean }[] = []; let found = 0
  for (const v of videos) {
    if (!fits(v, w)) continue
    found++
    const mine = saved.get(v.id); const t = mine ?? toTrack(v, w)
    if (mine?.blocked || ids.has(v.id) || names.has(songKey(v.title))) continue
    ids.add(v.id); names.add(songKey(v.title))
    const was = heard.has(t.id)
    if (was && o.avoidHeard) continue
    out.push({ t, heard: was })
  }
  // unheard first, in search relevance order with a little variety so the same song doesn't always open the radio
  const rank = out.map((x, i) => ({ ...x, s: i + Math.random() * 3 + (x.heard ? 100 : 0) })).sort((a, b) => a.s - b.s)
  return { tracks: rank.map((x) => x.t), found }
}

/** Keeps adding verified songs to the current queue in the background, and stops the moment the queue or the request changes. */
export async function fill(w: Wanted & { role?: Role }, o: { ticket: number; target?: number; first?: Track[]; found?: number; fromRound?: number; avoidHeard?: boolean }) {
  const queueId = usePlayer.getState().queueId
  const target = o.target ?? TARGET
  let found = o.found ?? 0; let added = 0
  const mine = () => !stale(o.ticket) && usePlayer.getState().queueId === queueId
  const show = (preparing: boolean, error?: string) => { if (mine()) useRadio.setState({ radio: { name: `${radioName(w) || 'Music'} Radio`, found, prepared: usePlayer.getState().queue.length, target, preparing, queueId, error } }) }
  const append = (tracks: Track[]) => {
    for (const t of tracks) {
      if (!mine() || added >= target) return
      if (usePlayer.getState().queue.some((x) => x.id === t.id)) continue
      usePlayer.getState().enqueue(t); added++
    }
  }
  show(true)
  append(o.first ?? [])
  try {
    for (let round = o.fromRound ?? 0; round < 3 && mine() && usePlayer.getState().queue.length < target; round++) {
      show(true)
      const b = await findBatch(w, round, usePlayer.getState().queue, o)
      if (!mine()) return
      found += b.found; append(b.tracks.slice(0, Math.max(0, target - usePlayer.getState().queue.length)))
    }
    show(false)
  } catch (e) { show(false, e instanceof Error ? e.message : 'The search stopped.') }
}

/** The closest real upload of one named song, or null. The title must match; a similar-sounding collection is not offered. */
export async function findSong(query: string): Promise<Track | null> {
  // you asked for this song by name: a pause started by automatic searches must not block it
  const videos = (await musicVideos(`${query} song`, { asked: true })).filter(isSong)
  const tracks = videos.map((v) => toTrack(v, {}))
  const best = findSongs(tracks, query)[0]
  if (!best) return null
  const v = videos.find((x) => `yt-${x.id}` === best.track.id)!
  const language = (Object.keys(CODE) as Lang[]).find((l) => speaks(v, l))
  return { ...best.track, language }
}
