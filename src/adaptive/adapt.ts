/** AdaptiveDecisionEngine: what learned preferences may change. It shapes answers and suggestions; it never starts anything outside Hobbay. */
import { listGames } from '@/db/db'
import { allowance, buildStyle, choose, type Choice } from './chessStyle'
import type { InfoLine } from '@/engine/uci'
import { usable } from './infer'
import { loadLearning, patchLearning, useLearning } from './store'
import type { Preference } from './types'

const active = () => (useLearning.getState().settings.mode === 'observe' ? [] : useLearning.getState().preferences.filter(usable))
/** A line for summaries and browser tasks. Empty in Observe only. */
export function styleHints(): string {
  const p = active(), val = (a: string) => p.find((x) => x.attribute === a)?.value, out: string[] = []
  const lang = val('language'), depth = val('depth'); if (lang) out.push(`write in ${lang} unless asked otherwise`); if (depth) out.push(depth === 'Short' ? 'keep it short' : /detail/i.test(depth) ? 'include useful detail' : `level of detail: ${depth}`)
  return out.length ? `The person's preferences: ${out.join('; ')}.` : ''
}
const liked = (p: Preference) => p.attribute.startsWith('topic:') && !/skip|not interested/i.test(p.value)
export const interests = (adapter?: string) => active().filter((p) => liked(p) && (!adapter || p.adapter === adapter)).map((p) => p.attribute.slice(6)).filter((x, i, a) => a.indexOf(x) === i)
export const avoided = () => useLearning.getState().preferences.filter((p) => p.attribute.startsWith('topic:') && p.origin !== 'rejected' && /skip|not interested/i.test(p.value) && (p.origin !== 'inferred' || usable(p))).map((p) => p.attribute.slice(6))

/** Prepares Play Like Me. Refuses, with the reason, when there is too little to imitate. */
export async function chessPlayer(): Promise<{ pick(fen: string, lines: InfoLine[]): Choice | null; games: number } | string> {
  await loadLearning(); const s = useLearning.getState()
  if (s.reviews.length < 3) return `I have studied ${s.reviews.length} of your chess games and need at least 3 before I can play like you. Say “learn how I play chess”, then finish a few games.`
  const style = buildStyle(s.reviews, await listGames()), said = Object.fromEntries(s.preferences.filter((p) => p.origin === 'confirmed' || p.origin === 'corrected').map((p) => [p.attribute, p.value])), allow = allowance(s.settings.growth, s.settings.playedLikeMe)
  return { games: s.reviews.length, pick: (fen, lines) => choose(fen, lines, style, allow, said) }
}
/** Counts a finished Play Like Me game, which is what Gradual improvement moves on. */
export const finishedLikeMe = () => patchLearning({ playedLikeMe: useLearning.getState().settings.playedLikeMe + 1 })
