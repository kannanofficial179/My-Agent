/** Against a real server on this computer that speaks the usual chat protocol and sends its words one at a time, so nothing about streaming is imitated in the page. */
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import { bobo, box, expect, fresh, full, note, say, setting, shot, test, waitReply } from './kit'

type Req = { model: string; stream?: boolean; messages: { role: string; content: string }[] }
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
let server: Server; let url = ''; let seen: Req[] = []; let dropped = 0; let act: (q: Req, res: ServerResponse) => Promise<void> | void
const words = (text: string, gap = 25) => async (_: Req, res: ServerResponse) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Access-Control-Allow-Origin': '*' }); let open = true; res.on('close', () => { if (!res.writableFinished) dropped++; open = false })
  for (const w of JSON.stringify({ answer: text, actions: [] }).match(/.{1,7}/gs)!) { if (!open) return; res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: w } }] })}\n\n`); await wait(gap) }
  res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 321, completion_tokens: 45, total_tokens: 366 } })}\n\ndata: [DONE]\n\n`); res.end()
}
const plain = (status: number, body: unknown) => (_: Req, res: ServerResponse) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(body)) }
test.beforeAll(async () => {
  server = createServer((q, res) => { if (q.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }); res.end(); return } let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { if (!b) { res.end(); return } const j = JSON.parse(b) as Req; seen.push(j); void act(j, res) }) })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
})
test.afterAll(() => { server.closeAllConnections(); server.close() })
const on = async (p: Page, more: Record<string, unknown> = {}) => { seen = []; dropped = 0; await setting(p, { agentOnlineEnabled: true, agentOnlineUrl: url, agentOnlineModel: 'test-model', ...more }); await p.reload(); await full(p) }
const ASK = 'Write two lines about why lighthouses were built on remote rocks'

test('words appear as they arrive, with formatting, and the count shown is the provider’s own', async ({ ready: p }) => {
  act = words('## Lighthouses\n\nThey **warned ships** away from rocks.\n\n```js\nconst light = true\n```\n\n| Name | Year |\n|---|---|\n| Bell Rock | 1811 |\n\nHeight: $h^2$ <img src=x onerror="window.hacked=1"> [bad](javascript:alert(1))'); await on(p); await box(p).fill(ASK); await box(p).press('Enter')
  const s = p.getByTestId('streaming'); await expect(s).toBeVisible(); const lens: number[] = []; for (let i = 0; i < 8; i++) { lens.push(((await s.textContent({ timeout: 300 }).catch(() => '')) ?? '').length); await p.waitForTimeout(90) } expect(new Set(lens).size).toBeGreaterThan(3)
  await waitReply(p, 0); await expect(bobo(p).getByRole('heading', { name: 'Lighthouses' })).toBeVisible(); await expect(bobo(p).getByRole('table')).toContainText('Bell Rock'); await expect(bobo(p).locator('code')).toContainText('const light = true'); await expect(bobo(p).locator('math').first()).toBeAttached(); await expect(bobo(p)).toContainText('Written by AI'); await shot(p, '09-formatting')
  expect(await p.evaluate(() => (window as { hacked?: number }).hacked)).toBeUndefined(); expect(await bobo(p).locator('img, a[href^="javascript"]').count()).toBe(0); expect(seen[0].stream).toBe(true); await p.getByLabel('Context window').click(); await expect(p.getByRole('region', { name: 'Context window' })).toContainText('366')
})
test('Stop ends the request and keeps what had arrived', async ({ ready: p }) => {
  act = words('one two three four five six seven eight nine ten '.repeat(30), 60); await on(p); await box(p).fill(ASK); await box(p).press('Enter'); await expect(p.getByTestId('streaming')).toContainText('three'); await p.getByRole('button', { name: 'Stop', exact: true }).click(); await expect(bobo(p)).toContainText('one two three'); await expect.poll(() => dropped).toBe(1); await expect(p.getByLabel('Send message')).toBeVisible()
  const n = (await bobo(p).innerText()).length; await p.waitForTimeout(500); expect((await bobo(p).innerText()).length).toBe(n); act = words('A fresh answer.'); await bobo(p).getByLabel(/Answer again|Try again/).click(); await expect(bobo(p)).toContainText('A fresh answer.'); await expect(p.getByTestId('user-message')).toHaveCount(1)
})
test('earlier messages go along, but only from this chat', async ({ ready: p }) => {
  act = words('Blue whales are the largest.', 5); await on(p); await say(p, 'Tell me a surprising thing about whales in the deep ocean'); await say(p, 'And why would that be so surprising to sailors'); const m = seen.at(-1)!.messages; expect(m[1].content).toContain('whales'); expect(m[2].content).toContain('Blue whales'); await fresh(p); await say(p, ASK); expect(JSON.stringify(seen.at(-1)!.messages.slice(1))).not.toContain('whales')
})
test('file text goes out only with permission, and never for a file that was left out', async ({ ready: p }) => {
  act = words('Noted.', 5); await on(p); await say(p, 'Summarise this document', 'Garden_Notes.txt'); await say(p, ASK); expect(JSON.stringify(seen)).not.toMatch(/roses|ferns/i); expect(seen.at(-1)!.messages[0].content).toContain('can’t read')
  await on(p, { agentShareFiles: true }); await say(p, ASK); expect(JSON.stringify(seen.at(-1))).toMatch(/roses/i); await p.getByLabel('Context window').click(); await p.getByRole('switch', { name: /Garden_Notes/ }).click(); await expect(p.getByRole('switch', { name: /Garden_Notes/ })).toHaveAttribute('aria-checked', 'false'); await say(p, ASK); const last = seen.at(-1)!; note('09-left-out', last.messages.slice(1)); expect(last.messages[0].content).not.toMatch(/roses|ferns/i); expect(JSON.stringify(last.messages.slice(1))).not.toMatch(/roses|ferns/i)
})
test('a server that doesn’t stream is shown whole, never typed out', async ({ ready: p }) => { act = async (q, res) => { await wait(400); plain(200, { choices: [{ message: { content: 'All at once.' } }] })(q, res) }; await on(p); await box(p).fill(ASK); await box(p).press('Enter'); await p.waitForTimeout(250); await expect(p.getByTestId('streaming')).toHaveCount(0); await waitReply(p, 0); await expect(bobo(p)).toContainText('All at once.') })
test.describe('when it goes wrong', () => {
  test.use({ okErrors: [/Failed to load resource/] })
  test('the reason is given and trying again works', async ({ ready: p }) => { act = plain(401, { error: { message: 'no' } }); await on(p); await say(p, ASK); await expect(bobo(p)).toContainText(/API key/); await shot(p, '09-error'); act = words('Back again.', 5); await bobo(p).getByLabel('Try again').first().click(); await expect(bobo(p)).toContainText('Back again.'); await expect(p.getByTestId('user-message')).toHaveCount(1) })
  test('losing the connection in the middle doesn’t lose the chat', async ({ ready: p }) => { act = (_, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Access-Control-Allow-Origin': '*' }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'half of ' } }] })}\n\n`); setTimeout(() => res.destroy(), 200) }; await on(p); await say(p, ASK); expect(await bobo(p).innerText()).toBeTruthy(); await expect(p.getByTestId('streaming')).toHaveCount(0); expect(await say(p, 'What is 7 times 7?')).toContain('49') })
})
