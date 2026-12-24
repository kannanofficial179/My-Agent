import { beforeEach, describe, expect, it, vi } from 'vitest'
import policy from '../../security/policy.json'
import bots from '../../security/bots.json'
import { BASELINE_CSP, blockedBots, csp, indexable, llmsTxt, robotsMeta, robotsTxt, vercelHeaders, type Bots, type Policy } from '../../security/lib'
import { guard, guardStats, resetGuard } from '../../api/_guard.js'

const P = policy as unknown as Policy; const B = bots as unknown as Bots
const copy = (over: Partial<Policy>): Policy => ({ ...P, ...over })

describe('crawler policy files', () => {
  it('robots.txt disallows each blocked AI crawler by name and keeps private paths away from everyone', () => {
    const r = robotsTxt(P, B)
    for (const b of ['GPTBot', 'ClaudeBot', 'CCBot', 'PerplexityBot', 'Bytespider', 'Google-Extended']) expect(r, b).toContain(`User-agent: ${b}\nDisallow: /`)
    expect(r).toMatch(/User-agent: \*\nAllow: \/\nDisallow: \/api\//); expect(r).toContain('Disallow: /zoho-callback.html')
  })
  it('an allow-listed crawler is not blocked, and a category set to allow is left out', () => {
    expect(robotsTxt(copy({ aiCrawlers: { ...P.aiCrawlers, allowList: ['PerplexityBot'] } }), B)).not.toContain('User-agent: PerplexityBot')
    expect(blockedBots(copy({ aiCrawlers: { ...P.aiCrawlers, search: 'allow' } }), B)).not.toContain('OAI-SearchBot')
  })
  it('turning public discovery off disallows everything and adds noindex everywhere', () => {
    const off = copy({ publicDiscovery: false }); expect(indexable(off)).toBe(false)
    expect(robotsTxt(off, B)).toMatch(/User-agent: \*\nDisallow: \/\n/); expect(robotsMeta(off)).toContain('noindex')
    expect(JSON.stringify(vercelHeaders(off))).toContain('noindex, nofollow, noarchive'); expect(robotsMeta(P)).toBe('')
  })
  it('llms.txt states the policy and does not pretend to be a barrier', () => { const t = llmsTxt(P); expect(t).toContain('does not permit'); expect(t).toContain('not a technical barrier'); expect(t).toContain('© 2026 Hobbay') })
})

describe('security headers', () => {
  const rules = vercelHeaders(P).headers; const all = Object.fromEntries(rules[0].headers.map((h) => [h.key, h.value]))
  it('sets the standard hardening headers', () => {
    expect(all['X-Content-Type-Options']).toBe('nosniff'); expect(all['Referrer-Policy']).toBe('strict-origin-when-cross-origin'); expect(all['Strict-Transport-Security']).toMatch(/max-age=\d+/)
    expect(all['Content-Security-Policy']).toBe(BASELINE_CSP)
  })
  it('the full policy keeps YouTube, Firebase sign-in, WebRTC, wasm engines and plugin APIs working', () => {
    const c = csp(); expect(c).toMatch(/frame-src[^;]* https:(?: |;|$)/) /* the browser frames any https site, YouTube and sign-in included */; expect(c).toContain('https://apis.google.com')
    expect(c).toMatch(/connect-src[^;]*https:[^;]*wss:/); expect(c).toContain("'wasm-unsafe-eval'"); expect(c).toContain("worker-src 'self' blob:"); expect(c).toContain("object-src 'none'")
    expect(c).not.toContain("script-src 'self' 'unsafe-inline'"); expect(c).not.toContain("'unsafe-eval'")
  })
  it('the full policy is report-only by default and enforced when chosen', () => {
    expect(all['Content-Security-Policy-Report-Only']).toBe(csp())
    const enf = Object.fromEntries(vercelHeaders(copy({ headers: { ...P.headers, csp: 'enforce' } })).headers[0].headers.map((h) => [h.key, h.value])); expect(enf['Content-Security-Policy']).toBe(csp()); expect(enf['Content-Security-Policy-Report-Only']).toBeUndefined()
  })
  it('API responses are never cached or indexed', () => { const api = rules.find((r) => r.source === '/api/(.*)')!; expect(api.headers.map((h) => h.value).join()).toMatch(/no-store/); expect(JSON.stringify(api)).toContain('noindex') })
})

const reqOf = (ua: string, ip = '1.2.3.4') => ({ headers: { 'user-agent': ua, 'x-real-ip': ip } })
const resOf = () => { const r = { code: 0, body: undefined as unknown, h: {} as Record<string, string>, setHeader(k: string, v: string) { r.h[k] = v }, status(c: number) { r.code = c; return r }, json(b: unknown) { r.body = b } }; return r }
const BROWSER = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36'

describe('API guard', () => {
  beforeEach(() => { resetGuard(); vi.spyOn(console, 'warn').mockImplementation(() => {}) })
  it('lets an ordinary browser and a search engine through', () => { for (const ua of [BROWSER, 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)']) { const r = resOf(); expect(guard(reqOf(ua), r, 'search', 'q|0')).toBe(true); expect(r.code).toBe(0) } })
  it.each(['GPTBot/1.1', 'Mozilla/5.0 (compatible; ClaudeBot/1.0)', 'CCBot/2.0', 'Mozilla/5.0 (compatible; PerplexityBot/1.0)', 'Scrapy/2.11'])('refuses the crawler %s', (ua) => { const r = resOf(); expect(guard(reqOf(ua), r, 'tmdb')).toBe(false); expect(r.code).toBe(403) })
  it('refuses a request with no user agent', () => { const r = resOf(); expect(guard({ headers: { 'x-real-ip': '9.9.9.9' } }, r, 'tmdb')).toBe(false); expect(r.code).toBe(403) })
  it('rate limits one visitor but not another, with Retry-After', () => {
    const now = 1_000_000; const limit = 30
    for (let i = 0; i < limit; i++) expect(guard(reqOf(BROWSER, '5.5.5.5'), resOf(), 'search', `q${i % 3}`, now + i)).toBe(true)
    const r = resOf(); expect(guard(reqOf(BROWSER, '5.5.5.5'), r, 'search', 'q', now + 100)).toBe(false); expect(r.code).toBe(429); expect(Number(r.h['retry-after'])).toBeGreaterThan(0)
    expect(guard(reqOf(BROWSER, '6.6.6.6'), resOf(), 'search', 'q', now + 100)).toBe(true)
  })
  it('the limit resets after the window', () => {
    const now = 2_000_000; for (let i = 0; i < 31; i++) guard(reqOf(BROWSER, '7.7.7.7'), resOf(), 'search', 'q', now)
    expect(guard(reqOf(BROWSER, '7.7.7.7'), resOf(), 'search', 'q', now + 61_000)).toBe(true)
  })
  it('repeated violations lead to a temporary block', () => {
    const now = 3_000_000; const ip = '8.8.8.8'
    for (let w = 0; w < 3; w++) for (let i = 0; i < 31; i++) guard(reqOf(BROWSER, ip), resOf(), 'search', 'q', now + w * 61_000)
    const r = resOf(); expect(guard(reqOf(BROWSER, ip), r, 'search', 'q', now + 3 * 61_000 - 1000)).toBe(false); expect(Number(r.h['retry-after'])).toBeGreaterThan(60)
    expect(guardStats().recent.some((e) => e.kind === 'temporary-block')).toBe(true)
  })
  it('sweeping many different searches is caught as bulk extraction', () => {
    let blocked = false; for (let i = 0; i < 25; i++) { const r = resOf(); if (!guard(reqOf(BROWSER, '4.4.4.4'), r, 'search', `topic ${i}|0`, 4_000_000 + i)) { blocked = true; break } }
    expect(blocked).toBe(true); expect(guardStats().recent.some((e) => e.kind === 'bulk-extraction-block')).toBe(true)
  })
  it('never keeps the visitor address in its event log', () => { guard(reqOf('GPTBot', '203.0.113.9'), resOf(), 'tmdb'); expect(JSON.stringify(guardStats())).not.toContain('203.0.113.9') })
})
