// Movie posters from TMDB. The key stays here on the server (env API_TMDB) and never reaches the app.
// Only two lookups are passed through: one film by its TMDB id, or a search by name. Nothing is stored or logged.
import { guard } from './_guard.js'
const FIELDS = ['id', 'title', 'original_title', 'original_language', 'release_date', 'poster_path']
const slim = (m) => Object.fromEntries(FIELDS.map((k) => [k, m[k]]))

export default async function handler(req, res) {
  if (!guard(req, res, 'tmdb', String(req.query?.id ?? req.query?.query ?? ''))) return
  const send = (status, body, cache = 'no-store') => { res.setHeader('cache-control', cache); res.status(status).json(body) }
  if (req.method !== 'GET') return send(405, { error: 'method not allowed' })
  const key = process.env.API_TMDB
  const { id, query } = req.query || {}
  if (id === undefined && query === undefined) return send(200, { configured: !!key })
  if (!key) return send(501, { error: 'not configured' })
  const byId = typeof id === 'string' && /^\d{1,10}$/.test(id)
  if (!byId && !(typeof query === 'string' && query.length > 0 && query.length <= 120)) return send(400, { error: 'bad request' })
  const url = `https://api.themoviedb.org/3/${byId ? `movie/${id}` : 'search/movie'}?${new URLSearchParams({ api_key: key, ...(byId ? {} : { query }) })}`
  try {
    const r = await fetch(url).catch(() => new Promise((done) => setTimeout(done, 600)).then(() => fetch(url)))
    if (!r.ok) return send(r.status === 404 ? 404 : 502, { error: 'TMDB did not answer' })
    const d = await r.json()
    send(200, byId ? slim(d) : { results: (d.results || []).slice(0, 20).map(slim) }, 'public, s-maxage=2592000')
  } catch {
    send(502, { error: 'could not reach TMDB' })
  }
}
