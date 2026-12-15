import { hex, randomId, sha256 } from './codec'

/**
 * A pairing invite is one half of a WebRTC handshake. It is short-lived, tied to one session id, and can be used once.
 * The invite carries only a device name, a random device id and the connection description — no account or content.
 * The connection itself is encrypted (DTLS) and both people compare a short code that is derived from both ends'
 * certificates, so a code swapped in transit shows up as two different numbers.
 */
export const INVITE_TTL_MS = 5 * 60_000
export interface Invite { v: 1; k: 'offer' | 'answer'; sid: string; exp: number; did: string; name: string; sdp: string; dev?: 'phone' | 'laptop' }
export type InviteResult = { ok: true; invite: Invite } | { ok: false; reason: 'malformed' | 'expired' | 'reused' | 'wrong-session' | 'blocked' | 'wrong-kind'; message: string }

export const newSession = () => randomId(16)
export function makeInvite(k: Invite['k'], sid: string, device: { id: string; name: string; kind?: 'phone' | 'laptop' }, sdp: string, now = Date.now(), ttl = INVITE_TTL_MS): Invite {
  return { v: 1, k, sid, exp: now + ttl, did: device.id, name: device.name.slice(0, 40), sdp, ...(device.kind ? { dev: device.kind } : {}) }
}

const USED = 'gm-share-used-sessions'
export interface UsedStore { has(sid: string): boolean; add(sid: string, exp: number): void }
/** Session ids already spent, kept until they would have expired anyway so a refresh can't reopen one. */
export const usedSessions: UsedStore = {
  has(sid) { try { const m = JSON.parse(localStorage.getItem(USED) ?? '{}') as Record<string, number>; return sid in m } catch { return false } },
  add(sid, exp) { try { const m = JSON.parse(localStorage.getItem(USED) ?? '{}') as Record<string, number>; const now = Date.now(); for (const k of Object.keys(m)) if (m[k] < now) delete m[k]; m[sid] = exp; localStorage.setItem(USED, JSON.stringify(m)) } catch { /* private mode: the in-memory check below still applies */ } },
}

export function validateInvite(raw: unknown, o: { now?: number; expect?: { k: Invite['k']; sid?: string }; used?: UsedStore; blocked?: (did: string) => boolean }): InviteResult {
  const bad = (reason: Extract<InviteResult, { ok: false }>['reason'], message: string): InviteResult => ({ ok: false, reason, message })
  const i = raw as Partial<Invite> | null
  if (!i || typeof i !== 'object' || i.v !== 1 || (i.k !== 'offer' && i.k !== 'answer') || typeof i.sid !== 'string' || typeof i.did !== 'string' || typeof i.sdp !== 'string' || typeof i.name !== 'string' || typeof i.exp !== 'number')
    return bad('malformed', 'That isn’t a Hobbay pairing code.')
  if (i.sid.length < 16 || i.sid.length > 64 || i.sdp.length > 20_000 || !/^v=0/.test(i.sdp)) return bad('malformed', 'That isn’t a Hobbay pairing code.')
  if (i.dev !== undefined && i.dev !== 'phone' && i.dev !== 'laptop') return bad('malformed', 'That isn’t a Hobbay pairing code.')
  if (o.expect && i.k !== o.expect.k) return bad('wrong-kind', o.expect.k === 'answer' ? 'That is the first code, not the reply. Scan the code shown on the other device after it joined.' : 'That is a reply code, not an invitation.')
  if ((o.now ?? Date.now()) > i.exp) return bad('expired', 'That code has expired. Ask for a new one.')
  if (o.expect?.sid && i.sid !== o.expect.sid) return bad('wrong-session', 'That code belongs to a different sharing session.')
  if ((o.used ?? usedSessions).has(`${i.sid}:${i.k}`)) return bad('reused', 'That code was already used. Each code works once.')
  if (o.blocked?.(i.did)) return bad('blocked', 'This device is blocked.')
  return { ok: true, invite: i as Invite }
}
export const spend = (i: Invite, used: UsedStore = usedSessions) => used.add(`${i.sid}:${i.k}`, i.exp)

const fingerprint = (sdp: string) => /a=fingerprint:\S+ ([0-9A-Fa-f:]+)/.exec(sdp)?.[1]?.toUpperCase()
/** Six digits both screens must show. Built from both devices' certificates, so a man-in-the-middle would produce different numbers. */
export async function verificationCode(offerSdp: string, answerSdp: string): Promise<string | null> {
  const a = fingerprint(offerSdp); const b = fingerprint(answerSdp)
  if (!a || !b) return null
  const h = await sha256(new TextEncoder().encode(`hobbay-share|${a}|${b}`))
  const n = ((h[0] << 16) | (h[1] << 8) | h[2]) % 1_000_000
  return `${String(n).padStart(6, '0').slice(0, 3)} ${String(n).padStart(6, '0').slice(3)}`
}
export const shortHash = async (s: string) => hex(await sha256(new TextEncoder().encode(s))).slice(0, 12)
