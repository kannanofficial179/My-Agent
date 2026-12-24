// Fetches one public web page on behalf of the app and returns its readable text. The page is treated as untrusted data:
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
const decode = (s) => s.replace(/&(?:amp|lt|gt|quot|#39|nbsp|rsquo|lsquo|ldquo|rdquo|mdash|ndash);/g, (m) => entities[m]).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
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
/** The page's own links, for the in-app browser. Web addresses only. */
export function linksOf(html, base) {
  const out = [], seen = new Set()
  for (const m of html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').matchAll(/<a\s[^>]*?href\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const text = decode(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 140); if (text.length < 3) continue
    let u; try { u = new URL(decode(m[1]), base) } catch { continue }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || seen.has(u.href)) continue
    seen.add(u.href); out.push({ text, url: u.href }); if (out.length >= 80) break
  }
  return out
}

export default async function handler(req, res) {
  if (!guard(req, res, 'page', String(req.query?.url ?? ''))) return
  const send = (status, body, cache = 'no-store') => { res.setHeader('cache-control', cache); res.status(status).json(body) }
  if (req.method !== 'GET') return send(405, { error: 'method not allowed' })
  let u = await safeUrl(String(req.query?.url ?? ''))
  if (!u) return send(400, { state: 'refused', reason: 'That address can’t be fetched.' })
  try {
    for (let hop = 0; hop < 4; hop++) {
      if (!(await robotsAllows(u))) return send(200, { state: 'blocked', reason: 'The site’s robots.txt asks automated readers not to fetch this page.' })
      const r = await fetch(u, { headers: { 'user-agent': UA, accept: 'text/html,text/plain;q=0.9' }, redirect: 'manual', signal: AbortSignal.timeout(8000) })
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { const next = await safeUrl(new URL(r.headers.get('location'), u).href); if (!next) return send(200, { state: 'failed', reason: 'The page redirected somewhere that can’t be fetched.' }); u = next; continue }
      if (r.status === 401 || r.status === 403 || r.status === 429) return send(200, { state: 'blocked', reason: `The site refused automated access (${r.status}).` })
      if (!r.ok) return send(200, { state: 'failed', reason: `The page answered with an error (${r.status}).` })
      if (!/text\/(html|plain)|application\/xhtml/.test(r.headers.get('content-type') || '')) return send(200, { state: 'failed', reason: 'That isn’t a readable web page.' })
      const reader = r.body.getReader(); const chunks = []; let n = 0
      while (n < MAX_BYTES) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); n += value.length }
      reader.cancel().catch(() => {})
      const html = Buffer.concat(chunks).toString('utf8')
      const out = extract(html)
      return send(200, out.text.length > 120 ? { state: 'ok', url: u.href, ...out, links: linksOf(html, u.href) } : { state: 'failed', reason: 'No readable text was found on the page.' }, 'public, s-maxage=3600')
    }
    return send(200, { state: 'failed', reason: 'Too many redirects.' })
  } catch { return send(200, { state: 'failed', reason: 'The page could not be reached in time.' }) }
}
