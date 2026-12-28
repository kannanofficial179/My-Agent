import { veil } from '@/privacy/notices'
import { sysNotify } from '@/lib/sysNotify'
import { create } from 'zustand'
import {
  getProfile, saveProfile, getSettingsRaw, saveSettingsRaw, bumpDaily, dayKey, listAchievements, putAchievement,
  listPuzzleAttempts, listGames, listLessonProgress, listOpeningProgress, listTraining, getAnalysis,
} from '@/db/db'
import { DEFAULT_SETTINGS, type Profile, type Settings } from '@/db/types'
import { ACHIEVEMENTS, advanceStreak, earnedAchievements, levelFromXp, type AchievementContext } from '@/lib/progress'
import { configureSound } from '@/lib/sound'
import { applyAppearance, watchSystemTheme } from '@/theme/engine'
import { LESSONS } from '@/data/lessons'

export interface Notice { id: number; /** Seen in the notifications list. Unread ones are counted on the bell. */ read?: boolean; title: string; body?: string; kind: 'info' | 'success' | 'gold' | 'warn'; at: number; /** Page opened when the notification is tapped. */ to?: string; /** data-testid of the section to scroll to on that page. */ focus?: string; /** Opens the assistant chat instead of a page. */ assistant?: boolean }

interface AppState {
  ready: boolean
  profile: Profile | null
  settings: Settings
  notices: Notice[]
  toasts: Notice[]
  achievementIds: string[]
  init: () => Promise<void>
  createProfile: (name: string, color: string) => Promise<void>
  patchProfile: (p: Partial<Profile>) => Promise<void>
  patchSettings: (s: Partial<Settings>) => Promise<void>
  /** Add XP, count today as a practice day, and re-check achievements. */
  award: (xp: number, why?: string, practiceMs?: number) => Promise<void>
  checkAchievements: () => Promise<void>
  /** `quiet`: only listed under the bell, without a popup over what the person is doing. */
  notify: (n: Omit<Notice, 'id' | 'at'>, quiet?: boolean) => void
  dismissToast: (id: number) => void
  clearNotices: () => void
  markNoticeRead: (id: number, read?: boolean) => void
  markAllNoticesRead: () => void
  removeNotice: (id: number) => void
  reload: () => Promise<void>
}

const NOTICES = 'gm-notices'
const KEEP = 100
const loadNotices = (): Notice[] => { try { const v = JSON.parse(localStorage.getItem(NOTICES) ?? '[]') as Notice[]; return Array.isArray(v) ? v.filter((n) => n && typeof n.id === 'number' && typeof n.title === 'string').slice(0, KEEP) : [] } catch { return [] } }
const saveNotices = (n: Notice[]) => { try { localStorage.setItem(NOTICES, JSON.stringify(n.slice(0, KEEP))) } catch { /* storage full or private: they simply won't survive a reload */ } }
let nid = Math.max(0, ...loadNotices().map((n) => n.id)) + 1
const LS_KEY = 'gm-prefs'

function applyTheme(s: Settings) {
  applyAppearance(s.theme, s.personal, s.reducedMotion)
  document.documentElement.classList.toggle('reduce-motion', s.reducedMotion)
  configureSound(s.sound, s.volume)
  try { localStorage.setItem(LS_KEY, JSON.stringify({ theme: s.theme, personal: s.personal, sound: s.sound, reducedMotion: s.reducedMotion })) } catch { /* storage unavailable */ }
}

/** Apply cached theme before React paints (avoids a flash). */
export function applyCachedTheme() {
  try {
    const energy = localStorage.getItem('gm-energy'); if (energy && /^#[0-9a-f]{6}$/i.test(energy)) document.documentElement.style.setProperty('--ctl-user-c', energy)
    const raw = localStorage.getItem(LS_KEY)
    if (raw) {
      const p = JSON.parse(raw)
      if (p.theme) applyAppearance(p.theme, p.personal)
      if (p.reducedMotion) document.documentElement.classList.add('reduce-motion')
    }
  } catch { /* ignore */ }
}

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  profile: null,
  settings: DEFAULT_SETTINGS,
  notices: loadNotices(),
  toasts: [],
  achievementIds: [],

  async init() {
    const [profile, raw, ach] = await Promise.all([getProfile(), getSettingsRaw(), listAchievements()])
    const { musicCuration: _c, musicDismissed: _d, musicSyncEpoch: _e, chromiumControl: _cc, chromiumAccess: _ca, boboControl: _bc, browser: _br, adaptiveLearning: _al, actionCommands: _ac, ...saved } = raw   // records kept by Music, not settings
    const settings = { ...DEFAULT_SETTINGS, ...(saved as Partial<Settings>) }
    applyTheme(settings)
    // one-time palette migration from the previous neon accent colours
    const LEGACY: Record<string, string> = { '#7c6cf0': '#8a6d3b', '#e8c46a': '#a1676a', '#4ade80': '#5b8667', '#38bdf8': '#6b7f99', '#f472b6': '#7c6f8f', '#fb923c': '#3a3b3f' }
    if (profile && LEGACY[profile.color]) { profile.color = LEGACY[profile.color]; await saveProfile(profile) }
    if (raw.boardTheme === 'midnight' && raw.theme !== undefined && !raw.themeV2) { settings.boardTheme = 'walnut'; await saveSettingsRaw({ boardTheme: 'walnut', themeV2: true }) }
    set({ profile: profile ?? null, settings, achievementIds: ach.map((a) => a.id), ready: true })
  },

  async reload() {
    set({ ready: false })
    await get().init()
  },

  async createProfile(name, color) {
    const p: Profile = {
      id: 'me', name: name.trim().slice(0, 24) || 'Player', color, createdAt: Date.now(),
      rating: 800, ratingPeak: 800, puzzleRating: 800, xp: 0,
      streak: { current: 0, best: 0, lastDay: null }, puzzleStreak: { current: 0, best: 0 }, weeklyGoalMinutes: 90,
    }
    await saveProfile(p)
    await saveSettingsRaw({ ...get().settings })
    set({ profile: p })
  },

  async patchProfile(patch) {
    const cur = get().profile
    if (!cur) return
    const next = { ...cur, ...patch }
    next.ratingPeak = Math.max(next.ratingPeak, next.rating)
    await saveProfile(next)
    set({ profile: next })
  },

  async patchSettings(s) {
    const before = get().settings
    const next = { ...before, ...s }
    applyTheme(next)
    set({ settings: next })
    try {
      await saveSettingsRaw(next as unknown as Record<string, unknown>)
    } catch (e) {
      // Nothing was stored, so put the changed values back (unless something newer has replaced them) and let the caller report it.
      const now = get().settings
      const back = { ...now, ...Object.fromEntries((Object.keys(s) as (keyof Settings)[]).filter((k) => now[k] === next[k]).map((k) => [k, before[k]])) } as Settings
      applyTheme(back)
      set({ settings: back })
      throw e
    }
  },

  async award(xp, why, practiceMs = 0) {
    const cur = get().profile
    if (!cur) return
    const before = levelFromXp(cur.xp).level
    const nextXp = cur.xp + xp
    const streak = advanceStreak(cur.streak, dayKey())
    await get().patchProfile({ xp: nextXp, streak })
    await bumpDaily({ xp, practiceMs })
    const after = levelFromXp(nextXp).level
    if (after > before) get().notify({ title: `Level ${after} reached`, body: 'Keep learning — consistency beats intensity.', kind: 'gold', to: '/profile' })
    else if (why) get().notify({ title: `+${xp} XP`, body: why, kind: 'info' })
    await get().checkAchievements()
  },

  async checkAchievements() {
    const p = get().profile
    if (!p) return
    const [attempts, games, lessons, openings, training] = await Promise.all([
      listPuzzleAttempts(), listGames(), listLessonProgress(), listOpeningProgress(), listTraining(),
    ])
    let bestAccuracy = 0, analyses = 0
    for (const g of games) {
      if (!g.analysis) continue
      analyses++
      const a = await getAnalysis(g.id)
      const acc = g.playerColor === 'b' ? a?.black.accuracy : a?.white.accuracy
      const myMoves = a ? a.moves.filter((m) => m.color === (g.playerColor ?? 'w')).length : 0
      if (a && acc != null && myMoves >= 10) bestAccuracy = Math.max(bestAccuracy, acc)
    }
    const finished = games.filter((g) => g.status === 'finished')
    const wins = finished.filter((g) => g.mode === 'ai' && g.result === (g.playerColor === 'w' ? '1-0' : '0-1'))
    const solved = new Set(attempts.filter((a) => a.solved).map((a) => a.puzzleId))
    const ctx: AchievementContext = {
      gamesFinished: finished.length,
      wins: wins.length,
      bestBeatenLevel: Math.max(0, ...wins.map((g) => (g.playerColor === 'w' ? g.black.levelId : g.white.levelId) ?? 0)),
      puzzlesSolved: solved.size,
      puzzleStreakBest: p.puzzleStreak.best,
      solvedMateIn3: attempts.some((a) => a.solved && a.themes.includes('mateIn3')),
      streakBest: p.streak.best,
      analyses,
      bestAccuracy,
      lessonsDone: lessons.length,
      lessonsTotal: LESSONS.length,
      openingsLearned: openings.filter((o) => o.learned).length,
      trainingSessions: training.length,
      perfectTraining: training.some((t) => t.total >= 5 && t.correct === t.total),
      backups: Number(localStorage.getItem('gm-backups') ?? 0),
      rating: p.rating,
    }
    const have = new Set(get().achievementIds)
    for (const id of earnedAchievements(ctx)) {
      if (have.has(id)) continue
      await putAchievement({ id, unlockedAt: Date.now() })
      have.add(id)
      const a = ACHIEVEMENTS.find((x) => x.id === id)
      if (a) get().notify({ title: `Achievement: ${a.title}`, body: a.desc, kind: 'gold', to: '/achievements' })
    }
    set({ achievementIds: [...have] })
  },

  notify(n, quiet = false) {
    const recent = get().notices[0]
    if (recent && recent.title === n.title && recent.body === n.body && Date.now() - recent.at < 15000) return
    const note: Notice = { ...n, id: nid++, at: Date.now() }
    set((s) => ({ notices: [note, ...s.notices].slice(0, KEEP), toasts: quiet ? s.toasts : [...s.toasts, note].slice(-2) })); saveNotices(get().notices); if (quiet) return
    setTimeout(() => get().dismissToast(note.id), 4500)
    const shown = veil(n)
    void sysNotify(shown.title, shown.body, n.to)
  },
  dismissToast(id) { set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })) },
  clearNotices() { set({ notices: [] }); saveNotices([]) },
  markNoticeRead(id, read = true) { set((s) => ({ notices: s.notices.map((n) => (n.id === id ? { ...n, read } : n)) })); saveNotices(get().notices) },
  markAllNoticesRead() { set((s) => ({ notices: s.notices.map((n) => ({ ...n, read: true })) })); saveNotices(get().notices) },
  removeNotice(id) { set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })); saveNotices(get().notices) },
}))

watchSystemTheme(() => { const s = useApp.getState().settings; if (s.theme === 'system') applyAppearance(s.theme, s.personal, s.reducedMotion) })
