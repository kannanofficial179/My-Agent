import { getSave, putSave, deleteSave } from '@/db/games'
import { dayKey } from '@/db/db'
import { MODES, SKILLS, type Level, type Mode, type RoundResult, type Session, type Skill } from './types'
import { mean, summarize } from './scoring'

export const GAME_ID = 'neuroquest'
const PROFILE_KEY = 'neuroquest:profile'
const SESSION_KEY = 'neuroquest'
const MAX_SESSIONS = 400
const MAX_SIG_DAYS = 14

export interface SessionRecord {
  at: number; date: string; mode: Mode | 'daily'; level: Level; timed: boolean
  score: number; accuracy: number; right: number; wrong: number; timeMs: number; rounds: number; bestStreak: number
  /** 0–100 game performance per skill, only for skills this session actually exercised. */
  skills: Partial<Record<Skill, number>>
}
export interface Best { score: number; accuracy: number; timeMs: number; at: number }
export interface Profile {
  v: 1
  sessions: SessionRecord[]
  /** Best result per mode, level and timing. Never trimmed, even when old sessions are. */
  bests: Record<string, Best>
  /** Where each mode finished last time, so the next session starts where you left off. */
  tiers: Record<string, number>
  achievements: Record<string, number>
  daily: { streak: number; best: number; last?: string; done: Record<string, { score: number; accuracy: number; at: number }>; sigs: Record<string, string[]> }
  prefs: { muted: boolean; timed: boolean; level: Level }
}
export const emptyProfile = (): Profile => ({ v: 1, sessions: [], bests: {}, tiers: {}, achievements: {}, daily: { streak: 0, best: 0, done: {}, sigs: {} }, prefs: { muted: false, timed: true, level: 'normal' } })
export const bestKey = (mode: Mode | 'daily', level: Level, timed: boolean) => `${mode}:${level}:${timed ? 't' : 'u'}`

// ---------- storage ----------
export async function loadProfile(): Promise<Profile> {
  try {
    const s = await getSave(PROFILE_KEY)
    const p = s?.state as Profile | undefined
    if (p && p.v === 1) return { ...emptyProfile(), ...p, daily: { ...emptyProfile().daily, ...p.daily }, prefs: { ...emptyProfile().prefs, ...p.prefs } }
  } catch { /* fall through to a fresh profile */ }
  return emptyProfile()
}
/** Stored as a finished save, so the Games hub does not list it as an unfinished game. */
export const saveProfile = (p: Profile) => putSave({ key: PROFILE_KEY, gameId: GAME_ID, state: p, status: 'done', updatedAt: Date.now() })
export async function loadSession(): Promise<Session | null> {
  try { const s = await getSave(SESSION_KEY); return s && s.status === 'active' && (s.state as Session)?.v === 1 ? (s.state as Session) : null } catch { return null }
}
export const saveSession = (s: Session) => putSave({ key: SESSION_KEY, gameId: GAME_ID, state: s, status: 'active', updatedAt: Date.now(), label: `${s.mode === 'daily' ? 'Daily quest' : s.mode} · round ${s.index + 1}/${s.total}` })
export const clearSession = () => deleteSave(SESSION_KEY)

// ---------- skills ----------
/** Reaction: how much of the allowed time the player left unused when finding a target. Only measured on correct finds. */
export const reactionScore = (rtMs: number, limitMs: number) => (limitMs > 0 ? Math.max(0, Math.min(100, Math.round(100 * (1 - rtMs / limitMs)))) : 0)

export function skillsOf(results: RoundResult[]): Partial<Record<Skill, number>> {
  const buckets: Record<Skill, number[]> = { memory: [], logic: [], focus: [], reaction: [], problem: [] }
  for (const r of results) {
    if (r.mode === 'memory') buckets.memory.push(r.correctness * 100)
    else if (r.mode === 'logic') buckets.logic.push(r.correctness * 100)
    else if (r.mode === 'pattern') buckets.problem.push(r.correctness * 100)
    else if (r.mode === 'focus') { buckets.focus.push(r.correctness * 100); if (r.correctness === 1) buckets.reaction.push(reactionScore(r.rtMs, r.limitMs)) }
    else if (r.mode === 'dual' && r.parts) {
      buckets.memory.push(r.parts.memory * 100); buckets.focus.push(r.parts.focus * 100)
      if (r.parts.focus > 0 && r.parts.focusRtMs > 0) buckets.reaction.push(reactionScore(r.parts.focusRtMs, r.parts.focusRefMs))
    }
  }
  const out: Partial<Record<Skill, number>> = {}
  for (const s of SKILLS) if (buckets[s].length) out[s] = Math.round(mean(buckets[s]))
  return out
}
/** Current level for a skill: the average of its last ten sessions. null until there is something real to show. */
export function skillLevel(p: Profile, s: Skill): { value: number | null; samples: number; series: number[] } {
  const series = p.sessions.map((x) => x.skills[s]).filter((v): v is number => typeof v === 'number')
  const last = series.slice(-10)
  return { value: last.length ? Math.round(mean(last)) : null, samples: series.length, series: series.slice(-20) }
}

// ---------- trends ----------
export interface Bucket { label: string; key: string; sessions: number; accuracy: number | null; score: number }
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const label = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'short' })

export function dailyTrend(p: Profile, days = 7, today = new Date()): Bucket[] {
  return Array.from({ length: days }, (_, i) => {
    const d = addDays(today, i - (days - 1)), key = dayKey(d), xs = p.sessions.filter((s) => s.date === key)
    return { label: label(d), key, sessions: xs.length, accuracy: xs.length ? Math.round(mean(xs.map((s) => s.accuracy)) * 100) : null, score: xs.reduce((a, s) => a + s.score, 0) }
  })
}
export function weeklyTrend(p: Profile, weeks = 6, today = new Date()): Bucket[] {
  return Array.from({ length: weeks }, (_, i) => {
    const end = addDays(today, -7 * (weeks - 1 - i)), start = addDays(end, -6)
    const a = dayKey(start), b = dayKey(end), xs = p.sessions.filter((s) => s.date >= a && s.date <= b)
    return { label: `${start.getDate()}/${start.getMonth() + 1}`, key: a, sessions: xs.length, accuracy: xs.length ? Math.round(mean(xs.map((s) => s.accuracy)) * 100) : null, score: xs.reduce((a2, s) => a2 + s.score, 0) }
  })
}

// ---------- achievements ----------
export interface Achievement { id: string; name: string; how: string; earned: (p: Profile) => boolean }
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first', name: 'First steps', how: 'Finish your first challenge', earned: (p) => p.sessions.length >= 1 },
  { id: 'ten', name: 'Regular', how: 'Finish 10 challenges', earned: (p) => p.sessions.length >= 10 },
  { id: 'all-modes', name: 'Well rounded', how: 'Play all five game modes', earned: (p) => MODES.every((m) => p.sessions.some((s) => s.mode === m || s.mode === 'daily')) },
  { id: 'streak8', name: 'On a roll', how: 'Get 8 rounds in a row fully right', earned: (p) => p.sessions.some((s) => s.bestStreak >= 8) },
  { id: 'flawless', name: 'Flawless', how: 'Finish a challenge of 6+ rounds with 100% accuracy', earned: (p) => p.sessions.some((s) => s.rounds >= 6 && s.accuracy === 1) },
  { id: 'expert', name: 'Expert hands', how: 'Finish an Expert challenge with at least 60% accuracy', earned: (p) => p.sessions.some((s) => s.level === 'expert' && s.accuracy >= 0.6) },
  { id: 'tier8', name: 'Going deep', how: 'Reach step 8 of 10 in any game mode', earned: (p) => Object.values(p.tiers).some((t) => t >= 8) },
  { id: 'dual', name: 'Two at once', how: 'Finish a Dual Task challenge with at least 70% accuracy', earned: (p) => p.sessions.some((s) => s.mode === 'dual' && s.accuracy >= 0.7) },
  { id: 'daily3', name: 'Three days running', how: 'Complete the daily quest 3 days in a row', earned: (p) => p.daily.best >= 3 },
  { id: 'daily7', name: 'A full week', how: 'Complete the daily quest 7 days in a row', earned: (p) => p.daily.best >= 7 },
]

// ---------- recording ----------
const yesterday = (date: string) => { const [y, m, d] = date.split('-').map(Number); return dayKey(addDays(new Date(y, m - 1, d), -1)) }

export interface Recorded { profile: Profile; record: SessionRecord; previousBest: Best | null; newBest: boolean; unlocked: Achievement[]; official: boolean }

/** Pure: fold a finished session into the profile. The caller saves it. */
export function recordSession(p0: Profile, s: Session, now = Date.now()): Recorded {
  const p: Profile = JSON.parse(JSON.stringify(p0))
  const sum = summarize(s.results, s.level)
  const date = s.mode === 'daily' && s.date ? s.date : dayKey(new Date(now))
  const record: SessionRecord = { at: now, date, mode: s.mode, level: s.level, timed: s.timed, score: sum.score, accuracy: sum.accuracy, right: sum.right, wrong: sum.wrong, timeMs: s.activeMs > 0 ? s.activeMs : sum.timeMs, rounds: s.results.length, bestStreak: s.bestStreak, skills: skillsOf(s.results) }
  const official = s.mode !== 'daily' || !p.daily.done[date]      // a second go at the same daily is practice and changes nothing
  p.sessions.push(record); if (p.sessions.length > MAX_SESSIONS) p.sessions = p.sessions.slice(-MAX_SESSIONS)
  const key = bestKey(s.mode, s.level, s.timed), prev = p.bests[key] ?? null
  const newBest = !!prev && record.score > prev.score
  if (!prev || record.score > prev.score) p.bests[key] = { score: record.score, accuracy: record.accuracy, timeMs: record.timeMs, at: now }
  for (const m of MODES) p.tiers[`${m}:${s.level}`] = s.tiers[m]
  if (s.mode === 'daily' && official) {
    p.daily.done[date] = { score: record.score, accuracy: record.accuracy, at: now }
    p.daily.streak = p.daily.last === yesterday(date) ? p.daily.streak + 1 : p.daily.last === date ? p.daily.streak : 1
    p.daily.last = date; p.daily.best = Math.max(p.daily.best, p.daily.streak)
    p.daily.sigs[date] = s.sigs
  }
  const unlocked: Achievement[] = []
  for (const a of ACHIEVEMENTS) if (!p.achievements[a.id] && a.earned(p)) { p.achievements[a.id] = now; unlocked.push(a) }
  return { profile: p, record, previousBest: prev, newBest, unlocked, official }
}

/** Daily streak as shown today: it lapses if yesterday was missed. */
export function currentDailyStreak(p: Profile, today = dayKey()): number { return p.daily.last === today || p.daily.last === yesterday(today) ? p.daily.streak : 0 }
/** Puzzle signatures from earlier days' dailies, which the next daily steers around. */
export function recentSignatures(p: Profile, before = dayKey()): Set<string> {
  const days = Object.keys(p.daily.sigs).filter((d) => d < before).sort().slice(-MAX_SIG_DAYS)
  return new Set(days.flatMap((d) => p.daily.sigs[d]))
}
