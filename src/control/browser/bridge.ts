/**
 * The authenticated connection to Hobbay Companion on this phone (ws://127.0.0.1 only; nothing leaves the device).
 * The other half is companion/app/src/main/java/com/hobbay/companion/core/Bridge.java. Both ends prove the paired key,
 * then every frame is AES-GCM under a per-session key with a strict counter, so nothing can be read, forged or replayed.
 */
import { BrowserError } from './types'
import type { KeyStore } from './keys'

export const PORT = 47821
const enc = new TextEncoder(), dec = new TextDecoder()
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)))
const un64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const nonce = () => b64(crypto.getRandomValues(new Uint8Array(24)))
const hmacKey = (raw: BufferSource) => crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
const sign = (k: CryptoKey, m: string | Uint8Array<ArrayBuffer>) => crypto.subtle.sign('HMAC', k, typeof m === 'string' ? enc.encode(m) : m)
const join = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length } return o }
/** Compares every byte, whatever the first difference. */
const same = (a: ArrayBuffer, b64text: string) => { const x = new Uint8Array(a); let y: Uint8Array; try { y = un64(b64text) } catch { return false } if (x.length !== y.length) return false; let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0 }
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)

export interface CompanionStatus { accessibility: boolean; chrome: boolean; browsers: string[]; sdk: number }
export type EndReason = 'stopped' | 'expired' | 'no_permission' | 'revoked' | 'replaced' | 'bye' | 'closing' | 'lost' | 'security'
export interface BridgeEvents { ended?(why: EndReason): void; paused?(p: boolean): void; approval?(text: string | null): void; /** The person's own browsing on a site they approved for learning. */ seen?(page: Seen): void }
export interface Seen { host: string; url: string; title: string; text: string }
export interface BridgeOptions { port?: number; origin?: string; socket?: (url: string) => WebSocket; keys: KeyStore; openTimeout?: number }

type Msg = Record<string, unknown> & { t?: string; code?: string; msg?: string }
const NO_ANSWER = 'Hobbay Companion did not answer. It may not be installed, or its Accessibility permission may be off. If Chrome asks whether Hobbay may access other apps and services on this device, choose Allow.'

/** A socket whose handshake messages are read one at a time. */
class Line {
  private queue: Msg[] = []; private waiter: { res: (m: Msg) => void; rej: (e: Error) => void } | null = null
  onMessage: ((m: Msg) => void) | null = null; onClose: (() => void) | null = null; closed = false
  constructor(readonly ws: WebSocket) {
    ws.onmessage = (e) => { let m: Msg; try { m = JSON.parse(String(e.data)) as Msg } catch { ws.close(); return } if (this.onMessage) this.onMessage(m); else if (this.waiter) { this.waiter.res(m); this.waiter = null } else this.queue.push(m) }
    ws.onclose = () => { this.closed = true; this.waiter?.rej(new BrowserError('lost', 'The companion closed the connection.')); this.waiter = null; this.onClose?.() }
  }
  send(m: Msg) { this.ws.send(JSON.stringify(m)) }
  async next(want: string): Promise<Msg> {
    const m = this.queue.shift() ?? await new Promise<Msg>((res, rej) => { if (this.closed) return rej(new BrowserError('lost', 'The companion closed the connection.')); const t = setTimeout(() => rej(new BrowserError('timeout', 'The companion stopped answering.')), 15_000); this.waiter = { res: (x) => { clearTimeout(t); res(x) }, rej: (e) => { clearTimeout(t); rej(e) } } })
    if (m.t === 'error') throw new BrowserError(String(m.code), String(m.msg ?? 'The companion refused.'))
    if (m.t !== want) throw new BrowserError('bad_message', 'The companion answered in a way Hobbay does not understand. Update both.')
    return m
  }
  /** Hands over anything that arrived between two listeners. */
  listen(fn: (m: Msg) => void) { this.onMessage = fn; for (const m of this.queue.splice(0)) fn(m) }
}

const open = (o: BridgeOptions): Promise<Line> => new Promise((res, rej) => {
  let ws: WebSocket
  try { ws = (o.socket ?? ((u) => new WebSocket(u)))(`ws://127.0.0.1:${o.port ?? PORT}/`) } catch { return rej(new BrowserError('no_companion', NO_ANSWER)) }
  // the first try can wait on Chrome's own permission question, so give the person time to read it
  const t = setTimeout(() => { ws.close(); rej(new BrowserError('no_companion', NO_ANSWER)) }, o.openTimeout ?? 30_000)
  ws.onopen = () => { clearTimeout(t); res(new Line(ws)) }
  ws.onerror = ws.onclose = () => { clearTimeout(t); rej(new BrowserError('no_companion', NO_ANSWER)) }
})
const originOf = (o: BridgeOptions) => o.origin ?? location.origin

/** Exchanges a one-time code for a long-lived key. The code itself never crosses the connection. */
export async function pair(rawCode: string, o: BridgeOptions): Promise<string> {
  const code = cleanCode(rawCode); if (code.length !== 8) throw new BrowserError('wrong_code', 'The code has 8 letters and numbers.')
  const line = await open(o)
  try {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
    const mine = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)), nc = nonce()
    line.send({ t: 'pair', pub: b64(mine), nc })
    const r = await line.next('pair'), theirs = un64(String(r.pub))
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, kp.privateKey, 256))
    const stretched = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 100_000, salt: enc.encode(`${nc}|${String(r.ns)}`) }, await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']), 256)
    const key = await hmacKey(await sign(await hmacKey(stretched), join(enc.encode(`hobbay-pair|${originOf(o)}|`), shared, mine, theirs)))
    line.send({ t: 'pair2', mac: b64(await sign(key, 'cli')) })
    const done = await line.next('paired')
    if (!same(await sign(key, 'srv'), String(done.mac))) throw new BrowserError('security', 'The app that answered could not prove it is Hobbay Companion, so nothing was paired.')
    await o.keys.put({ id: String(done.id), key, at: Date.now() })
    return String(done.id)
  } finally { line.onClose = null; line.ws.close() }
}

export class Bridge {
  private out = 0; private in = 0; private id = 0; private chain: Promise<unknown> = Promise.resolve(); private inbox: Promise<unknown> = Promise.resolve()
  private pending = new Map<number, { res: (r: Record<string, unknown>) => void; rej: (e: Error) => void }>()
  private over = false
  private constructor(private line: Line, private kc: CryptoKey, private ks: CryptoKey, private ev: BridgeEvents) {}

  static async connect(o: BridgeOptions, ev: BridgeEvents): Promise<{ bridge: Bridge; status: CompanionStatus; expires: number }> {
    const p = await o.keys.get(); if (!p) throw new BrowserError('not_paired', 'This Hobbay is not paired with the companion yet.')
    const line = await open(o)
    try {
      const nc = nonce(); line.send({ t: 'auth', id: p.id, nc })
      const r = await line.next('auth'), ns = String(r.ns), tail = `${nc}|${ns}|${originOf(o)}`
      if (!same(await sign(p.key, `s|${tail}`), String(r.mac))) throw new BrowserError('security', 'The app that answered is not the companion you paired. Nothing was sent to it.')
      const aes = async (n: string, use: KeyUsage) => crypto.subtle.importKey('raw', await sign(p.key, `${n}|${nc}|${ns}`), 'AES-GCM', false, [use])
      const b = new Bridge(line, await aes('kc', 'encrypt'), await aes('ks', 'decrypt'), ev)
      line.send({ t: 'auth2', mac: b64(await sign(p.key, `c|${tail}`)) })
      const first = await line.next('x'), ready = await b.decode(first)
      if (ready.ev !== 'ready') throw new BrowserError('bad_message', 'The companion did not start the session.')
      // the companion's last words may still be being decrypted when the socket closes
      line.onClose = () => { b.inbox = b.inbox.then(() => b.finish('lost')) }
      line.listen((m) => { b.inbox = b.inbox.then(() => b.receive(m)) })
      if (line.closed) throw new BrowserError('lost', 'The companion closed the connection.')
      return { bridge: b, status: ready.status as CompanionStatus, expires: Number(ready.expires) }
    } catch (e) { line.onClose = null; line.ws.close(); throw e }
  }

  private iv(n: number) { const b = new ArrayBuffer(12); new DataView(b).setBigUint64(4, BigInt(n)); return b }
  private async decode(m: Msg): Promise<Record<string, unknown>> {
    if (m.t !== 'x' || m.n !== this.in + 1) throw new BrowserError('security', 'A message arrived out of order.')
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: this.iv(this.in + 1) }, this.ks, un64(String(m.d))); this.in++
    return JSON.parse(dec.decode(plain)) as Record<string, unknown>
  }
  private async receive(m: Msg) {
    if (this.over) return
    let x: Record<string, unknown>
    try { x = await this.decode(m) } catch { this.finish('security'); return }
    if (x.ev) switch (x.ev) {
      case 'ping': void this.post({ c: 'pong' }); return
      case 'ended': this.finish(x.why as EndReason); return
      case 'paused': case 'resumed': this.ev.paused?.(x.ev === 'paused'); return
      case 'approval': this.ev.approval?.(String(x.text)); return
      case 'seen': this.ev.seen?.(x as unknown as Seen); return
      case 'approved': case 'declined': this.ev.approval?.(null); return
      default: return
    }
    const p = this.pending.get(Number(x.id)); if (!p) return
    this.pending.delete(Number(x.id))
    if (x.ok) p.res((x.r as Record<string, unknown>) ?? {}); else p.rej(new BrowserError(String(x.code), String(x.msg)))
  }
  private post(o: Record<string, unknown>): Promise<unknown> {
    // numbered and sealed in order; a frame is never retried
    const job = this.chain.then(async () => {
      if (this.over || this.line.closed) throw new BrowserError('disconnected', 'The connection to the companion was lost.')
      const n = ++this.out; const d = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: this.iv(n) }, this.kc, enc.encode(JSON.stringify(o)))
      this.line.send({ t: 'x', n, d: b64(d) })
    })
    this.chain = job.catch(() => undefined)
    return job
  }
  get alive() { return !this.over && !this.line.closed }

  /** One command. Rejects at once if `signal` fires; the companion is told to stop as well. */
  call(c: string, p: Record<string, unknown> = {}, signal?: AbortSignal, timeout = 45_000): Promise<Record<string, unknown>> {
    if (signal?.aborted) return Promise.reject(new BrowserError('stopped', 'Stopped.'))
    const id = ++this.id
    return new Promise((res, rej) => {
      const end = () => { clearTimeout(t); signal?.removeEventListener('abort', abort); this.pending.delete(id) }
      const abort = () => { end(); void this.post({ c: 'stop', id: ++this.id }).catch(() => undefined); rej(new BrowserError('stopped', 'Stopped.')) }
      const t = setTimeout(() => { end(); void this.post({ c: 'stop', id: ++this.id }).catch(() => undefined); rej(new BrowserError('timeout', 'Chrome took too long to respond.')) }, timeout)
      signal?.addEventListener('abort', abort, { once: true })
      this.pending.set(id, { res: (r) => { end(); res(r) }, rej: (e) => { end(); rej(e) } })
      this.post({ id, ts: Date.now(), c, p }).catch((e: Error) => { end(); rej(e) })
    })
  }
  pause(p: boolean) { void this.post({ c: p ? 'pause' : 'resume' }).catch(() => undefined) }
  /** Watching the person's own browsing, only on these sites. An empty list ends it. The phone enforces the list as well. */
  watch(sites: string[]) { return this.call('watch', { sites }) }
  stop() { void this.post({ c: 'stop', id: ++this.id }).catch(() => undefined) }
  /** Sends the last word (stop, goodbye, forget me), then cuts the connection. The companion also stops by itself when the connection drops. */
  async close(word: 'estop' | 'bye' | 'unpair'): Promise<void> {
    const sent = this.post({ c: word }).catch(() => undefined)
    this.fail('stopped', 'Stopped.')
    await sent; this.over = true; this.line.onClose = null; this.line.ws.close()
  }
  private fail(code: string, msg: string) { for (const p of [...this.pending.values()]) p.rej(new BrowserError(code, msg)); this.pending.clear() }
  private finish(why: EndReason) {
    if (this.over) return
    this.over = true; this.fail(why === 'stopped' ? 'stopped' : why === 'no_permission' ? 'no_permission' : 'disconnected', why === 'stopped' ? 'Stopped on the phone.' : why === 'no_permission' ? 'The companion’s Accessibility permission was switched off.' : why === 'expired' ? 'The session ended because its time was up.' : 'The connection to the companion was lost.')
    this.line.onClose = null; this.line.ws.close(); this.ev.ended?.(why)
  }
}
