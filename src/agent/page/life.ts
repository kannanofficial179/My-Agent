/**
 * Plain-language commands for rules and routines. Every branch ends in a registered, validated action; a name that matches no
 * stored rule or routine falls through to the other flows (so "mark the report done" still reaches tasks).
 */
import { matchScore } from '../actions/util'
import { useLife } from '@/life/store'
import type { Reply } from '../dialogue'
import type { PageContext } from './context'

type Run = (action: string, params: unknown) => Promise<Reply>
const say = (text: string, ok = true, extra: Partial<Reply> = {}): Reply => ({ text, ok, source: 'local', ...extra })
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const strip = (s: string) => s.replace(/^(?:my|the|a|an)\s+/, '').replace(/\s+(?:rule|routine)$/, '').trim()

/** "6 pm", "6:30am", "18:00", "6" with am/pm → "HH:MM"; null when no clock time is in the text. */
export function clock(s: string): string | null {
  const m = /\b(?:at |to |by )?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/i.exec(s)
  if (!m) return null
  let h = Number(m[1]); const min = Number(m[2] ?? 0); const ap = m[3]?.toLowerCase()[0]
  if (min > 59 || h > 24 || (!ap && !m[2] && h > 12 && h !== 24)) return null
  if (!ap && !m[2]) return null                   // a bare number is not a time
  if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0
  return h > 23 ? null : `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}
const PART_TIME: Record<string, string> = { morning: '07:00', afternoon: '14:00', evening: '19:00', night: '21:30' }

const hasRule = (q: string) => useLife.getState().rules.some((r) => matchScore(r.title, q) > 0)
const hasRoutine = (q: string) => useLife.getState().routines.some((r) => matchScore(r.name, q) > 0)

export async function lifeFlow(t: string, page: PageContext, run: Run): Promise<Reply | null> {
  const L = useLife.getState()
  if (!L.loaded) await L.load()
  let m: RegExpExecArray | null

  // ---- rules
  if ((m = /^(?:create|add|make|set up|start|save)(?: me)?(?: a| an| new)? (.+?) rule$/.exec(t)) && !/^(?:new|personal)$/.test(m[1])) return run('createRule', { title: cap(m[1].replace(/^(?:a|an|the)\s+/, '')) })
  if ((m = /^(?:create|add|make)(?: a| an)? (?:new )?rule(?: (?:called|named|for|:))? (.+)$/.exec(t))) return run('createRule', { title: cap(m[1]) })
  if ((m = /^remind me not to (.+)$/.exec(t))) return run('createRule', { title: `Don’t ${m[1]}` })
  if ((m = /^(.+?) rule (?:create|add|podu|pannu)(?:nga)?$/.exec(t))) return run('createRule', { title: cap(strip(m[1])) })
  if (/^(?:how consistent|how (?:well )?(?:was|am|did) i).{0,30}rules?(?: this week| today| lately| recently)?$/.test(t) || /^(?:show|list|what are)(?: me)? (?:all )?(?:my )?(?:active )?rules$/.test(t)) return run('getRules', { status: 'active' })
  if (/^(?:show|list|which|what)(?: me)? (?:are )?(?:my )?(?:most )?(?:frequently |often )?missed rules$/.test(t) || /^(?:which|what) rules (?:do i|did i) (?:miss|break)(?: most| often)?$/.test(t)) return run('getRules', { status: 'active', missed: true })
  if ((m = /^pause (?:my )?(.+?) rule(?: for (\d+|a|one|two|three|four|five|six|seven) days?)?$/.exec(t))) {
    const n = m[2] ? ({ a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 } as Record<string, number>)[m[2]] ?? Number(m[2]) : undefined
    return run('pauseRule', { query: m[1], days: n })
  }
  if ((m = /^(?:resume|unpause|restart) (?:my )?(.+?) rule$/.exec(t))) return run('pauseRule', { query: m[1], resume: true })
  if ((m = /^(?:i )?(?:followed|kept|stuck to|did) (?:my |the )?(.+?) rule(?: today)?$/.exec(t)) || (m = /^mark (?:my |the )?(.+?) rule (?:as )?(followed|done|complete|completed)$/.exec(t))) return run('completeRule', { query: m[1], status: 'followed' })
  if ((m = /^(?:i )?(?:broke|missed|failed) (?:my |the )?(.+?) rule(?: today)?$/.exec(t)) || (m = /^mark (?:my |the )?(.+?) rule (?:as )?missed$/.exec(t))) return run('completeRule', { query: m[1], status: 'missed' })
  if ((m = /^skip (?:my |the )?(.+?) rule(?: today)?(?: because (.+))?$/.exec(t))) return run('completeRule', { query: m[1], status: 'skipped', reason: m[2] })
  if ((m = /^(?:delete|remove) (?:my |the )?(.+?) rule$/.exec(t))) return run('deleteRule', { query: m[1] })
  if ((m = /^(?:show|what is|how is) (?:my |the )?(.+?) rule(?: history| streak)?$/.exec(t)) && hasRule(m[1])) return run('getRuleHistory', { query: m[1] })
  if (page.entity?.type === 'rule') {
    if (/^(?:i )?(?:followed|kept) (?:it|this)(?: today)?$|^mark (?:this|it) (?:as )?(?:followed|done|complete)$/.test(t)) return run('completeRule', { id: page.entity.id, status: 'followed' })
    if (/^(?:i )?(?:broke|missed) (?:it|this)(?: today)?$/.test(t)) return run('completeRule', { id: page.entity.id, status: 'missed' })
    if (/^pause (?:this|it)(?: rule)?$/.test(t)) return run('pauseRule', { id: page.entity.id })
  }

  // ---- routines
  if ((m = /^(?:create|make|set up|build|plan)(?: me)?(?: a| an| my)? (morning|afternoon|evening|night|daily|sunday|monday|tuesday|wednesday|thursday|friday|saturday|weekend) routine$/.exec(t)))
    return say(`I won’t guess what goes in it. Tell me one step and a time, like “add stretching to my ${m[1]} routine at ${PART_TIME[m[1]] ? (PART_TIME[m[1]] === '07:00' ? '6:30 am' : PART_TIME[m[1]] === '14:00' ? '2 pm' : PART_TIME[m[1]] === '19:00' ? '7 pm' : '9:30 pm') : '7 am'}”, and I’ll save it. You can add as many steps as you like.`, true, { chips: [] })
  if ((m = /^(?:add|put) (.+?) (?:to|in|into) (?:my )?(morning|afternoon|evening|night) routine(?: (?:at|for) (.+))?$/.exec(t))) {
    const at = m[3] ? clock(m[3]) : null
    if (m[3] && !at) return say(`I couldn’t read “${m[3]}” as a time. Try “6:30 am” or “18:30”.`, false)
    if (!at) return say(`What time should “${m[1]}” happen in your ${m[2]} routine? For example: “add ${m[1]} to my ${m[2]} routine at ${PART_TIME[m[2]] === '07:00' ? '6:30 am' : '7 pm'}”.`, false)
    return run('createRoutine', { name: cap(m[1]), category: `${cap(m[2])} Routine`, start: at })
  }
  if ((m = /^(?:add|create|make) (?:a |an )?(?:daily )?routine (?:called |named |for )?(.+?) (?:at|for) (.+)$/.exec(t))) { const at = clock(m[2]); return at ? run('createRoutine', { name: cap(m[1]), start: at }) : say(`I couldn’t read “${m[2]}” as a time.`, false) }
  if (/^(?:show|what(?:'s| is| are)?|list)(?: me)?(?: my| the)? (?:today'?s? |daily )?routines?(?: today| for today)?$/.test(t) || /^what(?:'s| is) (?:on )?my (?:routine|schedule) today$/.test(t)) return run('getDailyRoutines', {})
  if (/^(?:what|which) routines did i miss(?: (?:this|last) week| lately| recently)?$/.test(t) || /^(?:show|how were) my routines? (?:this|last) week$/.test(t)) return run('getRoutineHistory', { days: 7 })
  if ((m = /^(?:mark|set) (.+?) (?:as )?(?:complete|completed|done|finished)$/.exec(t)) || (m = /^i (?:did|completed|finished|have done|have completed) (?:my |the )?(.+?)(?: today)?$/.exec(t))) { const q = strip(m[1]); if (hasRoutine(q) && !(/^(?:it|this|that)$/.test(q))) return run('completeRoutine', { query: q }) }
  if ((m = /^(?:undo|unmark) (.+?)(?: (?:routine|completion))?$/.exec(t)) && hasRoutine(strip(m[1]))) return run('completeRoutine', { query: strip(m[1]), undo: true })
  if ((m = /^(?:move|reschedule|shift) (?:my )?(.+?) (?:to|for) (.+)$/.exec(t))) { const q = strip(m[1]); const at = clock(m[2]); if (hasRoutine(q)) return at ? run('rescheduleRoutine', { query: q, start: at }) : say(`I couldn’t read “${m[2]}” as a time.`, false) }
  if ((m = /^(?:skip) (?:my )?(.+?)(?: today)?$/.exec(t)) && hasRoutine(strip(m[1]))) return run('skipRoutine', { query: strip(m[1]) })
  if ((m = /^i (?:missed|skipped|couldn'?t do|didn'?t do|forgot) (?:my )?(.+?)(?: today)?$/.exec(t))) {
    const q = strip(m[1]); const r = useLife.getState().routines.find((x) => matchScore(x.name, q) > 0)
    if (r) return say(`Your ${r.name.toLowerCase()} wasn’t completed today. Would you like to reschedule it for this evening?`, true, { chips: [`Move ${r.name} to 6 PM`, 'No, leave it'] })
  }
  if (page.entity?.type === 'routine') {
    const e = page.entity
    if ((m = /^add (.+?) to (?:this|the) routine$/.exec(t))) { const row = useLife.getState().routines.find((r) => r.id === e.id); if (row) return run('updateRoutine', { id: e.id, description: `${row.description ? `${row.description}\n` : ''}${cap(m[1])}` }) }
    if ((m = /^(?:move|reschedule) (?:it|this)(?: routine)? to (.+)$/.exec(t))) { const at = clock(m[1]); return at ? run('rescheduleRoutine', { id: e.id, start: at }) : say(`I couldn’t read “${m[1]}” as a time.`, false) }
    if (/^(?:mark )?(?:this|it)(?: routine)?(?: as)? (?:done|complete|completed)$|^i (?:did|finished) (?:it|this)$/.test(t)) return run('completeRoutine', { id: e.id })
    if (/^skip (?:this|it)(?: routine)?(?: today)?$/.test(t)) return run('skipRoutine', { id: e.id })
  }
  return null
}
