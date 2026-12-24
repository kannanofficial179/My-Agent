/** ActivityAdapterRegistry: each adapter says which pages are its kind and what counts as interest there. Adding one here is all a new activity needs. */
import type { AdapterId, Observation } from './types'

export interface Glimpse { host: string; url: string; title: string; text: string }
export interface Adapter {
  id: AdapterId; name: string
  match(p: Glimpse): boolean
  /** Below `skip` ms the person moved straight on; above `engage` they stayed. */
  skip: number; engage: number
  /** What this adapter can honestly tell, shown to the person. */
  sees: string
}
const on = (...s: string[]) => (p: Glimpse) => s.some((h) => p.host === h || p.host.endsWith(`.${h}`))
const registry: Adapter[] = []
export const registerAdapter = (a: Adapter, first = false) => { const i = registry.findIndex((x) => x.id === a.id); if (i >= 0) registry.splice(i, 1); if (first) registry.unshift(a); else registry.push(a) }
export const adapters = () => registry as readonly Adapter[]
export const adapterFor = (p: Glimpse): Adapter => registry.find((a) => a.match(p)) ?? registry[registry.length - 1]
export const adapterById = (id: string) => registry.find((a) => a.id === id)

registerAdapter({ id: 'social', name: 'Reels, Shorts and feeds', skip: 3500, engage: 12_000, match: (p) => on('instagram.com', 'facebook.com', 'x.com', 'twitter.com', 'reddit.com', 'tiktok.com', 'threads.net', 'pinterest.com', 'linkedin.com')(p) || /youtube\.com\/shorts\//.test(p.url), sees: 'Which posts were on screen, for how long, and their visible captions. Not likes, saves or anything the page does not show.' })
registerAdapter({ id: 'video', name: 'Watching videos', skip: 8000, engage: 60_000, match: on('youtube.com', 'vimeo.com', 'dailymotion.com', 'twitch.tv', 'ted.com'), sees: 'Video titles and time on the page. Finished videos only when the player shows its position.' })
registerAdapter({ id: 'shopping', name: 'Shopping', skip: 5000, engage: 25_000, match: (p) => on('amazon.in', 'amazon.com', 'flipkart.com', 'myntra.com', 'ebay.com', 'meesho.com', 'ajio.com', 'etsy.com', 'walmart.com')(p) || /\b(?:add to (?:cart|bag|basket)|buy now)\b/i.test(p.text), sees: 'Product pages viewed and for how long. Never the cart, checkout, orders or payment.' })
registerAdapter({ id: 'research', name: 'Searching', skip: 2000, engage: 15_000, match: (p) => /(?:^|\.)(?:google|bing|duckduckgo|wikipedia|stackoverflow|scholar\.google)\./.test(`${p.host}.`) || p.host === 'search' || / - Google Search$/.test(p.title), sees: 'Search words shown in the page title and which reference pages were opened.' })
registerAdapter({ id: 'productivity', name: 'Work tools', skip: 4000, engage: 60_000, match: on('github.com', 'gitlab.com', 'notion.so', 'figma.com', 'trello.com', 'atlassian.net', 'asana.com', 'docs.google.com', 'todoist.com'), sees: 'Which areas of the tool you visit and in what order. Not what is written in your documents.' })
registerAdapter({ id: 'gaming', name: 'Playing games', skip: 5000, engage: 60_000, match: on('chess.com', 'lichess.org', 'poki.com', 'crazygames.com'), sees: 'For Hobbay chess: every move of your saved games. For games on websites: only which game was open and for how long.' })
registerAdapter({ id: 'reading', name: 'Reading', skip: 6000, engage: 40_000, match: (p) => p.text.length > 350 && p.text.split('\n').some((l) => l.length > 140), sees: 'Article titles, topic and reading time.' })
registerAdapter({ id: 'custom', name: 'Sites you add yourself', skip: 4000, engage: 30_000, match: () => false, sees: 'Page titles, time and the order of pages.' })
registerAdapter({ id: 'navigation', name: 'Moving around websites', skip: 3000, engage: 30_000, match: () => true, sees: 'Page titles, time and the order of pages.' })

// ---------- understanding what a page is about, on the device
const TOPICS: Record<string, string> = {
  programming: 'programming coding code developer javascript typescript python react java software api github tutorial algorithm frontend backend css html linux web development',
  'AI and data': 'ai artificial intelligence machine learning neural llm chatgpt claude gemini data science model prompt', technology: 'technology tech smartphone phone android iphone laptop gadget review processor unboxing',
  sports: 'cricket football ipl match goal wicket tennis badminton olympics kabaddi fifa tournament', fitness: 'workout gym fitness yoga exercise muscle diet protein running', food: 'recipe cooking food biryani kitchen cook restaurant baking dish',
  music: 'song music album lyrics singer melody remix concert bgm', film: 'movie film trailer cinema actor actress kollywood bollywood teaser series', news: 'news breaking election government minister politics police court', finance: 'stock market invest investment mutual fund trading loan budget tax economy',
  travel: 'travel trip hotel flight tourism beach destination vlog', education: 'course lesson exam study university lecture school learn syllabus', science: 'science physics chemistry biology space nasa research experiment', gaming: 'game gaming gameplay chess esports playstation xbox minecraft freefire bgmi',
  fashion: 'fashion dress outfit style saree shirt shoes makeup', comedy: 'comedy funny memes meme joke prank standup', 'art and design': 'design art drawing illustration photography typography figma ui',
}
const INDEX = new Map<string, string[]>(); for (const [t, w] of Object.entries(TOPICS)) for (const x of w.split(' ')) INDEX.set(x, [...(INDEX.get(x) ?? []), t])
const NATIVE: [RegExp, string][] = [[/சமையல்|உணவு/, 'food'], [/பாடல்|இசை/, 'music'], [/திரைப்பட|சினிமா/, 'film'], [/செய்தி/, 'news'], [/கிரிக்கெட்|விளையாட்டு/, 'sports'], [/கல்வி|பாடம்/, 'education'], [/நகைச்சுவை/, 'comedy']]
/** Up to two topics, and only with real support in the words: the title counts double. No match means no topic, not a guess. */
export function topicsOf(p: Glimpse): string[] {
  const score = new Map<string, number>(), add = (s: string, w: number) => { for (const x of new Set(s.toLowerCase().match(/[a-z]{2,}/g) ?? [])) for (const t of INDEX.get(x) ?? INDEX.get(x.replace(/s$/, '')) ?? []) score.set(t, (score.get(t) ?? 0) + w) }
  add(p.title, 2); add(p.text, 1); for (const [re, t] of NATIVE) if (re.test(p.title + p.text)) score.set(t, (score.get(t) ?? 0) + 2)
  return [...score].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t]) => t)
}
export function languageOf(s: string): string | undefined {
  const n = (re: RegExp) => (s.match(re) ?? []).length, ta = n(/[\u0B80-\u0BFF]/g), hi = n(/[\u0900-\u097F]/g), te = n(/[\u0C00-\u0C7F]/g), ml = n(/[\u0D00-\u0D7F]/g), en = n(/[A-Za-z]/g), all = ta + hi + te + ml + en
  if (all < 25) return undefined
  return ([['Tamil', ta], ['Hindi', hi], ['Telugu', te], ['Malayalam', ml], ['English', en]] as const).find(([, x]) => x / all > .5)?.[0]
}
/** “3:20 / 4:05” or “3 minutes 20 seconds of 4 minutes 5 seconds”. Null when the player shows nothing. */
export function progressOf(text: string): number | null {
  const m = /(\d+):(\d\d)(?::(\d\d))?\s*(?:\/|of)\s*(\d+):(\d\d)(?::(\d\d))?/.exec(text); const sec = (a?: string, b?: string, c?: string) => (c === undefined ? Number(a) * 60 + Number(b) : Number(a) * 3600 + Number(b) * 60 + Number(c))
  if (m) { const total = sec(m[4], m[5], m[6]); return total ? Math.min(1, sec(m[1], m[2], m[3]) / total) : null }
  const w = /(?:(\d+) minutes? )?(\d+) seconds? of (?:(\d+) minutes? ?)?(?:(\d+) seconds?)?/i.exec(text); if (!w) return null
  const total = Number(w[3] ?? 0) * 60 + Number(w[4] ?? 0); return total ? Math.min(1, (Number(w[1] ?? 0) * 60 + Number(w[2])) / total) : null
}

const PRIVATE = /(^|\.)(mail|webmail|outlook|inbox|messages?|messenger|whatsapp|telegram|signal|teams|slack|discord|accounts?|login|auth|id|vault|passwords?|health|patient)\.|bank|paypal|razorpay|paytm|phonepe|stripe|bitwarden|\/(direct|messages?|inbox|chat|dm|checkout|payments?|account|login|signin|settings)(\/|$)/i
/** Messages, mail, money and sign-in pages. The phone refuses them too; this is the second check. */
export const isPrivatePage = (p: Pick<Glimpse, 'host' | 'url'>) => PRIVATE.test(p.host) || PRIVATE.test(p.url)

/** Turns one finished look at a page into facts. The text is used here and then gone. */
export function understand(p: Glimpse, ms: number, meta: Pick<Observation, 'id' | 'session' | 'at' | 'source' | 'owner'>, best = progressOf(p.text)): Observation | null {
  if (!p.host || isPrivatePage(p) || ms < 700) return null
  const a = adapterFor(p), q = /^(.{2,120}?) - Google Search$/.exec(p.title)?.[1] ?? /^Search: (.+)$/.exec(p.title)?.[1]
  const signal: Observation['signal'] = best !== null && best >= .9 ? 'completed' : ms < a.skip ? 'skipped' : ms >= a.engage ? 'engaged' : 'glanced'
  return { kind: 'observation', ...meta, adapter: a.id, site: p.host.replace(/^(?:www|m)\./, ''), url: p.url.replace(/[?#].*$/, '').slice(0, 300), title: p.title.slice(0, 160), ms: Math.min(ms, 30 * 60_000), signal, topics: topicsOf(p), language: languageOf(`${p.title} ${p.text}`), query: q }
}
