// Two jobs for one public web address, both only when the app asks:
//   ?url=…          its readable text, headings and links
//   ?url=…&frame=1  whether the site's own headers allow it to be shown inside another site (nothing else is kept)
// The page is treated as untrusted data:
// only text is returned, never scripts or markup. It refuses private addresses, respects robots.txt, and limits size and time.
import { guard } from './_guard.js'
import { lookup } from 'node:dns/promises'
import net from 'node:net'

const UA = 'HobbayBot/1.0 (+reader for the person who asked; honours robots.txt)'
const MAX_BYTES = 1_500_000
const privateIp = (ip) => {
  if (net.isIPv6(ip)) return /^(::1|::|fc|fd|fe80)/i.test(ip) || /^::ffff:(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(ip)
  const [a, b] = ip.split('.').map(Number)
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
}
async function safeUrl(raw) {
  let u; try { u = new URL(raw) } catch { return null }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null
  if (u.port && !['80', '443', ''].includes(u.port)) return null
  try { const addrs = await lookup(u.hostname, { all: true }); if (!addrs.length || addrs.some((a) => privateIp(a.address))) return null } catch { return null }
  return u
}
async function robotsAllows(u) {
  try {
    const r = await fetch(`${u.origin}/robots.txt`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(4000), redirect: 'follow' })
    if (r.status === 401 || r.status === 403) return false
    if (!r.ok) return true
    const lines = (await r.text()).split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean)
    let applies = false, groupHasAgent = false, best = { len: -1, allow: true }
    for (const l of lines) {
      const i = l.indexOf(':'); if (i < 0) continue
      const k = l.slice(0, i).trim().toLowerCase(), v = l.slice(i + 1).trim()
      if (k === 'user-agent') { if (!groupHasAgent) applies = false; groupHasAgent = true; if (v === '*' || /hobbaybot/i.test(v)) applies = true; continue }
      groupHasAgent = false
      if (!applies || (k !== 'allow' && k !== 'disallow') || !v) continue
      const rx = new RegExp(`^${v.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')}`)
      if (rx.test(u.pathname + u.search) && v.length > best.len) best = { len: v.length, allow: k === 'allow' }
    }
    return best.allow
  } catch { return true }
}
const entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&rsquo;': '’', '&lsquo;': '‘', '&ldquo;': '“', '&rdquo;': '”', '&mdash;': '—', '&ndash;': '–' }
const decode = (s) => s.replace(/&(?:amp|lt|gt|quot|#39|nbsp|copy|rsquo|lsquo|ldquo|rdquo|mdash|ndash);/g, (m) => entities[m] ?? '©').replace(/&#x([0-9a-f]{1,6});/gi, (m, n) => { const c = parseInt(n, 16); return c <= 0x10ffff ? String.fromCodePoint(c) : m }).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
const meta = (html, re) => { const m = re.exec(html); return m ? decode(m[1]).trim() : undefined }
export function extract(html) {
  const title = meta(html, /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) || meta(html, /<title[^>]*>([^<]+)/i)
  const published = meta(html, /<meta[^>]+(?:property|name)=["'](?:article:published_time|datePublished|date|pubdate)["'][^>]+content=["']([^"']+)/i) || meta(html, /"datePublished"\s*:\s*"([^"]+)"/) || meta(html, /<time[^>]+datetime=["']([^"']+)/i)
  const image = meta(html, /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i)
  const body = (/<(?:article|main)[\s>][\s\S]*<\/(?:article|main)>/i.exec(html)?.[0] ?? html)
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<\/(p|div|li|h[1-6]|br|tr|section)>/gi, '\n').replace(/<[^>]+>/g, ' ')
  const text = decode(body).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 40).join('\n').slice(0, 8000)
  return { title, published, image, text }
}
/**
 * Headings and paragraphs in page order, footer included (that is where contact details live). Works on old table layouts too.
 * Text that is nothing but links is a menu, not content. A section's own id is kept: it is where a frame can be scrolled to.
 */
const BREAK = /^(?:p|div|li|h[1-6]|td|th|tr|table|ul|ol|dl|dd|dt|section|article|header|footer|main|aside|blockquote|pre|address|figcaption|form|center|hr|body)$/
export function blocksOf(html) {
  const main = /<main[\s>][\s\S]*<\/main>/i.exec(html)?.[0], foot = main && !/<footer/i.test(main) ? [...html.matchAll(/<footer[\s>][\s\S]*?<\/footer>/gi)].at(-1)?.[0] ?? '' : ''
  const src = (main ? main + foot : html.match(/<body[\s>][\s\S]*/i)?.[0] ?? html).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg|nav|iframe|template|select)[\s>][\s\S]*?<\/\1>/gi, ' ')
  const out = []; let size = 0, buf = '', linked = 0, link = 0, h = 0, id = '', num = 0; const ol = []
  const flush = () => {
    const text = decode(buf).replace(/\s+/g, ' ').trim().slice(0, 1200), menu = !h && text.length < 160 && linked >= buf.replace(/[|•·»/]/g, ' ').replace(/\s+/g, ' ').trim().length * .8 || /^(?:toggle navigation|skip to (?:main )?content|menu)$/i.test(text)
    if (text.length >= 3 && !menu && out.at(-1)?.text !== text && size < 24_000 && out.length < 400) { size += text.length; out.push({ ...(h ? { h } : {}), text, ...(id ? { id } : {}), ...(num && !h ? { n: num } : {}) }); id = ''; if (!h) num = 0 }
    buf = ''; linked = 0
  }
  for (const m of src.matchAll(/<(\/?)([a-z][a-z0-9]*)([^>]*)>|([^<]+)/gi)) {
    if (m[4] !== undefined) { buf += m[4]; if (link) linked += m[4].replace(/\s+/g, ' ').trim().length; continue }
    const tag = m[2].toLowerCase(), end = m[1] === '/'
    if (BREAK.test(tag)) { flush(); h = !end && /^h[1-6]$/.test(tag) ? Number(tag[1]) : 0 } else if (tag === 'br') buf += ' '
    // numbered instructions keep their numbers
    if (tag === 'ol' || tag === 'ul') { if (end) ol.pop(); else ol.push(tag === 'ol' ? 0 : null) } else if (tag === 'li' && !end) { num = 0; if (typeof ol.at(-1) === 'number') num = ++ol[ol.length - 1] }
    if (tag === 'a') link = end ? 0 : /\shref/i.test(m[3]) ? 1 : 0
    const own = !end && (/\sid\s*=\s*["']?([\w:.-]{1,80})/i.exec(m[3]) ?? (tag === 'a' ? /\sname\s*=\s*["']?([\w:.-]{1,80})/i.exec(m[3]) : null)); if (own) id = own[1]
  }
  flush(); return out
}
/** Mail addresses and phone numbers the page itself links. */
export const contactsOf = (html) => [...new Set([...html.matchAll(/href\s*=\s*["'](?:mailto|tel):([^"'?]+)/gi)].map((m) => { try { return decodeURIComponent(m[1]).trim() } catch { return m[1].trim() } }))].slice(0, 12)

/** The forms on the page: what they ask for, never anything already in them. Passwords, cards and files are left out. */
export function formsOf(html, base) {
  const text = (s) => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(), at = (t, n) => { const m = new RegExp('\\s' + n + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(t); return m ? decode(m[1] ?? m[2] ?? m[3] ?? '') : '' }
  const out = []
  for (const m of html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').matchAll(/<form([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const body = m[2], fields = [], hidden = {}; let action; try { action = new URL(at(m[1], 'action') || base, base) } catch { continue }
    if (!/^https?:$/.test(action.protocol)) continue
    for (const f of body.matchAll(/<(input)([^>]*)>|<(select|textarea)([^>]*)>([\s\S]*?)<\/\3>/gi)) {
      const tag = (f[1] ?? f[3]).toLowerCase(), attrs = f[2] ?? f[4], type = tag === 'input' ? (at(attrs, 'type') || 'text').toLowerCase() : tag, name = at(attrs, 'name'); if (!name || fields.length >= 30) continue
      if (type === 'hidden') { if (at(m[1], 'method').toLowerCase() !== 'post' && at(attrs, 'value').length < 60) hidden[name] = at(attrs, 'value'); continue }
      if (/^(?:submit|reset|button|image|password|file|radio|checkbox)$/.test(type) || fields.some((x) => x.name === name)) continue
      const id = at(attrs, 'id'), lab = id && [...body.matchAll(/<label([^>]*)>([\s\S]*?)<\/label>/gi)].find((l) => at(l[1], 'for') === id)?.[2], before = body.slice(0, f.index).split(/<(?:input|select|textarea|\/select|\/textarea)[^>]*>/i).at(-1)
      const label = (text(lab || '') || at(attrs, 'aria-label') || at(attrs, 'placeholder') || (before.split(/<\/?(?:p|div|td|tr|li|label|dt|dd|br|fieldset|legend|h[1-6])\b[^>]*>/i).map(text).filter((x) => /\p{L}/u.test(x)).at(-1) ?? '').slice(-60) || name.replace(/[_-]+/g, ' ')).replace(/\s*:\s*$/, '')
      fields.push({ name, label: label.slice(0, 80), type, ...(/\srequired\b/i.test(attrs) || /\*\s*$/.test(label) ? { required: true } : {}), ...(tag === 'select' ? { options: [...(f[5] ?? '').matchAll(/<option[^>]*>([^<]*)/gi)].map((o) => text(o[1])).filter(Boolean).slice(0, 60) } : {}) })
    }
    if (fields.length) out.push({ method: at(m[1], 'method').toLowerCase() === 'post' ? 'post' : 'get', action: action.href, fields, hidden }); if (out.length >= 8) break
  }
  return out
}
/** Reads the site's own answer to "may another site show you in a frame?". frame-ancestors, when present, replaces X-Frame-Options. */
export function frameVerdict(headers, pageUrl, app) {
  const csp = (headers.get('content-security-policy') || '').split(',').map((p) => /(?:^|;)\s*frame-ancestors\s+([^;]*)/i.exec(p)?.[1].trim()).filter((x) => x !== undefined)
  const page = new URL(pageUrl); let mine; try { mine = new URL(app) } catch { mine = null }
  const matches = (src) => {
    const s = src.toLowerCase()
    if (s === '*') return true
    if (s === "'none'") return false
    if (!mine) return false
    if (s === "'self'") return page.origin === mine.origin
    if (/^[a-z]+:$/.test(s)) return s === mine.protocol
    const m = /^(?:([a-z]+):\/\/)?(\*\.)?([^/:]+)(?::(\d+|\*))?/.exec(s); if (!m) return false
    return (!m[1] || `${m[1]}:` === mine.protocol) && (m[2] ? mine.hostname.endsWith(`.${m[3]}`) : mine.hostname === m[3])
  }
  if (csp.length) return csp.every((list) => list.split(/\s+/).some(matches)) ? 'allowed' : 'denied'
  const xfo = (headers.get('x-frame-options') || '').toLowerCase()
  if (/deny/.test(xfo)) return 'denied'
  if (/sameorigin/.test(xfo)) return mine && page.origin === mine.origin ? 'allowed' : 'denied'
  return 'allowed'
}

/** The page's own links, for the in-app browser. Web addresses only. */
export function linksOf(html, base) {
  const out = [], seen = new Set()
  for (const m of html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').matchAll(/<a\s[^>]*?href\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const text = decode(m[2].replace(/<img[^>]*?\salt\s*=\s*["']([^"']*)["'][^>]*>/gi, ' $1 ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 140); if (text.length < 3) continue
    let u; try { u = new URL(decode(m[1]), base) } catch { continue }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || seen.has(u.href)) continue
    seen.add(u.href); out.push({ text, url: u.href }); if (out.length >= 200) break
  }
  return out
}

export default async function handler(req, res) {
  const frameOnly = req.query?.frame === '1'
  if (!(frameOnly ? guard(req, res, 'frame') : guard(req, res, 'page', String(req.query?.url ?? '')))) return
  const send = (status, body, cache = 'no-store') => { res.setHeader('cache-control', cache); res.status(status).json(body) }
  if (req.method !== 'GET') return send(405, { error: 'method not allowed' })
  let u = await safeUrl(String(req.query?.url ?? ''))
  if (!u) return send(400, { state: 'refused', reason: 'That address can’t be fetched.' })
  try {
    for (let hop = 0; hop < 4; hop++) {
      if (!(await robotsAllows(u))) return frameOnly ? send(200, { state: 'ok', frame: 'unknown', url: u.href }) : send(200, { state: 'blocked', reason: 'The site’s robots.txt asks automated readers not to fetch this page.' })
      const r = await fetch(u, { headers: { 'user-agent': UA, accept: 'text/html,text/plain;q=0.9' }, redirect: 'manual', signal: AbortSignal.timeout(8000) })
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { const next = await safeUrl(new URL(r.headers.get('location'), u).href); if (!next) return send(200, { state: 'failed', reason: 'The page redirected somewhere that can’t be fetched.' }); u = next; continue }
      if (frameOnly) {
        // a refusal aimed at robots says nothing about what a person's browser would get
        const frame = [401, 403, 429, 503].includes(r.status) ? 'unknown' : frameVerdict(r.headers, u.href, String(req.headers?.origin || req.headers?.referer || `https://${req.headers?.host ?? ''}`))
        let title
        if (r.ok && /html/.test(r.headers.get('content-type') || '')) { const rd = r.body.getReader(); let head = ''; const d = new TextDecoder(); while (head.length < 60_000 && !/<\/title>/i.test(head)) { const { done, value } = await rd.read(); if (done) break; head += d.decode(value, { stream: true }) } rd.cancel().catch(() => {}); title = meta(head, /<title[^>]*>([^<]+)/i)?.replace(/\s+/g, ' ').slice(0, 160) } else r.body?.cancel().catch(() => {})
        return send(200, { state: 'ok', frame, url: u.href, title, status: r.status }, 'private, max-age=600')
      }
      if (r.status === 401 || r.status === 403 || r.status === 429) return send(200, { state: 'blocked', reason: `The site refused automated access (${r.status}).` })
      if (!r.ok) return send(200, { state: 'failed', reason: `The page answered with an error (${r.status}).` })
      if (!/text\/(html|plain)|application\/xhtml/.test(r.headers.get('content-type') || '')) return send(200, { state: 'failed', reason: 'That isn’t a readable web page.' })
      const reader = r.body.getReader(); const chunks = []; let n = 0
      while (n < MAX_BYTES) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); n += value.length }
      reader.cancel().catch(() => {})
      const html = Buffer.concat(chunks).toString('utf8')
      const out = extract(html), blocks = blocksOf(html), forms = formsOf(html, u.href)
      // short pages, lists and plain forms are pages too
      if (out.text.length <= 120) out.text = blocks.map((b) => b.text).join('\n')
      return send(200, out.text.length > 40 || forms.length ? { state: 'ok', url: u.href, ...out, links: linksOf(html, u.href), blocks, contacts: contactsOf(html), forms, description: (meta(html, /<meta[^>]+name=["']description["'][^>]*content=["']([^"']+)/i) ?? '').slice(0, 400) } : { state: 'failed', reason: 'No readable text was found on the page.' }, 'public, s-maxage=3600')
    }
    return send(200, { state: 'failed', reason: 'Too many redirects.' })
  } catch { return send(200, { state: 'failed', reason: 'The page could not be reached in time.' }) }
}
