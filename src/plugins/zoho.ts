/**
 * Zoho Mail plugin. You register your own free "Client-based" app in the Zoho API Console and paste its Client ID in Settings → Plugins;
 * Hobbay signs you in with Zoho's own page (OAuth, read-only scopes) and keeps the access token on this device only.
 * With a "Server-based" client set up on the host (api/zoho-token.js) the sign-in renews itself and lasts until you revoke it.
 * Without that, Zoho's browser-only sign-in lasts about an hour. Nothing is sent anywhere except Zoho.
 */
import { distance } from '@/agent/nlp/fuzzy'

export type ZohoDc = 'com' | 'in' | 'eu' | 'com.au' | 'jp'
export interface ZohoConfig { enabled: boolean; clientId: string; dc: ZohoDc; token?: string; refreshToken?: string; expiresAt?: number; accountId?: string; email?: string }
export interface MailItem { id: string; subject: string; from: string; summary: string; at: number; unread: boolean; folderId?: string; hasAttachment?: boolean }

const KEY = 'hobbay-plugin-zoho'
export const SCOPES = 'ZohoMail.accounts.READ,ZohoMail.messages.READ'
export const DCS: { value: ZohoDc; label: string }[] = [{ value: 'com', label: 'zoho.com (US)' }, { value: 'in', label: 'zoho.in (India)' }, { value: 'eu', label: 'zoho.eu (Europe)' }, { value: 'com.au', label: 'zoho.com.au (Australia)' }, { value: 'jp', label: 'zoho.jp (Japan)' }]
const DEFAULT: ZohoConfig = { enabled: false, clientId: '', dc: 'in' }

export const loadZoho = (): ZohoConfig => { try { return { ...DEFAULT, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ZohoConfig>) } } catch { return { ...DEFAULT } } }
export const saveZoho = (c: ZohoConfig) => { try { localStorage.setItem(KEY, JSON.stringify(c)) } catch { /* storage unavailable */ } }
export const patchZoho = (p: Partial<ZohoConfig>) => { const c = { ...loadZoho(), ...p }; saveZoho(c); return c }
const current = (c: ZohoConfig) => !!c.token && (c.expiresAt ?? 0) > Date.now() + 30_000
export const isConnected = (c = loadZoho()) => !!c.refreshToken || current(c)
export const redirectUri = () => `${location.origin}${import.meta.env.BASE_URL}zoho-callback.html`

export function authUrl(c: ZohoConfig, state = 'zoho'): string {
  const q = new URLSearchParams({ response_type: 'token', client_id: c.clientId.trim(), scope: SCOPES, redirect_uri: redirectUri(), state })
  return `https://accounts.zoho.${c.dc}/oauth/v2/auth?${q}`
}
/** Reads Zoho's redirect fragment ("#access_token=…&expires_in=3600"). */
export function parseCallback(hash: string): { token: string; expiresIn: number } | { error: string } {
  const p = new URLSearchParams(hash.replace(/^#/, '').replace(/^\?/, '')); const token = p.get('access_token')
  if (token) return { token, expiresIn: Number(p.get('expires_in') ?? 3600) || 3600 }
  return { error: p.get('error') ?? 'Zoho did not return an access token.' }
}
const tokenUrl = () => `${location.origin}${import.meta.env.BASE_URL}api/zoho-token`
/** The server's client ID when long-lasting sign-in is set up there, otherwise null. */
export async function lastingClient(): Promise<string | null> {
  try { const d = (await (await fetch(tokenUrl())).json()) as { configured?: boolean; clientId?: string }; return d.configured && d.clientId ? d.clientId : null } catch { return null }
}
export function lastingAuthUrl(c: ZohoConfig, clientId: string): string {
  const q = new URLSearchParams({ response_type: 'code', access_type: 'offline', prompt: 'consent', client_id: clientId, scope: SCOPES, redirect_uri: redirectUri(), state: `zoho-${c.dc}` })
  return `https://accounts.zoho.${c.dc}/oauth/v2/auth?${q}`
}
export async function connect(): Promise<{ ok: true } | { ok: false; error: string }> {
  const c = loadZoho(); const server = await lastingClient()
  if (server) { location.assign(lastingAuthUrl(c, server)); return { ok: true } }
  if (!c.clientId.trim()) return { ok: false, error: 'Paste your Zoho Client ID first.' }
  location.assign(authUrl(c))   // same window: works inside the installed app; the callback page brings you back to Settings
  return { ok: true }
}
export function disconnect() { const c = loadZoho(); saveZoho({ ...c, token: undefined, refreshToken: undefined, expiresAt: undefined, accountId: undefined, email: undefined }) }
/** Called when the callback page stored a token (or from tests). */
export function acceptToken(token: string, expiresIn: number) { return patchZoho({ token, expiresAt: Date.now() + expiresIn * 1000, enabled: true }) }

export class ZohoError extends Error { constructor(public code: 'not-enabled' | 'not-connected' | 'expired' | 'blocked' | 'denied' | 'failed', message: string) { super(message) } }
const api = (c: ZohoConfig) => `https://mail.zoho.${c.dc}/api`

const EXPIRED = 'Your Zoho sign-in has expired. Open Settings → Plugins and tap Connect again.'
/** A new access token from the refresh token. Only a refusal by Zoho ends the sign-in; a network problem keeps it. */
async function renew(c: ZohoConfig): Promise<ZohoConfig> {
  let res: Response
  try { res = await fetch(tokenUrl(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dc: c.dc, refresh_token: c.refreshToken }) }) }
  catch { throw new ZohoError('failed', 'I couldn’t reach Zoho to renew the sign-in. Check the connection and try again.') }
  if (res.status === 401) { patchZoho({ token: c.token, refreshToken: undefined, expiresAt: 0 }); throw new ZohoError('expired', EXPIRED) }
  const d = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number }
  if (!res.ok || !d.access_token) throw new ZohoError('failed', 'Zoho didn’t renew the sign-in just now. Try again in a moment.')
  return patchZoho({ token: d.access_token, expiresAt: Date.now() + (d.expires_in ?? 3600) * 1000 })
}
const fresh = async () => { const c = ready(); return c.refreshToken && !current(c) ? renew(c) : c }

/** Zoho's mail API refuses calls made straight from a web page, so the request goes through this app's own small relay (api/zoho.js). Without a relay (local dev) it tries Zoho directly. */
async function getRes(c: ZohoConfig, path: string, retried = false): Promise<Response> {
  const headers = { Authorization: `Zoho-oauthtoken ${c.token}`, Accept: path.includes('/attachments/') ? '*/*' : 'application/json' }
  let res: Response | null = null
  try { res = await fetch(`${location.origin}${import.meta.env.BASE_URL}api/zoho?dc=${c.dc}&p=${encodeURIComponent(path)}`, { headers }); if (res.status === 404 || res.status === 405) res = null } catch { res = null }
  if (!res) {
    try { res = await fetch(`${api(c)}${path}`, { headers }) }
    catch { throw new ZohoError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'failed' : 'blocked', typeof navigator !== 'undefined' && navigator.onLine === false ? 'You’re offline, so I can’t reach Zoho Mail.' : 'The browser could not reach Zoho Mail (the connection or Zoho’s browser-access rules blocked it).') }
  }
  if (res.status === 502) throw new ZohoError('failed', 'The relay could not reach Zoho Mail. Try again in a moment.')
  if (res.status === 401 && c.refreshToken && !retried) return getRes(await renew(c), path, true)
  if (res.status === 401) throw new ZohoError('expired', EXPIRED)
  if (res.status === 403) throw new ZohoError('denied', 'Zoho refused access. Check that the app has the Mail read permissions and the right data centre.')
  if (!res.ok) throw new ZohoError('failed', `Zoho Mail answered with an error (${res.status}).`)
  return res
}
const get = async (c: ZohoConfig, path: string): Promise<unknown> => (await getRes(c, path)).json()
const arr = (x: unknown): Record<string, unknown>[] => ((x as { data?: unknown })?.data && Array.isArray((x as { data: unknown }).data) ? (x as { data: Record<string, unknown>[] }).data : [])
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v))
const strip = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

export function ready(c = loadZoho()) {
  if (!c.enabled) throw new ZohoError('not-enabled', 'The Zoho Mail plugin is switched off. Turn it on in Settings → Plugins.')
  if (!c.token && !c.refreshToken) throw new ZohoError('not-connected', 'Zoho Mail isn’t connected yet. Open Settings → Plugins and tap Connect.')
  if (!isConnected(c)) throw new ZohoError('expired', EXPIRED)
  return c
}

/** The newest unread mails, read-only. */
export async function fetchUnread(limit = 5): Promise<{ items: MailItem[]; email?: string }> {
  let c = await fresh()
  if (!c.accountId) {
    const acc = arr(await get(c, '/accounts'))[0]; if (!acc) throw new ZohoError('failed', 'Zoho returned no mail account for this sign-in.')
    c = patchZoho({ accountId: str(acc.accountId), email: str(acc.primaryEmailAddress ?? acc.mailboxAddress ?? '') })
  }
  const rows = arr(await get(c, `/accounts/${encodeURIComponent(c.accountId!)}/messages/view?status=unread&limit=${Math.min(25, Math.max(1, limit))}&sortBy=date&sortorder=false`))
  const items = rows.map((m): MailItem => ({ id: str(m.messageId), subject: str(m.subject) || '(no subject)', from: str(m.sender || m.fromAddress).replace(/&lt;|&gt;/g, (x) => (x === '&lt;' ? '<' : '>')), summary: strip(str(m.summary)), at: Number(m.receivedTime) || 0, unread: true, folderId: str(m.folderId) || undefined, hasAttachment: str(m.hasAttachment) === '1' || m.hasAttachment === true }))
  return { items, email: c.email }
}

async function account(): Promise<ZohoConfig> {
  let c = await fresh()
  if (!c.accountId) { const acc = arr(await get(c, '/accounts'))[0]; if (!acc) throw new ZohoError('failed', 'Zoho returned no mail account for this sign-in.'); c = patchZoho({ accountId: str(acc.accountId), email: str(acc.primaryEmailAddress ?? acc.mailboxAddress ?? '') }) }
  return c
}
export interface MailAttachment { id: string; name: string; size?: number }
export interface FullMail extends MailItem { body: string; attachments: MailAttachment[]; matchedBy: 'sender' | 'anywhere' }
const toItem = (m: Record<string, unknown>): MailItem => ({ id: str(m.messageId), subject: str(m.subject) || '(no subject)', from: str(m.sender || m.fromAddress).replace(/&lt;|&gt;/g, (x) => (x === '&lt;' ? '<' : '>')), summary: strip(str(m.summary)), at: Number(m.receivedTime) || 0, unread: str(m.status) === '0', folderId: str(m.folderId) || undefined, hasAttachment: str(m.hasAttachment) === '1' || m.hasAttachment === true })

/** Newest messages (read and unread), or those matching a Zoho search key. Read-only. */
export async function listMail(limit = 25, searchKey?: string): Promise<MailItem[]> {
  const c = await account(); const base = `/accounts/${encodeURIComponent(c.accountId!)}/messages`
  const rows = arr(await get(c, searchKey ? `${base}/search?searchKey=${encodeURIComponent(searchKey)}&limit=${limit}` : `${base}/view?limit=${limit}&sortBy=date&sortorder=false`))
  return rows.map(toItem).sort((a, b) => b.at - a.at)
}

/** The most recent message from a sender (name or address): its text and its attachments. Read-only. */
export async function fetchLatestFrom(term: string): Promise<FullMail | null> {
  const c = await account(); const key = term.trim(); if (!key) throw new ZohoError('failed', 'Tell me whose mail to look for.')
  let rows: Record<string, unknown>[] = []; let matchedBy: 'sender' | 'anywhere' = 'sender'
  for (const [k, by] of [[`sender:${key}`, 'sender'], [`entire:${key}`, 'anywhere']] as const) {
    rows = arr(await get(c, `/accounts/${encodeURIComponent(c.accountId!)}/messages/search?searchKey=${encodeURIComponent(k)}&limit=10`)); matchedBy = by
    if (rows.length) break
  }
  if (!rows.length) {                      // a slightly misspelt name: compare with recent senders
    const near = (await listMail(50).catch(() => [])).filter((x) => x.from.toLowerCase().split(/[^a-z0-9]+/).some((w) => key.length >= 4 && distance(w, key.toLowerCase()) <= 1))
    if (!near.length) return null
    rows = arr(await get(c, `/accounts/${encodeURIComponent(c.accountId!)}/messages/search?searchKey=${encodeURIComponent(`sender:${near[0].from.replace(/<.*>/, '').trim()}`)}&limit=10`)); matchedBy = 'sender'
    if (!rows.length) return null
  }
  const m = rows.map(toItem).sort((a, b) => b.at - a.at)[0]
  if (!m.folderId) throw new ZohoError('failed', 'Zoho did not say which folder that mail is in.')
  const base = `/accounts/${encodeURIComponent(c.accountId!)}/folders/${encodeURIComponent(m.folderId)}/messages/${encodeURIComponent(m.id)}`
  const content = (await get(c, `${base}/content`)) as { data?: { content?: string } }
  const info = (await get(c, `${base}/attachmentinfo`)) as { data?: { attachments?: Record<string, unknown>[] } }
  const attachments = (info.data?.attachments ?? []).map((a) => ({ id: str(a.attachmentId), name: str(a.attachmentName) || 'attachment', size: Number(a.attachmentSize) || undefined })).filter((a) => a.id)
  return { ...m, body: strip(str(content.data?.content)), attachments, matchedBy }
}

/** Download one attachment through the relay and hand it to the phone's save dialog. `ref` is "folderId|messageId|attachmentId|name". */
export async function downloadAttachment(ref: string): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  try {
    const [folder, msg, att, ...nm] = ref.split('|'); const name = nm.join('|') || 'attachment'
    if (!folder || !msg || !att) return { ok: false, error: 'That attachment link is incomplete.' }
    const c = await account()
    const res = await getRes(c, `/accounts/${encodeURIComponent(c.accountId!)}/folders/${encodeURIComponent(folder)}/messages/${encodeURIComponent(msg)}/attachments/${encodeURIComponent(att)}`)
    const blob = await res.blob(); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000)
    return { ok: true, name }
  } catch (e) { return { ok: false, error: e instanceof ZohoError ? e.message : 'I could not download that file.' } }
}
