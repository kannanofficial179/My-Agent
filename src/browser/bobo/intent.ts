/** Turns what was said into browser steps. Pure: no state, no side effects. English, Tamil, Thanglish and common misspellings. */
import { distance } from '@/agent/nlp/fuzzy'
import { DOMAIN, siteOf } from '../url'

export type Step =
  | { do: 'open'; url: string; name: string } | { do: 'search'; q: string; on?: string } | { do: 'home' } | { do: 'nav'; what: 'back' | 'forward' | 'reload' | 'stop' }
  | { do: 'read' } | { do: 'summarize' } | { do: 'explain' } | { do: 'points' } | { do: 'find'; q: string } | { do: 'goto'; q: string; /** They said click or press. */ press?: true } | { do: 'site'; more?: boolean } | { do: 'form'; said: string } | { do: 'ask'; q: string } | { do: 'compare' } | { do: 'study'; what: string; /** Something to press first. */ from?: string }
  | { do: 'link'; nth?: number; label?: string } | { do: 'type'; text?: string; field?: string } | { do: 'key'; key: string } | { do: 'select'; option: string; field?: string } | { do: 'check'; label: string; on: boolean } | { do: 'submit' } | { do: 'fetch'; url: string; q?: string } | { do: 'shot' } | { do: 'wait'; text: string } | { do: 'scroll'; dir: 'up' | 'down' | 'top' | 'bottom' }
  | { do: 'tabs' } | { do: 'newTab' } | { do: 'switchTab'; title: string } | { do: 'closeTab' }
  | { do: 'bookmark'; on: boolean } | { do: 'later' } | { do: 'view'; view: 'page' | 'read' }
export type BrowserIntent =
  | { kind: 'steps'; steps: Step[]; /** Plainly about the browser or a web address. */ explicit: boolean; /** Named Chrome, which Hobbay cannot control. */ chrome: boolean }
  | { kind: 'task'; goal: string; explicit: boolean; chrome: boolean }
  | { kind: 'emergency' } | { kind: 'disable' } | { kind: 'enable' } | { kind: 'resume' } | { kind: 'pauseAnalysis' } | { kind: 'resumeAnalysis' } | { kind: 'outside' } | { kind: 'show'; panel: 'bookmarks' | 'history' | 'reading' } | { kind: 'start' }
  | { kind: 'continue' } | { kind: 'drop' }

const NTH: [RegExp, number][] = [[/\b(?:first|1st|mudhal|muthal)\b|முதல்/, 1], [/\b(?:second|2nd|rend[au]v[ad]th?u|irand[au]v[ad]h?th?u)\b|இரண்டாவது/, 2], [/\b(?:third|3rd|moon[au]v[ad]h?th?u)\b|மூன்றாவது/, 3], [/\b(?:fourth|4th|naal[au]v[ad]h?th?u)\b|நான்காவது/, 4], [/\b(?:fifth|5th|anj[au]v[ad]h?th?u)\b|ஐந்தாவது/, 5], [/\b(?:sixth|6th)\b/, 6], [/\b(?:seventh|7th)\b/, 7], [/\b(?:eighth|8th)\b/, 8], [/\b(?:last)\b|கடைசி/, -1]]
const VERBS = ['search', 'scroll', 'click', 'reload', 'refresh', 'summarize', 'summarise', 'switch', 'press', 'browse']
const REAL = new Set(['clock', 'stroll', 'witch', 'dress', 'reach', 'reads', 'starch'])
const EDGES: Record<string, string> = { opne: 'open', oepn: 'open', opn: 'open', raed: 'read', serch: 'search', seach: 'search', clik: 'click', webpge: 'webpage', wepage: 'webpage', chorme: 'chrome', crome: 'chrome', chrom: 'chrome', borwser: 'browser', broswer: 'browser' }
const repair = (t: string) => t.replace(/[a-z]+/g, (w, i: number) => EDGES[w] ?? (i === 0 && w.length >= 5 && !REAL.has(w) && !VERBS.includes(w) ? VERBS.find((v) => distance(w, v) <= 1) ?? w : w))

const BROWSER = /\b(?:chrome|browser|web ?site|web ?page|website|url|online form|browser tabs?)\b|இணையதள|வலைப்பக்க|குரோம்/
/** "Open YouTube" is a request for the site. Mail has its own plugin in Hobbay, so "open Gmail" alone stays with it. */
const NAMED = /^(?!.*\b(?:gmail|spotify)\b)/
const PAGE = /\b(?:this|the|that|indha|intha|current) (?:page|site|article|web ?page|website|form|tab)\b|இந்த (?:பக்க|தள)/
/** Things Hobbay keeps itself: "search my notes" is not a web search. */
const OURS = /\b(?:notes?|tasks?|reminders?|songs?|music|playlists?|budgets?|expenses?|calendar|events?|alarms?|habits?|routines?|games?|puzzles?|mails?|emails?|inbox|people|contacts?|settings|movies?|videos? library|history|files?)\b/
const WEBBY = /\b(?:online|prices?|cheapest|compare|products?|courses?|download|repositor(?:y|ies)|repo|pull requests?|profile on|book(?:ing)? (?:a|tickets?)|shop(?:ping)?|cart|checkout|log ?in page|registration|application form|websites?)\b/

/** Hobbay's own places keep their names, so there is always a spoken way out of the browser. */
const PLACES = /^(?:hobbay|home|notes?|tasks?|music|games?|settings|calendar|progress|profile|share|streaming|budgets?|chess|sudoku|puzzles?|automations?|workflows?|reminders?|playlists?|alarms?|assistant|browser|(?:a |the )?new tab)$/
/** Plainly about the person, Hobbay or the clock rather than the page. */
const PERSONAL = /\b(?:my|mine|hobbay|bobo|you|your|remind|reminders?|do i have|should i|am i|have i|did i|time is it|the time|date today|today'?s date|what day|weather|joke)\b|\d\s*[-+*/x×]\s*\d/
const GO = /^(?:please |can you |could you )?(?:where(?:'s| is| are| can i find| do i find)|find|locate|look for|show(?: me)?|open|go to|take me to|bring me to|navigate to|visit|click(?: on)?|press|tap|scroll (?:down |up )?to)(?: me)? (?:the |their |its |this |a |an )?(.+?)$/
/** With a website on screen, words need no "this page": they are about it unless they plainly are not. */
function onScreen(t: string): Step | null {
  if (/^(?:please )?(?:explain|describe)(?: (?:this|it|that|here|to me))*$|^(?:what(?:'s| is) (?:this|it|that|here))(?: about)?$|^(?:tell me )?(?:about )?(?:this|it)$|^idhu enna$|^இது என்ன$/.test(t)) return { do: 'explain' }
  if (/^(?:please )?(?:summari[sz]e|sum up|summary|tl;?dr)(?: (?:this|it|that|here))*$/.test(t)) return { do: 'summarize' }
  if (/^(?:please )?read(?: (?:this|it|that|here))*$/.test(t)) return { do: 'read' }
  if (PERSONAL.test(t)) return null
  const m = GO.exec(t) ?? /^(.+?) (?:enga|enge|engae|yenga)(?: iruk\w*)?$/.exec(t) ?? /^(.+?) (?:page|section) (?:ku |kku )?(?:po|open pannu|kaattu|kaami)(?:nga)?$/.exec(t) ?? /^(.+?) எங்கே?(?: (?:இருக்கு|உள்ளது))?$/.exec(t)
  if (m) { const bareQ = m[1].replace(/ (?:here|please|(?:on|in|of) (?:this|the) (?:page|site|website))$/g, ''), q = bareQ.replace(/ (?:page|section|link|button|tab|menu|option|area|form|details?|info(?:rmation)?)$/, '').trim(); if (q && !/^(?:top|bottom|end|start|it|this|that)$/.test(q) && (bareQ !== m[1] || !PLACES.test(bareQ))) return { do: 'goto', q, ...(/^(?:please |can you |could you )?(?:click|press|tap)\b/.test(t) ? { press: true as const } : {}) }; return null }
  if (/^(?:who|what|when|where|why|how|which|does|do|is|are|did|can|has|have|tell me|list|give me|any)\b/.test(t)) return { do: 'ask', q: t }
  return null
}

function one(raw: string, on: { browsing: boolean; here?: boolean }): { step: Step; explicit: boolean } | null {
  const web = BROWSER.test(raw), page = PAGE.test(raw), url = DOMAIN.test(raw), ex = web || url
  const t = (/^(?:please )?(?:click|press|tap)\b/.test(raw) ? raw : raw.replace(/\b(?:in|on|using|with|via) (?:a |the )?new tab\b/g, ' ')).replace(/\b(?:in|on|using|with|via) (?:google |my |the )?(?:chrome|browser)\b|\bchrome\s*(?:-?\s*la|le)\b|குரோமில்/g, ' ').replace(/\s+/g, ' ').trim()
  const hit = (step: Step, explicit = ex) => ({ step, explicit })
  let m: RegExpExecArray | null
  // back / forward / reload / scroll
  if (/^(?:go |take me )?back(?: (?:a|one) page)?$|^(?:go )?(?:to )?(?:the )?previous page$|^(?:pinnadi|pinnaadi|thirumba) po(?:nga)?$|^(?:பின்னால்|பின்னாடி|திரும்ப)(?: (?:போ|செல்).*)?$/.test(t)) return hit({ do: 'nav', what: 'back' })
  if (/^(?:go )?forward$|^(?:munnadi|munnaadi) po(?:nga)?$|^முன்னால்(?: (?:போ|செல்).*)?$/.test(t)) return hit({ do: 'nav', what: 'forward' })
  if (/^(?:reload|refresh)(?: (?:the|this|it)?\s*(?:page|site|website|webpage|tab)?)?(?: pannu(?:nga)?)?$|மீண்டும் ஏற்று/.test(t)) return hit({ do: 'nav', what: 'reload' }, ex || page)
  if (!(on.here && /^scroll (?:down |up )?to (?!(?:the )?(?:very )?(?:top|bottom|end)\b)/.test(t)) && /^scroll\b|^(?:keezha|keela|kizha|mela|mele) (?:po|scroll)|^(?:கீழே|மேலே)/.test(t)) return hit({ do: 'scroll', dir: /\b(?:very )?top\b/.test(t) ? 'top' : /\b(?:bottom|end)\b/.test(t) ? 'bottom' : /\b(?:up|mela|mele)\b|மேலே/.test(t) ? 'up' : 'down' })
  if (/^(?:stop|cancel) loading(?: (?:the|this) page)?$/.test(t)) return hit({ do: 'nav', what: 'stop' }, true)
  if (/^(?:go (?:to )?)?(?:the )?browser home(?: ?page)?$/.test(raw)) return hit({ do: 'home' }, true)
  // tabs, bookmarks and views
  if (/^(?:open|start|create|give me|add)?\s*(?:a |an )?(?:new|another|one more) (?:browser )?tab$|^(?:pudhu|puthu) tab(?: open pannu(?:nga)?)?$/.test(raw)) return hit({ do: 'newTab' }, true)
  if ((m = /^(?:please )?(un-?bookmark|remove (?:the |this )?bookmark|(?:add )?(?:a )?bookmark|save (?:this|the) page as a bookmark)\b(?: (?:this|the|that|it|for this|page|site|article|to bookmarks))*$/.exec(t))) return hit({ do: 'bookmark', on: !/^(?:un|remove)/.test(m[1]) }, true)
  if (/^(?:save|keep) (?:this|it|the page|this page|this article|the article)(?: (?:for later|to (?:my )?reading list|to read later))$|^read (?:this|it) later$/.test(t)) return hit({ do: 'later' }, true)
  if (/^(?:open|show|switch to|use|turn on)?\s*(?:the )?(?:reading|reader) (?:view|mode)$/.test(t)) return hit({ do: 'view', view: 'read' }, true)
  if (/^(?:show|open|switch to|back to) (?:the )?(?:real|original|full|normal|live) (?:page|site|website|view)$/.test(t)) return hit({ do: 'view', view: 'page' }, true)
  if (/\b(?:list|show|what are|which|organi[sz]e|see)\b.*\b(?:open |my |browser |chrome )*tabs\b/.test(t)) return hit({ do: 'tabs' }, true)
  if ((m = /^(?:switch|go|change|move) (?:to |back to )?(?:the )?(.+?) tab$|^switch tabs? to (.+)$/.exec(t))) return hit({ do: 'switchTab', title: (m[1] ?? m[2]).trim() }, true)
  if (/^close (?:the |this |that |your |bobo'?s? )?(?:tab|tab you opened)$/.test(t)) return hit({ do: 'closeTab' }, true)
  // “analyse the ideas”, “open innovation hub and analyse the ideas”: a list on the page, all of it
  if (on.here && (m = /^(?:please |can you |could you |now )*(?:(?:open|go to|click(?: on)?|show) (?:the )?(.+?)(?: page)?(?:,| and| then| la)+ (?:then )?|(.+?) page (?:and )?)?(?:fully |completely )?(?:do (?:an? )?)?(?:an+a?l+[iy]+[sz]\w*|an+a?l+[iy]s\w*|an+ay+i?s\w*|review|study) (?:of |about )?(?:all |the |these |this |every |each |its )*([\p{L}][\p{L} -]{1,30}?)(?: (?:here|there|in (?:it|this page|detail)|on (?:it|this page|the page)|and (?:etc|so on|more|everything).*|etc.*))?$/u.exec(t)) && !/(?:^|\b)(?:web ?sites?|sites?|pages?|article|tab|text|form)$/.test(m[3]) && !OURS.test(m[3])) { const from = (m[1] ?? m[2])?.trim(); return hit({ do: 'study', what: m[3].trim(), ...(from ? { from } : {}) }, true) }
  // a whole website, and forms
  if (/^(?:please |can you )?(?:continue|carry on|keep) (?:the )?(?:analy\w+|reading)(?: (?:the|this) (?:web ?site|site))?$|^analy\w+ more(?: pages)?$/.test(t) && (on.browsing || web)) return hit({ do: 'site', more: true }, true)
  if (/^(?:please |can you |could you )?(?:fully |completely |deeply )?(?:do (?:a |an )?)?(?:(?:full |complete |deep )?(?:analy[sz]\w*|anali[sz]\w*|scan|explore|study|crawl|audit|go through|read|learn|check)) (?:of |about )?(?:(?:the|this|that|whole|full|entire|complete|all|every|its) )*(?:web ?sites?|sites?|pages (?:of|on|in) (?:the|this) (?:web ?)?site|all (?:the )?pages|pages)\b/.test(t) && !OURS.test(t) || on.here && /^(?:please )?(?:full |complete )?(?:analy[sz]\w*|anali[sz]\w*)(?: (?:this|it|everything|fully|a ?(?:to|-) ?z))*$/.test(t)) return hit({ do: 'site' }, true)
  if (on.browsing && /^(?:please |can you |help me )?(?:fill|complete)(?: (?:in|out|up))?\b/.test(t) && !/^(?:fill|enter|type) ["“']/.test(t) || on.here && /\bform (?:fill|filling)\b/.test(t)) return hit({ do: 'form', said: t }, true)
  // understanding
  if (/^(?:please )?(?:summari[sz]e|sum up|give (?:me )?(?:a )?summary of|tl;?dr)\b/.test(t) && (page || web || on.browsing && /\b(?:it|this|article)\b/.test(t)) || /surukkama|surukkam|சுருக்க/.test(t) && (page || web || on.browsing)) return hit({ do: 'summarize' }, ex)
  if (/^(?:please )?(?:read|explain|what does|what'?s on|what is on|describe)\b/.test(t) && (page || web) || (page || web) && /\b(?:padi|padichu|vaasi|read|explain) ?(?:pannu|sollu|kaattu)?\b|படி|வாசி/.test(t) && !/^(?:open|search)/.test(t)) return hit({ do: /explain|what does/.test(t) ? 'explain' : 'read' }, ex)
  if (/\b(?:important|key|main) (?:information|info|points?|details|parts?|facts?|topics?|ideas?)\b/.test(t) && (page || web || on.browsing) && !OURS.test(t)) return hit({ do: 'points' }, ex)
  if (/^(?:please )?compare (?:these|them|those|the (?:open )?(?:tabs|pages|products|results|articles|sites)|(?:these|those|both|all) (?:\w+ )?(?:products?|pages?|tabs?|results?|articles?|sites?|phones?|items?|options?))$/.test(t) && (web || on.browsing)) return hit({ do: 'compare' }, ex)
  if (!on.here && on.browsing && !OURS.test(t.replace(/\bcontacts?\b/, '')) && ((m = /^(?:please )?(?:find|look for|locate|where is|show me|go to)(?: me)? (?:the |its |their )?(.+?)(?: (?:section|part|details|info|information))(?: (?:on|in) (?:this|the) (?:page|site|article))?$/.exec(t)) || (m = /^(?:please )?(?:find|look for|locate|where is|search(?: for)?)(?: me)? (?:the )?(.+?) (?:on|in) (?:this|the|current) (?:page|site|article|web ?page)$/.exec(t)))) return hit({ do: 'find', q: m[1] }, ex)
  if (/^(?:what(?:'s| is| does)|tell me about|describe) (?:this|the|that|it)(?: (?:current|open))?(?: (?:web ?site|site|web ?page|page|article|company|shop))?(?: (?:about|do|for|all about))?$/.test(t) && (page || on.browsing)) return hit({ do: 'explain' }, ex)
  if ((page || on.browsing && /\b(?:it|this|here)\b/.test(t)) && /^(?:what|who|when|where|why|how|which|does|is|are|did|can)\b/.test(t) && !/\b(?:time|weather|your|you)\b/.test(t) && !OURS.test(t)) return hit({ do: 'ask', q: t.replace(PAGE, ' ').replace(/\s+(?:on|in|from|of)?\s*$/, '').trim() }, ex)
  // keys, choices and forms
  if ((m = /^(?:please )?(?:press|hit) (?:the )?(enter|escape|esc|tab|page ?down|page ?up)(?: key)?$/.exec(t))) return hit({ do: 'key', key: { enter: 'Enter', escape: 'Escape', esc: 'Escape', tab: 'Tab', pagedown: 'PageDown', pageup: 'PageUp' }[m[1].replace(' ', '')]! })
  if (on.browsing && (/^(?:please )?(?:submit|send)(?: (?:it|this|that|the (?:form|message|enquiry|details)|the filled form))?(?: now)?$/.test(t))) return hit({ do: 'submit' }, true)
  if (on.browsing && /^(?:please )?(?:take|capture|grab) (?:a |the )?(?:screen ?shot|picture|snapshot)(?: of (?:this|the|that)? ?(?:page|site|website|it|this))?$|^screen ?shot$/.test(t)) return hit({ do: 'shot' }, true)
  if ((m = /^wait (?:for|until) ["“']?(.+?)["”']?(?: (?:appears?|shows?(?: up)?|loads?))?$/.exec(t)) && on.browsing) return hit({ do: 'wait', text: m[1] })
  if (on.browsing && (m = /^(?:please )?(?:un)?(?:tick|check) (?:the )?(?:box )?["“']?(.+?)["”']?(?: (?:box|check ?box|option))?$/.exec(t)) && !/^(?:if|whether|for|the weather)\b/.test(m[1])) return hit({ do: 'check', label: m[1], on: !/^(?:please )?un/.test(t) })
  if ((m = /^(?:please )?(?:select|choose|pick|set) ["“'](.+?)["”'](?: (?:in|from|for|under|as) (?:the )?(.+?)(?: (?:list|menu|dropdown|drop-down|field|box))?)?$/.exec(t)) || (m = /^(?:please )?(?:select|choose|pick) (.+?) (?:in|from|for|under) (?:the )?(.+?)(?: (?:list|menu|dropdown|drop-down|field|box))$/.exec(t))) return hit({ do: 'select', option: m[1].trim(), field: m[2]?.trim() })
  // a website is on screen: named sites and "the first link" are still themselves
  if (on.here && !NTH.some(([re]) => re.test(t)) && !/\btabs?$/.test(t)) { const named = /^(?:please )?(?:open|go to|visit|take me to|launch|show me) (?:the )?(.+)$/.exec(t)?.[1]; if (!DOMAIN.test(t) && !(named && siteOf(named))) { const s = onScreen(t); if (s) return hit(s, true) } }
  // pressing and typing
  const press = /^(?:please )?(?:click|press|tap|select|choose|open|hit)\b/.test(t) || /\b(?:click|press|open) pannu|\bthira\b|திற|அழுத்து/.test(t)
  const nth = NTH.find(([re]) => re.test(t))?.[1]
  if (press && nth && /\b(?:result|link|one|video|article|item|option|repo(?:sitory)?|button)\b|முடிவ|இணைப்ப|\blink ah\b|\bresult ah\b/.test(t)) return hit({ do: 'link', nth }, ex)
  if ((m = /^(?:please )?(?:click|press|tap|hit)(?: on)? (?:the |that )?["“']?(.+?)["”']?(?: (?:button|link|option|tab|icon|menu))?$/.exec(t)) || (m = /^(.+?)(?: button| link)?(?: a+h?)? (?:click|press) pannu(?:nga)?$/.exec(t))) return hit({ do: 'link', label: m[1].trim() })
  if ((m = /^(?:type|enter|write|put|fill)(?: in)? ["“'](.+?)["”'](?: (?:in|into|on|as|for) (?:the )?(.+?)(?: (?:field|box|input))?)?$/.exec(t)) || (m = /^(?:type|enter) (.+?) (?:in|into) (?:the )?(.+?)(?: (?:field|box|input))$/.exec(t))) return hit({ do: 'type', text: m[1].trim(), field: m[2]?.trim() })
  // searching
  const s = /^(?:please |can you )?(?:(?:do a )?(?:google |web )?search|google|look up)(?: (?:the web|online|google|the internet|(?:on )?(youtube|github|amazon|flipkart|wikipedia|reddit)))?(?: for| about)? (.+)$/.exec(t) ?? /^(.+?)(?: a+h?| pathi| patthi)? (?:search pannu(?:nga)?|thedu(?:nga)?)$/.exec(t)?.reduce<string[]>((a, x, i) => (i === 1 ? [a[0], '', x] : [x]), []) ?? /^(.+?)(?:ஐ|ப் பற்றி|யை)? ?(?:தேடு(?:ங்கள்)?)$/.exec(t)?.reduce<string[]>((a, x, i) => (i === 1 ? [a[0], '', x] : [x]), [])
  if (s) { let q = s[2].trim(), site = s[1]; const tail = / (?:on|in) (youtube|github|amazon|flipkart|wikipedia|reddit)$/.exec(q); if (tail) { q = q.slice(0, tail.index); site = tail[1] } if (q && !(OURS.test(q) && !ex)) return hit({ do: 'search', q, on: site || undefined }, ex || !!site) }
  // opening
  const target = (/^(?:please |can you )?(?:open|go to|visit|launch|browse(?: to)?|load|take me to|show me)(?: up)? (?:the |my )?(.+?)(?: (?:web ?site|site|home ?page|page|web ?page))?$/.exec(t) ?? /^(.+?)(?: a+h?| ku| kku)? (?:open pannu(?:nga)?|thira(?:nga)?|po(?:nga)?)$/.exec(t) ?? /^(.+?)(?:ஐ|பை|யை|க்கு)? ?(?:திற(?:க்கவும்)?|போ)$/.exec(t))?.[1]
  if (target) {
    const at = siteOf(target); if (at) return hit({ do: 'open', ...at }, ex || NAMED.test(t))
  }
  if ((m = DOMAIN.exec(raw)) && /^(?:open|visit|go to|browse|load|thira|திற)?$/.test(raw.replace(m[0], '').trim())) { const at = siteOf(raw)!; return hit({ do: 'open', ...at }, true) }
  return null
}

/** `browsing`: a page was opened or read recently, so "go back" or "click login" means that page. */
export function parseBrowser(text: string, on: { browsing: boolean; paused?: boolean; /** A website is on screen right now. */ here?: boolean }): BrowserIntent | null {
  const flat = text.replace(/\s+/g, ' ').trim().replace(/^(?:hey |ok(?:ay)? )?bobo[,!:]?\s*/i, '').replace(/[.!?]+$/, '').trim()
  const t = repair(flat.toLowerCase())
  if (!t) return null
  if (/\bemergency stop\b|\bstop (?:all|everything|all automation|bobo) ?(?:now|immediately)?$|எல்லாவற்றையும் நிறுத்து|\bellam(?:e)? niruthu\b/.test(t)) return { kind: 'emergency' }
  if (/^(?:disable|turn off|switch off|disconnect|revoke)\b.*\bbrowser (?:control|access)\b|^disable (?:and|&) disconnect$|\bbrowser control (?:niruthu|stop pannu)\b/.test(t)) return { kind: 'disable' }
  if (/^(?:enable|turn on|switch on|allow)\b.*\bbrowser (?:control|access)\b/.test(t)) return { kind: 'enable' }
  if (/^resume (?:bobo|browser (?:control|actions))$/.test(t)) return { kind: 'resume' }
  if (/^(?:pause|stop) (?:the )?(?:page )?analysis$/.test(t)) return { kind: 'pauseAnalysis' }
  if (/^(?:resume|continue|start) (?:the )?(?:page )?analysis$/.test(t)) return { kind: 'resumeAnalysis' }
  if (/^(?:open|show|view|launch|continue)(?: (?:this|it|the|page|site|link))* (?:in|with|using) (?:my |the |a )?(?:chrome|(?:system|default|normal|real|external|phone'?s?) browser)$/.test(t)) return { kind: 'outside' }
  const panel = /^(?:open|show|see|view)(?: me)? (?:my |the )?(?:(bookmarks)|browsing (history)|browser (history)|(reading) list)$/.exec(t); if (panel) return { kind: 'show', panel: panel[1] ? 'bookmarks' : panel[4] ? 'reading' : 'history' }
  if (/^(?:open|start|launch|show)(?: up)? (?:the |hobbay'?s? |my |google )?(?:in-?built |intelligent |in-?app )?(?:web )?(?:browser|chrome)$/.test(t)) return { kind: 'start' }
  if (on.paused && /^(?:continue|carry on|go on|resume|keep going|thodar(?:u|ndhu)?|continue pannu|தொடர்.*)$/.test(t)) return { kind: 'continue' }
  if (on.paused && /^(?:cancel|forget it|never ?mind|drop it|leave it|vendaam|venda|வேண்டாம்)(?: (?:the |that )?(?:browser )?task)?$|^cancel (?:the )?browser task$/.test(t)) return { kind: 'drop' }
  const chrome = /\b(?:chrome|browser)\b|குரோம்/.test(t)
  const whole = /^(?:please |can you )?(?:fully |full )?(?:analy[sz]\w*|anali[sz]\w*|scan|explore|study)\b/.test(t) && DOMAIN.test(t) ? siteOf(t) : null; if (whole) return { kind: 'steps', steps: [{ do: 'open', ...whole }, { do: 'site' }], explicit: true, chrome }
  // “fetch tea.com and tell me the price”: read in the background, answer from it
  const f = /^(?:please |can you |could you )?(?:web ?fetch|fetch|get the (?:text|content)s? (?:of|from))\b/.test(t) && siteOf(t); if (f) { const q = DOMAIN.exec(flat); const rest = q ? flat.slice(q.index + q[0].length).replace(/^[\s,]*(?:and|then)?\s*(?:tell me|find|answer|get|show me|say)?\s*/i, '').trim() : ''; const own = q ? siteOf(q[0]) ?? f : f; return { kind: 'steps', steps: [{ do: 'fetch', url: own.url, ...(rest ? { q: rest } : {}) }], explicit: true, chrome } }
  // several steps in one sentence, but only if every part is a step we understand
  const parts = t.split(/\s*(?:,\s*(?:and\s+)?then\s+|\s+and then\s+|\s+then\s+|;\s*|,\s*(?=(?:open|search|scroll|click|read|summari)))|\s+and\s+(?=(?:open|search|scroll|click|press|read|summari[sz]e|go back|reload|type)\b)|\s+(?:apram|appuram)\s+/).filter(Boolean)
  const steps: Step[] = []; let explicit = false, browsing = on.browsing
  for (const p of parts) { const r = one(p, { browsing, here: on.here }); if (!r) { steps.length = 0; break } steps.push(r.step); explicit ||= r.explicit; browsing = true }
  if (steps.length) return { kind: 'steps', steps: keepCase(steps, flat), explicit, chrome }
  if (/^(?:add|save|play|note|remind|share|send)\b/.test(t) && !BROWSER.test(t)) return null          // a link for the library, a note or a reminder
  if (BROWSER.test(t) || DOMAIN.test(t) || PAGE.test(t) && on.browsing || /\b(?:fill|complete|submit)\b.*\bform\b/.test(t) || WEBBY.test(t) && !OURS.test(t)) return { kind: 'task', goal: flat, explicit: BROWSER.test(t) || DOMAIN.test(t), chrome }
  return null
}
/** Matching is done in lower case; what gets searched keeps the person's own capitals. */
function keepCase(steps: Step[], flat: string): Step[] { const low = flat.toLowerCase(), own = (s: string) => { const i = low.indexOf(s); return i < 0 ? s : flat.slice(i, i + s.length) }; return steps.map((s) => (s.do === 'search' ? { ...s, q: own(s.q) } : s.do === 'type' && s.text ? { ...s, text: own(s.text) } : s.do === 'form' ? { ...s, said: flat } : s)) }
