/**
 * Whether a film may be kept from a page. The answer is no unless something says yes: the film's own record, its official site, or a library
 * that checks its licences. A stranger's upload that calls a cinema film "free" is not a permission, however it is labelled.
 */
import type { Film } from './identify'

export interface Licence { label: string; /** The page's own words. */ quote?: string; url?: string }
export interface Seen { url: string; title: string; blocks: { text: string }[]; links: { text: string; url: string }[] }
const NAMES: Record<string, string> = { by: 'Attribution', 'by-sa': 'Attribution-ShareAlike', 'by-nd': 'Attribution-NoDerivatives', 'by-nc': 'Attribution-NonCommercial', 'by-nc-sa': 'Attribution-NonCommercial-ShareAlike', 'by-nc-nd': 'Attribution-NonCommercial-NoDerivatives' }
const SAYS = /(?:licen[cs]ed|released|available|distributed|published)\s+(?:\w+\s+){0,3}?under\s+(?:\w+\s+){0,5}?creative\s?commons|creative\s?commons\s*(?:attribution|zero|cc0)|\b(?:is|are|was|fell|passed|entered|now)\b[^.]{0,30}\b(?:in|into)\s+the\s+public\s+domain/i
/** Footers speak about the website's own text, not about a film; and "not in the public domain" is the opposite. */
const ELSE = /\b(?:text|content|contents|articles?|this (?:site|website|page|wiki|blog)|unless otherwise|except where|structured data)\b|\bnot\b[^.]{0,40}public domain|all rights reserved/i
export function licenceOn(p: Seen): Licence | null {
  const quote = p.blocks.find((b) => b.text.length < 700 && SAYS.test(b.text) && !ELSE.test(b.text))?.text.slice(0, 240), link = p.links.find((l) => /creativecommons\.org\/(?:licenses\/[a-z-]+|publicdomain\/(?:mark|zero))\//i.test(l.url)), m = link && /creativecommons\.org\/(licenses|publicdomain)\/([a-z-]+)\/([\d.]+)?/i.exec(link.url)
  if (!m && !quote) return null
  return { label: m ? (m[1] === 'publicdomain' ? 'public domain' : `Creative Commons ${NAMES[m[2]] ?? m[2].toUpperCase()}${m[3] ? ` ${m[3]}` : ''}`) : /public\s+domain/i.test(quote!) ? 'public domain' : 'Creative Commons', ...(quote ? { quote } : {}), ...(link ? { url: link.url } : {}) }
}
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase() } catch { return '' } }
const SHARED = /^(?:(?:[\w-]+\.)*(?:youtube|facebook|instagram|x|twitter|wordpress|blogspot|github|google|vimeo|tumblr|medium|imdb|wixsite|archive)\.(?:com|org|io)|(?:[\w-]+\.)?wikipedia\.org)$/
/** Part of the film's own site. An address on a site anyone can publish on proves nothing. */
export const isOfficial = (url: string, f: Film) => { const h = hostOf(url); return !!h && !SHARED.test(h) && f.official.some((o) => { const x = hostOf(o); return !!x && !SHARED.test(x) && (h === x || h.endsWith(`.${x}`)) }) }
/** Wikimedia Commons takes only free files, and people check their licences. */
export const isReviewed = (url: string) => hostOf(url) === 'commons.wikimedia.org'
const same = (a: string, b: string) => { try { return decodeURIComponent(a).replace(/[?#].*$/, '').replace(/ /g, '_') === decodeURIComponent(b).replace(/[?#].*$/, '').replace(/ /g, '_') } catch { return a === b } }

export type Verdict = { ok: true; licence: string; why: string } | { ok: false; why: string }
export function mayKeep(f: Film, p: Seen): Verdict {
  const l = licenceOn(p), official = isOfficial(p.url, f), listed = f.pages.some((x) => same(x, p.url)), h = hostOf(p.url)
  if (f.rights.kind === 'free') {
    const own = `${f.rights.label}${f.rights.where ? ` in ${f.rights.where}` : ''}`
    if (l) return { ok: true, licence: own, why: `The film is recorded as ${own}, and this page says so too (${l.label}).` }
    if (official || listed || isReviewed(p.url)) return { ok: true, licence: own, why: `The film is recorded as ${own}, and ${official ? 'this is its official site' : 'its record names this page as the film’s copy'}.` }
    return { ok: false, why: `${h} doesn’t say under what licence it offers the file.` }
  }
  // an open licence is a permission from the owner of a copyrighted film; “public domain” contradicts the record
  if (l && l.label === 'public domain' && f.rights.kind === 'protected') return { ok: false, why: `${h} calls it public domain, but the film is recorded as copyrighted, so I don’t rely on that.` }
  if (isReviewed(p.url) && l) return { ok: true, licence: l.label, why: `Wikimedia Commons lists the file under ${l.label}.` }
  if (official && l?.quote) return { ok: true, licence: l.label, why: `The film’s official site says: “${l.quote.slice(0, 160)}”` }
  if (l) return { ok: false, why: `${h} calls it ${l.label}, but that is only the uploader’s word: ${f.rights.kind === 'protected' ? 'the film is recorded as copyrighted' : 'no record confirms it'}.` }
  return { ok: false, why: `${h} shows no permission to download the film.` }
}

/** Sites and wordings that only pirate copies use. They are not opened at all. */
const PIRATE = /tamil(?:rockers?|yogi|blasters?|mv|gun|dbox|play|print)|1tamil|isaimini|isaidub|moviesda|kuttymovies|kutty(?:web|rockers)|jiorockers|movierulz|filmyzilla|filmywap|filmy4wap|vegamovies|bolly4u|khatrimaza|hdhub4u|worldfree4u|9xmovies|mp4moviez|123movies|fmovies|gomovies|putlocker|soap2day|yts\.|yify|rarbg|1337x|piratebay|torrent|magnet:|ibomma|skymovies|downloadhub|dvdplay|cinevood|telegram|t\.me\//i
export const isPirate = (url: string, title = '') => PIRATE.test(url) || /\btorrent\b|\b(?:hdrip|dvdscr|camrip|webrip|predvd|x264|x265|hevc)\b/i.test(title)
/** Licensed services and shops. They have their own apps and rules for watching offline, so they are named, never downloaded from. */
const SERVICES: [RegExp, string][] = [[/(?:^|\.)netflix\.com$/, 'Netflix'], [/(?:^|\.)primevideo\.com$/, 'Prime Video'], [/(?:^|\.)(?:hotstar|jiohotstar)\.com$/, 'JioHotstar'], [/(?:^|\.)sonyliv\.com$/, 'Sony LIV'], [/(?:^|\.)zee5\.(?:com|in)$/, 'ZEE5'], [/(?:^|\.)sunnxt\.com$/, 'Sun NXT'], [/(?:^|\.)aha\.video$/, 'aha'], [/(?:^|\.)jiocinema\.com$/, 'JioCinema'], [/(?:^|\.)mxplayer\.in$/, 'MX Player'], [/^tv\.apple\.com$/, 'Apple TV'], [/^play\.google\.com$/, 'Google Play'], [/(?:^|\.)mubi\.com$/, 'MUBI'], [/(?:^|\.)airtelxstream\.in$/, 'Airtel Xstream'], [/(?:^|\.)jiotv\.com$/, 'JioTV'], [/(?:^|\.)tataplaybinge\.com$/, 'Tata Play Binge'], [/(?:^|\.)yupptv\.com$/, 'YuppTV'], [/(?:^|\.)tubitv\.com$/, 'Tubi'], [/(?:^|\.)plex\.tv$/, 'Plex'], [/(?:^|\.)hulu\.com$/, 'Hulu'], [/(?:^|\.)disneyplus\.com$/, 'Disney+'], [/(?:^|\.)youtube\.com$/, 'YouTube'], [/(?:^|\.)erosnow\.com$/, 'Eros Now'], [/(?:^|\.)simplysouth\.tv$/, 'Simply South']]
export const serviceOf = (url: string) => SERVICES.find(([re]) => re.test(hostOf(url)))?.[1]
