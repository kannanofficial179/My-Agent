import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { useApp } from '@/store/app'
import { chat } from '../llm'
import { engine } from './engine'
import { plainEnglish, parseWorkflow } from './nl'
import { requirements } from './requirements'
import { emptyWorkflow } from './templates'

const NOW = new Date(2026, 11, 14, 9, 0)
const KEY = 'sk-test-secret'
beforeEach(async () => {
  engine.stop(); await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); await useApp.getState().reload()
  await useApp.getState().patchSettings({ agentOnlineEnabled: true, agentOnlineUrl: 'https://ai.example.test/v1' })
  localStorage.setItem('gm-agent-key', KEY)
})
afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

const answer = (status: number, body: unknown) => vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }))
const ask = (f: unknown, o = {}) => chat('s', 'u', f as typeof fetch, { backoffMs: 1, ...o })

describe('provider failures are told apart', () => {
  it('a working provider', async () => {
    expect(await ask(answer(200, { choices: [{ message: { content: 'OK' } }] }))).toEqual({ text: 'OK', model: useApp.getState().settings.agentOnlineModel, usage: undefined })
  })
  it.each([
    [401, {}, 'INVALID_API_KEY'], [403, {}, 'FORBIDDEN'], [404, {}, 'INVALID_PROVIDER_URL'], [404, { error: { code: 'model_not_found' } }, 'INVALID_MODEL'],
    [429, {}, 'RATE_LIMITED'], [418, {}, 'UNKNOWN_ERROR'], [200, '<html>not an API</html>', 'INVALID_RESPONSE'],
  ])('%i → %s, asked once', async (status, body, kind) => {
    const f = answer(status, body)
    expect(await ask(f)).toMatchObject({ kind }); expect(f).toHaveBeenCalledTimes(1)
  })
  it('an outage is retried, then reported', async () => {
    const f = answer(503, {})
    expect(await ask(f)).toMatchObject({ kind: 'PROVIDER_UNAVAILABLE' }); expect(f).toHaveBeenCalledTimes(3)
  })
  it('a passing network fault recovers on retry', async () => {
    let n = 0
    const f = vi.fn(async () => { if (!n++) throw new TypeError('Failed to fetch'); return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] })) })
    expect(await ask(f)).toEqual({ text: 'OK', model: useApp.getState().settings.agentOnlineModel, usage: undefined })
  })
  it('CORS or an extension: the server answers an empty probe that carries no key', async () => {
    const f = vi.fn(async (_u: string, init: RequestInit) => { if (init.mode !== 'no-cors') throw new TypeError('Failed to fetch'); return new Response() })
    expect(await ask(f)).toMatchObject({ kind: 'CORS_ERROR' })
    const probe = f.mock.calls.at(-1)!
    expect(probe[0]).toBe('https://ai.example.test/'); expect(JSON.stringify(probe[1])).not.toContain(KEY)
  })
  it('no server at all is a network error, and nothing secret is logged', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = await ask(vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    expect(r).toMatchObject({ kind: 'NETWORK_ERROR', unreachable: true }); expect(JSON.stringify([r, log.mock.calls])).not.toContain(KEY)
  })
  it('offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(await ask(vi.fn(async () => { throw new TypeError('x') }))).toMatchObject({ kind: 'NETWORK_ERROR', error: expect.stringContaining('offline') })
  })
  const hang = () => vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_, no) => init.signal!.addEventListener('abort', () => no(new Error('aborted')))))
  it('times out without asking again, and can be cancelled', async () => {
    const f = hang()
    expect(await ask(f, { timeoutMs: 5 })).toMatchObject({ kind: 'TIMEOUT' }); expect(f).toHaveBeenCalledTimes(1)
    const ctl = new AbortController(); const going = ask(hang(), { signal: ctl.signal }); ctl.abort()
    expect(await going).toMatchObject({ kind: 'CANCELLED' })
  })
  it('a bad address is caught before anything is sent', async () => {
    await useApp.getState().patchSettings({ agentOnlineUrl: 'api.example' })
    const f = vi.fn()
    expect(await ask(f)).toMatchObject({ kind: 'INVALID_PROVIDER_URL' }); expect(f).not.toHaveBeenCalled()
  })
})

describe('local drafts without the provider', () => {
  const read = (said: string) => parseWorkflow(said, NOW, { lenient: true })
  it('keeps a part it cannot do as a step to set up, in order, and never switches that on', async () => {
    const r = read('every day at 8 am show my tasks then order a pizza then play chess')
    expect(r.status).toBe('ready'); if (r.status !== 'ready') return
    expect(r.draft.steps.map((s) => !!s.unresolved)).toEqual([false, true, false])
    const w = { ...emptyWorkflow(r.draft.name, r.draft.trigger), steps: r.draft.steps }
    expect(requirements(w, { aiReady: false }).filter((n) => n.level === 'blocker')).toHaveLength(1)
    expect((await engine.save(w)).ok).toBe(true)
    expect((await engine.save({ ...w, enabled: true })).ok).toBe(false)
    expect((await engine.get(w.id))!.steps[1].unresolved).toBe('order a pizza')
  })
  it('running such a draft by hand fails that step instead of pretending', async () => {
    await engine.start({ tickMs: 0 })
    const w = { ...emptyWorkflow('x'), steps: [{ id: 'a', action: 'postAssistantMessage', params: { text: 'order a pizza' }, dependsOn: [], unresolved: 'order a pizza' }] }
    await engine.save(w)
    const run = await engine.runNow(w.id)
    await vi.waitFor(async () => expect((await engine.runs(w.id))[0].status).toBe('failed'))
    expect(run).toBeTruthy()
  })
  it.each([
    'ovvoru sunday kaalai 6 manikku API limit report venum appuram tamil songs podu appuram chess vilayadu',
    'ஒவ்வொரு ஞாயிறு காலை 6 மணிக்கு API limit report வேண்டும் பிறகு தமிழ் பாடல்கள் போடு பிறகு சதுரங்கம் விளையாடு',
  ])('reads Thanglish and Tamil: %s', (said) => {
    const r = parseWorkflow(said, NOW)
    expect(r.status, plainEnglish(said)).toBe('ready'); if (r.status !== 'ready') return
    expect(r.draft.trigger).toEqual({ type: 'schedule', time: '06:00', days: [0] })
    expect(r.draft.steps.map((s) => s.action)).toEqual(['getApiUsageReport', 'postAssistantMessage', 'generateMusicQueue', 'startChessMatch'])
  })
  it('leaves plain English as it was', () => {
    expect(plainEnglish('Every day at 8 AM, show my tasks')).toBe('Every day at 8 AM, show my tasks')
  })
})
