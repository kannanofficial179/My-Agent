import { describe, expect, it } from 'vitest'
import { pack, unpack, sha256, hex } from './codec'
import { makeInvite, newSession, spend, validateInvite, verificationCode, type UsedStore } from './pairing'
import { ShareSession, TransferError, type Offer, type Received } from './protocol'
import type { Channel } from './rtc'

/** Two ends of an in-memory pipe that behave like a data channel (ordered, asynchronous). Used only to test the protocol. */
function pipe(tamper?: (d: string | ArrayBuffer, n: number) => string | ArrayBuffer | null) {
  const mk = () => { const h: { msg?: (d: string | ArrayBuffer) => void; close?: () => void } = {}; return h }
  const ha = mk(); const hb = mk(); let open = true; let n = 0
  const end = (me: ReturnType<typeof mk>, other: ReturnType<typeof mk>, tam?: typeof tamper): Channel => ({
    send(d) { if (!open) return; const x = tam ? tam(d, n++) : d; if (x === null) return; setTimeout(() => other.msg?.(x), 0) },
    close() { if (!open) return; open = false; setTimeout(() => { me.close?.(); other.close?.() }, 0) },
    get open() { return open }, drain: () => Promise.resolve(),
    onMessage(cb) { me.msg = cb }, onClose(cb) { me.close = cb },
  })
  return [end(ha, hb, tamper), end(hb, ha)] as const
}
const bytes = (n: number) => { const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = (i * 31 + 7) & 255; return b }
const offerOf = (blobs: Blob[], over: Partial<Offer> = {}): Offer => ({ id: 'T1', kind: 'files', title: 'x', summary: `${blobs.length} files`, count: blobs.length, sensitive: false, parts: blobs.map((b, i) => ({ name: `f${i}.bin`, mime: 'application/octet-stream', size: b.size, role: 'file' as const })), totalBytes: blobs.reduce((n, b) => n + b.size, 0), ...over })
async function connect(o: { tamper?: Parameters<typeof pipe>[0]; maxBytes?: number; accept?: boolean; chunk?: number } = {}) {
  const [a, b] = pipe(o.tamper); const got: Received[] = []; const fails: string[] = []; const offers: Offer[] = []
  const sender = new ShareSession(a, { did: 'A', name: 'Sender phone' }, { maxBytes: 10_000_000, chunk: o.chunk ?? 1024, stallMs: 5000, answerMs: 2000 })
  const receiver = new ShareSession(b, { did: 'B', name: 'Receiver phone' }, { maxBytes: o.maxBytes ?? 10_000_000, chunk: o.chunk ?? 1024, stallMs: 5000 }, {
    onOffer: (offer, _from, respond) => { offers.push(offer); respond(o.accept !== false) }, onReceived: (r) => got.push(r), onReceiveFailed: (_id, c) => fails.push(c),
  })
  sender.hello(); receiver.hello(); await new Promise((r) => setTimeout(r, 5))
  return { sender, receiver, got, fails, offers }
}

describe('share transfer protocol', () => {
  it('exchanges names, then moves several files and verifies them before the sender is told it worked', async () => {
    const { sender, got, offers } = await connect()
    expect(sender.peer?.name).toBe('Receiver phone')
    const blobs = [new Blob([bytes(5000)]), new Blob([]), new Blob([bytes(1024)]), new Blob([bytes(70)])]
    const progress: number[] = []; let verifiedBeforeReceived = false
    await sender.send(offerOf(blobs), blobs, (b) => progress.push(b)).then(() => { verifiedBeforeReceived = got.length === 0 })
    expect(verifiedBeforeReceived).toBe(false)               // the receiver had its content before the sender resolved
    expect(offers[0].parts).toHaveLength(4)
    expect(got).toHaveLength(1)
    for (let i = 0; i < blobs.length; i++) expect(hex(await sha256(await got[0].parts[i].blob.arrayBuffer()))).toBe(hex(await sha256(await blobs[i].arrayBuffer())))
    expect(Math.max(...progress)).toBe(blobs.reduce((n, b) => n + b.size, 0))
  })
  it('a declined request transfers nothing and tells the sender', async () => {
    const { sender, got } = await connect({ accept: false }); const b = [new Blob([bytes(100)])]
    await expect(sender.send(offerOf(b), b)).rejects.toMatchObject({ code: 'declined' }); expect(got).toHaveLength(0)
  })
  it('refuses what is too large, and what could run as a program', async () => {
    const big = await connect({ maxBytes: 1000 }); const b = [new Blob([bytes(2000)])]
    await expect(big.sender.send(offerOf(b), b)).rejects.toMatchObject({ code: 'too-large' })
    const risky = await connect(); const f = [new Blob([bytes(10)])]
    await expect(risky.sender.send(offerOf(f, { parts: [{ name: 'setup.exe', mime: 'x', size: 10, role: 'file' }] }), f)).rejects.toMatchObject({ code: 'blocked-type' })
  })
  it('damaged data is caught and nothing is kept or reported as success', async () => {
    let flipped = false
    const { sender, got, fails } = await connect({ tamper: (d) => { if (d instanceof ArrayBuffer && !flipped && d.byteLength > 600) { flipped = true; const c = new Uint8Array(d.slice(0)); c[100] ^= 0xff; return c.buffer } return d } })
    const b = [new Blob([bytes(3000)])]
    await expect(sender.send(offerOf(b), b)).rejects.toBeInstanceOf(TransferError)
    expect(got).toHaveLength(0); expect(fails).toContain('corrupt')
  })
  it('losing the connection fails the transfer instead of finishing it', async () => {
    const { sender, receiver, got } = await connect(); const b = [new Blob([bytes(200_000)])]
    const p = sender.send(offerOf(b), b); setTimeout(() => receiver.close(), 15)
    await expect(p).rejects.toMatchObject({ code: expect.stringMatching(/connection-lost|cancelled/) }); expect(got).toHaveLength(0)
  })
  it('the receiver can cancel part-way', async () => {
    const { sender, receiver, got } = await connect({ chunk: 256 }); const b = [new Blob([bytes(100_000)])]
    const p = sender.send(offerOf(b), b); setTimeout(() => receiver.cancel('T1'), 10)
    await expect(p).rejects.toMatchObject({ code: 'cancelled' }); expect(got).toHaveLength(0)
  })
  it('only one transfer at a time', async () => {
    const [a, b] = pipe(); const offers: Offer[] = []
    const s = new ShareSession(a, { did: 'A', name: 'A' }, { maxBytes: 1e7 }); new ShareSession(b, { did: 'B', name: 'B' }, { maxBytes: 1e7 }, { onOffer: (o) => { offers.push(o) } })
    const x = [new Blob([bytes(10)])]; void s.send(offerOf(x, { id: 'one' }), x).catch(() => 0)
    await new Promise((r) => setTimeout(r, 10))
    await expect(s.send(offerOf(x, { id: 'two' }), x)).rejects.toMatchObject({ code: 'busy' })
  })
})

describe('pairing codes', () => {
  const store = (): UsedStore => { const m = new Map<string, number>(); return { has: (s) => m.has(s), add: (s, e) => void m.set(s, e) } }
  const sdp = (fp: string) => `v=0\r\na=fingerprint:sha-256 ${fp}\r\n`
  const dev = { id: 'dev1', name: 'Phone' }
  it('accepts a fresh code once, then refuses reuse', () => {
    const used = store(); const sid = newSession(); const inv = makeInvite('offer', sid, dev, sdp('AA:BB'))
    const ok = validateInvite(inv, { used, expect: { k: 'offer' } }); expect(ok.ok).toBe(true)
    spend(inv, used)
    expect(validateInvite(inv, { used })).toMatchObject({ ok: false, reason: 'reused' })
  })
  it('refuses expired, mismatched, wrong-direction, blocked and garbage codes', () => {
    const sid = newSession(); const inv = makeInvite('answer', sid, dev, sdp('AA'), 1000, 1000)
    expect(validateInvite(inv, { now: 5000, used: store() })).toMatchObject({ reason: 'expired' })
    const fresh = makeInvite('answer', sid, dev, sdp('AA'))
    expect(validateInvite(fresh, { used: store(), expect: { k: 'answer', sid: 'other-session-id-xxxxxxxx' } })).toMatchObject({ reason: 'wrong-session' })
    expect(validateInvite(fresh, { used: store(), expect: { k: 'offer' } })).toMatchObject({ reason: 'wrong-kind' })
    expect(validateInvite(fresh, { used: store(), blocked: (d) => d === 'dev1' })).toMatchObject({ reason: 'blocked' })
    expect(validateInvite({ hello: 1 }, { used: store() })).toMatchObject({ reason: 'malformed' })
    expect(validateInvite({ ...fresh, sdp: 'not sdp' }, { used: store() })).toMatchObject({ reason: 'malformed' })
  })
  it('the verification code matches on both devices and changes if a certificate is swapped', async () => {
    const a = await verificationCode(sdp('11:22'), sdp('33:44')); const again = await verificationCode(sdp('11:22'), sdp('33:44'))
    const swapped = await verificationCode(sdp('11:22'), sdp('99:88'))
    expect(a).toMatch(/^\d{3} \d{3}$/); expect(a).toBe(again); expect(swapped).not.toBe(a)
  })
  it('codes round-trip and an oversized one is refused', async () => {
    const inv = makeInvite('offer', newSession(), dev, `v=0\r\n${'a=candidate x\r\n'.repeat(20)}`)
    expect(await unpack(await pack(inv))).toEqual(inv)
    await expect(unpack('zzzz-not-a-code')).rejects.toThrow(); await expect(unpack('r' + 'A'.repeat(300_000), 1000)).rejects.toThrow()
  })
})
