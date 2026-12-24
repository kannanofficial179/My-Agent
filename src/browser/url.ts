/** Addresses: what a person types, what may be opened, and what may be remembered. Pure. */
import { distance } from '@/agent/nlp/fuzzy'
import type { SearchId } from './types'

export const SITES: Record<string, string> = {
  youtube: 'www.youtube.com', github: 'github.com', google: 'www.google.com', gmail: 'mail.google.com', wikipedia: 'www.wikipedia.org', amazon: 'www.amazon.in', flipkart: 'www.flipkart.com', reddit: 'www.reddit.com',
  linkedin: 'www.linkedin.com', twitter: 'x.com', facebook: 'www.facebook.com', instagram: 'www.instagram.com', whatsapp: 'web.whatsapp.com', 'stack overflow': 'stackoverflow.com', stackoverflow: 'stackoverflow.com', netflix: 'www.netflix.com',
  'google drive': 'drive.google.com', 'google docs': 'docs.google.com', 'google maps': 'maps.google.com', chatgpt: 'chatgpt.com', npm: 'www.npmjs.com', mdn: 'developer.mozilla.org', coursera: 'www.coursera.org', udemy: 'www.udemy.com', irctc: 'www.irctc.co.in', figma: 'www.figma.com', notion: 'www.notion.so', gitlab: 'gitlab.com', vercel: 'vercel.com', spotify: 'open.spotify.com',
}
const TA_SITES: [RegExp, string][] = [[/யூ\s?டியூப்/, 'youtube'], [/கூகுள்|கூகிள்/, 'google'], [/விக்கிபீடியா/, 'wikipedia'], [/கிட்ஹப்/, 'github']]
export const DOMAIN = /\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:com|org|net|in|io|dev|app|ai|co|edu|gov|info|me|tv|test|xyz|uk|us|ca|de|fr|jp|au|lk|sg))(\/[^\s]*)?(?=$|[\s,;!?)]|\.(?:\s|$))/i
export function siteOf(text: string): { url: string; name: string } | null {
  const d = DOMAIN.exec(text); if (d) return { url: `https://${d[1].toLowerCase()}${d[2] ?? '/'}`, name: d[1].toLowerCase() }
  const t = text.toLowerCase().trim()
  for (const [re, k] of TA_SITES) if (re.test(t)) return { url: `https://${SITES[k]}/`, name: SITES[k] }
  if (SITES[t]) return { url: `https://${SITES[t]}/`, name: SITES[t] }
  // "youtub", "gihub": only close to a name we know, and never for short words
  if (/^[a-z]{5,}$/.test(t)) for (const k of Object.keys(SITES)) if (k.length >= 5 && !k.includes(' ') && distance(t, k) <= (k.length >= 8 ? 2 : 1)) return { url: `https://${SITES[k]}/`, name: SITES[k] }
  return null
}
export const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }

/** What the address bar should do with the text. A full address wins; anything else is a search. */
export function parseInput(raw: string): { url: string } | { q: string } | null {
  const t = raw.trim(); if (!t) return null
  if (/^https?:\/\//i.test(t)) return { url: t }
  if (!/\s/.test(t) && /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i.test(t)) return { url: `https://${t}` }
  const site = SITES[t.toLowerCase()]; if (site) return { url: `https://${site}/` }      // “google” means the site, not a search for the word
  return { q: t }
}
const LOCAL = /^(?:localhost|.*\.local|.*\.internal|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[)/i
/** Returns the address to open, or why it may not be. Hobbay never frames itself: a framed copy could reach into the app. */
export function safeAddress(raw: string, self = typeof location === 'undefined' ? '' : location.origin): { url: string } | { reason: string } {
  let u: URL; try { u = new URL(raw) } catch { return { reason: 'That is not a web address.' } }
  if (!/^https?:$/.test(u.protocol)) return { reason: 'Only web addresses (https) can be opened here.' }
  if (u.username || u.password) return { reason: 'Addresses with a name or password in them are not opened.' }
  if (u.origin === self) return { reason: 'That is Hobbay itself. It is already open.' }
  if (LOCAL.test(u.hostname) || !u.hostname.includes('.')) return { reason: 'Addresses on your own network can’t be opened here.' }
  if (u.protocol === 'http:') { u.protocol = 'https:'; if (u.port === '80') u.port = '' }      // an insecure page cannot be shown inside a secure one
  return { url: u.href }
}
const SECRET = /^(?:.*(?:token|secret|passw|session|signature|otp).*|code|key|auth|sid|sig|state|pwd|apikey|api_key)$/i
/** The address without anything that looks like a credential. This is the only form that is stored or sent to be read. */
export function cleanUrl(raw: string): string { try { const u = new URL(raw); for (const k of [...u.searchParams.keys()]) if (SECRET.test(k)) u.searchParams.delete(k); if (/(?:token|code|key)=/i.test(u.hash)) u.hash = ''; return u.href } catch { return raw } }

/** Pages these search engines serve for showing inside other apps: Bing's results as they are, Google's with its igu switch. Their other pages refuse. */
const google = (u: URL) => /^(?:www\.)?google\.(?:com|co\.in)$/.test(u.hostname) && /^\/(?:search|webhp)?$/.test(u.pathname)
export function embeds(url: string): boolean { try { const u = new URL(url); return google(u) || /^(?:www\.)?bing\.com$/.test(u.hostname) && u.pathname === '/search' } catch { return false } }
/** On a computer these send their desktop layout however narrow the window is. Phones get the phone one. */
export const autoFit = (url: string) => (embeds(url) && !(typeof navigator !== 'undefined' && /Mobi/.test(navigator.userAgent)) ? 700 : 0)
/** YouTube refuses to be framed as a site but offers its own player for single videos. */
export function frameSrc(url: string): { src: string; player: boolean } {
  try {
    const u = new URL(url), h = u.hostname.replace(/^(?:www|m)\./, ''), id = h === 'youtu.be' ? u.pathname.slice(1) : h === 'youtube.com' ? u.searchParams.get('v') ?? /^\/(?:shorts|embed|live)\/([\w-]{11})/.exec(u.pathname)?.[1] : undefined
    if (google(u)) { if (u.pathname === '/') u.pathname = '/webhp'; u.searchParams.set('igu', '1'); return { src: u.href, player: false } }
    if (id && /^[\w-]{11}$/.test(id)) return { src: `https://www.youtube-nocookie.com/embed/${id}?rel=0`, player: true }
  } catch { /* shown as is */ }
  return { src: url, player: false }
}

const ON: Record<string, (q: string) => string> = { youtube: (q) => `https://www.youtube.com/results?search_query=${q}`, github: (q) => `https://github.com/search?q=${q}`, amazon: (q) => `https://www.amazon.in/s?k=${q}`, flipkart: (q) => `https://www.flipkart.com/search?q=${q}`, wikipedia: (q) => `https://en.wikipedia.org/w/index.php?search=${q}`, reddit: (q) => `https://www.reddit.com/search/?q=${q}`, google: (q) => `https://www.google.com/search?q=${q}`, duckduckgo: (q) => `https://duckduckgo.com/?q=${q}`, bing: (q) => `https://www.bing.com/search?q=${q}` }
/** A site's own search page. */
export const searchUrl = (q: string, on: string) => (ON[on] ?? ON.duckduckgo)(encodeURIComponent(q.slice(0, 150)))
export const SEARCH: { value: SearchId; label: string }[] = [{ value: 'bing', label: 'Bing' }, { value: 'google', label: 'Google' }, { value: 'list', label: 'Hobbay’s short list' }, { value: 'duckduckgo', label: 'DuckDuckGo (system browser)' }]
