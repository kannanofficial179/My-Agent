import { afterEach, describe, expect, it, vi } from 'vitest'

type Res = { code: number; body: unknown; headers: Record<string, string>; status: (n: number) => Res; json: (b: unknown) => void; send: (b: unknown) => void; setHeader: (k: string, v: string) => Res }
const mkRes = (): Res => { const r: Res = { code: 0, body: null, headers: {}, status(n) { r.code = n; return r }, json(b) { r.body = b }, send(b) { r.body = b }, setHeader(k, v) { r.headers[k] = v; return r } }; return r }
const load = async () => (await import(/* @vite-ignore */ '../../api/zoho.js' as string)).default as (req: unknown, res: Res) => Promise<void>
afterEach(() => { vi.unstubAllGlobals() })

describe('Zoho relay (api/zoho.js)', () => {
  it('forwards only read requests for mail accounts/messages to the chosen Zoho region, with the caller’s own token', async () => {
    const h = await load(); const f = vi.fn(() => Promise.resolve(new Response('{"data":[]}', { status: 200 }))); vi.stubGlobal('fetch', f)
    const res = mkRes(); await h({ method: 'GET', query: { dc: 'in', p: '/accounts/555/messages/view?status=unread&limit=5' }, headers: { 'user-agent': 'Mozilla/5.0', authorization: 'Zoho-oauthtoken abc' } }, res)
    expect(res.code).toBe(200); expect(String(res.body)).toBe('{"data":[]}'); expect(f).toHaveBeenCalledWith('https://mail.zoho.in/api/accounts/555/messages/view?status=unread&limit=5', expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Zoho-oauthtoken abc' }) }))
    expect(res.headers['cache-control']).toBe('no-store')
  })
  it('refuses anything else: other hosts, other paths, writes, no token', async () => {
    const h = await load(); const f = vi.fn(); vi.stubGlobal('fetch', f)
    const call = async (req: object) => { const r = mkRes(); await h(req, r); return r.code }
    const ok = { method: 'GET', query: { dc: 'in', p: '/accounts' }, headers: { 'user-agent': 'Mozilla/5.0', authorization: 'Zoho-oauthtoken t' } }
    expect(await call({ ...ok, method: 'POST' })).toBe(405); expect(await call({ ...ok, query: { dc: 'evil.com/x#', p: '/accounts' } })).toBe(400)
    expect(await call({ ...ok, query: { dc: 'in', p: '/accounts/1/messages/2/delete' } })).toBe(400); expect(await call({ ...ok, query: { dc: 'in', p: '/../admin' } })).toBe(400); expect(await call({ ...ok, query: { dc: 'in', p: '//evil.com' } })).toBe(400)
    expect(await call({ ...ok, headers: { 'user-agent': 'Mozilla/5.0' } })).toBe(401); expect(await call({ ...ok, headers: { 'user-agent': 'Mozilla/5.0', authorization: 'Bearer x' } })).toBe(401); expect(f).not.toHaveBeenCalled()
  })
  it('passes Zoho’s errors through and reports an unreachable Zoho as 502', async () => {
    const h = await load(); const req = { method: 'GET', query: { dc: 'in', p: '/accounts' }, headers: { 'user-agent': 'Mozilla/5.0', authorization: 'Zoho-oauthtoken t' } }
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 401 })))); let r = mkRes(); await h(req, r); expect(r.code).toBe(401)
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('down')))); r = mkRes(); await h(req, r); expect(r.code).toBe(502)
  })
})
