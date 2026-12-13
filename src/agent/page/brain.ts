/** Brain practice in plain language: start a game, answer by typing, ask for harder or easier. Only active while a game is running. */
import { BRAIN_GAMES, type BrainGame } from '@/brain/engine'
import { useBrain } from '@/brain/store'
import type { Reply } from '../dialogue'

type Run = (action: string, params: unknown) => Promise<Reply>
const NAMES: [RegExp, BrainGame][] = [[/\b(?:mental )?(?:math|maths|arithmetic|calculation)\b/, 'math'], [/\b(?:digit|number) (?:memory|span)\b|\bmemory (?:game|test)\b|\bremember(?:ing)? (?:digits|numbers)\b/, 'digits'], [/\b(?:number |pattern |sequence )(?:patterns?|series|sequences?)\b|\bpatterns?\b|\bsequences?\b/, 'series'], [/\bodd one out\b|\bwhich (?:one )?does not belong\b/, 'odd']]

export async function brainFlow(t: string, run: Run): Promise<Reply | null> {
  const B = useBrain.getState(); let m: RegExpExecArray | null
  if (/^(?:show|what(?:'s| is)|how (?:am i|is) (?:my|doing in)) ?(?:my )?(?:brain (?:training|game|games)|mind games?)(?: progress| results| stats)?$|^(?:brain (?:training|game) )?(?:progress|results|stats)$/.test(t) && /brain|mind/.test(t)) return run('getBrainTrainingProgress', {})
  if (B.active) {
    if (/^(?:stop|quit|end|exit|cancel)(?: (?:the )?(?:game|brain game|training|session))?$|^i(?:'m| am)? (?:done|finished)$/.test(t)) { B.quit(); return { text: 'Stopped. That unfinished session was not saved.', ok: true, source: 'local' } }
    if (/^(?:give me |make it |can i have |i want |try )?(?:a )?(?:harder|tougher|more difficult)(?: one)?$/.test(t)) return run('getBrainChallenge', { change: 'harder' })
    if (/^(?:give me |make it |can i have |i want |try )?(?:an? )?(?:easier|simpler)(?: one)?$/.test(t)) return run('getBrainChallenge', { change: 'easier' })
    if (/^(?:repeat|again|what(?:'s| was| is) the question|show (?:the )?question|next|hint)$/.test(t)) { const r = await run('getBrainChallenge', {}); return /^hint$/.test(t) ? { ...r, text: `Hint: ${B.active.q.hint}\n\n${r.text}` } : r }
    if ((m = /^(?:(?:the )?answer is |it(?:'s| is) |i think (?:it(?:'s| is) )?|is it )?(-?\d{1,12})$/.exec(t))) return run('submitBrainAnswer', { answer: m[1] })
    return null
  }
  if ((m = /^(?:let(?:'s| us) (?:play|do|try)|(?:i want to |i wanna |can i |could i )?(?:play|start|try|do)|give me|start)(?: me)? (?:a |an |some |the )?(?:game of |round of |quick )?(.+)$/.exec(t))) {
    const what = m[1]
    if (/\bbrain (?:game|training|exercise|puzzle)s?\b|\bmind games?\b/.test(what)) {
      await B.load(); const counts = BRAIN_GAMES.map((g) => ({ g: g.id, n: B.sessions.filter((s) => s.game === g.id).length })).sort((a, b) => a.n - b.n)
      return run('startBrainGame', { game: counts[0].g })
    }
    const hit = NAMES.find(([re]) => re.test(what)); if (hit && !/\b(?:song|music|video|chess|sudoku)\b/.test(what)) return run('startBrainGame', { game: hit[1] })
  }
  return null
}
