/** Turns what was said into browser steps. Pure: no state, no side effects. English, Tamil, Thanglish and common misspellings. */
import { distance } from '@/agent/nlp/fuzzy'

export type Step =
  | { do: 'open'; url: string; name: string } | { do: 'search'; q: string; on?: string }
  | { do: 'read' } | { do: 'summarize' }
  | { do: 'click'; nth?: number; label?: string } | { do: 'type'; text: string; field?: string }
  | { do: 'scroll'; dir: 'up' | 'down' | 'top' | 'bottom' } | { do: 'nav'; what: 'back' | 'forward' | 'reload' }
  | { do: 'tabs' } | { do: 'switchTab'; title: string } | { do: 'closeTab' }
export type BrowserIntent =
  | { kind: 'steps'; steps: Step[]; /** Says plainly that it is about a browser or a web address. */ explicit: boolean; chrome: boolean }
  | { kind: 'task'; goal: string; explicit: boolean; chrome: boolean }
  | { kind: 'emergency' } | { kind: 'disconnect' } | { kind: 'continue' } | { kind: 'drop' }

export const SITES: Record<string, string> = {
  youtube: 'www.youtube.com', github: 'github.com', google: 'www.google.com', gmail: 'mail.google.com', wikipedia: 'www.wikipedia.org', amazon: 'www.amazon.in', flipkart: 'www.flipkart.com', reddit: 'www.reddit.com',
  linkedin: 'www.linkedin.com', twitter: 'x.com', facebook: 'www.facebook.com', instagram: 'www.instagram.com', whatsapp: 'web.whatsapp.com', 'stack overflow': 'stackoverflow.com', stackoverflow: 'stackoverflow.com', netflix: 'www.netflix.com',
  'google drive': 'drive.google.com', 'google docs': 'docs.google.com', 'google maps': 'maps.google.com', chatgpt: 'chatgpt.com', npm: 'www.npmjs.com', mdn: 'developer.mozilla.org', coursera: 'www.coursera.org', udemy: 'www.udemy.com', irctc: 'www.irctc.co.in', figma: 'www.figma.com', notion: 'www.notion.so', gitlab: 'gitlab.com', vercel: 'vercel.com', spotify: 'open.spotify.com',
}
const TA_SITES: [RegExp, string][] = [[/யூ\s?டியூப்/, 'youtube'], [/கூகுள்|கூகிள்/, 'google'], [/விக்கிபீடியா/, 'wikipedia'], [/கிட்ஹப்/, 'github']]
const DOMAIN = /\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:com|org|net|in|io|dev|app|ai|co|edu|gov|info|me|tv|test|xyz|uk|us|ca|de|fr|jp|au|lk|sg))(\/[^\s]*)?(?=$|[\s,;!?)]|\.(?:\s|$))/i
const NTH: [RegExp, number][] = [[/\b(?:first|1st|mudhal|muthal)\b|முதல்/, 1], [/\b(?:second|2nd|rend[au]v[ad]th?u|irand[au]v[ad]h?th?u)\b|இரண்டாவது/, 2], [/\b(?:third|3rd|moon[au]v[ad]h?th?u)\b|மூன்றாவது/, 3], [/\b(?:fourth|4th|naal[au]v[ad]h?th?u)\b|நான்காவது/, 4], [/\b(?:fifth|5th|anj[au]v[ad]h?th?u)\b|ஐந்தாவது/, 5], [/\b(?:sixth|6th)\b/, 6], [/\b(?:seventh|7th)\b/, 7], [/\b(?:eighth|8th)\b/, 8], [/\b(?:last)\b|கடைசி/, -1]]
export function siteOf(text: string): { url: string; name: string } | null {
  const d = DOMAIN.exec(text); if (d) return { url: `${/^http:/i.test(d[0]) ? 'http' : 'https'}://${d[1].toLowerCase()}${d[2] ?? '/'}`, name: d[1].toLowerCase() }
  const t = text.toLowerCase().trim()
  for (const [re, k] of TA_SITES) if (re.test(t)) return { url: `https://${SITES[k]}/`, name: SITES[k] }
  if (SITES[t]) return { url: `https://${SITES[t]}/`, name: SITES[t] }
  // "youtub", "gihub": only close to a name we know, and never for short words
  if (/^[a-z]{5,}$/.test(t)) for (const k of Object.keys(SITES)) if (k.length >= 5 && !k.includes(' ') && distance(t, k) <= (k.length >= 8 ? 2 : 1)) return { url: `https://${SITES[k]}/`, name: SITES[k] }
  return null
}

const VERBS = ['search', 'scroll', 'click', 'reload', 'refresh', 'summarize', 'summarise', 'switch', 'press', 'browse']
const REAL = new Set(['clock', 'stroll', 'witch', 'dress', 'reach', 'reads', 'starch'])
const EDGES: Record<string, string> = { opne: 'open', oepn: 'open', opn: 'open', raed: 'read', serch: 'search', seach: 'search', clik: 'click', webpge: 'webpage', wepage: 'webpage', chorme: 'chrome', crome: 'chrome', chrom: 'chrome', borwser: 'browser', broswer: 'browser' }
const repair = (t: string) => t.replace(/[a-z]+/g, (w, i: number) => EDGES[w] ?? (i === 0 && w.length >= 5 && !REAL.has(w) && !VERBS.includes(w) ? VERBS.find((v) => distance(w, v) <= 1) ?? w : w))

const BROWSER = /\b(?:chrome|browser|web ?site|web ?page|website|url|online form|browser tabs?)\b|இணையதள|வலைப்பக்க|குரோம்/
const PAGE = /\b(?:this|the|that|indha|intha|current) (?:page|site|article|web ?page|website|form|tab)\b|இந்த (?:பக்க|தள)/
/** Things Hobbay keeps itself: "search my notes" is not a web search. */
const OURS = /\b(?:notes?|tasks?|reminders?|songs?|music|playlists?|budgets?|expenses?|calendar|events?|alarms?|habits?|routines?|games?|puzzles?|mails?|emails?|inbox|people|contacts?|settings|movies?|videos? library|history|files?)\b/
const WEBBY = /\b(?:online|prices?|cheapest|compare|products?|courses?|download|repositor(?:y|ies)|repo|pull requests?|profile on|book(?:ing)? (?:a|tickets?)|shop(?:ping)?|cart|checkout|log ?in page|registration|application form|websites?)\b/

function one(raw: string, on: { browsing: boolean }): { step: Step; explicit: boolean } | null {
  const web = BROWSER.test(raw), page = PAGE.test(raw), url = DOMAIN.test(raw), ex = web || url
  const t = raw.replace(/\b(?:in|on|using|with|via) (?:google |my |the )?(?:chrome|browser|new tab)\b|\bchrome\s*(?:-?\s*la|le)\b|குரோமில்/g, ' ').replace(/\s+/g, ' ').trim()
  const hit = (step: Step, explicit = ex) => ({ step, explicit })
  let m: RegExpExecArray | null
  // back / forward / reload / scroll
  if (/^(?:go |take me )?back(?: (?:a|one) page)?$|^(?:go )?(?:to )?(?:the )?previous page$|^(?:pinnadi|pinnaadi|thirumba) po(?:nga)?$|^(?:பின்னால்|பின்னாடி|திரும்ப)(?: (?:போ|செல்).*)?$/.test(t)) return hit({ do: 'nav', what: 'back' })
  if (/^(?:go )?forward$|^(?:munnadi|munnaadi) po(?:nga)?$|^முன்னால்(?: (?:போ|செல்).*)?$/.test(t)) return hit({ do: 'nav', what: 'forward' })
  if (/^(?:reload|refresh)(?: (?:the|this|it)?\s*(?:page|site|website|webpage|tab)?)?(?: pannu(?:nga)?)?$|மீண்டும் ஏற்று/.test(t)) return hit({ do: 'nav', what: 'reload' }, ex || page)
  if (/^scroll\b|^(?:keezha|keela|kizha|mela|mele) (?:po|scroll)|^(?:கீழே|மேலே)/.test(t)) return hit({ do: 'scroll', dir: /\b(?:very )?top\b/.test(t) ? 'top' : /\b(?:bottom|end)\b/.test(t) ? 'bottom' : /\b(?:up|mela|mele)\b|மேலே/.test(t) ? 'up' : 'down' })
  // tabs
  if (/\b(?:list|show|what are|which|organi[sz]e|see)\b.*\b(?:open |my |browser |chrome )*tabs\b/.test(t)) return hit({ do: 'tabs' }, true)
  if ((m = /^(?:switch|go|change|move) (?:to |back to )?(?:the )?(.+?) tab$|^switch tabs? to (.+)$/.exec(t))) return hit({ do: 'switchTab', title: (m[1] ?? m[2]).trim() }, true)
  if (/^close (?:the |this |that |your |bobo'?s? )?(?:managed |chrome )?(?:tab|session|chrome session|tab you opened)$/.test(t)) return hit({ do: 'closeTab' }, true)
  // reading
  if (/^(?:please )?(?:summari[sz]e|sum up|give (?:me )?(?:a )?summary of|tl;?dr)\b/.test(t) && (page || web || on.browsing && /\b(?:it|this|article)\b/.test(t)) || /surukkama|surukkam|சுருக்க/.test(t) && (page || web || on.browsing)) return hit({ do: 'summarize' }, ex)
  if (/^(?:please )?(?:read|explain|what does|what'?s on|what is on|describe)\b/.test(t) && (page || web) || (page || web) && /\b(?:padi|padichu|vaasi|read|explain) ?(?:pannu|sollu|kaattu)?\b|படி|வாசி/.test(t) && !/^(?:open|search)/.test(t)) return hit({ do: /explain/.test(t) ? 'summarize' : 'read' }, ex)
  // pressing and typing
  const press = /^(?:please )?(?:click|press|tap|select|choose|open|hit)\b/.test(t) || /\b(?:click|press|open) pannu|\bthira\b|திற|அழுத்து/.test(t)
  const nth = NTH.find(([re]) => re.test(t))?.[1]
  if (press && nth && /\b(?:result|link|one|video|article|item|option|repo(?:sitory)?|button)\b|முடிவ|இணைப்ப|\blink ah\b|\bresult ah\b/.test(t)) return hit({ do: 'click', nth }, ex)
  if ((m = /^(?:please )?(?:click|press|tap|hit)(?: on)? (?:the |that )?["“']?(.+?)["”']?(?: (?:button|link|option|tab|icon|menu))?$/.exec(t)) || (m = /^(.+?)(?: button| link)?(?: a+h?)? (?:click|press) pannu(?:nga)?$/.exec(t))) return hit({ do: 'click', label: m[1].trim() })
  if ((m = /^(?:type|enter|write|put|fill)(?: in)? ["“'](.+?)["”'](?: (?:in|into|on|as|for) (?:the )?(.+?)(?: (?:field|box|input))?)?$/.exec(t)) || (m = /^(?:type|enter) (.+?) (?:in|into) (?:the )?(.+?)(?: (?:field|box|input))$/.exec(t))) return hit({ do: 'type', text: m[1], field: m[2] })
  // searching
  const s = /^(?:please |can you )?(?:(?:do a )?(?:google |web )?search|google|look up)(?: (?:the web|online|google|the internet|(?:on )?(youtube|github|amazon|flipkart|wikipedia|reddit)))?(?: for| about)? (.+)$/.exec(t) ?? /^(.+?)(?: a+h?| pathi| patthi)? (?:search pannu(?:nga)?|thedu(?:nga)?)$/.exec(t)?.reduce<string[]>((a, x, i) => (i === 1 ? [a[0], '', x] : [x]), []) ?? /^(.+?)(?:ஐ|ப் பற்றி|யை)? ?(?:தேடு(?:ங்கள்)?)$/.exec(t)?.reduce<string[]>((a, x, i) => (i === 1 ? [a[0], '', x] : [x]), [])
  if (s) { let q = s[2].trim(), site = s[1]; const tail = / (?:on|in) (youtube|github|amazon|flipkart|wikipedia|reddit)$/.exec(q); if (tail) { q = q.slice(0, tail.index); site = tail[1] } if (q && !(OURS.test(q) && !ex)) return hit({ do: 'search', q, on: site || undefined }, ex || !!site) }
  // opening
  const target = (/^(?:please |can you )?(?:open|go to|visit|launch|browse(?: to)?|load|take me to|show me)(?: up)? (?:the |my )?(.+?)(?: (?:web ?site|site|home ?page|page|web ?page))?$/.exec(t) ?? /^(.+?)(?: a+h?| ku| kku)? (?:open pannu(?:nga)?|thira(?:nga)?|po(?:nga)?)$/.exec(t) ?? /^(.+?)(?:ஐ|பை|யை|க்கு)? ?(?:திற(?:க்கவும்)?|போ)$/.exec(t))?.[1]
  if (target) {
    const at = siteOf(target); if (at) return hit({ do: 'open', ...at }, ex || web)
    if (/^(?:chrome|google chrome|the browser|browser)$/.test(target)) return { step: { do: 'open', url: 'https://www.google.com/', name: 'www.google.com' }, explicit: true }
  }
  if (/^(?:open|start|launch) (?:google )?(?:chrome|the browser|browser)$/.test(raw)) return { step: { do: 'open', url: 'https://www.google.com/', name: 'www.google.com' }, explicit: true }
  if ((m = DOMAIN.exec(raw)) && raw.replace(m[0], '').trim().split(/\s+/).filter(Boolean).length <= 1) { const at = siteOf(raw)!; return hit({ do: 'open', ...at }, true) }
  return null
}

/** `browsing`: a page was opened or read recently, so "go back" or "click login" means that page. */
export function parseBrowser(text: string, on: { browsing: boolean; paused?: boolean }): BrowserIntent | null {
  const flat = text.replace(/\s+/g, ' ').trim().replace(/^(?:hey |ok(?:ay)? )?bobo[,!:]?\s*/i, '').replace(/[.!?]+$/, '').trim()
  const t = repair(flat.toLowerCase())
  if (!t) return null
  if (/\bemergency stop\b|\bstop (?:all|everything|all automation|bobo) ?(?:now|immediately)?$|எல்லாவற்றையும் நிறுத்து|\bellam(?:e)? niruthu\b/.test(t)) return { kind: 'emergency' }
  if (/^(?:stop|end|close|disconnect|turn off|disable)\b.*\b(?:browser|chrome|chromium) (?:control|access|session)\b|^disconnect (?:from )?(?:the )?(?:browser|chrome|chromium)$|\b(?:browser|chrome) (?:control )?(?:niruthu|stop pannu)\b/.test(t)) return /session/.test(t) && /^close/.test(t) ? { kind: 'steps', steps: [{ do: 'closeTab' }], explicit: true, chrome: true } : { kind: 'disconnect' }
  if (on.paused && /^(?:continue|carry on|go on|resume|keep going|thodar(?:u|ndhu)?|continue pannu|தொடர்.*)$/.test(t)) return { kind: 'continue' }
  if (on.paused && /^(?:cancel|forget it|never ?mind|drop it|leave it|vendaam|venda|வேண்டாம்)(?: (?:the |that )?(?:browser )?task)?$|^cancel (?:the )?browser task$/.test(t)) return { kind: 'drop' }
  const chrome = /\b(?:chrome|browser)\b|குரோம்/.test(t)
  // several steps in one sentence, but only if every part is a step we understand
  const parts = t.split(/\s*(?:,\s*(?:and\s+)?then\s+|\s+and then\s+|\s+then\s+|;\s*|,\s*(?=(?:open|search|scroll|click|read|summari)))|\s+and\s+(?=(?:open|search|scroll|click|press|read|summari[sz]e|go back|reload|type)\b)|\s+(?:apram|appuram)\s+/).filter(Boolean)
  const steps: Step[] = []; let explicit = false, browsing = on.browsing
  for (const p of parts) { const r = one(p, { browsing }); if (!r) { steps.length = 0; break } steps.push(r.step); explicit ||= r.explicit; browsing = true }
  if (steps.length) return { kind: 'steps', steps: keepCase(steps, flat), explicit, chrome }
  if (BROWSER.test(t) || DOMAIN.test(t) || PAGE.test(t) && on.browsing || /\b(?:fill|complete|submit)\b.*\bform\b/.test(t) || WEBBY.test(t) && !OURS.test(t)) return { kind: 'task', goal: flat, explicit: BROWSER.test(t) || DOMAIN.test(t), chrome }
  return null
}
/** Matching is done in lower case; what gets typed or searched keeps the person's own capitals. */
function keepCase(steps: Step[], flat: string): Step[] { const low = flat.toLowerCase(), own = (s: string) => { const i = low.indexOf(s); return i < 0 ? s : flat.slice(i, i + s.length) }; return steps.map((s) => (s.do === 'search' ? { ...s, q: own(s.q) } : s.do === 'type' ? { ...s, text: own(s.text) } : s)) }

const ON: Record<string, (q: string) => string> = { youtube: (q) => `https://www.youtube.com/results?search_query=${q}`, github: (q) => `https://github.com/search?q=${q}`, amazon: (q) => `https://www.amazon.in/s?k=${q}`, flipkart: (q) => `https://www.flipkart.com/search?q=${q}`, wikipedia: (q) => `https://en.wikipedia.org/w/index.php?search=${q}`, reddit: (q) => `https://www.reddit.com/search/?q=${q}` }
export const searchUrl = (q: string, on?: string) => (on && ON[on] ? ON[on] : (x: string) => `https://www.google.com/search?q=${x}`)(encodeURIComponent(q.slice(0, 150)))
