// @vitest-environment node
/**
 * The web app's real bridge client against the companion's real Java security core, over a real loopback socket.
 * Needs a JDK, so it only runs through `node companion/harness/run.mjs`; the page behind it is scripted, not Chrome.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Bridge, pair, type BridgeOptions, type EndReason } from './bridge'
import type { Pairing } from './keys'
import type { Snapshot } from './types'

const JAVA = process.env.HARNESS_JAVA, CP = process.env.HARNESS_CP
type Out = Record<string, unknown>
let proc: ChildProcess, seen: Out[] = [], port = 0
const wait = async (key: string, ms = 5000): Promise<Out> => { const t = Date.now(); for (;;) { const i = seen.findIndex((o) => key in o); if (i >= 0) return seen.splice(i, 1)[0]; if (Date.now() - t > ms) throw new Error(`no “${key}” from the companion`); await new Promise((r) => setTimeout(r, 10)) } }
const tell = (s: string) => { proc.stdin!.write(`${s}\n`) }
const log = async () => { seen = seen.filter((o) => !('log' in o)); tell('log'); return (await wait('log')) as { log: string[]; armed: boolean; paired: boolean; connected: boolean } }
const mem = () => { let p: Pairing | undefined; return { get: async () => p, put: async (x: Pairing) => { p = x }, clear: async () => { p = undefined } } }
const ORIGIN = 'https://hobbay.test'
const socket = (origin: string) => (url: string) => new WebSocket(url, { headers: { Origin: origin } } as never)
const opts = (keys = mem(), origin = ORIGIN): BridgeOptions => ({ port, origin, keys, socket: socket(origin), openTimeout: 3000 })
const paired = async () => { const o = opts(); tell('code'); await pair(String((await wait('code')).code), o); return o }
const session = async (o?: BridgeOptions) => { const use = o ?? await paired(); const ends: EndReason[] = []; const r = await Bridge.connect(use, { ended: (w) => ends.push(w) }); return { ...r, o: use, ends } }
const ref = async (b: Bridge, name: string) => ((await b.call('observe')) as unknown as Snapshot).nodes.find((n) => n.n === name && n.r)!.r

describe.skipIf(!JAVA)('the real companion core', () => {
  beforeAll(async () => { proc = spawn(JAVA!, ['-DPING=300', '-DSILENCE=1500', '-DSAMPLE=80', '-cp', CP!, 'Harness', '0']); createInterface({ input: proc.stdout! }).on('line', (l) => seen.push(JSON.parse(l) as Out)); proc.stderr!.on('data', (d) => console.error(String(d))); port = Number((await wait('port', 15_000)).port) })
  afterAll(() => { proc?.kill() })
  beforeEach(async () => { seen = []; tell('slow 0'); tell('front on'); tell('perm on'); await wait('perm') })

  it('pairs with the right code, once', async () => {
    const o = opts(); tell('code'); const code = String((await wait('code')).code)
    await expect(pair('AAAAAAAA', o)).rejects.toMatchObject({ code: 'wrong_code' })
    await pair(code.toLowerCase(), o); expect(await o.keys.get()).toBeTruthy(); expect((await o.keys.get())!.key.extractable).toBe(false)
    await expect(pair(code, opts())).rejects.toMatchObject({ code: 'no_code' })
  })
  it('drops a code after five wrong tries', async () => {
    tell('code'); const code = String((await wait('code')).code)
    for (let i = 0; i < 5; i++) await expect(pair('AAAAAAAA', opts())).rejects.toMatchObject({ code: 'wrong_code' })
    await expect(pair(code, opts())).rejects.toMatchObject({ code: 'no_code' })
  })
  it('refuses strangers: unpaired, another key, another site, no Origin', async () => {
    await expect(Bridge.connect(opts(), {})).rejects.toMatchObject({ code: 'not_paired' })
    const old = await paired(), o = await paired()
    await expect(Bridge.connect(old, {})).rejects.toMatchObject({ code: 'not_paired' })
    await expect(Bridge.connect({ ...o, origin: 'https://evil.test', socket: socket('https://evil.test') }, {})).rejects.toMatchObject({ code: 'not_paired' })
    await expect(Bridge.connect({ ...o, socket: (u) => new WebSocket(u) }, {})).rejects.toMatchObject({ code: 'no_companion' })
    const p = (await o.keys.get())!, wrong = await crypto.subtle.importKey('raw', new Uint8Array(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    await expect(Bridge.connect({ ...o, keys: { ...o.keys, get: async () => ({ ...p, key: wrong }) } }, {})).rejects.toMatchObject({ code: 'security' })
  })
  it('opens, reads, clicks and types, and reports what the field really holds', async () => {
    const { bridge: b, status } = await session(); expect(status).toMatchObject({ accessibility: true, chrome: true })
    await b.call('begin', { goal: 'test', browser: '' }); await b.call('open', { url: 'https://form.test/' })
    const s = (await b.call('observe')) as unknown as Snapshot; expect(s.host).toBe('form.test'); expect(s.nodes.find((n) => n.n === 'Password')!.secret).toBe(true)
    expect(await b.call('type', { ref: await ref(b, 'Full name'), text: 'Asha ஆஷா' })).toEqual({ value: 'Asha ஆஷா' })
    await b.close('bye')
  })
  it('never fills password or card fields, whatever is asked', async () => {
    const { bridge: b } = await session(); await b.call('open', { url: 'https://form.test/' })
    for (const n of ['Password', 'Card number']) await expect(b.call('type', { ref: await ref(b, n), text: 'x' })).rejects.toMatchObject({ code: 'sensitive' })
    expect((await log()).log.filter((l) => /type (Password|Card)/.test(l))).toEqual([]); await b.close('bye')
  })
  it('presses high-impact buttons only after a tap on the phone', async () => {
    const { bridge: b } = await session(); await b.call('open', { url: 'https://shop.test/cart' })
    tell('deny'); await expect(b.call('click', { ref: await ref(b, 'Pay now') })).rejects.toMatchObject({ code: 'declined' })
    expect((await wait('ask')).ask).toBe('Press “Pay now” on shop.test?')
    expect((await log()).log).not.toContain('click Pay now')
    tell('allow'); await b.call('click', { ref: await ref(b, 'Pay now') }); expect((await log()).log.filter((l) => l === 'click Pay now')).toHaveLength(1)
    await b.close('bye')
  })
  it('does not press a button that changed while the question was open', async () => {
    const { bridge: b } = await session(); await b.call('open', { url: 'https://form.test/' }); const r = await ref(b, 'Submit')
    const go = b.call('click', { ref: r }); await wait('ask'); tell('change'); await wait('changed'); tell('allow')
    await expect(go).rejects.toMatchObject({ code: 'changed' }); expect((await log()).log.join()).not.toMatch(/click (Submit|Delete)/); await b.close('bye')
  })
  it('refuses addresses that are not public web pages, and Hobbay itself', async () => {
    const { bridge: b } = await session()
    for (const u of ['file:///sdcard/x', 'javascript:alert(1)', 'intent://x#Intent;end', 'http://127.0.0.1/', 'http://192.168.1.1/', 'http://localhost:3000/', 'https://user:pw@site.test/', 'https://2130706433/']) await expect(b.call('open', { url: u }), u).rejects.toMatchObject({ code: 'bad_url' })
    await expect(b.call('open', { url: `${ORIGIN}/settings` })).rejects.toMatchObject({ code: 'own_app' }); await b.close('bye')
  })
  it('rejects a replayed frame and ends the session', async () => {
    const o = await paired(); let raw!: WebSocket; const sent: string[] = []
    const { bridge: b, ends } = await session({ ...o, socket: (u) => { raw = socket(ORIGIN)(u); const send = raw.send.bind(raw); raw.send = (d) => { sent.push(String(d)); send(d) }; return raw } })
    await b.call('scroll', { dir: 'down' }); const n = (await log()).log.filter((l) => l === 'scroll down').length
    raw.send(sent.at(-1)!); await new Promise((r) => setTimeout(r, 200))
    expect(ends).toHaveLength(1); const after = await log(); expect(after.log.filter((l) => l === 'scroll down')).toHaveLength(n); expect(after.connected).toBe(false)
  })
  it('stops a step that is under way, and runs nothing after it', async () => {
    const { bridge: b, o } = await session(); await b.call('open', { url: 'https://react.test/learn' }); const r = await ref(b, 'Next chapter')
    tell('slow 1500'); await wait('slow'); const go = b.call('click', { ref: r }); go.catch(() => undefined); await new Promise((x) => setTimeout(x, 150))
    const t = Date.now(); await b.close('estop'); await expect(go).rejects.toMatchObject({ code: 'stopped' }); expect(Date.now() - t).toBeLessThan(500)
    await new Promise((x) => setTimeout(x, 1700)); const l = await log(); expect(l.log).not.toContain('click Next chapter'); expect(l).toMatchObject({ armed: false, connected: false }); expect(l.log).toContain('clear')
    await expect(Bridge.connect(o, {})).rejects.toMatchObject({ code: 'disarmed' })          // not until the person re-arms it on the phone
    tell('slow 0'); tell('arm'); await wait('armed'); const again = await Bridge.connect(o, {}); await again.bridge.close('bye')
  })
  it('cancelling one task leaves the session usable', async () => {
    const { bridge: b } = await session(); await b.call('open', { url: 'https://react.test/learn' }); const r = await ref(b, 'Next chapter'); tell('slow 800'); await wait('slow'); const a = new AbortController(), go = b.call('click', { ref: r }, a.signal); setTimeout(() => a.abort(), 50)
    await expect(go).rejects.toMatchObject({ code: 'stopped' }); tell('slow 0'); await wait('slow'); await new Promise((r) => setTimeout(r, 100)); expect(await b.call('scroll', { dir: 'down' })).toEqual({ moved: true }); await b.close('bye')
  })
  it('tells the web app when stop is pressed or permission is withdrawn on the phone', async () => {
    const x = await session(); tell('estop'); await wait('armed'); await new Promise((r) => setTimeout(r, 100)); expect(x.ends).toEqual(['stopped']); tell('arm'); await wait('armed')
    const y = await session(x.o); tell('perm off'); await wait('perm'); await new Promise((r) => setTimeout(r, 100)); expect(y.ends).toEqual(['no_permission'])
    const z = await Bridge.connect(x.o, {}); expect(z.status.accessibility).toBe(false); await expect(z.bridge.call('scroll', {})).rejects.toMatchObject({ code: 'no_permission' }); await z.bridge.close('bye')
  })
  it('keeps a quiet session alive with heartbeats and drops a silent peer', async () => {
    const { bridge: b } = await session(); await new Promise((r) => setTimeout(r, 2200)); expect(b.alive).toBe(true); expect((await b.call('status')).chrome).toBe(true); await b.close('bye')
    const o = await paired(); const ends: string[] = []; let ws!: WebSocket; const q = await Bridge.connect({ ...o, socket: (u) => (ws = socket(ORIGIN)(u)) }, { ended: (w) => ends.push(w) }); ws.send = () => undefined
    await new Promise((r) => setTimeout(r, 2400)); expect(q.bridge.alive).toBe(false); expect(ends).toEqual(['lost'])
  })
  it('watches only approved sites, never private pages, and stops when told', async () => {
    const o = await paired(), seen: string[] = []; const { bridge: b } = await Bridge.connect(o, { seen: (p) => seen.push(`${p.host}|${p.title}|${p.url}`) })
    await b.call('open', { url: 'https://react.test/learn' }); await b.watch(['react.test', 'signin.test', 'mail.google.com']); await new Promise((r) => setTimeout(r, 400)); expect(seen).toEqual(['react.test|React Tutorial|react.test/learn'])
    await b.call('open', { url: 'https://guide.test/react' }); await new Promise((r) => setTimeout(r, 400)); expect(seen.slice(1)).toEqual(['||'])                  // not approved: only that the person left, never where to
    await b.call('open', { url: 'https://signin.test/' }); await new Promise((r) => setTimeout(r, 400)); expect(seen).toHaveLength(2)                       // approved, but it has a password field
    await b.watch([]); await b.call('open', { url: 'https://react.test/two' }); await new Promise((r) => setTimeout(r, 400)); expect(seen).toHaveLength(2); await b.close('bye')
  })
  it('never sends the old page under a new address while Chrome is still changing pages', async () => {
    const o = await paired(), seen: string[] = []; const { bridge: b } = await Bridge.connect(o, { seen: (p) => seen.push(p.title) })
    await b.watch(['react.test']); await b.call('open', { url: 'https://guide.test/react' }); tell('stale 6'); await wait('stale'); await new Promise((r) => setTimeout(r, 250)); await b.call('open', { url: 'https://react.test/learn' }); await new Promise((r) => setTimeout(r, 900))
    expect(seen).toEqual(['React Tutorial']); await b.close('bye')
  })
  it('reports Chrome being closed, and forgets the pairing when revoked', async () => {
    const { bridge: b, o } = await session(); tell('front off'); await wait('front'); await expect(b.call('observe')).rejects.toMatchObject({ code: 'chrome_not_front' }); tell('front on')
    await b.close('unpair'); await new Promise((r) => setTimeout(r, 100)); expect((await log()).paired).toBe(false); await expect(Bridge.connect(o, {})).rejects.toMatchObject({ code: 'not_paired' })
  })
})
