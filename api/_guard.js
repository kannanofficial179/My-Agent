// Shared protection for every API function: refuses known AI / scraper user agents and empty user agents, limits requests per visitor,
// and temporarily blocks a visitor who keeps hitting the limit or who sweeps many different pages. Files starting with "_" are not endpoints.
//
// Honest limits: the counters live in the memory of one running function instance, so they slow bulk extraction but do not stop a
// determined attacker who spreads requests over many addresses or instances. For a hard limit, add a Vercel Firewall rate-limit rule
// (rule given in the security audit report). Nothing is stored beyond a few minutes; the address is only used as an in-memory counter key and is never logged.
import { BLOCKED_AGENTS, LIMITS } from './_policy.js'

const AGENT_RX = new RegExp(BLOCKED_AGENTS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i')
const hits = new Map()      // key -> { n, reset, strikes, blockedUntil, seen:Set }
const events = []           // recent abuse events, newest first, for the security overview
const MAX_KEYS = 5000
const STRIKES_TO_BLOCK = 3
const BLOCK_MS = 10 * 60_000
const SWEEP_LIMIT = 20      // this many different pages / queries in one window looks like bulk extraction

const clientKey = (req) => String(req.headers?.['x-real-ip'] || String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown')
function note(kind, name) { events.unshift({ at: Date.now(), kind, endpoint: name }); events.length = Math.min(events.length, 100); console.warn(`[guard] ${kind} endpoint=${name}`) }
const prune = (now) => { if (hits.size < MAX_KEYS) return; for (const [k, v] of hits) if (v.reset < now && v.blockedUntil < now) hits.delete(k); if (hits.size >= MAX_KEYS) hits.clear() }

/** Returns true when the request may go on. Otherwise it has already answered (403 or 429). `variant` is the page or query asked for, used to spot sweeping. */
export function guard(req, res, name, variant = '', now = Date.now()) {
  const deny = (status, error, retryAfter) => { if (retryAfter) res.setHeader('retry-after', String(retryAfter)); res.setHeader('cache-control', 'no-store'); res.status(status).json({ error }); return false }
  const ua = String(req.headers?.['user-agent'] || '')
  if (!ua) { note('no-user-agent', name); return deny(403, 'automated access is not permitted') }
  if (AGENT_RX.test(ua)) { note('blocked-agent', name); return deny(403, 'automated access is not permitted') }
  const cfg = LIMITS[name]; if (!cfg) return true
  prune(now)
  const key = `${name}|${clientKey(req)}`
  let s = hits.get(key)
  if (!s || (s.reset <= now && s.blockedUntil <= now)) { s = { n: 0, reset: now + cfg.windowSeconds * 1000, strikes: s?.strikes && now - s.reset < BLOCK_MS ? s.strikes : 0, blockedUntil: 0, seen: new Set() }; hits.set(key, s) }
  if (s.blockedUntil > now) return deny(429, 'too many requests, try again later', Math.ceil((s.blockedUntil - now) / 1000))
  s.n++; if (variant) s.seen.add(String(variant).slice(0, 200))
  const sweeping = s.seen.size > SWEEP_LIMIT
  if (s.n > cfg.limit || sweeping) {
    s.strikes++
    if (s.strikes >= STRIKES_TO_BLOCK || sweeping) { s.blockedUntil = now + BLOCK_MS; note(sweeping ? 'bulk-extraction-block' : 'temporary-block', name) } else note('rate-limited', name)
    return deny(429, 'too many requests, try again later', Math.ceil(((s.blockedUntil || s.reset) - now) / 1000))
  }
  return true
}
/** Counts for the security overview (this instance only). */
export const guardStats = () => ({ recent: events.slice(), tracked: hits.size })
export const resetGuard = () => { hits.clear(); events.length = 0 }
