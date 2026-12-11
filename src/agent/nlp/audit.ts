/**
 * "Optimize now", "analyze whole app", "app-a check pannu", "ஆப்பை சோதிக்கவும்" all mean one thing: audit the app.
 * Follow-ups about the checklist are read here too. Pure text in, meaning out.
 */
import { distance } from './fuzzy'

export type Which = { n: number[] } | { priority: 'critical' | 'high' | 'medium' | 'low' } | { lowRisk: true } | 'all' | 'that' | 'selected'
export type AuditCommand =
  | { kind: 'audit' }
  | { kind: 'run'; which: Which }
  | { kind: 'skip'; which: Which }
  | { kind: 'module'; module: string }
  | { kind: 'continue' | 'wrong' | 'retry' | 'remaining' | 'undo' | 'cancel' | 'show' | 'fixed' | 'compare' | 'yesterday' | 'approve' | 'deny' | 'health' | 'watch' }
/** `sure`: the words name the audit, so they mean this even if we were talking about something else. */
export type Parsed = { command: AuditCommand; sure: boolean } | null

const WORDS = ['optimize', 'optimise', 'analyze', 'analyse', 'audit', 'application', 'hobbay', 'everything', 'performance', 'improvements', 'problems', 'issues', 'health', 'diagnostics', 'optimization', 'optimisation']
const KEEP = new Set(['chess', 'tissues', 'wealth', 'autumn', 'edit'])
const tidy = (w: string) => {
  if (w.length < 5 || KEEP.has(w) || WORDS.includes(w)) return w
  const max = w.length >= 8 ? 2 : 1
  return WORDS.find((v) => Math.abs(v.length - w.length) <= max && distance(w, v) <= max) ?? w
}

export function normalize(text: string): string {
  return text.toLowerCase().replace(/[!?.,…"“”']+/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\bopti (mize|mise)\b/g, 'opti$1').replace(/\bhob (bay|by)\b|\bhobby app\b/g, 'hobbay')
    .split(' ').map(tidy).join(' ')
    .replace(/^(?:(?:hey|ok|okay|hi) )?(?:bobo )?(?:(?:can|could|will) you )?(?:please )?(?:pls )?/, '')
    .replace(/ (?:please|pls|for me|da|bro)$/g, '')
}

const APP = '(?:(?:the|my|this|our) )?(?:(?:whole|entire|full|complete|total) )?(?:app|application|hobbay)(?: (?:app|application))?'
const AUDIT: RegExp[] = [
  /^(?:optimi[sz]e)(?: (?:now|it|this|everything|all|performance))?(?: now)?$/,
  new RegExp(`^(?:optimi[sz]e|analy[sz]e|audit|check|scan|inspect|diagnose|review|test) ${APP}(?: (?:now|once|fully|completely|health|performance|for (?:bugs|issues|problems|errors)))*$`),
  new RegExp(`^(?:(?:run|do|start|perform) )?(?:(?:a|an|the) )?(?:(?:full|complete) )?(?:(?:app|application|hobbay) )?(?:health check(?: ?up)?|audit|diagnostics?|optimi[sz]ation)(?: (?:now|(?:on|of|for) ${APP}))?$`),
  /^(?:find|check(?: for)?|look for|search for|show me) (?:(?:any|all|the|my) )?(?:app )?(?:bugs|errors in (?:the |my )?app|performance (?:issues|problems)|app (?:issues|problems))(?: (?:and (?:fix|suggest)(?: \w+)?|in (?:the |my |this )?(?:app|application|hobbay)))?$/,
  /^(?:check|analy[sz]e|scan|audit) (?:everything|all(?: of it| things)?)(?: now)?$/,
  /^audit(?: and)?(?: suggest)?(?: improvements)?$|^suggest (?:app )?improvements(?: (?:for|to) (?:the |my )?(?:app|hobbay))?$/,
  /^fix (?:(?:all|the|any) )*(?:available |app )?(?:issues|bugs|problems)(?: in (?:the |my )?app)?$/,
  // Thanglish
  /^(?:(?:full|muzhu|ella) )?(?:app|application|hobbay)(?: ?(?:a|ah|ai|yai|la))?(?: (?:full(?:a|ah)?|muzhusa|ellam))? (?:optimi[sz]e|analy[sz]e|audit|check|scan|sodhi|test)(?: (?:pannu|panu|pannunga|panni paaru|panni sollu))?$/,
  /^(?:(?:app|hobbay) ?(?:a|ah|la)? )?(?:ellam|ellaam|ellathaiyum|full(?:a|ah)) (?:optimi[sz]e|analy[sz]e|check|scan) (?:pannu|panu|pannunga|panni paaru)$/,
  /^(?:(?:app|hobbay) ?(?:a|ah|la)? )?(?:bugs?|problems?|issues?|pirachanai) (?:ethavathu |edhavadhu )?(?:irukk?a+|irukku)(?: ?nu)? (?:paaru|paarunga|check pannu|kandupidi)$/,
  /^optimi[sz]e (?:pannu|panu|pannunga)$/,
  // Tamil script
  /^(?=.*[\u0B80-\u0BFF])(?=.*(?:ஆப்|செயலி|அப்ளிகேஷன்|ஹோபே|app|hobbay|எல்லா))(?=.*(?:சோதி|சரிபார்|செக்|ஆய்வு|பகுப்பாய்|ஆப்டிமைஸ்|மேம்படுத்|check|optimi[sz]e|analy[sz]e)).+$/,
  /^(?:ஆப்டிமைஸ்|optimi[sz]e) (?:பண்ணு|செய்|செய்யவும்|பண்ணுங்க)$/,
]

const ORD: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, '1st': 1, '2nd': 2, '3rd': 3 }
function which(rest: string): Which | null {
  const r = rest.replace(/ (?:tasks?|items?|issues?|ones?|things?|priority(?: ones| tasks| issues)?|only|now)$/g, '').replace(/ (?:tasks?|items?|issues?|ones?|priority)$/g, '').trim()
  if (/^(?:all|everything|all of them|them all|them|all available|available|them all now)$/.test(r)) return 'all'
  if (/^(?:that|this|it)$/.test(r)) return 'that'
  if (/^(?:the )?selected$/.test(r)) return 'selected'
  const p = /^(?:(?:all|the) )*(critical|high|medium|low)(?: priority)?$/.exec(r)?.[1]
  if (p) return { priority: p as 'critical' | 'high' | 'medium' | 'low' }
  const words = r.replace(/\b(?:the|number|no|task|item|and)\b|#|&/g, ' ').split(' ').filter(Boolean)
  const n = words.map((w) => (/^\d{1,2}(?:st|nd|rd|th)?$/.test(w) ? parseInt(w, 10) : ORD[w]))
  // "the first one": "one" is the noun there, not a second number
  const nums = n.length > 1 && words.at(-1) === 'one' ? n.slice(0, -1) : n
  return nums.length && nums.every((x) => x) ? { n: nums as number[] } : null
}

const OPT = '(?:optimi[sz]ation|audit|checklist|app check|health check)'
const MODULES: Record<string, string> = { music: 'Music', playlist: 'Music', streaming: 'Streaming', video: 'Streaming', note: 'Notes', notes: 'Notes', task: 'Tasks', tasks: 'Tasks', sync: 'Account sync', assistant: 'Assistant', bobo: 'Assistant', storage: 'Offline', security: 'Security', settings: 'Settings', progress: 'Progress', games: 'Games', chess: 'Games', plugin: 'Integrations', calendar: 'Home' }

export function parseAudit(text: string): Parsed {
  const t = normalize(text)
  if (!t || t.length > 90) return null
  const sure = (command: AuditCommand): Parsed => ({ command, sure: true })
  const maybe = (command: AuditCommand): Parsed => ({ command, sure: false })
  const about = new RegExp(`^(?:fix|repair|solve) (?:the |my )?(${Object.keys(MODULES).join('|')}) (?:issues?|problems?|bugs?|errors?)$`).exec(t)
  if (about) return sure({ kind: 'module', module: MODULES[about[1]] })
  if (/^(?:fix|repair|run|do)(?: all)?(?: the)? low risk(?: issues| problems| tasks| repairs| ones)?$/.test(t)) return sure({ kind: 'run', which: { lowRisk: true } })
  if (/^(?:is (?:everything|the app|my app|hobbay) (?:working|ok|okay|fine|healthy)(?: fine| properly)?|(?:app )?health(?: status| report)?|ellam (?:work aagudha|sariya irukka))$/.test(t)) return sure({ kind: 'health' })
  if (/^(?:check (?:whether|if) it (?:happens|comes back|occurs)(?: again)?|watch (?:for )?it|did it come back)$/.test(t)) return sure({ kind: 'watch' })
  if (/^why did (?:the |that |this )?(?:repair|fix)(?:es)? fail$/.test(t)) return sure({ kind: 'wrong' })
  if (/^continue (?:the )?repair(?:s|ing)?$/.test(t)) return sure({ kind: 'continue' })

  if (new RegExp(`^(?:what did you find|what was found)(?: (?:yesterday|last time|earlier|before))?$|^(?:show )?(?:yesterday|last|previous) ${OPT}(?: results| findings)?$`).test(t)) return sure({ kind: 'yesterday' })
  if (new RegExp(`^(?:show|list)(?: me)? (?:the )?(?:unfinished|pending|remaining|open) ${OPT}(?: tasks| items)?$`).test(t)) return sure({ kind: 'remaining' })
  if (new RegExp(`^(?:continue|resume)(?: with)? (?:(?:the|my) )?(?:(?:previous|last) )?${OPT}(?: tasks)?$`).test(t)) return sure({ kind: 'continue' })
  if (/^what (?:have|did) you (?:fix|fixed|repair|repaired)(?: so far| last time| yesterday)?$/.test(t)) return sure({ kind: 'fixed' })
  if (new RegExp(`^(?:run|do) (?:the )?(?:same )?${OPT} again$|^(?:re ?audit|audit again|check (?:the )?app again)$`).test(t)) return sure({ kind: 'audit' })
  if (new RegExp(`^compare (?:this |the )?(?:${OPT})?.*(?:last|previous)(?: (?:one|${OPT}))?$|^compare (?:the )?audits$`).test(t)) return sure({ kind: 'compare' })
  if (new RegExp(`^(?:undo|revert|roll back) (?:(?:the|that) )?(?:last )?(?:safe )?(?:change|fix|repair)$|^(?:roll ?back) (?:it|that)$|^(?:undo|revert) (?:the )?(?:last )?${OPT}(?: change)?$`).test(t)) return sure({ kind: 'undo' })
  if (new RegExp(`^(?:cancel|stop|abort) (?:the )?${OPT}$`).test(t)) return sure({ kind: 'cancel' })
  if (new RegExp(`^(?:show|open)(?: me)? (?:the )?(?:last )?${OPT}(?: tasks| results)?$`).test(t)) return sure({ kind: 'show' })
  if (AUDIT.some((r) => r.test(t))) return sure({ kind: 'audit' })

  // only meaningful while the checklist is what we're talking about
  if (/^(?:continue|resume|keep going|carry on|thodarndhu pannu|continue pannu)$/.test(t)) return maybe({ kind: 'continue' })
  if (/^(?:what went wrong|why did (?:it|that|they) fail|what failed|enna aachu|enna problem)$/.test(t)) return maybe({ kind: 'wrong' })
  if (/^(?:retry|try again|re ?run)(?: (?:the )?(?:failed(?: ones| tasks)?|it|that))?$|^marubadi (?:try )?pannu$/.test(t)) return maybe({ kind: 'retry' })
  if (/^(?:show |what are )?(?:the )?(?:remaining|pending|unfinished)(?: tasks| ones| items)?$|^whats (?:left|remaining)$/.test(t)) return maybe({ kind: 'remaining' })
  if (/^(?:cancel|stop)(?: (?:it|that|them|the tasks))?$/.test(t)) return maybe({ kind: 'cancel' })
  if (/^(?:yes|yes do it|approve(?: (?:it|that|them))?|go ahead|confirm|ok do it|aama|seri pannu)$/.test(t)) return maybe({ kind: 'approve' })
  if (/^(?:no|no cancel|dont|do not|deny|reject(?: it)?|vendam)$/.test(t)) return maybe({ kind: 'deny' })
  const skip = /^skip (.+)$/.exec(t)
  if (skip) { const w = which(skip[1]); return w ? maybe({ kind: 'skip', which: w }) : null }
  const run = /^(?:fix|do|run|execute|solve|repair|apply)(?: only| just)? (.+)$/.exec(t)
  if (run) { const w = which(run[1]); return w ? maybe({ kind: 'run', which: w }) : null }
  return null
}
