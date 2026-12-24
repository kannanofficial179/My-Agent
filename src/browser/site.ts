/** What Bobo read of a whole website, so questions can be answered from all of it. Memory only: gone when Hobbay closes, the cache is cleared or Bobo is disconnected. */
import { BOILER, isMenu, names } from './analyse'
import { terms } from '@/research/engine'
import { isPrivatePage } from '@/adaptive/adapters'
import type { PageContent } from './types'
import { cleanUrl, hostOf } from './url'

export interface Link { text: string; url: string }
export interface Site { host: string; pages: PageContent[]; queue: Link[]; seen: Set<string>; failed: string[]; start: Link }
const sites = new Map<string, Site>(), KEEP = 3
/** Pages per request to analyse a site. “Continue” goes on from there. */
export const PAGES = 20
/** Shortest time on each page, so neither the site nor Hobbay's reader is rushed (15 pages a minute are allowed). */
export const pace = { ms: 4300, look: 480 }
export const siteFor = (host: string) => sites.get(host)
export const clearSites = () => sites.clear()
export function beginSite(host: string, start: Link): Site { const s: Site = { host, pages: [], queue: [start], seen: new Set([key(start.url)]), failed: [], start }; sites.delete(host); sites.set(host, s); while (sites.size > KEEP) sites.delete(sites.keys().next().value!); return s }

const key = (u: string) => cleanUrl(u).replace(/#.*$/, '').replace(/\?$/, '').replace(/\/(?:index\.(?:php|html?))?$/, '').replace(/^https?:\/\/(?:www\.)?/, '')
/** A link that does something, needs an account, or is a file. The frame carries the person's own sign-in, so none of these are opened for them. */
const LEAVE = /\b(?:log-?(?:in|out)|sign-?(?:in|up|out)|register|account|cart|checkout|basket|buy|order-now|delete|remove|unsubscribe|subscribe|add-?to|vote|like|share|admin|wp-login|password|oauth|edit|action)\b|\.(?:pdf|jpe?g|png|gif|webp|svg|zip|rar|docx?|xlsx?|pptx?|mp[34]|avi|exe|apk|xml|rss)(?:$|\?)/i
export function enqueue(s: Site, links: Link[]) {
  for (const l of links) { const k = key(l.url); if (s.seen.has(k) || hostOf(l.url) !== s.host || LEAVE.test(l.url.replace(/^https?:\/\/[^/]+/, '')) || isPrivatePage({ host: s.host, url: k }) || s.seen.size > 400) continue; s.seen.add(k); s.queue.push(l) }
  // the pages people ask about most are read first, so they are not among the ones left over
  const first = (l: Link) => (['contact', 'about', 'products', 'prices'].some((w) => names(l.text, w) >= 1.4) ? 0 : 1); s.queue.sort((a, z) => first(a) - first(z))
}
const MONEY = /[₹$€£]|\bRs\.?|\bINR\b/
const PERSON = /\b(?:Mr|Mrs|Ms|Dr|Shri|Smt|Sri)\b|^(?:\p{Lu}[\p{L}.]+\s?){2,4}$/u
/** A short line says little alone (“Managing Director”): it is given with the lines next to it. For “who”, the one that is a name. */
function beside(blocks: PageContent['blocks'], i: number, who: boolean, money: boolean): string {
  const near = [blocks[i - 1], blocks[i + 1]].map((x) => (x && !x.h && x.text.length < 120 ? x.text : '')), me = blocks[i].text
  if (money && MONEY.test(me)) return me
  if (money && MONEY.test(near[1]) && !MONEY.test(me)) return `${me} · ${near[1]}`
  if (who && near[1] && /\b(?:Mr|Mrs|Ms|Dr|Shri|Smt|Sri)\b/.test(me)) return `${me}, ${near[1]}`
  if (who && !/\b(?:Mr|Mrs|Ms|Dr|Shri|Smt|Sri)\b/.test(me)) { const name = near.find((x) => /\b(?:Mr|Mrs|Ms|Dr|Shri|Smt|Sri)\b/.test(x)) ?? near.find((x) => PERSON.test(x)); if (name) return `${name}, ${me}` }
  return [near[0], me, near[1]].filter(Boolean).join(' · ')
}
/** The passages of the whole site that speak to a question. Rare words count most; a page named for the subject counts too. */
export function askSite(s: Site, q: string, max = 5): { page: PageContent; under: string; text: string; score: number }[] {
  const who = /^who\b/i.test(q), money = /\b(?:how much|price|cost|rate)\b/i.test(q), all = s.pages.flatMap((page) => { let under = ''; return page.blocks.flatMap((b, i) => { if (BOILER.test(b.text) || isMenu(b.text)) return []; if (b.h && b.text.length < 120) { under = b.text; const next = page.blocks[i + 1]; return next && !next.h ? [] : [{ page, i, under: '', text: money && next && MONEY.test(page.blocks[i + 2]?.text ?? '') ? `${b.text} · ${page.blocks[i + 2].text}` : b.text }] } return [{ page, i, under, text: b.text.length < 60 ? beside(page.blocks, i, who, money) : b.text }] }) })
  const want = [...new Set(terms(q))].filter((w) => !/^(?:much|many|tell|does|when|where|find|show)$/.test(w)); if (!want.length || !all.length) return []
  // a word the site never uses says little about where the answer is
  const weigh = (n: number) => (n ? 1 : .25) * Math.log(1 + all.length / (1 + n))
  const bags = all.map((p) => new Set(terms(p.text))), heads = all.map((p) => new Set(terms(p.under))), weight = new Map(want.map((w) => [w, weigh(bags.filter((b, i) => b.has(w) || heads[i].has(w)).length)]))
  const number = /\b(?:how (?:many|much)|when|what year|price|cost|phone|number)\b/i.test(q), full = want.reduce((a, w) => a + weight.get(w)!, 0)
  const seen = new Set<string>(), titled = new Map(s.pages.map((p) => [p, new Set(terms(p.name || p.title))]))
  return all.map((p, i) => {
    const under = heads[i], title = titled.get(p.page)!; let n = title.size && [...title].every((w) => want.includes(w)) ? 1.5 : 0; for (const w of want) n += weight.get(w)! * (bags[i].has(w) ? 1 : under.has(w) ? .9 : title.has(w) ? .5 : 0)
    const share = n / full; if (/\b(?:what|which|list)\b/i.test(q) && p.text.length < 40) n *= .6; if (money ? MONEY.test(p.text) : number && /\d/.test(p.text)) n *= money ? 1.5 : 1.25; if (who && /\b(?:Mr|Mrs|Ms|Dr|Shri|Smt|Sri)\b|\b[A-Z][a-z]+ [A-Z][a-z]+/.test(p.text)) n *= 1.25
    return { ...p, score: share >= .45 ? n : 0 }
  }).filter((p) => p.score > 0).sort((a, b) => b.score - a.score).filter((p) => { if (seen.has(`${p.page.url} ${p.i - 1}`) || seen.has(`${p.page.url} ${p.i + 1}`)) return false; seen.add(`${p.page.url} ${p.i}`); const k = p.text.toLowerCase().slice(0, 120); if (seen.has(k)) return false; seen.add(k); return true }).filter((p, _, a) => p.score >= a[0].score * .7).slice(0, max)
}
