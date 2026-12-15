import { hex, randomId, sha256 } from './codec'
import type { Channel } from './rtc'

/**
 * The transfer protocol, spoken over one data channel (or any `Channel`). A transfer is a list of parts (serialized content
 * and/or files) sent in 32 KiB chunks. Every chunk carries its own SHA-256; the receiver checks each one, then checks one
 * hash over all of a part's chunk hashes, and only then tells the sender "verified". The sender never reports success before that.
 */
export type ShareKind = 'song' | 'playlist' | 'tasks' | 'notes' | 'routines' | 'rules' | 'chess' | 'videos' | 'files'
export interface PartMeta { name: string; mime: string; size: number; role: 'content' | 'file' }
export interface Offer { id: string; kind: ShareKind; title: string; summary: string; count: number; sensitive: boolean; parts: PartMeta[]; totalBytes: number }
/** Somewhere to write a part as it arrives instead of holding it in memory (a file chosen with the browser's save dialog). */
export interface Sink { write(chunk: Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void>; label: string }
export interface Received { offer: Offer; parts: { meta: PartMeta; blob: Blob; root: string; /** written straight to a file the person chose; `blob` is empty */ saved?: string }[]; from: { did: string; name: string } }
export type FailCode = 'declined' | 'cancelled' | 'connection-lost' | 'timeout' | 'too-large' | 'no-space' | 'save-failed' | 'corrupt' | 'mismatch' | 'busy' | 'blocked-type' | 'not-allowed' | 'protocol'
export class TransferError extends Error { constructor(readonly code: FailCode, message: string) { super(message) } }
export const FAIL_TEXT: Record<FailCode, string> = {
  declined: 'The other device declined.', cancelled: 'The transfer was cancelled.', 'connection-lost': 'The connection was lost.', timeout: 'The other device stopped responding.',
  'too-large': 'This is larger than the other device accepts.', 'no-space': 'The other device does not have enough free storage.', 'save-failed': 'The file couldn’t be saved, so nothing was kept.', corrupt: 'Data arrived damaged, so nothing was kept.',
  mismatch: 'The received content did not match what was sent, so nothing was kept.', busy: 'The other device is already receiving something.', 'blocked-type': 'That kind of file can’t be received.',
  'not-allowed': 'The other device isn’t accepting shares from this device.', protocol: 'The two devices could not understand each other.',
}

export const CHUNK = 32 * 1024
export const MAX_PARTS = 200
/** Files that could run code if opened. They are never received, and nothing received is ever opened by Hobbay. */
export const RISKY = /\.(exe|msi|bat|cmd|com|scr|pif|ps1|psm1|vbs|vbe|js|jse|wsf|jar|apk|dmg|pkg|app|sh|bash|reg|lnk|dll|so|hta|cpl|msc)$/i
export const cleanName = (n: string) => n.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+/, '_').slice(0, 120) || 'file'

type Msg =
  | { t: 'hello'; v: 1; did: string; name: string }
  | { t: 'offer'; offer: Offer }
  | { t: 'accept'; id: string } | { t: 'decline'; id: string; code: FailCode }
  | { t: 'end'; id: string; roots: string[] }
  | { t: 'result'; id: string; ok: boolean; code?: FailCode }
  | { t: 'prog'; id: string; bytes: number }
  | { t: 'cancel'; id: string } | { t: 'pause'; id: string } | { t: 'resume'; id: string }

class Deferred<T> { promise: Promise<T>; resolve!: (v: T) => void; reject!: (e: unknown) => void; constructor() { this.promise = new Promise((a, b) => { this.resolve = a; this.reject = b }); this.promise.catch(() => 0) } }
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export interface Limits { maxBytes: number; chunk?: number; stallMs?: number; answerMs?: number }
export interface SessionEvents {
  /** A peer asks to send. Call `respond` with true to accept; the offer has already passed size and type checks. */
  onOffer?(offer: Offer, from: { did: string; name: string }, respond: (accept: boolean, sinks?: (Sink | null)[]) => void): void
  onReceiveProgress?(id: string, bytes: number, total: number): void
  onReceived?(r: Received): void
  onReceiveFailed?(id: string, code: FailCode): void
  onPeer?(p: { did: string; name: string }): void
  onClosed?(): void
}

interface Out { offer: Offer; blobs: Blob[]; accepted: Deferred<void>; done: Deferred<void>; paused: Deferred<void> | null; cancelled: boolean; acked: number; lastProgress: number; onProgress?: (acked: number, total: number, phase: 'waiting' | 'sending' | 'verifying') => void; phase: 'waiting' | 'sending' | 'verifying' }
interface In { sinks: (Sink | null)[]; offer: Offer; part: number; chunk: number; bytes: number; data: Uint8Array[][]; hashes: Uint8Array[][]; sizes: number[]; lastProg: number; stall: ReturnType<typeof setTimeout> | null }

export class ShareSession {
  peer: { did: string; name: string } | null = null; closed = false
  private out = new Map<string, Out>(); private inc: In | null = null
  private queue: Promise<void> = Promise.resolve()
  private ev: SessionEvents; private chunk: number; private stallMs: number; private answerMs: number
  constructor(private ch: Channel, private me: { did: string; name: string }, private limits: Limits, events: SessionEvents = {}) {
    this.ev = events; this.chunk = limits.chunk ?? CHUNK; this.stallMs = limits.stallMs ?? 30_000; this.answerMs = limits.answerMs ?? 120_000
    ch.onMessage((d) => { this.queue = this.queue.then(() => this.handle(d)).catch(() => this.failIncoming('protocol')) })   // one at a time, in order: hashing is asynchronous
    ch.onClose(() => this.lost())
    if (ch.open) this.hello()
  }
  /** Say hello. A channel that opens later calls this itself. */
  hello() { this.json({ t: 'hello', v: 1, did: this.me.did, name: this.me.name }) }
  private json(m: Msg) { if (this.ch.open) this.ch.send(JSON.stringify(m)) }
  private lost() {
    if (this.closed) return; this.closed = true
    for (const o of this.out.values()) { o.accepted.reject(new TransferError('connection-lost', FAIL_TEXT['connection-lost'])); o.done.reject(new TransferError('connection-lost', FAIL_TEXT['connection-lost'])) }
    if (this.inc) { const id = this.inc.offer.id; this.clearIncoming(); this.ev.onReceiveFailed?.(id, 'connection-lost') }
    this.ev.onClosed?.()
  }
  close() { this.ch.close(); this.lost() }

  // ---------------------------------------------------------------- sending
  /** Offers content, waits for the other person, sends it, and resolves only when the receiver says it verified everything. */
  async send(offer: Offer, blobs: Blob[], onProgress?: Out['onProgress']): Promise<void> {
    if (this.closed) throw new TransferError('connection-lost', FAIL_TEXT['connection-lost'])
    if (offer.parts.length !== blobs.length || offer.parts.some((p, i) => p.size !== blobs[i].size)) throw new TransferError('protocol', 'The content changed while preparing it.')
    const o: Out = { offer, blobs, accepted: new Deferred(), done: new Deferred(), paused: null, cancelled: false, acked: 0, lastProgress: Date.now(), onProgress, phase: 'waiting' }
    this.out.set(offer.id, o)
    try {
      this.json({ t: 'offer', offer })
      await Promise.race([o.accepted.promise, wait(this.answerMs).then(() => { throw new TransferError('timeout', FAIL_TEXT.timeout) })])
      o.phase = 'sending'; o.onProgress?.(0, offer.totalBytes, 'sending')
      await this.pump(o)
      o.phase = 'verifying'; o.onProgress?.(o.acked, offer.totalBytes, 'verifying')
      await Promise.race([o.done.promise, this.stall(o)])
    } catch (e) {
      if (e instanceof TransferError && e.code !== 'declined' && e.code !== 'connection-lost') this.json({ t: 'cancel', id: offer.id })
      throw e
    } finally { this.out.delete(offer.id) }
  }
  private stall(o: Out): Promise<never> { return new Promise((_, rej) => { const t = setInterval(() => { if (!this.out.has(o.offer.id)) return clearInterval(t); if (!o.paused && Date.now() - o.lastProgress > this.stallMs) { clearInterval(t); rej(new TransferError('timeout', FAIL_TEXT.timeout)) } }, 1000) }) }
  private async pump(o: Out) {
    const roots: string[] = []
    for (let p = 0; p < o.blobs.length; p++) {
      const blob = o.blobs[p]; const hashes: Uint8Array[] = []
      for (let off = 0, c = 0; off < blob.size; off += this.chunk, c++) {
        if (o.paused) await o.paused.promise
        if (o.cancelled) throw new TransferError('cancelled', FAIL_TEXT.cancelled)
        if (this.closed) throw new TransferError('connection-lost', FAIL_TEXT['connection-lost'])
        const payload = new Uint8Array(await blob.slice(off, off + this.chunk).arrayBuffer()); const h = await sha256(payload); hashes.push(h)
        const frame = new Uint8Array(8 + payload.length + 32); const v = new DataView(frame.buffer); v.setUint32(0, p); v.setUint32(4, c); frame.set(payload, 8); frame.set(h, 8 + payload.length)
        try { await this.ch.drain() } catch { throw new TransferError('connection-lost', FAIL_TEXT['connection-lost']) }
        this.ch.send(frame.buffer)
        if (Date.now() - o.lastProgress > this.stallMs * 2) throw new TransferError('timeout', FAIL_TEXT.timeout)
      }
      roots.push(hex(await sha256(concat(hashes))))
    }
    this.json({ t: 'end', id: o.offer.id, roots })
  }
  cancel(id: string) {
    const o = this.out.get(id)
    if (o) { o.cancelled = true; this.json({ t: 'cancel', id }); const e = new TransferError('cancelled', FAIL_TEXT.cancelled); o.accepted.reject(e); o.done.reject(e); o.paused?.resolve() }
    else if (this.inc?.offer.id === id) { this.json({ t: 'cancel', id }); this.clearIncoming(); this.ev.onReceiveFailed?.(id, 'cancelled') }
  }
  pause(id: string) { const o = this.out.get(id); if (o && !o.paused) o.paused = new Deferred(); this.json({ t: 'pause', id }) }
  resume(id: string) { const o = this.out.get(id); if (o?.paused) { const p = o.paused; o.paused = null; o.lastProgress = Date.now(); p.resolve() } this.json({ t: 'resume', id }) }

  // ---------------------------------------------------------------- receiving
  private async handle(d: string | ArrayBuffer) {
    if (typeof d !== 'string') return this.chunkIn(new Uint8Array(d))
    if (d.length > 200_000) throw new Error('too big')
    const m = JSON.parse(d) as Msg
    switch (m.t) {
      case 'hello': if (m.v !== 1 || typeof m.did !== 'string') throw new Error('bad hello'); this.peer = { did: m.did, name: String(m.name).slice(0, 40) }; this.ev.onPeer?.(this.peer); return
      case 'offer': return this.offerIn(m.offer)
      case 'accept': this.out.get(m.id)?.accepted.resolve(); return
      case 'decline': { const o = this.out.get(m.id); if (o) { const e = new TransferError(m.code, FAIL_TEXT[m.code] ?? FAIL_TEXT.declined); o.accepted.reject(e); o.done.reject(e) } return }
      case 'prog': { const o = this.out.get(m.id); if (o && m.bytes >= o.acked && m.bytes <= o.offer.totalBytes) { o.acked = m.bytes; o.lastProgress = Date.now(); o.onProgress?.(m.bytes, o.offer.totalBytes, o.phase === 'waiting' ? 'sending' : o.phase) } return }
      case 'result': { const o = this.out.get(m.id); if (!o) return; if (m.ok) { o.acked = o.offer.totalBytes; o.onProgress?.(o.acked, o.offer.totalBytes, 'verifying'); o.done.resolve() } else { const e = new TransferError(m.code ?? 'mismatch', FAIL_TEXT[m.code ?? 'mismatch']); o.done.reject(e) } return }
      case 'end': return this.endIn(m.id, m.roots)
      case 'cancel': { const o = this.out.get(m.id); if (o) { o.cancelled = true; const e = new TransferError('cancelled', FAIL_TEXT.cancelled); o.accepted.reject(e); o.done.reject(e); o.paused?.resolve() } else if (this.inc?.offer.id === m.id) { this.clearIncoming(); this.ev.onReceiveFailed?.(m.id, 'cancelled') } return }
      case 'pause': { const o = this.out.get(m.id); if (o && !o.paused) o.paused = new Deferred(); return }
      case 'resume': { const o = this.out.get(m.id); if (o?.paused) { const p = o.paused; o.paused = null; o.lastProgress = Date.now(); p.resolve() } return }
    }
  }
  private offerIn(o: Offer) {
    const refuse = (code: FailCode) => this.json({ t: 'decline', id: o.id, code })
    const valid = o && typeof o.id === 'string' && Array.isArray(o.parts) && o.parts.length > 0 && o.parts.length <= MAX_PARTS && o.parts.every((p) => Number.isInteger(p.size) && p.size >= 0 && typeof p.name === 'string' && typeof p.mime === 'string')
    if (!valid) return refuse('protocol')
    if (this.inc) return refuse('busy')
    const total = o.parts.reduce((a, p) => a + p.size, 0)
    if (total !== o.totalBytes) return refuse('protocol')
    if (total > this.limits.maxBytes) return refuse('too-large')
    if (o.parts.some((p) => p.role === 'file' && RISKY.test(p.name))) return refuse('blocked-type')
    if (o.parts.some((p) => p.role === 'content' && p.size > 8 * 1024 * 1024)) return refuse('too-large')
    const peer = this.peer ?? { did: 'unknown', name: 'Unknown device' }
    void freeSpace().then((free) => {
      if (free !== null && free < total * 1.5 + 5_000_000) return refuse('no-space')
      this.inc = { sinks: [], offer: { ...o, parts: o.parts.map((p) => ({ ...p, name: cleanName(p.name) })), title: String(o.title).slice(0, 120), summary: String(o.summary).slice(0, 300) }, part: 0, chunk: 0, bytes: 0, data: o.parts.map(() => []), hashes: o.parts.map(() => []), sizes: o.parts.map(() => 0), lastProg: 0, stall: null }
      this.advance(this.inc)
      this.ev.onOffer?.(this.inc.offer, peer, (accept, sinks) => {
        if (!this.inc || this.inc.offer.id !== o.id) return
        if (!accept) { this.clearIncoming(); return this.json({ t: 'decline', id: o.id, code: 'declined' }) }
        if (this.inc) this.inc.sinks = sinks ?? []
        this.json({ t: 'accept', id: o.id }); this.arm()
      })
    })
  }
  private arm() { const i = this.inc; if (!i) return; if (i.stall) clearTimeout(i.stall); i.stall = setTimeout(() => { const id = i.offer.id; this.clearIncoming(); this.json({ t: 'cancel', id }); this.ev.onReceiveFailed?.(id, 'timeout') }, this.stallMs) }
  private clearIncoming(abort = true) { const i = this.inc; if (i?.stall) clearTimeout(i.stall); if (i && abort) for (const k of i.sinks) void k?.abort().catch(() => undefined); this.inc = null }
  private failIncoming(code: FailCode) { const i = this.inc; if (!i) return; this.clearIncoming(); this.json({ t: 'result', id: i.offer.id, ok: false, code }); this.ev.onReceiveFailed?.(i.offer.id, code) }
  private advance(i: In) { while (i.part < i.offer.parts.length && i.sizes[i.part] === i.offer.parts[i.part].size) { i.part++; i.chunk = 0 } }
  private async chunkIn(b: Uint8Array) {
    const i = this.inc; if (!i) return
    if (b.length < 40) return this.failIncoming('corrupt')
    const v = new DataView(b.buffer, b.byteOffset); const p = v.getUint32(0); const c = v.getUint32(4)
    const payload = b.subarray(8, b.length - 32); const given = b.subarray(b.length - 32)
    if (p !== i.part || c !== i.chunk || payload.length > this.chunk) return this.failIncoming('protocol')
    const own = await sha256(payload)
    if (hex(own) !== hex(given)) return this.failIncoming('corrupt')
    if (i.sinks[p]) { try { await i.sinks[p]!.write(payload) } catch { return this.failIncoming('save-failed') } } else i.data[p].push(payload.slice())
    i.hashes[p].push(own); i.sizes[p] += payload.length; i.bytes += payload.length; i.chunk++
    if (i.sizes[p] > i.offer.parts[p].size) return this.failIncoming('protocol')
    this.advance(i)
    this.arm(); this.ev.onReceiveProgress?.(i.offer.id, i.bytes, i.offer.totalBytes)
    const now = Date.now(); if (now - i.lastProg > 200) { i.lastProg = now; this.json({ t: 'prog', id: i.offer.id, bytes: i.bytes }) }
  }
  private async endIn(id: string, roots: string[]) {
    const i = this.inc; if (!i || i.offer.id !== id) return
    if (i.bytes !== i.offer.totalBytes || roots.length !== i.offer.parts.length || i.sizes.some((s, k) => s !== i.offer.parts[k].size)) return this.failIncoming('mismatch')
    const own = await Promise.all(i.hashes.map(async (h) => hex(await sha256(concat(h)))))
    if (own.some((r, k) => r !== roots[k])) return this.failIncoming('mismatch')
    // files written straight to disk are only committed now that every hash matched; closing is the browser confirming the save
    try { await Promise.all(i.sinks.map((k) => k?.close())) } catch { return this.failIncoming('save-failed') }
    const parts = i.offer.parts.map((meta, k) => ({ meta, blob: i.sinks[k] ? new Blob([]) : new Blob(i.data[k] as BlobPart[], { type: meta.role === 'file' ? 'application/octet-stream' : meta.mime }), root: own[k], saved: i.sinks[k]?.label }))
    const offer = i.offer; this.clearIncoming(false)
    this.json({ t: 'result', id, ok: true })
    this.ev.onReceiveProgress?.(id, offer.totalBytes, offer.totalBytes)
    this.ev.onReceived?.({ offer, parts, from: this.peer ?? { did: 'unknown', name: 'Unknown device' } })
  }
}

function concat(a: Uint8Array[]): Uint8Array { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of a) { out.set(x, o); o += x.length } return out }
export async function freeSpace(): Promise<number | null> { try { const e = await navigator.storage?.estimate?.(); return e?.quota != null && e.usage != null ? e.quota - e.usage : null } catch { return null } }
export const newTransferId = () => randomId(12)
