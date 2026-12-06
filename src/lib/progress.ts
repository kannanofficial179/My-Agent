import type { Profile } from '@/db/types'

export function levelFromXp(xp: number) {
  const level = Math.floor(Math.sqrt(Math.max(0, xp) / 120)) + 1
  const base = 120 * (level - 1) ** 2
  const next = 120 * level ** 2
  return { level, base, next, pct: Math.min(100, ((xp - base) / (next - base)) * 100) }
}

export const SKILL_TITLES = ['Pawn', 'Knight', 'Bishop', 'Rook', 'Queen', 'King', 'Grandmaster']
export function skillTitle(level: number) { return SKILL_TITLES[Math.min(SKILL_TITLES.length - 1, Math.floor((level - 1) / 3))] }

export function expectedScore(r: number, opp: number) { return 1 / (1 + 10 ** ((opp - r) / 400)) }
/** Standard Elo update. `score` is 1, 0.5 or 0. */
export function eloUpdate(r: number, opp: number, score: number, k = 32) {
  return Math.round(r + k * (score - expectedScore(r, opp)))
}

const dayNum = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86400000)
}

/**
 * Learning streak with one built-in rest day: practising on consecutive days, or with a single
 * skipped day between, keeps the streak alive. Longer gaps restart it quietly at 1.
 */
export function advanceStreak(s: Profile['streak'], today: string): Profile['streak'] {
  if (s.lastDay === today) return s
  if (!s.lastDay) return { current: 1, best: Math.max(1, s.best), lastDay: today }
  const gap = dayNum(today) - dayNum(s.lastDay)
  const current = gap >= 1 && gap <= 2 ? s.current + 1 : 1
  return { current, best: Math.max(s.best, current), lastDay: today }
}

export const XP = {
  gameFinished: 30, win: 20, draw: 10, puzzleSolved: 15, puzzleAttempt: 3, lesson: 40, analysis: 25,
  training: 20, openingLearned: 30, dailyPuzzle: 20,
}

export interface Achievement {
  id: string
  title: string
  desc: string
  icon: string        // lucide icon name
  tier: 'bronze' | 'silver' | 'gold'
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-game', title: 'First Move', desc: 'Finish your first game.', icon: 'Play', tier: 'bronze' },
  { id: 'first-win', title: 'First Victory', desc: 'Win a game against the AI.', icon: 'Trophy', tier: 'bronze' },
  { id: 'beat-advanced', title: 'Giant Slayer', desc: 'Beat the Advanced (level 5) AI or stronger.', icon: 'Swords', tier: 'gold' },
  { id: 'first-puzzle', title: 'Puzzle Initiate', desc: 'Solve your first puzzle.', icon: 'Puzzle', tier: 'bronze' },
  { id: 'puzzles-25', title: 'Tactician', desc: 'Solve 25 puzzles.', icon: 'Target', tier: 'silver' },
  { id: 'puzzles-100', title: 'Tactical Mind', desc: 'Solve 100 puzzles.', icon: 'Brain', tier: 'gold' },
  { id: 'puzzle-streak-5', title: 'On a Roll', desc: 'Solve 5 puzzles in a row.', icon: 'Flame', tier: 'silver' },
  { id: 'mate-in-3', title: 'Deep Calculator', desc: 'Solve a mate-in-3 puzzle.', icon: 'Crown', tier: 'silver' },
  { id: 'streak-3', title: 'Habit Forming', desc: 'Practise 3 days in a row.', icon: 'CalendarCheck', tier: 'bronze' },
  { id: 'streak-7', title: 'Steady Student', desc: 'Keep a 7-day learning streak.', icon: 'CalendarDays', tier: 'silver' },
  { id: 'streak-30', title: 'Devoted', desc: 'Keep a 30-day learning streak.', icon: 'Medal', tier: 'gold' },
  { id: 'first-analysis', title: 'Reviewer', desc: 'Analyse a completed game.', icon: 'LineChart', tier: 'bronze' },
  { id: 'accurate-90', title: 'Precision', desc: 'Finish a game with 90%+ estimated accuracy.', icon: 'Gem', tier: 'gold' },
  { id: 'first-lesson', title: 'Student', desc: 'Complete a lesson.', icon: 'BookOpen', tier: 'bronze' },
  { id: 'lessons-all', title: 'Graduate', desc: 'Complete every lesson.', icon: 'GraduationCap', tier: 'gold' },
  { id: 'first-opening', title: 'Book Learner', desc: 'Learn an opening in practice mode.', icon: 'Library', tier: 'bronze' },
  { id: 'openings-5', title: 'Repertoire', desc: 'Learn 5 openings.', icon: 'LibraryBig', tier: 'silver' },
  { id: 'brain-first', title: 'Warm-up', desc: 'Finish a Brain Training session.', icon: 'Zap', tier: 'bronze' },
  { id: 'brain-perfect', title: 'Sharp Mind', desc: 'Score 100% in a Brain Training session.', icon: 'Sparkles', tier: 'silver' },
  { id: 'backup', title: 'In Your Hands', desc: 'Export a backup of your data.', icon: 'HardDriveDownload', tier: 'bronze' },
  { id: 'rating-1400', title: 'Club Player', desc: 'Reach a local rating of 1400.', icon: 'TrendingUp', tier: 'silver' },
]

export interface AchievementContext {
  gamesFinished: number
  wins: number
  bestBeatenLevel: number
  puzzlesSolved: number
  puzzleStreakBest: number
  solvedMateIn3: boolean
  streakBest: number
  analyses: number
  bestAccuracy: number
  lessonsDone: number
  lessonsTotal: number
  openingsLearned: number
  trainingSessions: number
  perfectTraining: boolean
  backups: number
  rating: number
}

export function earnedAchievements(c: AchievementContext): string[] {
  const out: string[] = []
  const add = (cond: boolean, id: string) => { if (cond) out.push(id) }
  add(c.gamesFinished >= 1, 'first-game')
  add(c.wins >= 1, 'first-win')
  add(c.bestBeatenLevel >= 5, 'beat-advanced')
  add(c.puzzlesSolved >= 1, 'first-puzzle')
  add(c.puzzlesSolved >= 25, 'puzzles-25')
  add(c.puzzlesSolved >= 100, 'puzzles-100')
  add(c.puzzleStreakBest >= 5, 'puzzle-streak-5')
  add(c.solvedMateIn3, 'mate-in-3')
  add(c.streakBest >= 3, 'streak-3')
  add(c.streakBest >= 7, 'streak-7')
  add(c.streakBest >= 30, 'streak-30')
  add(c.analyses >= 1, 'first-analysis')
  add(c.bestAccuracy >= 90, 'accurate-90')
  add(c.lessonsDone >= 1, 'first-lesson')
  add(c.lessonsTotal > 0 && c.lessonsDone >= c.lessonsTotal, 'lessons-all')
  add(c.openingsLearned >= 1, 'first-opening')
  add(c.openingsLearned >= 5, 'openings-5')
  add(c.trainingSessions >= 1, 'brain-first')
  add(c.perfectTraining, 'brain-perfect')
  add(c.backups >= 1, 'backup')
  add(c.rating >= 1400, 'rating-1400')
  return out
}
