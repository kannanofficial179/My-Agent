import type { Mode, Lang } from './mood'
/** What the DJ is currently doing, kept so follow-ups ("innum energetic-ah venum", "same mood-la continue") need no repeating. */
export interface DjSession { mode: Mode; language?: Lang; artist?: string; genre?: string; boost?: 'energetic' | 'calmer'; startedAt: number; /** the songs of the last generated queue, so "innum …" can bring a different set */ lastIds?: string[] }
const KEY = 'hobbay-dj-session'
export const getDj = (): DjSession | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }
export const setDj = (s: DjSession | null) => { try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY) } catch { /* storage unavailable */ } }
