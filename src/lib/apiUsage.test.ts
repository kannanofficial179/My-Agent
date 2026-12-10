import { beforeEach, describe, expect, it, vi } from 'vitest'
import { allUsage, countApiCalls } from './apiUsage'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
let answer: () => Response = () => json({})
const net = { fetch: (async () => answer()) as typeof fetch }
countApiCalls(net)
const of = (id: string) => allUsage().find((x) => x.service.id === id)?.usage
const call = async (url: string) => { await net.fetch(url); await new Promise((r) => setTimeout(r, 10)) }

beforeEach(() => { localStorage.clear(); answer = () => json({}) })

describe('API usage counting', () => {
  it('counts YouTube in quota units', async () => {
    await call('https://www.googleapis.com/youtube/v3/search?q=a&key=SECRET'); await call('https://www.googleapis.com/youtube/v3/videos?id=1&key=SECRET')
    expect(of('youtube')).toMatchObject({ used: 101, calls: 2 })
    expect(localStorage.getItem('gm-api-usage')).not.toMatch(/SECRET|googleapis/)
  })
  it('counts poster lookups but not the “is it set up” check, and ignores everything else', async () => {
    await call('/api/tmdb'); await call('/api/tmdb?id=5'); await call('/icon.png')
    expect(of('tmdb')?.calls).toBe(1)
  })
  it('notes a reached limit, tokens and what the provider reports', async () => {
    answer = () => json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403)
    await call('https://www.googleapis.com/youtube/v3/search?q=a')
    expect(of('youtube')).toMatchObject({ limited: true, failed: 1 })
    answer = () => json({ usage: { total_tokens: 42 } })
    await call('https://api.openai.com/v1/chat/completions')
    expect(of('ai')).toMatchObject({ calls: 1, tokens: 42 })
    answer = () => json({}, 200, { 'x-ratelimit-remaining': '59', 'x-ratelimit-limit': '60' })
    await call('https://api.github.com/repos/a/b')
    expect(of('github')).toMatchObject({ left: 59, of: 60 })
  })
  it('starts again each day and never breaks the request itself', async () => {
    await call('https://en.wikipedia.org/w/api.php')
    vi.useFakeTimers(); vi.setSystemTime(Date.now() + 2 * 86400_000)
    expect(of('wikimedia')?.calls).toBe(0)
    vi.useRealTimers()
    answer = () => { throw new TypeError('offline') }
    await expect(net.fetch('https://en.wikipedia.org/w/api.php')).rejects.toThrow('offline')
  })
})
