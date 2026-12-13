import { create } from 'zustand'
import { getDb } from '@/db/db'
import { newId } from '@/lib/game'
import { BRAIN_GAMES, MIN_LEVEL, checkAnswer, clampLevel, makeQuestion, nextLevel, type BrainGame, type Question } from './engine'

export interface BrainSession { id: string; game: BrainGame; startedAt: number; finishedAt: number; levelStart: number; levelEnd: number; correct: number; total: number; avgMs: number }
export const SESSION_LEN = 5

interface Active { reverse: boolean; game: BrainGame; level: number; levelStart: number; streak: number; asked: number; correct: number; totalMs: number; q: Question; at: number; startedAt: number; seed: number }
interface S {
  loaded: boolean; sessions: BrainSession[]; active: Active | null
  load: () => Promise<void>
  levelFor: (g: BrainGame) => number
  start: (g: BrainGame, level?: number, o?: { reverse?: boolean }) => Question
  /** Checks an answer, adapts difficulty and either gives the next question or finishes the session (and saves it). */
  answer: (given: string, now?: number) => Promise<{ correct: boolean; expected: string; next?: Question; done?: BrainSession }>
  /** Moves the current game's level and asks a fresh question. */
  shift: (delta: number) => Question | null
  quit: () => void
}
/** In a chat the digits stay on screen, so they are asked backwards instead. */
const shape = (q: Question, reverse: boolean): Question => (reverse && q.game === 'digits' && q.show ? { ...q, prompt: `Type these digits backwards: ${q.show}`, answer: [...q.answer].reverse().join(''), show: undefined, showMs: undefined } : q)
const seedOf = () => (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0
export const useBrain = create<S>((set, get) => ({
  loaded: false, sessions: [], active: null,
  async load() { set({ sessions: (await (await getDb()).getAll('brainSessions')).sort((a, b) => b.finishedAt - a.finishedAt), loaded: true }) },
  levelFor(g) { const last = get().sessions.find((s) => s.game === g); return last ? last.levelEnd : MIN_LEVEL + 1 },
  start(g, level, o = {}) {
    const reverse = !!o.reverse; const lv = clampLevel(level ?? get().levelFor(g)); const seed = seedOf(); const q = shape(makeQuestion(g, lv, seed), reverse)
    set({ active: { reverse, game: g, level: lv, levelStart: lv, streak: 0, asked: 0, correct: 0, totalMs: 0, q, at: Date.now(), startedAt: Date.now(), seed } }); return q
  },
  async answer(given, now = Date.now()) {
    const a = get().active; if (!a) throw new Error('No brain game is running. Say “play mental math” to start one.')
    const correct = checkAnswer(a.q, given); const ms = now - a.at
    const step = nextLevel(a.level, a, correct, ms); const asked = a.asked + 1; const right = a.correct + (correct ? 1 : 0); const total = a.totalMs + ms
    if (asked >= SESSION_LEN) {
      const row: BrainSession = { id: newId(), game: a.game, startedAt: a.startedAt, finishedAt: now, levelStart: a.levelStart, levelEnd: step.level, correct: right, total: asked, avgMs: Math.round(total / asked) }
      const db = await getDb(); await db.put('brainSessions', row); if (!(await db.get('brainSessions', row.id))) throw new Error('The result could not be saved.')
      set({ active: null, sessions: [row, ...get().sessions] }); return { correct, expected: a.q.answer, done: row }
    }
    const q = shape(makeQuestion(a.game, step.level, a.seed + asked * 7919), a.reverse)
    set({ active: { ...a, level: step.level, streak: step.streak, asked, correct: right, totalMs: total, q, at: now } }); return { correct, expected: a.q.answer, next: q }
  },
  shift(delta) {
    const a = get().active; if (!a) return null; const level = clampLevel(a.level + delta); const q = shape(makeQuestion(a.game, level, a.seed + (a.asked + 1) * 104729), a.reverse)
    set({ active: { ...a, level, streak: 0, q, at: Date.now() } }); return q
  },
  quit() { set({ active: null }) },
}))
export const gameName = (g: BrainGame) => BRAIN_GAMES.find((x) => x.id === g)?.name ?? g
