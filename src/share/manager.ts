import { create } from 'zustand'
import { pack, unpack } from './codec'
import { INVITE_TTL_MS, makeInvite, newSession, spend, validateInvite, verificationCode, type Invite } from './pairing'
import { Link, rtcSupported, type LinkState } from './rtc'
import { FAIL_TEXT, ShareSession, TransferError, newTransferId, type FailCode, type Offer, type Received, type Sink } from './protocol'
import { chooseSinks } from './disk'
import { block, deviceKind, isBlocked, isTrusted, mayReceiveFrom, trust, useShareSettings } from './settings'
import { claimRoom, cleanCode, openRoom, signalingStatus, SignalError, validCode } from './signaling'
import { addRecord, type ShareRecord } from './history'
import { prepare, type Prepared } from './serialize'
import { newId } from '@/lib/game'

/**
 * ShareManager: the one place that turns real events (a code scanned, a channel opening, a chunk verified) into what the screen shows.
 * Nothing in `phase` is ever set ahead of the event it names: "connected" means a data channel is open, "done" means the other
 * device reported that it verified every part.
 */
export type Phase = 'idle' | 'making-code' | 'show-code' | 'joining' | 'found' | 'show-reply' | 'connecting' | 'verify' | 'ready' | 'waiting-answer' | 'incoming' | 'sending' | 'receiving' | 'review' | 'done' | 'failed'
export interface Progress { id: string; bytes: number; total: number; phase: 'waiting' | 'sending' | 'verifying'; startedAt: number }
export interface Failure { code: FailCode | 'pairing' | 'unsupported' | 'other'; message: string; retryable: boolean }
interface State {
  role: 'send' | 'receive' | null; phase: Phase; link: LinkState; code: string | null; url: string | null; expiresAt: number | null
  peer: { did: string; name: string } | null; peerKind: 'phone' | 'laptop' | null; intent: 'send' | 'receive'; shortCode: string | null; note: string | null; sas: string | null; confirmed: boolean; expired: boolean
  staged: Prepared | null; incoming: Offer | null; progress: Progress | null; received: Received | null; sentOffer: Offer | null; error: Failure | null; lastRecord: ShareRecord | null
}
const blank: State = { role: null, phase: 'idle', link: 'new', code: null, url: null, expiresAt: null, peer: null, peerKind: null, intent: 'send', shortCode: null, note: null, sas: null, confirmed: false, expired: false, staged: null, incoming: null, progress: null, received: null, sentOffer: null, error: null, lastRecord: null }
export const useShare = create<State>(() => ({ ...blank }))
const set = (p: Partial<State>) => useShare.setState(p)

let room: { close: () => Promise<void> } | null = null; let roomAnswer: ((p: string) => Promise<void>) | null = null; let pendingInvite: Invite | null = null; let link: Link | null = null; let session: ShareSession | null = null; let sid = ''; let myOffer = ''; let theirOffer = ''; let respond: ((accept: boolean, sinks?: (Sink | null)[]) => void) | null = null; let expiry: ReturnType<typeof setTimeout> | null = null
const me = () => { const s = useShare; void s; const x = useShareSettings.getState(); return { did: x.deviceId, name: x.deviceName } }
const fail = (f: Failure) => { set({ phase: 'failed', error: f }) }

export function joinUrl(code: string) { return `${location.origin}${location.pathname}#/share/join?c=${code}` }
export const codeFromText = (text: string) => { const t = text.trim(); const m = /[?&]c=([\w-]+)/.exec(t); return m ? m[1] : t }

export function reset() {
  if (expiry) clearTimeout(expiry); expiry = null
  try { session?.close() } catch { /* already closed */ }
  void room?.close(); room = null; roomAnswer = null; link?.close(); link = null; session = null; respond = null; sid = ''; myOffer = ''; theirOffer = ''; pendingInvite = null
  useShare.setState({ ...blank, staged: null })
}
/** Leaves the connection but keeps what the person staged to send. */
export function stage(p: Prepared | null) { set({ staged: p }) }

function limits() { return { maxBytes: useShareSettings.getState().maxMB * 1024 * 1024 } }
function arm(ms: number) { if (expiry) clearTimeout(expiry); set({ expiresAt: Date.now() + ms }); expiry = setTimeout(() => { const p = useShare.getState().phase; if (p === 'show-code' || p === 'show-reply') { link?.close(); link = null; set({ expired: true }) } else if (p === 'found') { pendingInvite = null; fail({ code: 'pairing', message: 'That code expired before you connected. Ask for a new one.', retryable: false }) } }, ms) }

function attach(l: Link, role: 'send' | 'receive') {
  l.onState((s) => {
    set({ link: s })
    const st = useShare.getState()
    if ((s === 'failed' || s === 'closed') && !['idle', 'failed', 'done', 'review'].includes(st.phase)) fail({ code: 'connection-lost', message: s === 'failed' ? 'The devices couldn’t reach each other. They may be on networks that block direct connections — a relay (TURN) server in Settings can help.' : FAIL_TEXT['connection-lost'], retryable: true })
  })
  l.onChannel((ch) => {
    if (expiry) { clearTimeout(expiry); expiry = null }
    set({ phase: 'connecting' })
    session = new ShareSession(ch, me(), limits(), {
      onPeer: async (peer) => {
        if (isBlocked(peer.did)) { reset(); return fail({ code: 'not-allowed', message: 'This device is blocked.', retryable: false }) }
        const sas = await verificationCode(role === 'send' ? myOffer : theirOffer, role === 'send' ? theirOffer : myOffer)
        set({ peer, sas, phase: 'verify', confirmed: false, link: l.state })
      },
      onOffer: (offer, from, answer) => {
        const st = useShare.getState()
        const allowed = st.confirmed ? mayReceiveFrom(from, true) : { ok: false as const, reason: 'The pairing code was not confirmed on this device.' }
        if (!allowed.ok) return answer(false)
        const auto = useShareSettings.getState().autoAcceptTrusted && isTrusted(from.did) && !offer.sensitive
        respond = answer
        if (auto) { set({ incoming: offer, phase: 'receiving', progress: { id: offer.id, bytes: 0, total: offer.totalBytes, phase: 'sending', startedAt: Date.now() } }); answer(true); respond = null }
        else set({ incoming: offer, phase: 'incoming' })
      },
      onReceiveProgress: (id, bytes, total) => set({ progress: { id, bytes, total, phase: bytes >= total ? 'verifying' : 'sending', startedAt: useShare.getState().progress?.startedAt ?? Date.now() } }),
      onReceived: (r) => {
        const started = useShare.getState().progress?.startedAt ?? Date.now()
        const rec: ShareRecord = { id: newId(), dir: 'received', at: Date.now(), deviceName: r.from.name, did: r.from.did, kind: r.offer.kind, title: r.offer.title, count: r.offer.count, bytes: r.offer.totalBytes, durationMs: Date.now() - started, status: 'verified' }
        void addRecord(rec).catch(() => 0); set({ received: r, phase: 'review', incoming: null, lastRecord: rec })
      },
      onReceiveFailed: (id, code) => {
        const off = useShare.getState().incoming
        if (off) void addRecord({ id: newId(), dir: 'received', at: Date.now(), deviceName: useShare.getState().peer?.name ?? 'Unknown', did: useShare.getState().peer?.did ?? '', kind: off.kind, title: off.title, count: off.count, bytes: off.totalBytes, durationMs: 0, status: code === 'cancelled' ? 'cancelled' : 'failed', code }).catch(() => 0)
        void id; respond = null
        set({ incoming: null, progress: null, phase: 'ready' }); fail({ code, message: FAIL_TEXT[code], retryable: false })
      },
      onClosed: () => { const p = useShare.getState().phase; if (!['idle', 'failed', 'done', 'review'].includes(p)) fail({ code: 'connection-lost', message: FAIL_TEXT['connection-lost'], retryable: true }) },
    })
  })
}

// ---------------------------------------------------------------- sender
/** The sender makes an invitation. Nothing is "waiting for a device" until a code truly exists. */
export async function startSend(intent: 'send' | 'receive' = useShare.getState().intent) {
  if (!rtcSupported()) return fail({ code: 'unsupported', message: 'This browser can’t make direct connections. You can still share by link.', retryable: false })
  const s = useShareSettings.getState(); if (!s.enabled) return fail({ code: 'not-allowed', message: 'Sharing is switched off in Settings.', retryable: false })
  const staged = useShare.getState().staged
  reset(); set({ role: 'send', intent, phase: 'making-code', staged })
  try {
    const { link: l, sdp } = await Link.offer(s.ice); link = l; sid = newSession(); myOffer = sdp
    const ttl = Math.min(15, Math.max(1, s.inviteMinutes)) * 60_000
    const code = await pack(makeInvite('offer', sid, { id: me().did, name: me().name, kind: deviceKind() }, sdp, Date.now(), ttl))
    attach(l, 'send')
    // a short code, when the introduction service is available; the QR carries the full invitation either way
    let shortCode: string | null = null; let note: string | null = null
    const sig = signalingStatus()
    if (!sig.ok) note = sig.message
    else try { const r = await openRoom(code, ttl); room = r; shortCode = r.code; r.onAnswer((a) => { void acceptReply(a) }) } catch (e) { note = e instanceof SignalError ? e.message : 'Short codes are unavailable right now.' }
    set({ code, url: shortCode ? joinRoomUrl(shortCode) : joinUrl(code), shortCode, note, phase: 'show-code' }); arm(ttl)
  } catch (e) { reset(); fail({ code: 'other', message: e instanceof Error ? e.message : 'Couldn’t start sharing.', retryable: true }) }
}
export const joinRoomUrl = (c: string) => `${location.origin}${location.pathname}#/share/join?r=${c}`
/** Joins by the short code typed (or scanned from a short-code QR). */
export async function joinByCode(raw: string): Promise<string | null> {
  const c = cleanCode(raw); if (!validCode(c)) return 'Enter the 8-character code shown on the other device.'
  const sig = signalingStatus(); if (!sig.ok) return sig.message
  try { const r = await claimRoom(c); roomAnswer = r.answer; return await joinWith(r.offer, true) } catch (e) { return e instanceof SignalError ? e.message : 'That code didn’t work.' }
}
/** The sender enters the reply code the receiver showed. */
export async function acceptReply(text: string): Promise<string | null> {
  if (!link) return 'Start again — there is no open invitation.'
  try {
    const inv = await unpack<Invite>(codeFromText(text), 64 * 1024)
    const v = validateInvite(inv, { expect: { k: 'answer', sid }, blocked: isBlocked }); if (!v.ok) return v.message
    spend(v.invite); theirOffer = v.invite.sdp
    set({ phase: 'connecting', peer: { did: v.invite.did, name: v.invite.name }, peerKind: v.invite.dev ?? null }); void room?.close(); await link.accept(v.invite.sdp); return null
  } catch { return 'That code is not valid.' }
}

// ---------------------------------------------------------------- receiver
export function startReceive(intent: 'send' | 'receive' = useShare.getState().intent) {
  const s = useShareSettings.getState(); const staged = useShare.getState().staged
  reset(); set({ role: 'receive', intent, staged })
  if (!s.enabled || !s.allowIncoming || s.visibility === 'hidden') return fail({ code: 'not-allowed', message: !s.enabled ? 'Sharing is switched off in Settings.' : s.visibility === 'hidden' ? 'This device is set to hidden. Change visibility in Settings to receive.' : 'Incoming requests are switched off in Settings.', retryable: false })
  set({ phase: 'joining' })
}
/**
 * A code arrives (scanned, tapped from an NFC tag, opened from a link or pasted). It is checked first; only a valid one shows
 * "device found", and nothing connects until the person presses Connect. A reply code goes to the open invitation instead.
 */
export async function joinWith(text: string, fromRoom = false): Promise<string | null> {
  if (!rtcSupported()) return 'This browser can’t make direct connections.'
  let inv: Invite
  try { inv = await unpack<Invite>(codeFromText(text), 64 * 1024) } catch { return 'That isn’t a Hobbay pairing code.' }
  const cur = useShare.getState()
  if (inv?.k === 'answer') {
    if (cur.role === 'send' && cur.phase === 'show-code' && link) return acceptReply(text)
    return 'That is a reply code, but this device has no open invitation. Sessions end when the page is refreshed — start again from Send.'
  }
  const v = validateInvite(inv, { expect: { k: 'offer' }, blocked: isBlocked }); if (!v.ok) return v.message
  if (cur.phase === 'connecting' || cur.phase === 'show-reply' || cur.phase === 'verify') return 'Already connecting — finish or stop the current session first.'
  if (cur.role !== 'receive') startReceive(cur.intent)
  void fromRoom
  if (useShare.getState().phase === 'failed') return useShare.getState().error?.message ?? null
  pendingInvite = v.invite
  set({ phase: 'found', peer: { did: v.invite.did, name: v.invite.name }, peerKind: v.invite.dev ?? null, expired: false }); arm(Math.max(15_000, v.invite.exp - Date.now()))
  return null
}
/** The receiver chose to connect to the device that was found. Pressing twice does nothing the second time. */
export async function connectPending(): Promise<void> {
  const inv = pendingInvite; if (!inv || useShare.getState().phase !== 'found') return
  pendingInvite = null; spend(inv); sid = inv.sid; theirOffer = inv.sdp
  set({ phase: 'connecting' })
  try {
    const s = useShareSettings.getState(); const { link: l, sdp } = await Link.answer(inv.sdp, s.ice); link = l; myOffer = sdp
    const ttl = Math.min(15, Math.max(1, s.inviteMinutes)) * 60_000; const left = Math.max(30_000, Math.min(ttl, inv.exp - Date.now()))
    const code = await pack(makeInvite('answer', sid, { id: me().did, name: me().name, kind: deviceKind() }, sdp, Date.now(), left))
    attach(l, 'receive')
    if (roomAnswer) { await roomAnswer(code); roomAnswer = null; set({ phase: 'connecting' }); arm(left) }          // the sender is listening: nothing to show or scan
    else { set({ code, url: joinUrl(code), phase: 'show-reply' }); arm(left) }
  } catch (e) { reset(); fail({ code: 'other', message: e instanceof Error ? e.message : 'Couldn’t connect.', retryable: true }) }
}
/** After a finished transfer, stay connected and pick something else. */
export function shareMore() { if (session && !session.closed) set({ phase: 'ready', staged: null, progress: null, error: null, sentOffer: null }) }

/** "Do the numbers match?" The only step that authenticates the other device. */
export function confirmCode(matches: boolean, remember = false) {
  const st = useShare.getState(); if (st.phase !== 'verify' || !st.peer) return
  if (!matches) { block(st.peer); reset(); return fail({ code: 'pairing', message: 'The codes didn’t match, so the connection was closed. Someone may have interfered — try again in person.', retryable: true }) }
  if (remember) trust(st.peer)
  set({ confirmed: true, phase: 'ready' })
}
export async function answerIncoming(accept: boolean) {
  const a = respond; const off = useShare.getState().incoming; if (!a || !off) return
  if (!accept) { respond = null; set({ incoming: null, phase: 'ready' }); return a(false) }
  // the save dialog has to open from this very click, so it comes before anything else is awaited
  let sinks: Parameters<NonNullable<typeof respond>>[1]; let note: string | null = null
  if (off.kind === 'files') { const c = await chooseSinks(off); if (c.ok) sinks = c.sinks; else note = c.reason === 'unsupported' ? null : c.message }
  if (respond !== a || useShare.getState().incoming?.id !== off.id) { sinks?.forEach((k) => void k?.abort().catch(() => undefined)); return }   // cancelled while the dialog was open
  respond = null
  set({ phase: 'receiving', note, progress: { id: off.id, bytes: 0, total: off.totalBytes, phase: 'sending', startedAt: Date.now() } })
  a(true, sinks)
}

// ---------------------------------------------------------------- the transfer itself
export async function sendStaged(): Promise<void> {
  const st = useShare.getState(); const p = st.staged
  if (!session || !p || !st.peer || st.phase !== 'ready') return
  const offer: Offer = { ...p.offer, id: newTransferId() }
  const started = Date.now(); set({ phase: 'waiting-answer', sentOffer: offer, error: null, progress: { id: offer.id, bytes: 0, total: offer.totalBytes, phase: 'waiting', startedAt: started } })
  const record = (status: ShareRecord['status'], code?: FailCode): ShareRecord => ({ id: newId(), dir: 'sent', at: Date.now(), deviceName: st.peer!.name, did: st.peer!.did, kind: offer.kind, title: offer.title, count: offer.count, bytes: offer.totalBytes, durationMs: Date.now() - started, status, code, retry: p.retry })
  try {
    await session.send(offer, p.blobs, (bytes, total, phase) => set({ phase: phase === 'waiting' ? 'waiting-answer' : 'sending', progress: { id: offer.id, bytes, total, phase, startedAt: started } }))
    const rec = record('verified'); void addRecord(rec).catch(() => 0); set({ phase: 'done', lastRecord: rec, staged: null })
  } catch (e) {
    const code = e instanceof TransferError ? e.code : 'protocol'
    const rec = record(code === 'declined' ? 'declined' : code === 'cancelled' ? 'cancelled' : 'failed', code); void addRecord(rec).catch(() => 0)
    const alive = !!session && !useShare.getState().error && code !== 'connection-lost'
    set({ lastRecord: rec, progress: null, phase: alive ? 'ready' : 'failed' }); fail({ code, message: e instanceof TransferError ? e.message : 'The transfer failed.', retryable: true })
    if (alive) set({ phase: 'ready' })
  }
}
export function cancelTransfer() { const id = useShare.getState().progress?.id ?? useShare.getState().incoming?.id; if (id) session?.cancel(id) }
export function pauseTransfer(paused: boolean) { const id = useShare.getState().progress?.id; if (!id) return; paused ? session?.pause(id) : session?.resume(id) }
/** After a failure the receiver is done with the parked content. */
export function finishReview() { set({ received: null, phase: 'ready' }) }
export const clearError = () => set({ error: null })

/** When the app returns from the background, a connection that died while away must not still look alive. */
export function installVisibilityGuard() {
  const on = () => { if (document.visibilityState !== 'visible') return; const st = useShare.getState(); if (link && ['connecting', 'verify', 'ready', 'sending', 'receiving', 'waiting-answer', 'incoming'].includes(st.phase) && (link.state === 'failed' || link.state === 'closed' || (session?.closed ?? false))) fail({ code: 'connection-lost', message: 'The connection ended while Hobbay was in the background. Nothing was kept from an unfinished transfer.', retryable: true }) }
  document.addEventListener('visibilitychange', on); return () => document.removeEventListener('visibilitychange', on)
}
export const inviteTtl = INVITE_TTL_MS

/** A link that carries small content itself, for when two devices can't connect. Anyone who has it can read it; the receiver still reviews before saving. */
export async function linkFor(p: Prepared, maxChars = 7000): Promise<string | null> {
  if (p.offer.parts.some((x) => x.role === 'file')) return null
  const text = await p.blobs[0].text()
  const code = await pack({ v: 1, offer: { ...p.offer, id: newTransferId() }, content: text })
  return code.length > maxChars ? null : `${location.origin}${location.pathname}#/share/import?d=${code}`
}
export async function receivedFromLink(code: string): Promise<Received> {
  const d = await unpack<{ v: number; offer: Offer; content: string }>(code.trim(), 512 * 1024)
  if (d.v !== 1 || !d.offer || typeof d.content !== 'string') throw new Error('That link is not valid.')
  const blob = new Blob([d.content], { type: 'application/json' })
  const offer: Offer = { ...d.offer, parts: [{ name: 'content.json', mime: 'application/json', size: blob.size, role: 'content' }], totalBytes: blob.size }
  return { offer, parts: [{ meta: offer.parts[0], blob, root: '' }], from: { did: 'link', name: 'A shared link' } }
}
export { prepare }

/** One entry point for anything a person can give us: a short code, a link with a short code, or a full pairing code or link. */
export function joinAny(text: string): Promise<string | null> {
  const t = text.trim(); const r = /[?&]r=([A-Za-z0-9]{8})\b/.exec(t)?.[1]
  if (r) return joinByCode(r)
  if (!t.includes('=') && !t.includes('/') && validCode(cleanCode(t)) && t.replace(/[^A-Za-z0-9]/g, '').length === 8) return joinByCode(t)
  return joinWith(t)
}
