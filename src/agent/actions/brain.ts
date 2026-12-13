/** Brain practice through Bobo: start a game, get the current question, answer it, and see real progress. Levels adapt; results are saved only when a session finishes. */
import { z } from 'zod'
import { BRAIN_GAMES, type BrainGame } from '@/brain/engine'
import { SESSION_LEN, gameName, useBrain, type BrainSession } from '@/brain/store'
import { defineAction, fail, ok } from './types'

const game = z.enum(BRAIN_GAMES.map((g) => g.id) as [BrainGame, ...BrainGame[]])
const B = () => useBrain.getState()
const ensure = async () => { if (!B().loaded) await B().load() }
const ask = (n: number) => { const a = B().active!; return `Question ${n} of ${SESSION_LEN} · level ${a.level}\n${a.q.prompt}` }
const summary = (s: BrainSession) => {
  const pct = Math.round(s.correct / s.total * 100); const move = s.levelEnd > s.levelStart ? `Difficulty rose from ${s.levelStart} to ${s.levelEnd}.` : s.levelEnd < s.levelStart ? `Difficulty eased from ${s.levelStart} to ${s.levelEnd}.` : `Difficulty stays at ${s.levelEnd}.`
  return `${gameName(s.game)} done: ${s.correct} of ${s.total} right (${pct}%), about ${(s.avgMs / 1000).toFixed(1)} s each. ${move} This is practice feedback, not a measure of intelligence.`
}

export const startBrainGame = defineAction({
  name: 'startBrainGame', group: 'games', risk: 'low', description: 'Start a short brain-training game (mental math, digit memory, number patterns, odd one out). Difficulty adapts to how you are doing; you can ask for harder or easier.',
  schema: z.object({ game, level: z.number().int().min(1).max(10).optional() }),
  async run(p) { await ensure(); B().start(p.game, p.level, { reverse: true }); const a = B().active!; return ok(`${gameName(p.game)}: ${SESSION_LEN} questions, starting at level ${a.level}. Say “harder”, “easier” or “stop” any time.\n\n${ask(1)}`, { data: { game: p.game, level: a.level } }) },
  verify: async () => !!B().active,
})
export const getBrainChallenge = defineAction({
  name: 'getBrainChallenge', group: 'games', risk: 'low', description: 'Show the current brain-game question again, or change its difficulty (harder / easier).',
  schema: z.object({ change: z.enum(['harder', 'easier']).optional() }),
  async run(p) {
    const a = B().active; if (!a) return fail('No brain game is running. Say “play mental math” to start one.')
    if (p.change) { if ((p.change === 'harder' && a.level >= 10) || (p.change === 'easier' && a.level <= 1)) return ok(`Already at the ${p.change === 'harder' ? 'hardest' : 'easiest'} level.\n\n${ask(a.asked + 1)}`); B().shift(p.change === 'harder' ? 1 : -1) }
    return ok(`${p.change ? `Level ${B().active!.level}. ` : ''}${ask(B().active!.asked + 1)}`, { data: { level: B().active!.level } })
  },
})
export const submitBrainAnswer = defineAction({
  name: 'submitBrainAnswer', group: 'games', risk: 'low', description: 'Answer the current brain-game question.',
  schema: z.object({ answer: z.string().min(1).max(40) }),
  async run(p) {
    if (!B().active) return fail('No brain game is running. Say “play mental math” to start one.')
    try {
      const r = await B().answer(p.answer); const verdict = r.correct ? 'Correct.' : `Not quite. The answer was ${r.expected}.`
      if (r.done) return ok(`${verdict}\n\n${summary(r.done)}`, { data: { sessionId: r.done.id } })
      return ok(`${verdict}\n\n${ask(B().active!.asked + 1)}`, { data: { correct: r.correct } })
    } catch (e) { return fail(e instanceof Error ? e.message : 'That could not be saved.') }
  },
})
export const getBrainTrainingProgress = defineAction({
  name: 'getBrainTrainingProgress', group: 'games', risk: 'low', description: 'Show recorded brain-training results: sessions, accuracy and current level per game.',
  schema: z.object({}),
  async run() {
    await ensure(); const all = B().sessions; if (!all.length) return ok('No brain-training sessions are recorded yet. Say “play mental math” to try one.')
    const lines = BRAIN_GAMES.map((g) => { const s = all.filter((x) => x.game === g.id); if (!s.length) return `${g.name}: not played yet`; const r = s.reduce((t, x) => t + x.correct, 0), n = s.reduce((t, x) => t + x.total, 0); return `${g.name}: ${s.length} session${s.length === 1 ? '' : 's'}, ${Math.round(r / n * 100)}% right, now at level ${B().levelFor(g.id)}` })
    return ok(`Your brain-training so far:\n${lines.map((l) => `• ${l}`).join('\n')}\nThese are practice results only.`, { data: { sessions: all.length } })
  },
})
export const BRAIN_ACTIONS = [startBrainGame, getBrainChallenge, submitBrainAnswer, getBrainTrainingProgress]
