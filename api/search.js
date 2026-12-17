// Live web search through the Brave Search API. The key stays here on the server (env API_BRAVE) and never reaches the app.
// Only the search words, language, safe-search and freshness are passed on. Nothing is stored or logged.
import { guard } from './_guard.js'
const FRESH = { day: 'pd', week: 'pw', month: 'pm', year: 'py' }
const SAFE = new Set(['off', 'moderate', 'strict'])

export default async function handler(req, res) {
  if (!guard(req, res, 'search', String(req.query?.q ?? '') + '|' + String(req.query?.offset ?? ''))) return
  const send = (status, body, cache = 'no-store') => { res.setHeader('cache-control', cache); res.status(status).json(body) }
  if (req.method !== 'GET') return send(405, { error: 'method not allowed' })
  const key = process.env.API_BRAVE
  const { q, count, offset, lang, safe, fresh } = req.query || {}
  if (q === undefined) return send(200, { configured: !!key })
  if (typeof q !== 'string' || !q.trim() || q.length > 200) return send(400, { error: 'bad request' })
  if (!key) return keyless(q.trim(), send)
  const params = new URLSearchParams({ q: q.trim(), count: String(Math.min(10, Math.max(1, Number(count) || 8))), offset: String(Math.min(9, Math.max(0, Number(offset) || 0))), safesearch: SAFE.has(safe) ? safe : 'moderate', text_decorations: 'false' })
  if (typeof lang === 'string' && /^[a-z]{2}$/.test(lang)) params.set('search_lang', lang)
  if (FRESH[fresh]) params.set('freshness', FRESH[fresh])
  try {
    const r = await fetch(`https://api.search.brave.com/res/v1/web/search?${params}`, { headers: { accept: 'application/json', 'x-subscription-token': key } })
    if (r.status === 429) return send(429, { error: 'rate limited', retryAfter: Number(r.headers.get('retry-after')) || 5 })
    if (r.status === 401 || r.status === 403) return send(502, { error: 'the search provider refused the key' })
    if (!r.ok) return send(502, { error: 'the search provider did not answer' })
    const d = await r.json()
    const results = (d.web?.results || []).map((x) => ({ title: String(x.title || ''), url: String(x.url || ''), snippet: String(x.description || '').replace(/<[^>]+>/g, ''), published: x.page_age || undefined, age: x.age || undefined, source: x.profile?.name || undefined, thumbnail: x.thumbnail?.src || undefined })).filter((x) => /^https?:\/\//.test(x.url))
    send(200, { configured: true, results }, 'public, s-maxage=600')
  } catch {
    send(502, { error: 'could not reach the search provider' })
  }
}

// No key set: DuckDuckGo's free Instant Answer API needs none. It returns an encyclopedic summary and related topics,
// not a full web index, so it often has nothing for a news-style query; then the app falls back to Wikipedia as before.
async function keyless(q, send) {
  try {
    const r = await fetch(`https://api.duckduckgo.com/?${new URLSearchParams({ q, format: 'json', no_html: '1', skip_disambig: '1', t: 'hobbay' })}`, { headers: { accept: 'application/json' } })
    if (!r.ok) return send(501, { configured: false, error: 'not configured' })
    const d = await r.json(); const results = []
    if (d.AbstractURL && d.AbstractText) results.push({ title: String(d.Heading || q), url: String(d.AbstractURL), snippet: String(d.AbstractText) })
    const flat = (d.RelatedTopics || []).flatMap((t) => (t.Topics ? t.Topics : [t]))
    for (const t of flat) { if (results.length >= 8) break; if (t.FirstURL && t.Text) results.push({ title: String(t.Text).split(' - ')[0].slice(0, 120), url: String(t.FirstURL), snippet: String(t.Text) }) }
    if (!results.length) return send(501, { configured: false, error: 'not configured' })
    send(200, { configured: true, provider: 'duckduckgo', results }, 'public, s-maxage=600')
  } catch {
    send(501, { configured: false, error: 'not configured' })
  }
}
