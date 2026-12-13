/** Life guidance and research in plain language. Guidance asks one question at a time and never saves anything before it is agreed. */
import { AREAS, AREA_IDS, areaLabel, detectArea, parseMinutes } from '@/guidance/logic'
import { researchPrefs } from '@/research/prefs'
import { usePlans } from '@/guidance/store'
import { hasFreshVideos } from '../actions/research'
import { loadContext, patchContext } from '../context'
import type { Reply } from '../dialogue'
import type { PageContext } from './context'

type Run = (action: string, params: unknown) => Promise<Reply>
const say = (text: string, ok = true, extra: Partial<Reply> = {}): Reply => ({ text, ok, source: 'local', ...extra })
const FRESH = 30 * 60_000
const ORD: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, '1st': 1, '2nd': 2, '3rd': 3, '4th': 4, '5th': 5 }
const nth = (w: string) => ORD[w] ?? (/^\d+$/.test(w) ? Number(w) : 0)
const AREA_CHIPS = ['Health', 'Discipline', 'Study', 'Career', 'Money', 'Confidence']

const askMinutes = (area: string) => say(`Good place to start: ${area.toLowerCase()}. To keep this realistic, how much time can you give it each day? For example “20 minutes”. Smaller is fine.`, true, { chips: ['15 minutes', '30 minutes', '1 hour'] })
const askArea = () => say('I’d like to make this practical, not just motivating. What do you want to change first? Pick one, or tell me in your own words.', true, { chips: AREA_CHIPS })

/** Answers to a question guidance asked, so "30 minutes" means the plan being built. */
export async function guidanceAnswer(t: string, run: Run): Promise<Reply | null> {
  const ctx = await loadContext(); const g = ctx.guidanceAsk; if (!g) return null
  // a plan was just drafted and is waiting for yes or no: that question wins, and this one is finished
  if (ctx.offer?.action === 'updateLifePlan') { await patchContext({ guidanceAsk: undefined }); return null }
  if (Date.now() - g.at > FRESH) { await patchContext({ guidanceAsk: undefined }); return null }
  if (/^(?:no|cancel|never ?mind|stop|forget it|not now|later)$/.test(t)) { await patchContext({ guidanceAsk: undefined }); return say('Okay. Nothing was saved. Come back whenever you’d like to start.') }
  const COMMAND = /^(?:show|open|play|add|create|make|remind|search|go|start|pause|delete|move|what|how|why|when|who|set|turn)\b/
  if (g.step === 'area') {
    const byLabel = AREA_IDS.find((a) => areaLabel(a).toLowerCase() === t || (t === 'money' && a === 'finance') || (t === 'study' && a === 'education'))
    const area = byLabel ?? detectArea(t); if (!area && COMMAND.test(t)) { await patchContext({ guidanceAsk: undefined }); return null }
    if (!area) return say('I couldn’t tell which area that is. Choose one of these, or say a few words about it.', false, { chips: AREA_CHIPS })
    await patchContext({ guidanceAsk: { step: 'minutes', area, goal: byLabel ? g.goal : t, at: Date.now() } }); return askMinutes(areaLabel(area))
  }
  const minutes = parseMinutes(t)
  if (!minutes && COMMAND.test(t)) { await patchContext({ guidanceAsk: undefined }); return null }
  if (!minutes) return say('How many minutes a day can you realistically spare? A number like 20 is enough.', false, { chips: ['15 minutes', '30 minutes', '1 hour'] })
  await patchContext({ guidanceAsk: undefined })
  return run('createLifePlan', { area: g.area, goal: g.goal.slice(0, 300), minutesPerDay: minutes })
}

export async function guidanceFlow(t: string, _page: PageContext, run: Run): Promise<Reply | null> {
  let m: RegExpExecArray | null
  const start = /\b(?:start(?:ing)? (?:a )?new life|start over|fresh start|change my life|turn my life around|rebuild my life|guide me)\b/.test(t)
  if (start || (m = /^(?:i want to|i wanna|help me|i need to) (?:become|be|get|build|improve|stop|start|fix|manage)\b.*$/.exec(t)) && detectArea(t)) {
    if (/^(?:how|what|why|when|where)\b.*\b(?:chess|opening|song|weather|recipe)\b/.test(t)) return null
    const area = detectArea(t)
    if (area && !(start && !/\b(?:health|disciplin|study|career|money|confiden|habit|productiv)/.test(t))) { await patchContext({ guidanceAsk: { step: 'minutes', area, goal: t, at: Date.now() } }); return askMinutes(areaLabel(area)) }
    await patchContext({ guidanceAsk: { step: 'area', goal: t, at: Date.now() } }); return askArea()
  }
  if (/^(?:show|open|what(?:'s| is)) (?:me )?(?:my )?(?:current )?(?:life )?plan$/.test(t)) return run('getLifePlan', {})
  if (/^(?:i (?:have )?(?:completed|finished|done) (?:my )?(?:first|1st|second|2nd|third|3rd|fourth|4th|whole|full)? ?(?:week|plan)|(?:review|check) my (?:progress|week|plan)|how am i doing|how was my week)$/.test(t)) return run('reviewPersonalProgress', { days: 7 })
  if ((m = /^mark week (\d) (?:as )?(?:done|complete|completed)(?: on my plan)?$/.exec(t))) return run('updateLifePlan', { doneWeek: Number(m[1]) })
  if ((m = /^(?:apply|create|add) (?:the )?(?:week (\d) )?(?:routines?|plan)(?: and rules?)?(?: from my plan)?(?: now)?$/.exec(t)) && usePlans.getState().plans.length) return run('updateLifePlan', { apply: true, week: m[1] ? Number(m[1]) : 1 })
  if ((m = /^(?:build|make|create|generate|give me)(?: me)?(?: a)? learning (?:path|plan) (?:for|on|about) (.+)$/.exec(t))) return run('generateLearningPath', { topic: m[1] })
  if (/^(?:find|show)(?: me)? (?:some )?(?:videos|resources|articles)(?: for (?:this|my plan))?$/.test(t)) { const p = usePlans.getState().current(); if (p) return run('generateLearningPath', { topic: p.topics[0] }) }
  void AREAS
  return null
}

const NOT_WEB = /\b(notes?|tasks?|reminders?|alarms?|songs?|music|playlist|tracks?|videos?|movies?|mail|emails?|calendar|events?|rules?|routines?|profiles?|people)\b/
const LEARNING = /\b(learn|improve|tutorial|beginner|how to|skills?|disciplin\w*|confiden\w*|communicat\w*|financ\w*|money|routine|habit|study|studying|guide|logical|thinking|productiv\w*|time)\b/
export async function researchFlow(t: string, _page: PageContext, run: Run): Promise<Reply | null> {
  let m: RegExpExecArray | null
  // with research off, the older consent-based web search answers these
  if (researchPrefs().enabled && (m = /^(?:search(?: the web| online)?(?: for)?|research|look up|google|find out(?: about)?|what do (?:the )?sources say about|latest news (?:on|about)) (.+)$/.exec(t)) && !NOT_WEB.test(m[1])) return run('searchWeb', { query: m[1], ...(/^latest news/.test(t) ? { recent: true } : {}) })
  if (/^compare (?:the |those |these )?sources$|^do the sources agree$/.test(t)) return run('compareSources', {})
  if (/^(?:show|list|open) (?:me )?(?:the |those |your )?sources$|^what (?:are )?(?:your|the) sources$/.test(t)) return run('getResearchSources', {})
  if (/^summari[sz]e (?:that|this|the research|it)$/.test(t)) return run('summarizeResearch', {})
  if ((m = /^(?:find|show|get|suggest)(?: me)?(?: some)?(?: (?:good|best|beginner[- ]friendly|learning|tutorial|helpful))* (?:videos?|tutorials?) (?:on|about|to|for|that (?:help|teach)(?: me)?(?: to)?) (.+)$/.exec(t)) && LEARNING.test(t) && !/\b(songs?|music|movies?|trailers?)\b/.test(t)) return run('searchYouTubeVideos', { topic: m[1] })
  if ((m = /^show me a (?:good |simple |beginner )?(.+?) tutorial$/.exec(t))) return run('searchYouTubeVideos', { topic: `${m[1]} tutorial` })
  if (hasFreshVideos()) {
    if ((m = /^(?:play|open|watch) (?:the )?(first|second|third|fourth|fifth|\d+(?:st|nd|rd|th)?)(?: one| video)?$/.exec(t)) && nth(m[1])) return run('playLearningVideo', { index: nth(m[1]) })
    if ((m = /^(?:save|keep|add) (?:the )?(first|second|third|fourth|fifth|\d+(?:st|nd|rd|th)?)(?: one| video)?(?: to (?:my )?(.+?))?$/.exec(t)) && nth(m[1])) return run('saveLearningVideo', { index: nth(m[1]), collection: m[2]?.replace(/ (?:collection|list)$/, '') })
    if ((m = /^(?:tell me about|details (?:of|for)|what is) (?:the )?(first|second|third|fourth|fifth|\d+(?:st|nd|rd|th)?)(?: one| video)?$/.exec(t)) && nth(m[1])) return run('getVideoDetails', { index: nth(m[1]) })
    if (/^(?:more|show more|search again)(?: videos| results)?$/.test(t)) return say('Which topic? Ask “find videos about …” again and I’ll fetch another page.', false)
  }
  if ((m = /^(?:create|make|start)(?: a| an)? learning collection(?: called| named| for)? (.+)$/.exec(t))) return run('createLearningCollection', { name: m[1].replace(/^[a-z]/, (c) => c.toUpperCase()) })
  return null
}
