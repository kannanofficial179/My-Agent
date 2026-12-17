import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PLUGINS, pluginById } from './catalog'
import { activity, connect, disconnect, forgetAll, runOp, stateOf, status } from './manager'
import { getSecret } from './vault'
import { parseIntegration } from '@/agent/integrationFlow'
import { runAction } from '@/agent/pipeline'

const res = (body: unknown, code = 200) => ({ ok: code < 300, status: code, headers: new Headers(), json: async () => body }) as Response
const stub = (body: unknown, code = 200) => { const m = vi.fn(async () => res(body, code)); vi.stubGlobal('fetch', m); return m }
beforeEach(async () => { localStorage.clear(); await forgetAll() })
afterEach(() => vi.unstubAllGlobals())

describe('connecting', () => {
  it('shows Connected only after the provider accepts, and keeps the token out of localStorage', async () => {
    stub({ login: 'octo' }); expect(status('github')).toBe('setup')
    expect(await connect('github', { token: 'ghp_secret123' })).toMatchObject({ ok: true, account: 'octo' }); expect(status('github')).toBe('connected')
    expect(JSON.stringify({ ...localStorage })).not.toContain('ghp_secret123'); expect(await getSecret('github')).toEqual({ token: 'ghp_secret123' })
  })
  it.each([[401, /rejected the token/], [403, /permission/], [429, /too many/], [500, /error \(500\)/]])('a %s is not a connection', async (code, why) => {
    stub({}, code); const r = await connect('github', { token: 'x' }); expect(!r.ok && r.error).toMatch(why); expect(status('github')).toBe('setup'); expect(await getSecret('github')).toBeNull()
  })
  it('an expired token is flagged on use; disconnect deletes it', async () => {
    stub({ login: 'octo' }); await connect('github', { token: 't' })
    stub({}, 401); await expect(runOp('github', 'repos')).rejects.toThrow(/Reconnect/); expect(status('github')).toBe('error'); expect(stateOf('github').error).toBeTruthy()
    await disconnect('github'); expect(await getSecret('github')).toBeNull(); expect(status('github')).toBe('setup'); expect(activity()[0].what).toMatch(/Disconnected/)
  })
})
describe('the assistant', () => {
  it.each([['show my latest github commits', 'github', 'commits'], ['find report in dropbox', 'dropbox', 'search'], ['search stack overflow for react hooks', 'stackoverflow', 'search'], ['send telegram message on my way', 'telegram', 'send'], ['directions to Marina Beach', 'maps', 'directions']])('%s', (q, plugin, op) => expect(parseIntegration(q)).toMatchObject({ plugin, op }))
  it('ordinary requests are left alone', () => { for (const q of ['add task buy milk', 'play my music', 'show my tasks', 'remind me to push to github']) expect(parseIntegration(q), q).toBeNull() })
  it('not connected: says so and calls nothing', async () => { const f = stub({}); const r = await runAction('readPlugin', { plugin: 'trello', op: 'cards' }); expect(r.status === 'failed' && r.message).toMatch(/isn’t connected/); expect(f).not.toHaveBeenCalled() })
  it('sending waits for a yes, and cannot be slipped through the read action', async () => {
    stub({ result: { username: 'bot' } }); await connect('telegram', { token: '1:a', chat: '5' }); const f = stub({ result: {} })
    expect((await runAction('writePlugin', { plugin: 'telegram', op: 'send', input: 'hi' })).status).toBe('needs_confirmation')
    expect((await runAction('readPlugin', { plugin: 'telegram', op: 'send', input: 'hi' })).status).toBe('failed'); expect(f).not.toHaveBeenCalled()
    expect((await runAction('writePlugin', { plugin: 'telegram', op: 'send', input: 'hi' }, { confirmed: true })).status).toBe('ok'); expect(f).toHaveBeenCalledOnce()
  })
  it('every token plugin has a connection test, permissions and setup steps', () => { for (const p of PLUGINS.filter((x) => x.kind === 'token')) { expect(p.test, p.id).toBeTruthy(); expect(p.permissions?.length, p.id).toBeTruthy(); expect(p.setup?.length, p.id).toBeTruthy() } expect(PLUGINS.some((x) => x.kind === 'planned')).toBe(false); expect(pluginById('slack')?.kind).toBe('token') })
})

describe('every plugin works end to end', () => {
  it('has no "Not available" plugin left; each one has a way to connect or use it', () => {
    for (const p of PLUGINS) { expect(p.kind, p.id).not.toBe('planned'); if (p.kind === 'token') { expect(p.test, p.id).toBeTruthy(); expect(p.ops?.length, p.id).toBeGreaterThan(0) } }
  })
  it.each([['search spotify for lofi', 'spotify', 'search'], ['show my google tasks', 'google-tasks', 'tasks'], ['add google task buy milk', 'google-tasks', 'add'], ['show my outlook mail', 'outlook', 'unread'],
    ['send slack message standup in 5', 'slack', 'send'], ['send teams message hello', 'microsoft-teams', 'send'], ['add expense 250 lunch', 'expense-tracking', 'add'], ['show me the news', 'news', 'top'], ['how much did I spend this month', 'expense-tracking', 'month'],
    ['find report in onedrive', 'onedrive', 'search'], ['find report in google drive', 'google-drive', 'search']])('"%s" reaches %s', (q, plugin, op) => { expect(parseIntegration(q)).toMatchObject({ plugin, op }) })
  it('expenses are saved on this device and summed for the month', async () => {
    await runOp('expense-tracking', 'add', '250 lunch'); await runOp('expense-tracking', 'add', 'spent 100.5 taxi')
    expect((await runOp('expense-tracking', 'list'))[0].title).toBe('100.5 · taxi'); expect((await runOp('expense-tracking', 'month'))[0].title).toMatch(/350\.5 spent this month/)
    await expect(runOp('expense-tracking', 'add', 'lunch')).rejects.toThrow(/amount/)
  })
  it('news reads real headlines from the response', async () => {
    stub({ hits: [{ title: 'Chips', url: 'https://a.example', objectID: '1', points: 9 }, { title: 'Ask HN', url: null, objectID: '2', points: 3 }] })
    expect(await runOp('news', 'top')).toEqual([{ title: 'Chips', detail: '9 points', url: 'https://a.example' }, { title: 'Ask HN', detail: '3 points', url: 'https://news.ycombinator.com/item?id=2' }])
  })
  it('a Google token is only accepted when Google accepts it', async () => {
    stub({}, 401); expect(await connect('google-tasks', { token: 'bad' })).toMatchObject({ ok: false }); expect(status('google-tasks')).toBe('setup')
    stub({ items: [] }); expect(await connect('google-tasks', { token: 'ok' })).toMatchObject({ ok: true }); expect(status('google-tasks')).toBe('connected')
    const f = stub({ title: 'buy milk' }); expect((await runOp('google-tasks', 'add', 'buy milk'))[0].title).toBe('buy milk'); expect(JSON.parse(String((f.mock.calls[0] as unknown[])[1] && ((f.mock.calls[0] as unknown[])[1] as RequestInit).body))).toEqual({ title: 'buy milk' })
  })
  it('webhooks only accept the right address and say sent only after the request left', async () => {
    const f = vi.fn(async () => res({})); vi.stubGlobal('fetch', f)
    expect(await connect('slack', { url: 'https://example.com/x' })).toMatchObject({ ok: false, error: expect.stringMatching(/Slack address/) }); expect(f).not.toHaveBeenCalled()
    expect(await connect('slack', { url: 'https://hooks.slack.com/services/T/B/x' })).toMatchObject({ ok: true }); expect(f).toHaveBeenCalledOnce()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('down') })); await expect(runOp('slack', 'send', 'hi')).rejects.toThrow(/couldn’t reach Slack/)
  })
})
