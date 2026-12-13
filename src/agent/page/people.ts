/** Plain-language commands about people profiles. Pronouns stand for whoever is open or was just discussed; if that is unclear, it asks. */
import { usePeople } from '@/people/store'
import { isManipulative } from '@/people/logic'
import type { Reply } from '../dialogue'
import type { PageContext } from './context'

type Run = (action: string, params: unknown) => Promise<Reply>
const PRONOUN = /^(?:him|her|them|he|she|they|this person|that person|this one|that one)$/
const cap = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase())
const who = (w: string) => (PRONOUN.test(w) ? {} : { query: w.replace(/'s$/, '') })

export async function peopleFlow(t: string, page: PageContext, run: Run): Promise<Reply | null> {
  const P = usePeople.getState(); if (!P.loaded) await P.load()
  let m: RegExpExecArray | null
  const person = page.entity?.type === 'person' ? { id: page.entity.id } : null
  const ref = (w: string) => (PRONOUN.test(w) && person ? person : who(w))

  if ((m = /^(?:create|add|make|start|save)(?: a| an| new)? (?:person )?profile (?:for|of|about) (.+?)(?: as (?:my |a |an )?(friend|family|colleague|manager|partner|mentor|boss))?$/.exec(t))) return run('createPersonProfile', { name: cap(m[1]), relationship: m[2] ? cap(m[2] === 'boss' ? 'manager' : m[2]) : undefined })
  if ((m = /^(?:add) (.+?) (?:to|in) (?:my )?(?:people|profiles)(?: as (?:my |a |an )?(friend|family|colleague|manager|partner|mentor))?$/.exec(t))) return run('createPersonProfile', { name: cap(m[1]), relationship: m[2] ? cap(m[2]) : undefined })
  if (/^(?:show|list|open)(?: me)? (?:all )?(?:my )?(?:people|person)(?: profiles)?$|^(?:who|which people) (?:do i have|have i saved)(?: profiles for)?$/.test(t)) return run('getPersonProfiles', {})
  if ((m = /^(?:show|open|tell me about|what do i know about) (?:the )?(?:profile (?:for|of) )?(.+?)(?:'s profile)?$/.exec(t)) && !PRONOUN.test(m[1]) && P.find(m[1].replace(/'s$/, '')).length) return run('getPersonProfiles', { query: m[1].replace(/'s$/, '') })

  if (/\bmanipulat|\bgaslight|\bguilt[- ]?trip|\bcontrol (?:him|her|them)\b|\bforce (?:him|her|them)\b/.test(t) && isManipulative(t)) return run('getCommunicationGuidance', { request: t })

  if ((m = /^(?:how (?:should|do|can|could) i|how to) (?:communicate|talk|speak|deal|approach|handle|work) (?:with|to) (.+?)$/.exec(t)) || (m = /^how (?:should|do|can) i handle (.+?)$/.exec(t))) { if (PRONOUN.test(m[1]) || P.find(m[1]).length) return run('getCommunicationGuidance', { ...ref(m[1]) }) }
  if ((m = /^(?:help me )?(?:prepare|get ready|plan)(?: for)?(?: a| an| my)? (?:difficult|hard|tough|serious|important) (?:conversation|talk|discussion)(?: with (.+?))?$/.exec(t)) || (m = /^how (?:should|do|can) i (?:handle|approach|have|start) (?:a |the )?(?:difficult|hard|tough) (?:conversation|talk)(?: with (.+?))?$/.exec(t))) return run('getCommunicationGuidance', { ...(m[1] ? ref(m[1]) : {}), topic: 'difficult' })
  if ((m = /^how (?:should|do|can) i (?:give|share) (?:feedback|criticism)(?: to| with) (.+?)$/.exec(t))) return run('getCommunicationGuidance', { ...ref(m[1]), topic: 'feedback' })
  if ((m = /^how (?:should|do|can) i (?:ask|request) (.+?) (?:for|to) .+$/.exec(t)) && (PRONOUN.test(m[1]) || P.find(m[1]).length)) return run('getCommunicationGuidance', { ...ref(m[1]), topic: 'ask' })
  if ((m = /^what does (.+?) (?:prefer|like|dislike|appreciate)$/.exec(t))) return run('getPersonProfiles', { ...ref(m[1]) })
  if ((m = /^update (his|her|their|.+?'s) (communication|appreciates?|dislikes?|boundar(?:y|ies)|interests?)(?: preferences?)?(?: (?:to|with|:) (.+))?$/.exec(t))) {
    const field = m[2].startsWith('comm') ? 'communication' : m[2].startsWith('apprec') ? 'appreciates' : m[2].startsWith('dislike') ? 'dislikes' : m[2].startsWith('bound') ? 'boundaries' : 'interests'
    const w = /^(?:his|her|their)$/.test(m[1]) ? 'him' : m[1].replace(/'s$/, '')
    return run('updatePersonProfile', { ...ref(w), field, value: m[3] })
  }
  if ((m = /^(.+?) (?:prefers|likes|appreciates|dislikes|hates) (.+)$/.exec(t)) && P.find(m[1]).length === 1) {
    const field = /\b(?:dislikes|hates)\b/.test(t) ? 'dislikes' : /\bprefers\b/.test(t) ? 'communication' : 'appreciates'
    return run('updatePersonProfile', { query: m[1], field, value: m[2] })
  }
  if ((m = /^(?:delete|remove) (?:the )?(?:profile (?:for|of) )?(.+?)(?:'s profile)?$/.exec(t)) && !/\b(?:rule|routine|task|note|playlist|song|video|reminder|alarm)\b/.test(t) && (PRONOUN.test(m[1]) ? !!person : P.find(m[1].replace(/'s$/, '')).length > 0)) return run('deletePersonProfile', { ...ref(m[1].replace(/'s$/, '')) })
  return null
}
