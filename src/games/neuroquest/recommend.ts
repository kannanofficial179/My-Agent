import { dayKey } from '@/db/db'
import { LEVELS, MODES, SKILLS, type Level, type Mode, type Skill } from './types'
import { skillLevel, type Profile, type SessionRecord } from './profile'

export const startTiers = (p: Profile, level: Level): Partial<Record<Mode, number>> => Object.fromEntries(MODES.filter((m) => p.tiers[`${m}:${level}`] != null).map((m) => [m, p.tiers[`${m}:${level}`]]))
const SKILL_MODE: Record<Skill, Mode> = { memory: 'memory', logic: 'logic', focus: 'focus', reaction: 'focus', problem: 'pattern' }
const step = (lv: Level, d: number): Level => LEVELS[Math.max(0, Math.min(LEVELS.length - 1, LEVELS.indexOf(lv) + d))]

export interface Recommendation { mode: Mode | 'daily'; level: Level; reason: string }

/** Honest, rule-based suggestion from what the player has actually done. */
export function recommend(p: Profile, last?: SessionRecord, today = dayKey()): Recommendation {
  const lv = last?.level ?? p.prefs.level
  if (last && last.mode !== 'daily' && last.accuracy < 0.5 && lv !== 'easy') return { mode: last.mode, level: step(lv, -1), reason: 'That one was tough. The same game one level easier will rebuild your rhythm.' }
  if (!p.daily.done[today]) return { mode: 'daily', level: 'normal', reason: 'Today’s Brain Quest is waiting: five different challenges.' }
  if (last && last.mode !== 'daily' && last.accuracy >= 0.9 && lv !== 'expert') return { mode: last.mode, level: step(lv, 1), reason: 'You handled that comfortably. Try the next level up.' }
  const known = SKILLS.map((s) => ({ s, v: skillLevel(p, s).value })).filter((x): x is { s: Skill; v: number } => x.v !== null)
  const untried = MODES.find((m) => !p.sessions.some((x) => x.mode === m))
  if (untried) return { mode: untried, level: lv, reason: 'You have not tried this one yet.' }
  if (known.length) { const weakest = known.sort((a, b) => a.v - b.v)[0]; return { mode: SKILL_MODE[weakest.s], level: lv, reason: `Your ${weakest.s === 'problem' ? 'problem-solving' : weakest.s} game scores are the lowest right now, so this gives it the most practice.` } }
  return { mode: 'memory', level: lv, reason: 'A good place to start.' }
}
