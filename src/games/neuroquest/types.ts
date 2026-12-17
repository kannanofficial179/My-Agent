import type { Rng } from '../shared/rng'

export type Mode = 'memory' | 'logic' | 'focus' | 'pattern' | 'dual'
export type Level = 'easy' | 'normal' | 'hard' | 'expert'
export type Skill = 'memory' | 'logic' | 'focus' | 'reaction' | 'problem'
export const MODES: Mode[] = ['memory', 'logic', 'focus', 'pattern', 'dual']
export const LEVELS: Level[] = ['easy', 'normal', 'hard', 'expert']
export const SKILLS: Skill[] = ['memory', 'logic', 'focus', 'reaction', 'problem']

export const MODE_INFO: Record<Mode, { name: string; blurb: string; skill: string; skills: Skill[] }> = {
  memory: { name: 'Memory Matrix', blurb: 'Watch the tiles light up, then repeat the sequence.', skill: 'visual working memory', skills: ['memory'] },
  logic: { name: 'Number Logic', blurb: 'Sequences, missing numbers, equations and odd ones out.', skill: 'numerical reasoning', skills: ['logic'] },
  focus: { name: 'Focus Hunter', blurb: 'Find the one symbol that is different, fast.', skill: 'visual attention and processing speed', skills: ['focus', 'reaction'] },
  pattern: { name: 'Pattern Master', blurb: 'Predict the next shape from colour, rotation and size rules.', skill: 'spatial and rule-based problem-solving', skills: ['problem'] },
  dual: { name: 'Dual Task', blurb: 'Hold digits in mind while you hunt a target.', skill: 'dividing attention between two tasks', skills: ['memory', 'focus'] },
}
export const SKILL_INFO: Record<Skill, string> = { memory: 'Memory', logic: 'Logic', focus: 'Focus', reaction: 'Reaction', problem: 'Problem-solving' }

// ---------- rounds ----------
export interface MemoryRound { mode: 'memory'; tier: number; size: number; seq: number[]; showMs: number; sig: string }
export interface LogicRound { mode: 'logic'; tier: number; kind: 'sequence' | 'missing' | 'equation' | 'system' | 'odd'; prompt: string; shown: (number | null)[]; options: number[]; answer: number; data: number[]; explanation: string; limitMs: number; sig: string }
export interface FocusRound { mode: 'focus'; tier: number; size: number; cells: FocusCell[]; target: number; limitMs: number; sig: string }
export interface FocusCell { glyph: string; rot: number; hue: number }
export interface Shape { shape: number; color: number; rot: number; size: number }
export interface PatternRound { mode: 'pattern'; tier: number; kind: 'sequence' | 'matrix'; cells: (Shape | null)[]; cols: number; options: Shape[]; answer: number; varies: (keyof Shape)[]; explanation: string; limitMs: number; sig: string }
export interface DualRound { mode: 'dual'; tier: number; digits: number[]; showMs: number; probes: FocusRound[]; probeLimitMs: number; sig: string }
export type Round = MemoryRound | LogicRound | FocusRound | PatternRound | DualRound

// ---------- answers & results ----------
export interface RoundResult {
  mode: Mode; tier: number
  /** 0..1, how much of the round was right. Memory and dual give partial credit. */
  correctness: number
  correct: number; total: number
  /** Whole-round answers: right and wrong counts for the result screen. */
  right: number; wrong: number
  rtMs: number; limitMs: number; timedOut: boolean; rapid: boolean
  score: number
  /** Dual task reports its two tasks separately. */
  parts?: { memory: number; focus: number; focusRtMs: number; focusRefMs: number }
  streakAfter: number
}

export interface Session {
  v: 1
  mode: Mode | 'daily'
  level: Level
  timed: boolean
  seed: number
  date?: string
  total: number
  index: number
  tiers: Record<Mode, number>
  since: Record<Mode, number>
  hist: Record<Mode, number[]>
  streak: number
  bestStreak: number
  results: RoundResult[]
  /** Signature of every puzzle played, so the daily can avoid repeating them on later days. */
  sigs: string[]
  activeMs: number
  startedAt: number
  status: 'playing' | 'done'
  /** The round on screen. Rebuilt from the seed on resume. */
  round: Round
}

export type Gen<R extends Round> = (rng: Rng, tier: number) => R
