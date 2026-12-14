/**
 * Counts the calls this app makes to outside services, per day, on this device. Only numbers are kept — never addresses,
 * keys or content. Providers don't let a browser app read your account's real totals, so their consoles remain the truth.
 */
export interface Service {
  id: string; name: string; match: (u: URL) => boolean
  /** Daily allowance in `unit`s, only where the provider publishes a fixed one. */
  limit?: number; unit: string
  cost?: (u: URL) => number
  /** The provider's day starts at midnight in this zone. */
  zone?: string
  note: string; console?: string; always?: boolean
}
const host = (...names: string[]) => (u: URL) => names.some((n) => u.hostname === n || u.hostname.endsWith(`.${n}`))
const path = (re: RegExp) => (u: URL) => re.test(u.pathname)

export const SERVICES: Service[] = [
  { id: 'youtube', name: 'YouTube Data API', match: (u) => u.hostname === 'www.googleapis.com' && u.pathname.startsWith('/youtube/'), limit: 10_000, unit: 'units', cost: (u) => (u.pathname.endsWith('/search') ? 100 : 1), zone: 'America/Los_Angeles', always: true, note: 'A search costs 100 units, other lookups 1. Resets at midnight Pacific time.', console: 'https://console.cloud.google.com/apis/api/youtube.googleapis.com/quotas' },
  { id: 'tmdb', name: 'TMDB (movie posters)', match: (u) => u.pathname === '/api/tmdb' && !!u.search, unit: 'calls', always: true, note: 'No daily limit; only a short-term speed limit.', console: 'https://www.themoviedb.org/settings/api' },
  { id: 'wikimedia', name: 'Wikipedia & Wikidata', match: host('wikipedia.org', 'wikidata.org', 'commons.wikimedia.org'), unit: 'calls', always: true, note: 'No key and no daily limit; they ask apps to slow down if too fast.' },
  { id: 'ai', name: 'Online AI model', match: (u) => host('api.openai.com')(u) || path(/\/chat\/completions$/)(u), unit: 'calls', always: true, note: 'The limit and cost depend on your account with the provider.', console: 'https://platform.openai.com/usage' },
  { id: 'github', name: 'GitHub', match: host('api.github.com'), unit: 'calls', note: 'Without a token: 60 an hour.' },
  { id: 'stack', name: 'Stack Exchange', match: host('api.stackexchange.com'), limit: 300, unit: 'calls', note: 'Without a key: 300 a day.' },
  { id: 'meteo', name: 'Open-Meteo (weather)', match: host('open-meteo.com'), limit: 10_000, unit: 'calls', note: 'Free for non-commercial use.' },
  { id: 'rates', name: 'Frankfurter (exchange rates)', match: host('api.frankfurter.app'), unit: 'calls', note: 'No daily limit published.' },
  { id: 'gmail', name: 'Gmail', match: host('gmail.googleapis.com'), unit: 'calls', note: 'Limits are set on your Google project.' },
  { id: 'gcal', name: 'Google Calendar', match: (u) => u.hostname === 'www.googleapis.com' && u.pathname.startsWith('/calendar/'), unit: 'calls', note: 'Limits are set on your Google project.' },
  { id: 'zoho', name: 'Zoho', match: (u) => /(^|\.)zoho\./.test(u.hostname) || /^\/api\/zoho/.test(u.pathname), unit: 'calls', note: 'The limit depends on your Zoho plan.' },
  { id: 'plugins', name: 'Other plugins', match: host('api.notion.com', 'api.todoist.com', 'api.trello.com', 'api.telegram.org', 'app.asana.com', 'api.dropboxapi.com', 'gitlab.com'), unit: 'calls', note: 'Notion, Todoist, Trello, Telegram, Asana, Dropbox and GitLab, together.' },
]

export interface Used {
  day: string; used: number; calls: number; failed: number
  /** The provider said no more for now. */ limited?: boolean
  /** What the provider itself reported, when it does. */ left?: number; of?: number
  tokens?: number
}
const KEY = 'gm-api-usage'
const dayOf = (s: Service) => new Intl.DateTimeFormat('en-CA', s.zone ? { timeZone: s.zone } : {}).format(new Date())
const read = (): Record<string, Used> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Used> } catch { return {} } }
export const usageOf = (s: Service, all = read()): Used => { const u = all[s.id]; return u?.day === dayOf(s) ? u : { day: dayOf(s), used: 0, calls: 0, failed: 0 } }
export const allUsage = () => { const all = read(); return SERVICES.map((s) => ({ service: s, usage: usageOf(s, all) })).filter((x) => x.service.always || x.usage.calls) }

function note(s: Service, change: (u: Used) => void) {
  try { const all = read(); const u = usageOf(s, all); change(u); localStorage.setItem(KEY, JSON.stringify({ ...all, [s.id]: u })) } catch { /* counting is never allowed to break a request */ }
}

export interface DayCount { calls: number; failed: number; tokens: number }
const HISTORY = 'gm-api-usage-history'
const localDay = (at: Date) => new Intl.DateTimeFormat('en-CA').format(at)
const readHistory = (): Record<string, Record<string, DayCount>> => { try { return JSON.parse(localStorage.getItem(HISTORY) ?? '{}') as Record<string, Record<string, DayCount>> } catch { return {} } }
function keep(id: string, failed: boolean, tokens: number) {
  try {
    const all = readHistory(); const day = localDay(new Date()); const x = all[day]?.[id] ?? { calls: 0, failed: 0, tokens: 0 }
    all[day] = { ...all[day], [id]: { calls: x.calls + 1, failed: x.failed + (failed ? 1 : 0), tokens: x.tokens + tokens } }
    localStorage.setItem(HISTORY, JSON.stringify(Object.fromEntries(Object.entries(all).sort().slice(-31))))
  } catch { /* counting is never allowed to break a request */ }
}

/** Totals per service over the last `days` local days, today included. `since` is the first day that has a count. */
export function usageOver(days: number, now = new Date()): { since?: string; rows: { service: Service; total: DayCount }[] } {
  const all = readHistory()
  const wanted = Array.from({ length: days }, (_, i) => { const d = new Date(now); d.setDate(d.getDate() - i); return localDay(d) }).filter((d) => all[d]).sort()
  const rows = SERVICES.flatMap((service) => {
    const hits = wanted.map((d) => all[d][service.id]).filter(Boolean)
    return hits.length ? [{ service, total: hits.reduce((a, b) => ({ calls: a.calls + b.calls, failed: a.failed + b.failed, tokens: a.tokens + b.tokens }), { calls: 0, failed: 0, tokens: 0 }) }] : []
  })
  return { since: wanted[0], rows }
}

/** Records one answered (or failed) request. */
export async function record(url: string, response?: Response) {
  let u: URL
  try { u = new URL(url, location.origin) } catch { return }
  const s = SERVICES.find((x) => x.match(u))
  if (!s) return
  const head = (n: string) => { const v = response?.headers.get(n); return v ? Number(v) : undefined }
  const body = response && (!response.ok || s.id === 'ai' || s.id === 'stack') && /json/.test(response.headers.get('content-type') ?? '')
    ? ((await response.clone().json().catch(() => undefined)) as { usage?: { total_tokens?: number }; quota_remaining?: number; quota_max?: number; error?: { errors?: { reason?: string }[] } } | undefined) : undefined
  keep(s.id, !response?.ok, body?.usage?.total_tokens ?? 0)
  note(s, (x) => {
    x.calls++; x.used += s.cost?.(u) ?? 1
    if (!response?.ok) x.failed++
    if (response?.status === 429 || /quota|rateLimit/i.test(body?.error?.errors?.[0]?.reason ?? '')) x.limited = true
    else if (response?.ok) delete x.limited
    const left = head('x-ratelimit-remaining') ?? body?.quota_remaining; const of = head('x-ratelimit-limit') ?? body?.quota_max
    if (left !== undefined) x.left = left
    if (of !== undefined) x.of = of
    if (body?.usage?.total_tokens) x.tokens = (x.tokens ?? 0) + body.usage.total_tokens
  })
}

/** Watches every request the page makes. Call once, before the app starts. */
export function countApiCalls(target: { fetch: typeof fetch } = window) {
  const real = target.fetch.bind(target)
  target.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    try {
      const res = await real(input, init)
      void record(url, res.clone()).catch(() => {})
      return res
    } catch (e) { void record(url).catch(() => {}); throw e }
  }
}
