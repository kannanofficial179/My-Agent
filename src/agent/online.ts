import { short } from './narrator'
import { useApp } from '@/store/app'
import { during, turnSignal } from './activity'

/**
 * Optional online helpers. Everything here is OFF until the user explicitly allows it, and only the search words
 * leave the device — never notes, tasks, reminders or other personal data (see `agentShareData` for the AI provider).
 */
export type OnlineResult =
  | { ok: true; title: string; text: string; url: string; source: string; image?: string; description?: string }
  | { ok: false; reason: 'disabled' | 'offline' | 'empty' | 'error'; message: string }

export const isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)
export const webSearchAllowed = () => !!useApp.getState().settings.agentWebSearch

const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
function editDistance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** Wikipedia ranks prefix matches first ("indra gandhi" → an airport metro station), so an exact or near-exact title wins. */
export function bestTitle(q: string, titles: string[]): string | undefined {
  const want = plain(q)
  let best = titles[0], bestD = Infinity
  for (const t of titles) {
    const d = editDistance(want, plain(t))
    if (d < bestD) { bestD = d; best = t }
  }
  return bestD <= Math.min(2, Math.floor(want.length / 4)) ? best : titles[0]
}

export async function webSearch(query: string, f: typeof fetch = fetch): Promise<OnlineResult> {
  if (!webSearchAllowed()) return { ok: false, reason: 'disabled', message: 'Web search is switched off. Nothing was sent anywhere.' }
  if (!isOnline()) return { ok: false, reason: 'offline', message: 'You appear to be offline, so I can’t look that up right now.' }
  // Wikipedia matches article titles, so "who is gandhi?" has to be asked as "gandhi"
  const q = (query.trim().replace(/^(?:(?:who|what|where)(?:['’]?s| is| are| was| were)|tell me about)\s+/i, '').replace(/[?!.\s]+$/, '') || query.trim()).slice(0, 120)
  if (!q) return { ok: false, reason: 'empty', message: 'What should I search for?' }
  try {
    const hit = await during(`Searching Wikipedia for “${q.length > 38 ? `${q.slice(0, 37)}…` : q}”…`, async () => (await (await f(`https://en.wikipedia.org/w/api.php?action=opensearch&format=json&origin=*&limit=6&search=${encodeURIComponent(q)}`, { referrerPolicy: 'no-referrer', credentials: 'omit', signal: turnSignal() })).json()) as [string, string[]], { type: 'web_search', via: 'web', judge: (r) => ({ text: `Searched Wikipedia for “${short(q)}”: ${r?.[1]?.length ? `${r[1].length} article${r[1].length === 1 ? '' : 's'} found` : 'nothing found'}`, count: r?.[1]?.length ?? 0 }) })
    const title = bestTitle(q, hit?.[1] ?? [])
    if (!title) return { ok: false, reason: 'empty', message: `I couldn’t find anything online about “${q}”.` }
    const j = await during(`Reading about ${title.length > 38 ? `${title.slice(0, 37)}…` : title}…`, async () => (await (await f(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, { referrerPolicy: 'no-referrer', credentials: 'omit', signal: turnSignal() })).json()) as { extract?: string; description?: string; thumbnail?: { source?: string }; content_urls?: { desktop?: { page?: string } } }, { type: 'web_read', via: 'web', judge: (r) => (r.extract ? { text: `Read about ${short(title)}` } : { error: 'The article had no summary.' }) })
    if (!j.extract) return { ok: false, reason: 'empty', message: `I couldn’t find a summary for “${q}”.` }
    const image = /^https:\/\/[\w.-]+\.wikimedia\.org\//.test(j.thumbnail?.source ?? '') ? j.thumbnail!.source : undefined
    return { ok: true, title, text: j.extract.slice(0, 700), url: j.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`, source: 'Wikipedia', image, description: j.description }
  } catch {
    return { ok: false, reason: 'error', message: 'The online lookup failed. Nothing about your data was sent.' }
  }
}

/** Optional OpenAI-compatible provider. The API key lives only in localStorage on this device (never in backups). */
const KEY_STORE = 'gm-agent-key'
/** Pasted keys often carry quotes, spaces, line breaks or a leading "Bearer " / "OPENAI_API_KEY=". */
export const cleanKey = (k: string) => k.replace(/^\s*(?:OPENAI_API_KEY\s*=|Bearer\s)/i, '').replace(/[\s"'`\u200B-\u200D\uFEFF]/g, '')
export const getApiKey = () => { try { return cleanKey(localStorage.getItem(KEY_STORE) ?? '') } catch { return '' } }
export const setApiKey = (k: string) => { try { k ? localStorage.setItem(KEY_STORE, k) : localStorage.removeItem(KEY_STORE) } catch { /* private mode */ } }

export async function askProvider(prompt: string, f: typeof fetch = fetch): Promise<OnlineResult> {
  const s = useApp.getState().settings
  if (!s.agentOnlineEnabled || !s.agentOnlineUrl) return { ok: false, reason: 'disabled', message: 'No online AI provider is configured.' }
  if (!isOnline()) return { ok: false, reason: 'offline', message: 'You appear to be offline.' }
  try {
    const key = getApiKey()
    const res = await f(`${s.agentOnlineUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: s.agentOnlineModel || 'default', messages: [{ role: 'system', content: 'You are a concise, helpful assistant inside a chess and productivity app.' }, { role: 'user', content: prompt.slice(0, 2000) }] }),
    })
    const j = (await res.json()) as { choices?: { message?: { content?: string } }[] }
    const text = j.choices?.[0]?.message?.content?.trim()
    return text ? { ok: true, title: 'AI', text, url: s.agentOnlineUrl, source: 'Online AI' } : { ok: false, reason: 'error', message: 'The AI provider returned no answer.' }
  } catch { return { ok: false, reason: 'error', message: 'The AI provider could not be reached.' } }
}
