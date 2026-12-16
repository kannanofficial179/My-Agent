import type { Track } from '@/db/types'
import { distance } from '@/agent/nlp/fuzzy'

/**
 * Song search over what is really saved on this device (local files and saved YouTube links).
 * Spelling-tolerant for romanised Tamil / Hindi ("Mehabooba" finds "Mehbooba"), field-aware, and strict: every word of the request
 * must be found, so unrelated songs never appear.
 */
export interface SongMatch { track: Track; score: number }

export const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}+(?<=[a-z]\p{M}+)/gu, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean)
/** How a word sounds, roughly: "Kadhalikka" and "Kadalika" become the same. */
export const soundKey = (w: string) => w.replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/zh/g, 'l').replace(/([tdkgbpcj])h/g, '$1').replace(/(.)\1+/g, '$1')

const NOISE = new Set(['the', 'a', 'an', 'song', 'songs', 'paatu', 'pattu', 'patu', 'padal', 'music', 'track', 'tracks', 'movie', 'film', 'padam', 'from', 'of', 'by', 'in', 'la', 'oda', 'video', 'audio', 'please', 'some', 'me', 'my'])
export const queryWords = (q: string) => words(q).filter((w) => !NOISE.has(w)).map(soundKey)

/** 1 = same word, lower = looser, 0 = no match. */
export function wordFit(q: string, t: string): number {
  if (q === t) return 1
  if (q.length >= 4 && t.startsWith(q)) return 0.8
  const allowed = q.length >= 8 ? 2 : q.length >= 5 ? 1 : 0
  return allowed && Math.abs(q.length - t.length) <= allowed && distance(q, t) <= allowed ? 0.7 : 0
}

export function findSongs(tracks: Track[], query: string): SongMatch[] {
  const q = queryWords(query)
  if (!q.length) return []
  const phrase = q.join(' ')
  // the letters as typed: the sound key shrinks "kann" to "kan", too short to count as the start of "Kannaana"
  const typed = words(query).filter((w) => !NOISE.has(w))
  const out: SongMatch[] = []
  for (const track of tracks) {
    const title = words(track.title).map(soundKey)
    const all = [...title, ...words(`${track.artist ?? ''} ${track.album ?? ''} ${(track.tags ?? []).join(' ')} ${track.language ?? ''}`).map(soundKey)]
    const fits = q.map((w) => Math.max(0, ...all.map((t) => wordFit(w, t))))
    let score = 0
    if (fits.every((f) => f > 0)) {
      const inTitle = q.every((w) => title.some((t) => wordFit(w, t) > 0))
      const t = ` ${title.join(' ')} `
      score = title.join(' ') === phrase ? 100 : t.startsWith(` ${phrase} `) ? 90 : t.includes(` ${phrase} `) ? 80 : inTitle ? 60 : 45
      score *= fits.reduce((a, b) => a + b, 0) / fits.length
    } else if (phrase.replace(/ /g, '').length >= 6 && title.join('').includes(phrase.replace(/ /g, ''))) score = 50   // "enanbe" / "en anbe"
    else if (typed.join('').length >= 4 && typed.every((w) => w.length >= 3 && words(track.title).some((t) => t.startsWith(w)))) score = 50   // still typing: "kann"
    if (score) out.push({ track, score })
  }
  return out.sort((a, b) => b.score - a.score || (b.track.playCount ?? 0) - (a.track.playCount ?? 0) || b.track.addedAt - a.track.addedAt)
}
/** The matches worth offering: those close to the best one. */
export function bestSongs(tracks: Track[], query: string): Track[] {
  const m = findSongs(tracks, query)
  return m.filter((x) => x.score >= m[0].score - 20).map((x) => x.track)
}
export const youTubeSearchUrl = (q: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
