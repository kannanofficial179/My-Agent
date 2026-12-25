import type { Reply } from './dialogue'
import { isConnected, loadZoho } from '@/plugins/zoho'
import { googleConnected, loadGoogle } from '@/plugins/google'
import { currencyCode } from '@/plugins/keyless'

type Exec = (action: string, params: unknown, opts?: { confirmed?: boolean; source?: 'chat' | 'voice' }) => Promise<Reply>
type Cmd = { action: string; params: Record<string, unknown> }
const norm = (text: string) => text.toLowerCase().replace(/[!?,]+/g, ' ').replace(/\s+/g, ' ').trim()

/** "any new mails?", "check my email", "mail vandhucha?" — read-only; never sends or deletes. Returns which mailbox to read. */
export function parseMailSearch(text: string): { about?: string; today?: boolean; repliesFrom?: string } | null {
  const t = norm(text.replace(/\./g, ' '))
  if (/\b(send|compose|write|draft|forward|delete|remind|reminder|alarm|note|task)\b/.test(t)) return null
  const r = t.match(/\b(?:replies|reply) from (.+)$/); if (r) return { repliesFrom: r[1].trim() }
  if (!/\b(e-?mails?|mails?|inbox)\b/.test(t)) return null
  if (/\b(today'?s?|innaikku|inniki)\b/.test(t)) return { today: true }
  const a = t.match(/\b(?:about|regarding|related to)\s+(?:the )?(.+)$/); if (a) return { about: a[1].trim() }
  const f = t.match(/^(?:please )?(?:find|search for|look for|locate)(?: me)? (?:my |the |an? )?(.+?) (?:e-?mails?|mails?)$/); return f && !/^(?:new|unread|latest|recent|all|last)$/.test(f[1]) ? { about: f[1].trim() } : null
}
export function parseMail(text: string): { limit: number } | null {
  const t = norm(text.replace(/\./g, ' '))
  if (!/\b(e-?mails?|mails?|inbox|gmail|zoho)\b/.test(t)) return null
  if (/\b(send|compose|write|draft|reply|forward|delete|remove|archive|remind|reminder|alarm|note|task)\b/.test(t)) return null
  if (!/\b(new|unread|latest|recent|any|check|show|read|fetch|paaru|paarunga|pakkanum|vandhucha|vanthucha|vandhuchaa|irukka|irukkaa|irukku|vanthirukka|enna|what)\b/.test(t)) return null
  const n = t.match(/\b(\d{1,2})\b/)?.[1]
  return { limit: n ? Math.min(10, Math.max(1, Number(n))) : 5 }
}
/** "last message from nutristinst with attachment", "nutristinst oda last mail" → the sender to look for. */
export function parseMailFrom(text: string): { from: string; generic: boolean } | null {
  const t = norm(text).replace(/\.+$/, '')
  if (/\b(send|write|compose|reply|forward|delete|remind|alarm|note|task|play|song)\b/.test(t)) return null
  const A = t.match(/\b(?:last|latest|recent|newest|previous)\s+(e-?mail|mail|message)s?\s+(?:from|of|by)\s+(.+)$/) ?? t.match(/\b(e-?mail|mail|message)s?\s+from\s+(.+)$/)
  const C = A ? null : t.match(/^(?:(?:anything|any ?thing|any ?(?:mail|email|message)s?|edhavadhu|is there anything) )?from ([a-z][a-z0-9 .@_-]{1,40})$/)
  if (C && !/\b(youtube|library|playlist|yesterday|today|here)\b/.test(C[1])) return { from: C[1].trim(), generic: !/mail/.test(t) }
  const B = A ? null : t.match(/^(.+?)\s+(?:oda|odaya|kitta irundhu|irundhu|ilirundhu)\s+(?:last|latest|recent)\s+(e-?mail|mail|message)/)
  if (!A && !B) return null
  const kind = A ? A[1] : B![2]; const raw = A ? A[2] : B![1]
  const from = raw.replace(/\b(with|and|along with|including)\b.*$/, '').replace(/\b(show|me|please|the|attachments?|file|files|kaattu|kaamunga|pannu|podu|paaru|venum)\b/g, ' ').replace(/\s+/g, ' ').trim()
  return from.length >= 2 ? { from, generic: kind === 'message' } : null
}
export function parseWeather(text: string): { city?: string } | null {
  const t = norm(text)
  if (!/\b(weather|mazhai|mazha|veyil|temperature|climate|forecast)\b/.test(t) || /\b(play|song|songs|music|remind|alarm)\b/.test(t)) return null
  const m = t.match(/\b(?:in|at|for)\s+([a-z][a-z ]{1,28}?)(?:\s+(?:today|now|tomorrow|please|enna|epdi|eppadi))?$/) ?? t.match(/^([a-z][a-z ]{1,24}?)\s+(?:la|le|il)\s+(?:weather|mazhai|veyil)/)
  const city = m?.[1]?.replace(/\b(the|my|current|todays?|what|how|is|it|weather)\b/g, ' ').replace(/\s+/g, ' ').trim()
  return { city: city && city.length > 1 ? city.replace(/\b\w/g, (c) => c.toUpperCase()) : undefined }
}
export function parseCurrency(text: string): { amount: number; from: string; to: string } | null {
  const t = norm(text)
  const m = t.match(/(\d+(?:\.\d+)?)\s*([a-z$₹]+)\s+(?:to|in|into)\s+([a-z$₹]+)/)
  if (m) { const from = currencyCode(m[2]), to = currencyCode(m[3]); if (from && to) return { amount: Number(m[1]), from, to } }
  const r = t.match(/\b(dollar|usd|euro|eur|pound|gbp|dirham|aed)\b.*\b(rate|value|evlo|how much)\b|\b(rate|value|evlo)\b.*\b(dollar|usd|euro|eur|pound|gbp|dirham|aed)\b/)
  if (r) { const w = (r[1] ?? r[4])!; return { amount: 1, from: currencyCode(w)!, to: 'INR' } }
  return null
}
export function parseCalendar(text: string): { day: 'today' | 'tomorrow' } | null {
  const t = norm(text)
  if (!/\bgoogle (calendar|meetings?|events?|schedule)\b/.test(t) && !/\b(calendar|meetings?|events?)\b.*\bgoogle\b/.test(t)) return null
  return { day: /\b(tomorrow|naalaikku|nalaikku)\b/.test(t) ? 'tomorrow' : 'today' }
}

/** "thanglish la explain pannu" — the user wants the mail answer worded in Thanglish. */
export const wantsThanglish = (text: string) => /\b(thanglish|tanglish|tamil|tamizh)\b|\b(explain|vilakku|vilakkam|sollu|solluga|solunga)\b.*\b(pannu|panni|pannunga|la|le)\b|\b(pannu|panni|pannunga)\b.*\bexplain\b/i.test(text)
export function route(text: string): Cmd | null {
  const t = norm(text)
  const cal = parseCalendar(text); if (cal) return { action: 'checkGoogleCalendar', params: cal }
  const ms = parseMailSearch(text); if (ms) return { action: 'searchMail', params: { ...ms, thanglish: wantsThanglish(text) } }
  const mf = parseMailFrom(text)
  if (mf && (!mf.generic || loadZoho().enabled)) return { action: 'readMailFrom', params: { from: mf.from, thanglish: wantsThanglish(text) } }
  const mail = parseMail(text)
  if (mail) {
    const gmail = /\bgmail\b|\bgoogle\b/.test(t) || (!/\bzoho\b/.test(t) && loadGoogle().enabled && (!loadZoho().enabled || (googleConnected(loadGoogle()) && !isConnected(loadZoho()))))
    return { action: gmail ? 'checkGmail' : 'checkNewMail', params: { ...mail, thanglish: wantsThanglish(text) } }
  }
  const w = parseWeather(text); if (w) return { action: 'getWeather', params: w.city ? { city: w.city } : {} }
  const c = parseCurrency(text); if (c) return { action: 'convertCurrency', params: c }
  return null
}

export async function pluginFlow(text: string, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const c = route(text); if (!c) return null
  if (c.action === 'readMailFrom' && /^(my )?(manager|boss|hr|lead|team lead)$/.test(String(c.params.from))) return { text: `I don’t know who your ${String(c.params.from).replace(/^my /, '')} is. Say “mail from <their name or address>”.`, source: 'local', ok: true }
  return exec(c.action, c.params, { source })
}
