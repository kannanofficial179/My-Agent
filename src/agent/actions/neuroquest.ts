import { z } from 'zod'
import { dayKey } from '@/db/db'
import { setGameRequest } from '../bridges'
import { currentPath, go } from '../nav'
import { currentDailyStreak, loadProfile, skillLevel } from '@/games/neuroquest/profile'
import { MODE_INFO, MODES, LEVELS, SKILLS, SKILL_INFO } from '@/games/neuroquest/types'
import { defineAction, fail, ok } from './types'

const ROUTE = '/g/neuroquest'
const open = async (req: Parameters<typeof setGameRequest>[0]) => {
  setGameRequest(req)
  const there = currentPath() === ROUTE
  const opened = there ? true : await go(ROUTE)
  if (there) window.dispatchEvent(new Event('neuroquest-request'))
  return opened
}

export const startNeuroQuest = defineAction({
  name: 'startNeuroQuest', group: 'games', risk: 'low', description: 'Open NeuroQuest (the Brain Challenge) and start a game: Memory Matrix, Number Logic, Focus Hunter, Pattern Master, Dual Task, or today’s Daily Brain Quest.',
  schema: z.object({ mode: z.enum(MODES as [string, ...string[]]).optional(), level: z.enum(LEVELS as [string, ...string[]]).optional(), timed: z.boolean().optional(), daily: z.boolean().optional() }),
  async run(p) {
    const prof = await loadProfile(), today = dayKey()
    if (p.daily && prof.daily.done[today]) {
      const d = prof.daily.done[today]
      await open({ gameId: 'neuroquest', view: 'dash' })
      return ok(`You already finished today’s Brain Quest: ${d.score} points at ${Math.round(d.accuracy * 100)}% accuracy. I opened your progress. A new quest arrives tomorrow.`, { card: { kind: 'game', title: 'NeuroQuest', link: ROUTE, tone: 'ok' } })
    }
    const opened = await open({ gameId: 'neuroquest', mode: p.mode, level: p.level, timed: p.timed, daily: p.daily })
    if (!opened) return fail('I couldn’t open NeuroQuest.')
    const what = p.daily ? 'today’s Daily Brain Quest' : p.mode ? `${MODE_INFO[p.mode as keyof typeof MODE_INFO].name}${p.level ? ` on ${p.level}` : ''}${p.timed === false ? ', untimed' : p.timed ? ', timed' : ''}` : 'NeuroQuest'
    return ok(`Starting ${what}. Good luck!`, { data: { mode: p.mode ?? null }, card: { kind: 'game', title: 'NeuroQuest', link: ROUTE, tone: 'ok' } })
  },
  verify: () => currentPath() === ROUTE,
})

export const continueNeuroQuest = defineAction({
  name: 'continueNeuroQuest', group: 'games', risk: 'low', description: 'Continue the unfinished NeuroQuest challenge where it was left (it restarts at the beginning of the current round).',
  schema: z.object({}),
  async run() {
    const { getSave } = await import('@/db/games'); const s = await getSave('neuroquest')
    if (!s || s.status !== 'active') return fail('You have no unfinished NeuroQuest challenge. Say “start brain training” for a new one.')
    return (await open({ gameId: 'neuroquest', view: 'continue' })) ? ok('Continuing your last challenge from the start of the round you were on.', { card: { kind: 'game', title: 'Resume NeuroQuest', link: ROUTE, tone: 'ok' } }) : fail('I couldn’t open NeuroQuest.')
  },
  verify: () => currentPath() === ROUTE,
})

export const showNeuroQuestProgress = defineAction({
  name: 'showNeuroQuestProgress', group: 'games', risk: 'low', description: 'Show your NeuroQuest results: sessions played, game-performance score per skill and the daily streak. These describe game performance only.',
  schema: z.object({}),
  async run() {
    const p = await loadProfile()
    await open({ gameId: 'neuroquest', view: 'dash' })
    if (!p.sessions.length) return ok('You have not finished a NeuroQuest challenge yet, so there is nothing to show. I opened the game so you can start one.', { card: { kind: 'game', title: 'NeuroQuest', link: ROUTE, tone: 'info' } })
    const lines = SKILLS.map((s) => { const k = skillLevel(p, s); return k.value === null ? null : `• ${SKILL_INFO[s]}: ${k.value}/100 (${k.samples} session${k.samples === 1 ? '' : 's'})` }).filter(Boolean)
    const streak = currentDailyStreak(p)
    return ok(`NeuroQuest so far: ${p.sessions.length} challenge${p.sessions.length === 1 ? '' : 's'} finished, daily streak ${streak}.\n${lines.join('\n')}\nThese are scores from the games, not clinical measurements.`, { card: { kind: 'game', title: 'NeuroQuest progress', link: ROUTE, tone: 'ok' } })
  },
})
export const NEUROQUEST_ACTIONS = [startNeuroQuest, continueNeuroQuest, showNeuroQuestProgress]
