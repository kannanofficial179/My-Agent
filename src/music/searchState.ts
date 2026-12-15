import { create } from 'zustand'
import type { Playlist, Track } from '@/db/types'
import type { SongHit } from './universalSearch'

/** What the search bar and Bobo both look at: the query, recent searches and the list currently on screen ("play the second one"). */
export type Shown = { at: number; query: string; items: ({ type: 'song'; hit: SongHit } | { type: 'artist'; name: string } | { type: 'playlist'; playlist: Playlist } | { type: 'album'; name: string; tracks: Track[] })[] }
const KEY = 'gm-music-recent-searches'
const read = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[] } catch { return [] } }
interface S { query: string; recent: string[]; shown: Shown | null; setQuery: (q: string) => void; remember: (q: string) => void; forget: (q?: string) => void; setShown: (s: Shown | null) => void }
export const useSearch = create<S>((set, get) => ({
  query: '', recent: read(), shown: null,
  setQuery: (query) => set({ query }),
  remember: (q) => { const v = q.trim(); if (v.length < 2) return; const recent = [v, ...get().recent.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 8); try { localStorage.setItem(KEY, JSON.stringify(recent)) } catch { /* private mode */ } set({ recent }) },
  forget: (q) => { const recent = q ? get().recent.filter((x) => x !== q) : []; try { localStorage.setItem(KEY, JSON.stringify(recent)) } catch { /* private mode */ } set({ recent }) },
  setShown: (shown) => set({ shown }),
}))
export const SHOWN_FRESH_MS = 15 * 60_000
