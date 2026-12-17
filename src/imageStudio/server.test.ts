import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateKeyPairSync, createSign } from 'node:crypto'
import { verifyIdToken } from '../../api/_auth.js'
import { RESERVATION_MS, finish, firestoreCodec, firestoreStore, istDate, memoryStore, quotaStatus, reserve, resetAt } from '../../api/_quota.js'
import { classify, dimensions, modelById, sniff } from '../../api/_imageProviders.js'
import handler, { parseRequest } from '../../api/image.js'
import { resetGuard } from '../../api/_guard.js'

const DAY = Date.parse('2026-12-17T10:00:00+05:30')
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)])
const jpegB64 = JPEG.toString('base64')

describe('sign-in check on the server', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const token = (claims: Record<string, unknown>, kid = 'k1') => { const b = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url'); const u = `${b({ alg: 'RS256', kid })}.${b(claims)}`; return `${u}.${createSign('RSA-SHA256').update(u).sign(privateKey, 'base64url')}` }
  const ok = { aud: 'proj', iss: 'https://securetoken.google.com/proj', sub: 'user-1', iat: 1000, exp: 5000 }
  const opts = { keys: { k1: publicKey }, project: 'proj', now: 2_000_000 }
  it('accepts a valid token and returns the stable account id', async () => { expect(await verifyIdToken(token(ok), opts)).toEqual({ uid: 'user-1' }) })
  it.each([['expired', { exp: 1500 }], ['wrong project', { aud: 'other' }], ['wrong issuer', { iss: 'https://evil.example/proj' }], ['no subject', { sub: '' }]])('rejects %s', async (_n, over) => { expect(await verifyIdToken(token({ ...ok, ...over }), opts)).toBeNull() })
  it('rejects a forged signature, an unknown key and junk', async () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }); const b = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url'); const u = `${b({ alg: 'RS256', kid: 'k1' })}.${b(ok)}`
    expect(await verifyIdToken(`${u}.${createSign('RSA-SHA256').update(u).sign(other.privateKey, 'base64url')}`, opts)).toBeNull()
    expect(await verifyIdToken(token(ok, 'nope'), opts)).toBeNull(); expect(await verifyIdToken('a.b.c', opts)).toBeNull(); expect(await verifyIdToken(undefined, opts)).toBeNull()
  })
})

describe('the daily free allowance', () => {
  let store: ReturnType<typeof memoryStore>
  beforeEach(() => { store = memoryStore() })
  it('a new account has 10, and the reset is the next midnight in India', async () => {
    const s = await quotaStatus(store, 'u1', DAY); expect(s).toMatchObject({ limit: 10, used: 0, remaining: 10, date: '2026-12-17' })
    expect(new Date(s.resetAt).toISOString()).toBe('2026-12-17T18:30:00.000Z')
  })
  it('one image uses one unit; several use that many', async () => {
    await reserve(store, 'u1', 'job-0001', 1, DAY); await finish(store, 'u1', 'job-0001', 1, DAY)
    await reserve(store, 'u1', 'job-0002', 3, DAY); await finish(store, 'u1', 'job-0002', 3, DAY)
    expect(await quotaStatus(store, 'u1', DAY)).toMatchObject({ used: 4, remaining: 6 })
  })
  it('only images actually made are charged; a failure releases the whole hold', async () => {
    await reserve(store, 'u1', 'job-0001', 4, DAY); expect((await quotaStatus(store, 'u1', DAY)).remaining).toBe(6)
    expect((await finish(store, 'u1', 'job-0001', 2, DAY)).charged).toBe(2); expect(await quotaStatus(store, 'u1', DAY)).toMatchObject({ used: 2, remaining: 8 })
    await reserve(store, 'u1', 'job-0002', 4, DAY); await finish(store, 'u1', 'job-0002', 0, DAY); expect(await quotaStatus(store, 'u1', DAY)).toMatchObject({ used: 2, remaining: 8 })
  })
  it('a hold that was never settled expires by itself', async () => {
    await reserve(store, 'u1', 'job-0001', 5, DAY); expect((await quotaStatus(store, 'u1', DAY + 1000)).remaining).toBe(5)
    expect((await quotaStatus(store, 'u1', DAY + RESERVATION_MS + 1000)).remaining).toBe(10)
  })
  it('can never go over: 25 simultaneous requests for 1 image get exactly 10', async () => {
    const r = await Promise.all(Array.from({ length: 25 }, (_, i) => reserve(store, 'u1', `job-${String(i).padStart(4, '0')}`, 1, DAY)))
    expect(r.filter((x) => x.ok)).toHaveLength(10); expect(r.filter((x) => x.code === 'quota-exhausted')).toHaveLength(15)
    await Promise.all(r.map((x, i) => (x.ok ? finish(store, 'u1', `job-${String(i).padStart(4, '0')}`, 1, DAY) : null)))
    expect(await quotaStatus(store, 'u1', DAY)).toMatchObject({ used: 10, remaining: 0 })
  })
  it('a request for more than what is left is refused whole', async () => { await reserve(store, 'u1', 'job-0001', 4, DAY); await finish(store, 'u1', 'job-0001', 4, DAY); await reserve(store, 'u1', 'job-0002', 4, DAY); await finish(store, 'u1', 'job-0002', 4, DAY); expect((await reserve(store, 'u1', 'job-0003', 4, DAY)).code).toBe('quota-exhausted') })
  it('a repeated request id is never charged twice (retry, double tap, two tabs)', async () => {
    await reserve(store, 'u1', 'job-0001', 2, DAY); await finish(store, 'u1', 'job-0001', 2, DAY); await finish(store, 'u1', 'job-0001', 2, DAY)
    expect(await reserve(store, 'u1', 'job-0001', 2, DAY)).toMatchObject({ ok: false, code: 'already-processed', charged: 2 }); expect((await quotaStatus(store, 'u1', DAY)).used).toBe(2)
    await reserve(store, 'u1', 'job-0002', 1, DAY); expect((await reserve(store, 'u1', 'job-0002', 1, DAY)).code).toBe('in-progress')
  })
  it('the same account on two devices shares one allowance; another account is separate', async () => {
    await reserve(store, 'u1', 'phone-001', 3, DAY); await finish(store, 'u1', 'phone-001', 3, DAY)
    expect((await quotaStatus(store, 'u1', DAY)).used).toBe(3); expect((await quotaStatus(store, 'u2', DAY)).used).toBe(0)
  })
  it('resets at midnight India time, not at the device or UTC midnight', async () => {
    await reserve(store, 'u1', 'job-0001', 10, DAY); await finish(store, 'u1', 'job-0001', 10, DAY)
    const justBefore = resetAt(DAY) - 1000, justAfter = resetAt(DAY) + 1000
    expect(istDate(justBefore)).toBe('2026-12-17'); expect((await quotaStatus(store, 'u1', justBefore)).remaining).toBe(0)
    expect(istDate(justAfter)).toBe('2026-12-18'); expect((await quotaStatus(store, 'u1', justAfter)).remaining).toBe(10)
    expect(istDate(Date.parse('2026-12-17T20:00:00Z'))).toBe('2026-12-18')   // 01:30 IST next day, still "17th" in UTC
  })
})

describe('the Firestore store (against a fake Firestore, not the real one)', () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const account = { client_email: 'svc@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }
  function fakeFirestore() {
    const docs = new Map<string, { fields: unknown; updateTime: string }>(); let clock = 0, conflicts = 0; const seen: string[] = []
    const fn = vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url); const body = init?.body ? (typeof init.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : init.body) : {}
      const json = (o: unknown, status = 200) => ({ ok: status < 300, status, json: async () => o }) as Response
      if (u.includes('oauth2.googleapis.com')) return json({ access_token: 'tok', expires_in: 3600 })
      seen.push(u.split('documents')[1]); if ((init?.headers as Record<string, string>).authorization !== 'Bearer tok') return json({}, 401)
      if (u.endsWith(':beginTransaction')) return json({ transaction: 't' + ++clock })
      if (u.endsWith(':rollback')) return json({})
      if (u.endsWith(':batchGet')) { const d = docs.get(body.documents[0]); return json([d ? { found: { name: body.documents[0], fields: d.fields, updateTime: d.updateTime } } : { missing: body.documents[0] }]) }
      if (u.endsWith(':commit')) {
        const w = body.writes[0]; const cur = docs.get(w.update.name)
        if (conflicts > 0) { conflicts--; return json({}, 409) }
        if (w.currentDocument.exists === false ? !!cur : cur?.updateTime !== w.currentDocument.updateTime) return json({}, 400)
        docs.set(w.update.name, { fields: w.update.fields, updateTime: `t${++clock}` }); return json({})
      }
      return json({}, 404)
    })
    return { fn, docs, seen, conflict: (n: number) => { conflicts = n } }
  }
  it('encodes and decodes every value type the quota document uses', () => { const o = { a: 'x', b: 3, c: 1.5, d: true, e: null, f: { g: [1, 'two'] } }; expect(firestoreCodec.fromFs(firestoreCodec.toFs(o))).toEqual(o) })
  it('reserves and settles through transactions, with the service account signing in once', async () => {
    const f = fakeFirestore(); const st = firestoreStore(account, 'proj', f.fn as unknown as typeof fetch)
    expect((await reserve(st, 'u1', 'job-0001', 2, DAY)).ok).toBe(true); expect((await finish(st, 'u1', 'job-0001', 2, DAY)).charged).toBe(2)
    expect(await quotaStatus(st, 'u1', DAY)).toMatchObject({ used: 2, remaining: 8 }); expect(f.fn.mock.calls.filter((c) => String(c[0]).includes('oauth2')).length).toBe(1)
    expect([...f.docs.keys()][0]).toBe('projects/proj/databases/(default)/documents/imageQuota/u1_2026-12-17')
  })
  it('retries when another request changed the document first, and still cannot overspend', async () => {
    const f = fakeFirestore(); const st = firestoreStore(account, 'proj', f.fn as unknown as typeof fetch); f.conflict(2)
    expect((await reserve(st, 'u1', 'job-0001', 1, DAY)).ok).toBe(true)
    const all = await Promise.all(Array.from({ length: 14 }, (_, i) => reserve(st, 'u1', `race-${String(i).padStart(4, '0')}`, 1, DAY))); expect(all.filter((r) => r.ok).length).toBe(9)
  })
})

describe('providers', () => {
  it('only offers what each model really accepts', () => {
    expect(modelById('cf-flux-schnell')).toMatchObject({ ratios: ['1:1'], negative: false, shared: true, paid: false }); expect(modelById('cf-phoenix')).toMatchObject({ negative: true, paid: true, shared: false })
    expect(dimensions(modelById('cf-phoenix')!, '16:9', 'standard')).toEqual([1024, 576]); expect(dimensions(modelById('cf-phoenix')!, '9:16', 'standard')).toEqual([576, 1024]); expect(dimensions(modelById('cf-lucid-origin')!, '4:3', 'standard')).toEqual([1024, 768])
  })
  it('recognises real pictures and rejects other bytes', () => { expect(sniff(JPEG)).toBe('image/jpeg'); expect(sniff(Buffer.alloc(3000))).toBeNull(); expect(sniff(Buffer.from('<html>' + 'x'.repeat(2000)))).toBeNull() })
  it.each([[401, '', true, 'invalid-key'], [403, '', false, 'provider-auth'], [429, 'slow down', true, 'provider-rate'], [400, 'You have used all your neurons', true, 'provider-quota'], [410, 'Model has been deprecated', true, 'unsupported-model'], [503, '', true, 'provider-unavailable']])('classifies %s', (s, t, p, code) => { expect(classify(s as number, t as string, p as boolean).code).toBe(code) })
})

// ---- the endpoint --------------------------------------------------------------------------------------------------
const BROWSER = 'Mozilla/5.0 (Linux; Android 14) Chrome/126 Mobile Safari/537.36'
const mkRes = () => { const r = { code: 200, body: undefined as any, h: {} as Record<string, string>, setHeader(k: string, v: string) { r.h[k] = v }, status(c: number) { r.code = c; return r }, json(b: unknown) { r.body = b } }; return r }
const ENV = { CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_API_TOKEN: 'cf-secret-token-123', NODE_ENV: 'test' }
const cfOk = () => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ success: true, result: { image: jpegB64 } }), text: async () => '' }) as unknown as Response
const cfFail = (status: number, text = 'x') => ({ ok: false, status, headers: new Headers(), text: async () => text, json: async () => ({}) }) as unknown as Response
const body = (o: Record<string, unknown> = {}) => ({ action: 'generate', mode: 'free', modelId: 'cf-flux-schnell', prompt: 'a calm sunset over mountains', count: 1, key: 'req-' + Math.random().toString(36).slice(2, 12), ...o })
async function call(req: Record<string, unknown>, deps: Record<string, unknown> = {}) {
  const res = mkRes(); const store = (deps.store as ReturnType<typeof memoryStore>) ?? memoryStore()
  await handler({ method: 'POST', headers: { 'user-agent': BROWSER, authorization: 'Bearer t', 'x-real-ip': '1.1.1.' + Math.floor(Math.random() * 250) }, query: {}, ...req }, res, { env: ENV, store, verify: async () => ({ uid: 'user-1' }), now: DAY, backoffMs: 0, ...deps })
  return { res, store }
}
describe('the image endpoint', () => {
  beforeEach(() => { resetGuard(); vi.spyOn(console, 'warn').mockImplementation(() => {}) })
  it('refuses anyone who is not signed in', async () => { const { res } = await call({ body: body() }, { verify: async () => null }); expect(res.code).toBe(401); expect(JSON.stringify(res.body)).not.toContain('cf-secret') })
  it('free mode makes a real picture, charges exactly one unit and returns the new balance', async () => {
    const f = vi.fn(async () => cfOk()); const { res } = await call({ body: body() }, { fetchFn: f })
    expect(res.code).toBe(200); expect(res.body).toMatchObject({ generated: 1, charged: 1, quota: { used: 1, remaining: 9 } }); expect(res.body.images[0]).toMatchObject({ mime: 'image/jpeg' }); expect(res.body.images[0].base64).toBe(jpegB64)
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]; expect(url).toContain('/ai/run/@cf/black-forest-labs/flux-1-schnell'); expect((init.headers as Record<string, string>).authorization).toBe('Bearer cf-secret-token-123')
    expect(JSON.stringify(res.body)).not.toContain('cf-secret')
  })
  it('several images are charged by how many were actually made (partial success)', async () => {
    let n = 0; const f = vi.fn(async () => (++n === 2 ? cfFail(400, 'bad') : cfOk())); const { res } = await call({ body: body({ count: 3 }) }, { fetchFn: f })
    expect(res.code).toBe(200); expect(res.body).toMatchObject({ requested: 3, generated: 2, charged: 2, quota: { used: 2, remaining: 8 }, error: { code: 'bad-request' } })
  })
  it('a total failure costs nothing and releases the hold', async () => {
    const { res, store } = await call({ body: body({ count: 2 }) }, { fetchFn: async () => cfFail(500) }); expect(res.code).toBe(502); expect(res.body).toMatchObject({ error: 'provider-unavailable', charged: 0 })
    expect(await quotaStatus(store, 'user-1', DAY)).toMatchObject({ used: 0, remaining: 10 })
  })
  it('a rate-limited provider is retried once, and a timeout is never retried', async () => {
    let n = 0; const f1 = vi.fn(async () => (++n === 1 ? cfFail(429) : cfOk())); expect((await call({ body: body() }, { fetchFn: f1 })).res.code).toBe(200); expect(f1).toHaveBeenCalledTimes(2)
    const f2 = vi.fn(async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }) }); const r = await call({ body: body() }, { fetchFn: f2 }); expect(r.res.code).toBe(504); expect(f2).toHaveBeenCalledTimes(1)
  })
  it('shared provider exhaustion is reported clearly and not charged', async () => { const { res } = await call({ body: body() }, { fetchFn: async () => cfFail(429, 'you have used all your daily free allocation of neurons') }); expect(res.code).toBe(429); expect(res.body).toMatchObject({ error: 'provider-quota', charged: 0 }) })
  it('the eleventh image of the day is refused before any provider is called', async () => {
    const store = memoryStore(); for (let i = 0; i < 10; i++) { await reserve(store, 'user-1', `old-${String(i).padStart(4, '0')}`, 1, DAY); await finish(store, 'user-1', `old-${String(i).padStart(4, '0')}`, 1, DAY) }
    const f = vi.fn(async () => cfOk()); const { res } = await call({ body: body() }, { store, fetchFn: f }); expect(res.code).toBe(429); expect(res.body).toMatchObject({ error: 'quota-exhausted', quota: { remaining: 0 } }); expect(f).not.toHaveBeenCalled()
  })
  it('a repeated request id is not run or charged again', async () => {
    const store = memoryStore(); const b = body({ key: 'same-key-001' }); const f = vi.fn(async () => cfOk())
    await call({ body: b }, { store, fetchFn: f }); const again = await call({ body: b }, { store, fetchFn: f })
    expect(again.res.code).toBe(409); expect(again.res.body).toMatchObject({ error: 'already-processed', charged: 1 }); expect(f).toHaveBeenCalledTimes(1); expect((await quotaStatus(store, 'user-1', DAY)).used).toBe(1)
  })
  it('simultaneous requests cannot exceed the allowance', async () => {
    const store = memoryStore(); const f = vi.fn(async () => cfOk())
    const all = await Promise.all(Array.from({ length: 14 }, (_, i) => call({ body: body({ key: `par-${String(i).padStart(5, '0')}` }), headers: { 'user-agent': BROWSER, authorization: 'Bearer t', 'x-real-ip': `9.9.9.${i}` } }, { store, fetchFn: f })))
    expect(all.filter((a) => a.res.code === 200)).toHaveLength(10); expect(all.filter((a) => a.res.code === 429)).toHaveLength(4); expect(f).toHaveBeenCalledTimes(10)
  })
  it('personal mode works independently and never touches the shared allowance', async () => {
    const store = memoryStore(); const f = vi.fn(async () => cfOk())
    const { res } = await call({ body: body({ mode: 'personal', modelId: 'cf-phoenix', ratio: '16:9', negative: 'blurry', personal: { provider: 'cloudflare', accountId: 'b'.repeat(32), token: 'my-own-key-999' } }) }, { store, fetchFn: f, env: { NODE_ENV: 'test' } })
    expect(res.code).toBe(200); expect(res.body.quota).toBeUndefined(); expect(res.body).toMatchObject({ width: 1024, height: 576 }); expect(await quotaStatus(store, 'user-1', DAY)).toMatchObject({ used: 0 })
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]; expect(url).toContain(`/accounts/${'b'.repeat(32)}/ai/run/@cf/leonardo/phoenix-1.0`); expect(JSON.parse(String(init.body))).toMatchObject({ width: 1024, height: 576, negative_prompt: 'blurry' })
    expect(JSON.stringify(res.body)).not.toContain('my-own-key')
  })
  it('an invalid personal key is a clear 401 and the key is not echoed', async () => {
    const { res } = await call({ body: body({ mode: 'personal', modelId: 'cf-lucid-origin', personal: { provider: 'cloudflare', accountId: 'b'.repeat(32), token: 'wrong-key-12345' } }) }, { fetchFn: async () => cfFail(401, 'Authentication error'), env: { NODE_ENV: 'test' } })
    expect(res.code).toBe(401); expect(res.body.error).toBe('invalid-key'); expect(JSON.stringify(res.body)).not.toContain('wrong-key')
  })
  it('connection test uses a request that spends nothing and reports a bad key honestly', async () => {
    const f = vi.fn(async (_u: string) => cfOk()); const good = await call({ body: { action: 'test', personal: { provider: 'cloudflare', accountId: 'c'.repeat(32), token: 'good-key-12345' } } }, { fetchFn: f }); expect(good.res.body).toEqual({ ok: true, account: 'Cloudflare Workers AI' }); expect(String(f.mock.calls[0]?.[0])).toContain('/ai/models/search')
    const bad = await call({ body: { action: 'test', personal: { provider: 'cloudflare', accountId: 'c'.repeat(32), token: 'bad-key-123456' } } }, { fetchFn: async () => cfFail(401) }); expect(bad.res.code).toBe(401)
  })
  it('rejects options the chosen model does not support', () => {
    const base = body(); expect(parseRequest({ ...base, ratio: '16:9' }).error).toMatch(/aspect ratio/); expect(parseRequest({ ...base, negative: 'x' }).error).toMatch(/negative/); expect(parseRequest({ ...base, size: 'hd' }).error).toMatch(/resolution/)
    expect(parseRequest({ ...base, prompt: 'hi' }).error).toMatch(/prompt/); expect(parseRequest({ ...base, count: 9 }).error).toMatch(/images/); expect(parseRequest({ ...base, modelId: 'cf-phoenix' }).error).toMatch(/shared free plan/); expect(parseRequest({ ...base, key: '!' }).error).toMatch(/request id/)
    expect(parseRequest({ ...base, prompt: 'x'.repeat(1001) }).error).toMatch(/prompt/)
  })
  it('without a server database the free plan says so and calls no provider', async () => { const f = vi.fn(async () => cfOk()); const { res } = await call({ body: body() }, { store: null, fetchFn: f }); expect(res.code).toBe(503); expect(res.body.error).toBe('quota-unavailable'); expect(f).not.toHaveBeenCalled() })
  it('the catalogue is public and shows nothing secret', async () => { const { res } = await call({ method: 'GET', query: { action: 'catalog' }, headers: { 'user-agent': BROWSER } }, { verify: async () => null }); expect(res.code).toBe(200); expect(res.body.models.length).toBeGreaterThan(2); expect(JSON.stringify(res.body)).not.toContain('cf-secret'); expect(res.body.models[0].model).toBeUndefined() })
  it('API quota status is only for the signed-in account', async () => { const un = await call({ method: 'GET', query: { action: 'quota' } }, { verify: async () => null }); expect(un.res.code).toBe(401); const ok = await call({ method: 'GET', query: { action: 'quota' } }); expect(ok.res.body).toMatchObject({ limit: 10, used: 0 }) })
})
