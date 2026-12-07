import type { Reply } from './dialogue'
import { loadZoho } from '@/plugins/zoho'
import { loadGoogle } from '@/plugins/google'
import { currencyCode } from '@/plugins/keyless'

type Exec = (action: string, params: unknown, opts?: { confirmed?: boolean; source?: 'chat' | 'voice' }) => Promise<Reply>
type Cmd = { action: string; params: Record<string, unknown> }
const norm = (text: string) => text.toLowerCase().replace(/[!?,]+/g, ' ').replace(/\s+/g, ' ').trim()

/** "any new mails?", "check my email", "mail vandhucha?" — read-only; never sends or deletes. Returns which mailbox to read. */
export function parseMail(text: string): { limit: number } | null {
  const t = norm(text.replace(/\./g, ' '))
  if (!/\b(e-?mails?|mails?|inbox|gmail|zoho)\b/.test(t)) return null
  if (/\b(send|compose|write|draft|reply|forward|delete|remove|archive|remind|reminder|alarm|note|task)\b/.test(t)) return null
  if (!/\b(new|unread|latest|recent|any|check|show|read|fetch|paaru|paarunga|pakkanum|vandhucha|vanthucha|vandhuchaa|irukka|irukkaa|irukku|vanthirukka|enna|what)\b/.test(t)) return null
  const n = t.match(/\b(\d{1,2})\b/)?.[1]
  return { limit: n ? Math.min(10, Math.max(1, Number(n))) : 5 }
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

export function route(text: string): Cmd | null {
  const t = norm(text)
  const cal = parseCalendar(text); if (cal) return { action: 'checkGoogleCalendar', params: cal }
  const mail = parseMail(text)
  if (mail) {
    const gmail = /\bgmail\b|\bgoogle\b/.test(t) || (!/\bzoho\b/.test(t) && !loadZoho().enabled && loadGoogle().enabled)
    return { action: gmail ? 'checkGmail' : 'checkNewMail', params: mail }
  }
  const w = parseWeather(text); if (w) return { action: 'getWeather', params: w.city ? { city: w.city } : {} }
  const c = parseCurrency(text); if (c) return { action: 'convertCurrency', params: c }
  return null
}

export async function pluginFlow(text: string, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const c = route(text); if (!c) return null
  return exec(c.action, c.params, { source })
}
