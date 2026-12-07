import type { Track } from '@/db/types'
import { MODE_LIST, classifyMood, modeLabel, songInfo } from './mood'

const KEY = 'hobbay-music-misses'
export interface Miss { at: number; mode: string; library: number }
export const misses = (): Miss[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Miss[] } catch { return [] } }
export const recordMiss = (mode: string, library: number) => { try { localStorage.setItem(KEY, JSON.stringify([{ at: Date.now(), mode, library }, ...misses()].slice(0, 20))) } catch { /* storage unavailable */ } }

/** What the recommender actually knows about this library. */
export function diagnose(all: Track[]) {
  const rows = all.map((t) => ({ t, moods: classifyMood(t) }))
  const names = new Map<string, number>(); for (const { t } of rows) { const k = `${songInfo(t).title.toLowerCase()}|${(t.artist ?? '').toLowerCase()}`; names.set(k, (names.get(k) ?? 0) + 1) }
  return {
    total: all.length,
    missing: { artist: all.filter((t) => !t.artist).length, movie: all.filter((t) => !songInfo(t).movie).length, genre: all.filter((t) => !t.genre).length, language: all.filter((t) => !t.language).length },
    unclassified: rows.filter((r) => !r.moods.length).map((r) => songInfo(r.t).title),
    lowConfidence: rows.filter((r) => r.moods.length && r.moods.every((m) => m.confidence === 'low')).map((r) => `${songInfo(r.t).title} (${modeLabel(r.moods[0].mode)}: ${r.moods[0].why})`),
    duplicates: [...names].filter(([, n]) => n > 1).map(([k, n]) => `${k.split('|')[0]} ×${n}`),
    byMood: MODE_LIST.filter((m) => m !== 'surprise').map((m) => ({ mood: modeLabel(m), count: rows.filter((r) => r.moods.some((x) => x.mode === m)).length })),
    corrections: all.flatMap((t) => [...Object.entries(t.userMoods ?? {}).map(([m, v]) => `${songInfo(t).title}: ${v === 'yes' ? 'is' : 'is not'} ${m}`), ...(t.blocked ? [`${songInfo(t).title}: never recommend`] : [])]),
  }
}
