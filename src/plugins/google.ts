/**
 * Google plugin (Gmail unread + Google Calendar today), read-only. You create your own "Web application" OAuth client in Google Cloud Console,
 * add the redirect address shown in Settings, and paste the Client ID. The token stays on this device and lasts about an hour.
 */
export interface GoogleConfig { enabled: boolean; clientId: string; token?: string; expiresAt?: number; email?: string }
const KEY = 'hobbay-plugin-google'
export const GSCOPES = 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.readonly'
export const loadGoogle = (): GoogleConfig => { try { return { enabled: false, clientId: '', ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<GoogleConfig>) } } catch { return { enabled: false, clientId: '' } } }
export const patchGoogle = (p: Partial<GoogleConfig>) => { const c = { ...loadGoogle(), ...p }; try { localStorage.setItem(KEY, JSON.stringify(c)) } catch { /* storage unavailable */ } return c }
export const googleConnected = (c = loadGoogle()) => !!c.token && (c.expiresAt ?? 0) > Date.now() + 30_000
export const googleRedirect = () => `${location.origin}${import.meta.env.BASE_URL}zoho-callback.html`
export function googleAuthUrl(c: GoogleConfig) {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ response_type: 'token', client_id: c.clientId.trim(), redirect_uri: googleRedirect(), scope: GSCOPES, state: 'google', include_granted_scopes: 'true' })}`
}
export function googleConnect(): { ok: true } | { ok: false; error: string } {
  const c = loadGoogle(); if (!c.clientId.trim()) return { ok: false, error: 'Paste your Google Client ID first.' }
  const w = window.open(googleAuthUrl(c), 'google-auth', 'width=480,height=680'); if (!w) location.href = googleAuthUrl(c); return { ok: true }
}
export const googleDisconnect = () => patchGoogle({ token: undefined, expiresAt: undefined, email: undefined })
export const acceptGoogleToken = (token: string, expiresIn: number) => patchGoogle({ token, expiresAt: Date.now() + expiresIn * 1000, enabled: true })

export class GoogleError extends Error { constructor(public code: 'not-enabled' | 'not-connected' | 'expired' | 'blocked' | 'denied' | 'failed', message: string) { super(message) } }
function ready() {
  const c = loadGoogle()
  if (!c.enabled) throw new GoogleError('not-enabled', 'The Google plugin is switched off. Turn it on in Settings → Plugins.')
  if (!c.token) throw new GoogleError('not-connected', 'Google isn’t connected yet. Open Settings → Plugins and tap Connect.')
  if (!googleConnected(c)) throw new GoogleError('expired', 'Your Google sign-in has expired. Open Settings → Plugins and tap Reconnect.')
  return c
}
async function get(c: GoogleConfig, url: string): Promise<unknown> {
  let res: Response
  try { res = await fetch(url, { headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/json' } }) } catch { throw new GoogleError('blocked', typeof navigator !== 'undefined' && navigator.onLine === false ? 'You’re offline, so I can’t reach Google.' : 'The browser could not reach Google right now.') }
  if (res.status === 401) throw new GoogleError('expired', 'Your Google sign-in has expired. Open Settings → Plugins and tap Reconnect.')
  if (res.status === 403) throw new GoogleError('denied', 'Google refused access. Check that Gmail / Calendar API are enabled for your Client ID and that you allowed read access.')
  if (!res.ok) throw new GoogleError('failed', `Google answered with an error (${res.status}).`)
  return res.json()
}
export interface GmailItem { id: string; from: string; subject: string; at: number }
export async function fetchGmailUnread(limit = 5): Promise<GmailItem[]> {
  const c = ready()
  const list = (await get(c, `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent('is:unread in:inbox')}&maxResults=${Math.min(10, Math.max(1, limit))}`)) as { messages?: { id: string }[] }
  const out: GmailItem[] = []
  for (const m of list.messages ?? []) {
    const j = (await get(c, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`)) as { id: string; internalDate?: string; payload?: { headers?: { name: string; value: string }[] } }
    const h = (n: string) => j.payload?.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? ''
    out.push({ id: j.id, from: h('from'), subject: h('subject') || '(no subject)', at: Number(j.internalDate) || 0 })
  }
  return out
}
export interface CalItem { id: string; title: string; start: number; end: number; allDay: boolean; where?: string }
export async function fetchCalendarDay(day: Date): Promise<CalItem[]> {
  const c = ready(); const a = new Date(day); a.setHours(0, 0, 0, 0); const b = new Date(a); b.setDate(b.getDate() + 1)
  const j = (await get(c, `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=15&timeMin=${encodeURIComponent(a.toISOString())}&timeMax=${encodeURIComponent(b.toISOString())}`)) as { items?: { id: string; summary?: string; location?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string } }[] }
  return (j.items ?? []).map((e) => ({ id: e.id, title: e.summary || '(no title)', start: Date.parse(e.start?.dateTime ?? e.start?.date ?? ''), end: Date.parse(e.end?.dateTime ?? e.end?.date ?? ''), allDay: !e.start?.dateTime, where: e.location }))
}
