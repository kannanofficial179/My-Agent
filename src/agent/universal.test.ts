import { testProvider } from './llm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { setNavigator } from './nav'
import { dropContextCache } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import { startAgent } from './index'
import { setApiKey } from './online'
import { tryCalc } from './nlp/calc'
import { parsePlan } from './llm'

const NOW = new Date(2026, 11, 6, 9, 0, 0)          // Sunday 6 Dec 2026, 09:00
const say = (t: string) => handleMessage(t, { now: NOW })

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); window.location.hash = '#/'
  await useApp.getState().reload(); await usePA.getState().load(); setPreprocessor(null)
  setNavigator((to) => { window.location.hash = `#${to}` }); await startAgent()
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})
afterEach(() => { vi.restoreAllMocks(); setApiKey('') })

describe('questions are answered without touching the app', () => {
  it.each([
    ['What is artificial intelligence?', /artificial intelligence/i], ['Explain how RAG works.', /embedding/i], ['How does gravity work?', /mass/i], ['Explain this JavaScript error: undefined is not a function', /typeof|spelling/i],
    ['Teach me mathematics step by step.', /algebra/i], ['How can I improve my logical thinking?', /sudoku/i], ['How can I organize my day?', /plan my day/i], ['Why is e4 a good first move?', /centre/i],
    ['What is a blunder in chess?', /blunder/i], ['how do I build a habit', /tiny/i], ['what is Big O notation', /O\(n\)/],
  ])('%s', async (q, re) => {
    const before = { tasks: usePA.getState().tasks.length, notes: usePA.getState().notes.length, rem: usePA.getState().reminders.length, theme: useApp.getState().settings.theme }
    const r = await say(q)
    expect(r.source).toBe('knowledge'); expect(r.text).toMatch(re)
    expect({ tasks: usePA.getState().tasks.length, notes: usePA.getState().notes.length, rem: usePA.getState().reminders.length, theme: useApp.getState().settings.theme }).toEqual(before)   // "no automatic modification"
  })
  it('does not pretend to know what it does not know: asks before searching the web', async () => {
    const r = await say('What is the capital of France?')
    expect(r.text).toMatch(/Allow web search/i); expect(r.text).not.toMatch(/Paris/)
  })
})

describe('calculator', () => {
  it.each([['what is 15 percent of 240', '36'], ['12 * (3 + 4)', '84'], ['what is the square root of 144', '12'], ['2 to the power of 10', '1,024'], ['100 divided by 8', '12.5'], ['what is 7 times 8', '56']])('%s = %s', async (q, v) => {
    const r = await say(q); expect(r.text).toContain(`= ${v}`)
  })
  it('only treats real arithmetic as maths', () => { for (const s of ['remind me at 5 pm', 'play chess', 'e4', 'hello 2 you', '1/0']) expect(tryCalc(s), s).toBeNull() })
})

describe('tasks, notes and follow-ups', () => {
  it('"Find my unfinished tasks" lists the real pending tasks (and not the done one)', async () => {
    await usePA.getState().addTask({ title: 'Write report' }); await usePA.getState().addTask({ title: 'Call dentist' }); const d = await usePA.getState().addTask({ title: 'Old chore' }); await usePA.getState().toggleTask(d.id)
    const r = await say('Find my unfinished tasks.'); expect(r.ok).toBe(true); expect(JSON.stringify(r)).toMatch(/Write report/); expect(JSON.stringify(r)).toMatch(/Call dentist/); expect(JSON.stringify(r)).not.toMatch(/Old chore/)
  })
  it('"Create a note and save it" asks what to write instead of saving junk', async () => {
    const r = await say('Create a note and save it.'); expect(r.text).toMatch(/what should the note say/i); expect(usePA.getState().notes).toHaveLength(0)
    const r2 = await say('Buy flowers for mum'); expect(r2.ok).toBe(true); expect(usePA.getState().notes.map((n) => n.title).join()).toMatch(/Buy flowers/)
  })
  it('a new question is not mistaken for the answer to "what time?"', async () => {
    const a = await say('Remind me to call Sam tomorrow'); expect(a.text).toMatch(/what time/i)
    const b = await say('How can I improve my logical thinking?'); expect(b.source).toBe('knowledge'); expect(usePA.getState().reminders).toHaveLength(0)
  })
})

describe('plan my day', () => {
  it('reads real tasks + calendar, proposes, and only saves after confirmation', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 6, 8, 0))     // fixed morning, so the test does not depend on the time it is run
    try {
    await usePA.getState().addTask({ title: 'Finish assignment', priority: 'high', due: '2026-12-06' }); await usePA.getState().addTask({ title: 'Tidy desk' })
    await usePA.getState().addEvent({ title: 'Team call', date: '2026-12-06', start: '10:00', end: '11:00' })
    const r = await say('Plan my day, show my pending work, schedule my chess practice and remind me in the evening.')
    expect(r.text).toMatch(/2 pending tasks/); expect(r.text).toMatch(/Team call/); expect(r.text).toMatch(/Finish assignment/); expect(r.text).toMatch(/Chess practice/); expect(r.text).toMatch(/06:30 PM/); expect(r.text).toMatch(/Shall I add/)
    expect(usePA.getState().events).toHaveLength(1); expect(usePA.getState().reminders).toHaveLength(0)             // nothing saved yet
    const times = [...r.text.matchAll(/• (\d\d:\d\d)–(\d\d:\d\d)\s+(.+)/g)].map((m) => ({ s: m[1], e: m[2], t: m[3] }))
    for (const b of times) expect(b.e <= '10:00' || b.s >= '11:00', `${b.t} ${b.s}-${b.e} must not overlap the 10:00 call`).toBe(true)
    const ok = await say('Yes, add them'); expect(ok.ok).toBe(true); expect(ok.text).toMatch(/Saved your plan/)
    const evs = usePA.getState().events; expect(evs.length).toBeGreaterThanOrEqual(3); expect(evs.some((e) => e.title === 'Finish assignment')).toBe(true); expect(evs.some((e) => e.title === 'Chess practice')).toBe(true)
    expect(usePA.getState().reminders.some((x) => /Evening check-in/.test(x.title))).toBe(true)
    } finally { vi.useRealTimers() }
  })
  it('declining saves nothing', async () => {
    await usePA.getState().addTask({ title: 'Read chapter' }); await say('Plan my day'); const r = await say('No thanks'); expect(r.text).toMatch(/did not do that|Okay/i)
    expect(usePA.getState().events).toHaveLength(0)
  })
  it('with nothing pending it says so rather than inventing work', async () => { expect((await say('plan my day')).text).toMatch(/nothing pending/i) })
})

describe('safety, errors and honesty', () => {
  it('destructive requests wait for confirmation and change nothing until confirmed', async () => {
    await usePA.getState().addNote({ title: 'Keep me', body: 'x' })
    const r = await say('Delete all my notes'); expect(r.pendingConfirm).toBe(true); expect(usePA.getState().notes).toHaveLength(1)
    await say('yes'); expect(usePA.getState().notes).toHaveLength(0)
  })
  it('a failing tool is reported as failed, never as success', async () => {
    const r = await say('Play my focus playlist'); expect(r.ok).toBe(false); expect(r.text).not.toMatch(/now playing|started/i)
  })
  it('compound: the focus timer really starts even though the music part fails, and the failure is explained', async () => {
    const r = await say('Start a 25-minute focus session and play my focus playlist.')
    expect(usePA.getState().active).toBeTruthy(); expect(r.text).toMatch(/library is empty|couldn’t|could not|not/i)
  })
  it('dark mode really changes the theme', async () => { const r = await say('Change my application to dark mode.'); expect(r.ok).toBe(true); expect(useApp.getState().settings.theme).toBe('dark') })
  it('web search: offline is stated honestly, never fabricated', async () => {
    await useApp.getState().patchSettings({ agentWebSearch: true }); Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const r = await say('Search the web for the latest developments in AI'); expect(r.ok).toBe(false); expect(r.text).toMatch(/offline/i)
  })
  it('web search with consent returns a sourced summary', async () => {
    await useApp.getState().patchSettings({ agentWebSearch: true })
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => String(u).includes('opensearch') ? new Response(JSON.stringify(['q', ['Artificial intelligence']])) : new Response(JSON.stringify({ extract: 'AI is intelligence shown by machines.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Artificial_intelligence' } } })))
    const r = await say('Search the web for the latest developments in AI'); expect(f).toHaveBeenCalled(); expect(r.source).toBe('online'); expect(r.text).toMatch(/Source: Wikipedia/); expect(r.text).toMatch(/wikipedia\.org/)
  })
})

describe('optional AI provider (only when enabled)', () => {
  const provider = (json: unknown) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: typeof json === 'string' ? json : JSON.stringify(json) } }] })))
  it('is never called when not enabled', async () => { const f = vi.spyOn(globalThis, 'fetch'); await say('What is the tallest mountain in the world?'); expect(f).not.toHaveBeenCalled() })
  it('answers a question it was configured for, and runs a requested tool through the real pipeline', async () => {
    await useApp.getState().patchSettings({ agentOnlineEnabled: true, agentOnlineUrl: 'https://example.test/v1' })
    provider({ answer: 'Here you go.', actions: [{ name: 'createNote', params: { title: 'Trip ideas', body: 'Goa, Ooty' } }] })
    const r = await say('Could you capture my trip ideas in the notebook please'); expect(r.source).toBe('online'); expect(r.text).toMatch(/✓/)
    expect(usePA.getState().notes.some((n) => n.title === 'Trip ideas')).toBe(true)
  })
  it('does not claim success when the requested tool is unknown or invalid', async () => {
    await useApp.getState().patchSettings({ agentOnlineEnabled: true, agentOnlineUrl: 'https://example.test/v1' })
    provider({ answer: 'Sure!', actions: [{ name: 'launchRocket', params: {} }] })
    const r = await say('Please launch a rocket for me now'); expect(r.ok).toBe(false); expect(r.text).toMatch(/✗/)
  })
  it('high-impact tools requested by the model still need your confirmation', async () => {
    await usePA.getState().addNote({ title: 'Precious', body: 'x' }); await useApp.getState().patchSettings({ agentOnlineEnabled: true, agentOnlineUrl: 'https://example.test/v1' })
    provider({ answer: 'Deleting.', actions: [{ name: 'deleteAllNotes', params: {} }] })
    const r = await say('Get rid of everything I wrote down'); expect(r.pendingConfirm).toBe(true); expect(usePA.getState().notes).toHaveLength(1)
  })
  it('parses model output tolerantly', () => {
    expect(parsePlan('```json\n{"answer":"hi","actions":[{"name":"createNote","params":{}}]}\n```')).toEqual({ answer: 'hi', actions: [{ name: 'createNote', params: {} }] })
    expect(parsePlan('just words')).toEqual({ answer: 'just words', actions: [] })
  })
  it('falls back to local behaviour if the provider is unreachable', async () => {
    await useApp.getState().patchSettings({ agentOnlineEnabled: true, agentOnlineUrl: 'https://example.test/v1' }); vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('down'))
    const r = await say('What is the tallest mountain in the world?'); expect(r.text).toMatch(/Allow web search|search/i)
  })
})

describe('AI provider key problems are reported', () => {
  const setup = async (status: number, code: string) => {
    await useApp.getState().patchSettings({ agentOnlineEnabled: true, agentOnlineUrl: 'https://api.openai.com/v1' })
    localStorage.setItem('gm-agent-key', ' "sk-test\n" ')
    const f = vi.fn(async () => new Response(JSON.stringify({ error: { code } }), { status }))
    return { f, r: await testProvider(f as unknown as typeof fetch) }
  }
  it('cleans a pasted key and explains a rejected one', async () => {
    const { f, r } = await setup(401, 'invalid_api_key')
    expect((f.mock.calls[0] as unknown as [string, { headers: Record<string, string> }])[1].headers.Authorization).toBe('Bearer sk-test')
    expect(r).toMatchObject({ ok: false }); expect(r.message).toMatch(/rejected your API key/)
  })
  it('explains an account with no credit', async () => { expect((await setup(429, 'insufficient_quota')).r.message).toMatch(/no credit/) })
})
