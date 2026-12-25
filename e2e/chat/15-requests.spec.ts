/** What a provider is really sent. A server on this computer records every request; the texts are made up. */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import { bobo, box, expect, fresh, full, items, note, replies, say, setting, shot, test } from './kit'

type Msg = { role: string; content: string }
let server: Server; let url = ''; let seen: Msg[][] = []; let mode: 'ok' | 'slow' | 'down' | 'tight' | 'nosystem' = 'ok'; let turn = 0
const LIST = 'Here are five:\n\n1. Alpha saves time\n2. Bravo cites sources\n3. Charlie reads many formats\n4. Delta compares files\n5. Echo stays private'
const size = (m: Msg[]) => m.reduce((n, x) => n + x.content.length, 0) / 4
test.beforeAll(async () => {
  server = createServer((q, res) => {
    const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }; if (q.method === 'OPTIONS') { res.writeHead(204, H); res.end(); return } let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => {
      if (!b) { res.end(); return } const m = (JSON.parse(b) as { messages: Msg[] }).messages; seen.push(m); const json = (s: number, x: unknown) => { res.writeHead(s, { ...H, 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)) }
      if (mode === 'down') return json(401, { error: { message: 'no' } })
      if (mode === 'tight' && size(m) > 700) return json(400, { error: { code: 'context_length_exceeded', message: 'maximum context length is 700 tokens' } })
      if (mode === 'nosystem' && m[0].role === 'system') return json(400, { error: { message: 'System role not supported' } })
      const text = /five advantages/i.test(m.at(-1)!.content) ? LIST : `Reply number ${++turn}.`; if (mode !== 'slow') return json(200, { choices: [{ message: { content: text } }] })
      res.writeHead(200, { ...H, 'Content-Type': 'text/event-stream' }); let i = 0; const t = setInterval(() => { res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `part${++i} ` } }] })}\n\n`) }, 80); res.on('close', () => clearInterval(t))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
})
test.afterAll(() => { server.closeAllConnections(); server.close() })
const on = async (p: Page, more: Record<string, unknown> = {}) => { seen = []; mode = 'ok'; turn = 0; await setting(p, { agentOnlineEnabled: true, agentOnlineUrl: url, agentOnlineModel: 'test-model', ...more }); await p.reload(); await full(p) }
/** Sides take turns, start with the person, and nothing is there twice. */
const sound = (m: Msg[]) => { const h = m.slice(1); expect(m[0].role).toBe('system'); h.forEach((x, i) => expect(x.role).toBe(i % 2 ? 'assistant' : 'user')); expect(h.at(-1)!.role).toBe('user'); expect(new Set(h.map((x) => `${x.role}${x.content}`)).size).toBe(h.length) }

test('A/B: every request carries the conversation, in order, with what “it” is', async ({ ready: p }) => {
  await on(p); await say(p, 'Explain AI File Intelligence'); await say(p, 'Give me five advantages of AI File Intelligence'); await say(p, 'Explain the third one'); await say(p, 'Why does it matter?'); note('15-requests', seen)
  const m = seen.at(-1)!; for (const x of seen) sound(x); expect(m.slice(1).map((x) => x.content)).toEqual(['Explain AI File Intelligence', 'Reply number 1.', 'Give me five advantages of AI File Intelligence', LIST, 'Explain the third one', 'Reply number 2.', 'Why does it matter?'])
  expect(m[0].content).toContain('Being talked about now: AI File Intelligence'); expect(m[0].content).toContain('number 3'); expect(m[0].content).toContain('Charlie reads many formats'); expect(m[0].content).not.toContain('Tools:'); expect(size(m)).toBeLessThan(3400); await shot(p, '15-requests')
})
test('a general conversation the app knows nothing about', async ({ ready: p }) => {
  await on(p); await say(p, 'Tell me about the history of lighthouses in Norway'); await say(p, 'Give me five advantages of living in one'); await say(p, 'Explain the second one'); await say(p, 'Make it shorter'); const m = seen.at(-1)!; sound(m); expect(m.at(-1)!.content).toBe('Make it shorter'); expect(m[0].content).toContain('Bravo cites sources'); expect(m.some((x) => x.content.includes('lighthouses in Norway'))).toBe(true); for (const x of seen) expect(size(x)).toBeLessThan(3400)
})
test('E: chats never mix, also after a refresh', async ({ ready: p }) => {
  await on(p); await say(p, 'Tell me about the history of lighthouses in Norway'); await fresh(p); await say(p, 'Tell me about volcano farming on Iceland'); await p.reload(); await full(p); await say(p, 'And what grows there best in the winter months?'); let m = seen.at(-1)!; sound(m); expect(JSON.stringify(m)).toContain('volcano'); expect(JSON.stringify(m)).not.toContain('lighthouses')
  await items(p).getByText(/lighthouses/).first().click(); await expect(p.getByTestId('user-message')).toHaveCount(1); await say(p, 'And who paid for building them back then?'); m = seen.at(-1)!; sound(m); expect(JSON.stringify(m)).toContain('lighthouses'); expect(JSON.stringify(m)).not.toContain('volcano')
})
test('G: 34 exchanges stay inside a small model’s room and keep what matters', async ({ ready: p }) => {
  test.setTimeout(150_000); await on(p); await say(p, 'We decided to call the project Blue Heron, and it is about otters in rivers'); await say(p, 'Give me five advantages of AI File Intelligence')
  const about = ['maple syrup', 'suspension bridges', 'desert foxes', 'paper folding', 'tidal power', 'medieval bakeries', 'glass blowing', 'mountain railways']; for (let i = 0; i < 31; i++) await say(p, `Tell me thing ${i} worth knowing concerning ${about[i % 8]} and its long history, ${'with plenty of detail '.repeat(4)}`)
  await say(p, 'Which name did we pick for the otters project?'); const last = seen.at(-1)!; note('15-long', last); sound(last); for (const x of seen) { sound(x); expect(size(x)).toBeLessThan(3400) }
  expect(last[0].content).toContain('Blue Heron'); expect(last[0].content).toContain('Earlier in this conversation'); expect(last.length).toBeGreaterThan(8); await p.getByLabel('Context window').click(); await expect(p.getByRole('region', { name: 'Context window' })).toContainText('shortened to a summary'); await shot(p, '15-long')
})
test('I: Stop, retry, continue', async ({ ready: p }) => {
  await on(p); await say(p, 'Tell me about the history of lighthouses in Norway'); mode = 'slow'; await box(p).fill('Which one of them is the oldest that still stands?'); await box(p).press('Enter'); await expect(p.getByTestId('streaming')).toContainText('part3'); await p.getByRole('button', { name: 'Stop', exact: true }).click(); await expect(bobo(p)).toContainText('part3'); mode = 'ok'
  await say(p, 'retry'); let m = seen.at(-1)!; sound(m); expect(m.at(-1)!.content).toContain('oldest'); await say(p, 'And how tall would that one be?'); m = seen.at(-1)!; note('15-retry', m); sound(m); expect(m.filter((x) => x.role === 'assistant').length).toBeGreaterThan(1); await expect(p.getByTestId('user-message')).toHaveCount(4); await expect(replies(p)).toHaveCount(4)
})
test.describe('errors', () => {
  test.use({ okErrors: [/Failed to load resource/] })
  test('a model with less room than expected, and one without a system role', async ({ ready: p }) => {
    await on(p); await say(p, 'Tell me about the history of lighthouses in Norway'); mode = 'nosystem'; expect(await say(p, 'And who was it that built the first of them?')).toContain('Reply number 2'); expect(seen.at(-1)![0].role).toBe('user'); expect(seen.at(-1)![0].content).toContain('You are')
    mode = 'ok'; await say(p, 'Explain AI File Intelligence'); for (const q of ['What are its advantages?', 'Is it free?', 'What about offline?', 'Why?']) await say(p, q); mode = 'tight'; expect(await say(p, 'Make it simpler')).toMatch(/Reply number|In simple words|longer than/); note('15-tight', seen.slice(-2).map((m) => [Math.round(size(m)), m]))
  })
  test('a failed answer costs nothing: the next request is whole', async ({ ready: p }) => {
    await on(p); await say(p, 'Tell me about the history of lighthouses in Norway'); mode = 'down'; await say(p, 'Which one of them is the oldest that still stands?'); mode = 'ok'; await say(p, 'retry'); const m = seen.at(-1)!; note('15-failed', m); sound(m); expect(m.at(-1)!.content).toContain('oldest'); expect(JSON.stringify(m)).not.toMatch(/API key/); await say(p, 'Explain AI File Intelligence'); mode = 'down'; const a = await say(p, 'What are its advantages?'); expect(a).toMatch(/Saves reading time/); expect(a).toMatch(/couldn’t get a fuller answer/)
  })
})
