/** Is the status line true? Every line that appears is recorded from the page itself, and compared with the operations stored with the reply. */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import { bobo, box, expect, full, note, replies, rows, say, setting, shot, test } from './kit'

type Seen = { line: string; stage: string; part: string | null; at: number }; type Did = { text: string; ok: boolean; ms: number; error?: string }[]
/** Watches the line from before the message is sent. */
const watch = (p: Page) => p.evaluate(() => {
  const w = window as unknown as { __seen: Seen[]; __obs?: MutationObserver }; type Seen = { line: string; stage: string; part: string | null; at: number }; w.__seen = []; w.__obs?.disconnect()
  const look = () => { const a = document.querySelector('[data-testid=activity]'); const line = a?.querySelector('[data-testid=activity-line]')?.textContent; if (!a || !line) return; const last = w.__seen.at(-1); if (last?.line !== line) w.__seen.push({ line, stage: a.getAttribute('data-stage') ?? '', part: a.querySelector('[data-testid=activity-percent]')?.textContent ?? null, at: Math.round(performance.now()) }) }
  w.__obs = new MutationObserver(look); w.__obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }); look()
})
const seen = (p: Page) => p.evaluate(() => (window as unknown as { __seen: Seen[] }).__seen) as Promise<Seen[]>
const did = async (p: Page): Promise<Did> => ((await rows<{ at: number; role: string; did?: Did }>(p, 'messages')).filter((m) => m.role === 'assistant').sort((a, b) => a.at - b.at).at(-1)?.did ?? [])
const all: Record<string, unknown> = {}
async function run(p: Page, name: string, text: string, ...files: string[]) {
  await watch(p); const answer = await say(p, text, ...files); const lines = await seen(p); const ops = await did(p); all[name] = { said: text, lines, operations: ops, answer: answer.slice(0, 300) }; note(`16-${name}`, all[name])
  expect(lines.length, 'a line was shown').toBeGreaterThan(0); for (const l of lines) expect(l.line).not.toMatch(/^(?:Thinking|Processing|Working)…$|Step \d|tool call/i); for (let i = 1; i < lines.length; i++) expect(lines[i].line).not.toBe(lines[i - 1].line)
  return { answer, lines: lines.map((l) => l.line), stages: lines.map((l) => l.stage), ops, text: ops.map((o) => `${o.ok ? '' : 'FAILED '}${o.text}`).join(' | ') }
}
const research = (p: Page) => p.evaluate(() => localStorage.setItem('gm-research', JSON.stringify({ enabled: true })))

test('1, 9: explaining claims nothing more; no coding is pretended', async ({ ready: p }) => {
  await full(p); let r = await run(p, 'explain', 'Explain AI File Intelligence.'); expect(r.lines[0]).toContain('AI File Intelligence'); expect(r.lines.join()).not.toMatch(/search|web|provider/i); r = await run(p, 'explain-follow', 'What are its advantages?'); expect(r.lines.join()).toContain('the advantages of AI File Intelligence')
  r = await run(p, 'fix', 'Fix this issue in my authorized development workspace'); expect(`${r.lines.join()} ${r.text}`).not.toMatch(/inspect|running the tests|updating the code|root cause|fixed/i); expect(r.answer).not.toMatch(/\bfixed\b/i)
})
test('3, 4, 5: files are opened, read, compared and written, by name', async ({ ready: p }) => {
  await full(p); let r = await run(p, 'pdf', 'Analyse this uploaded PDF', 'Project_Report_A.pdf'); expect(r.text).toContain('Read Project_Report_A.pdf (2 pages)'); expect(r.text).toContain('Picked out the main points of Project_Report_A.pdf'); expect(r.lines.join()).toContain('Project_Report_A.pdf')
  r = await run(p, 'compare', 'Now compare it with the previous one', 'Project_Report_B.pdf'); expect(r.text).toMatch(/Compared Project_Report_A\.pdf and Project_Report_B\.pdf/); expect(r.stages).toContain('COMPARING')
  r = await run(p, 'create-pdf', 'Create a PDF report from that comparison'); expect(r.text).toMatch(/Made .*\.pdf/); expect(r.text).toContain('Confirmed the result'); expect(await p.getByTestId('made-card').count()).toBe(1); await p.getByTestId('did').last().getByRole('button').click(); await expect(p.getByTestId('did').last().getByTestId('steps')).toContainText('Made '); { const b = p.getByTestId('bobo-message').last(); const [d, a] = [await b.getByTestId('did').boundingBox(), await b.getByTestId('made-card').boundingBox()]; expect(d!.y, 'the steps line sits above the answer').toBeLessThan(a!.y)
    const took = (await rows<{ at: number; role: string; took?: number }>(p, 'messages')).filter((m) => m.role === 'assistant').sort((x, y) => x.at - y.at).at(-1)!.took!; expect(took).toBeGreaterThanOrEqual(Math.max(...r.ops.map((o) => o.ms))); const s = Math.round(took / 1000); await expect(b.getByTestId('did')).toContainText(s < 1 ? 'What I did' : s < 60 ? `Worked for ${s}s` : 'Worked for') }
  await shot(p, '16-steps')
})
test('4: two spreadsheets', async ({ ready: p }) => { await full(p); const r = await run(p, 'sheets', 'Compare these two files', 'Expense_Data.xlsx', 'Sales.csv'); /* small files can be read before the message is even sent; then no reading is claimed for this turn */ expect(r.text).toMatch(/Compared .*Expense_Data\.xlsx.*Sales\.csv|Compared .*Sales\.csv.*Expense_Data\.xlsx/) })
test('6, 7, 8, 10: mail, music, a note and an automation', async ({ ready: p }) => {
  await full(p); let r = await run(p, 'mail', 'Find my project email'); expect(`${r.lines.join()} ${r.text}`).not.toMatch(/\d+ found|Sent/); expect(r.answer).toMatch(/switched off|not connected/)
  r = await run(p, 'music', 'Play Tamil melody songs'); expect(r.answer).not.toMatch(/^Playing/); for (const o of r.ops.filter((x) => /library|music/i.test(x.text))) expect(o.ok).toBe(false)
  r = await run(p, 'note', 'Create a note about my project'); if (!/saved|created|added/i.test(r.answer)) r = await run(p, 'note-text', 'It starts in March'); expect((await rows(p, 'notes')).length).toBe(1); expect(r.text).toMatch(/Created your note/); expect(r.text).toContain('Confirmed the result')
  r = await run(p, 'automation', 'Every Sunday at 9 am show my weekly report and then play my favourite songs'); expect(r.lines.join()).toMatch(/steps? of/); expect(r.text).not.toMatch(/Created your automation/); expect((await rows(p, 'workflows')).length).toBe(0); r = await run(p, 'automation-yes', 'yes'); expect(r.text).toMatch(/Created your automation/); expect((await rows(p, 'workflows')).length).toBe(1)
})
test.describe('against a slow provider', () => {
  let server: Server; let url = ''; let mode: 'slow' | 'fail' = 'slow'
  test.use({ okErrors: [/Failed to load resource/] })
  test.beforeAll(async () => { server = createServer((q, res) => { const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }; if (q.method !== 'POST') { res.writeHead(204, H); res.end(); return } q.resume(); if (mode === 'fail') { res.writeHead(401, H); res.end('{}'); return } setTimeout(() => { res.writeHead(200, { ...H, 'Content-Type': 'text/event-stream' }); let i = 0; const t = setInterval(() => { if (++i > 12) { clearInterval(t); res.end('data: [DONE]\n\n'); return } res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `word${i} ` } }] })}\n\n`) }, 150); res.on('close', () => clearInterval(t)) }, 9500) }); await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` })
  test.afterAll(() => { server.closeAllConnections(); server.close() })
  test('waiting is told apart from writing; leaving the page and a second message change nothing', async ({ ready: p }) => {
    await setting(p, { agentOnlineEnabled: true, agentOnlineUrl: url, agentOnlineModel: 'm' }); await p.reload(); await full(p); await watch(p); await box(p).fill('Tell me about the history of lighthouses in Norway'); await box(p).press('Enter'); await expect(p.getByTestId('activity-line')).toContainText('Thinking about “'); await box(p).fill('second one'); await box(p).press('Enter'); await expect(p.getByTestId('user-message')).toHaveCount(1); await box(p).fill('')
    await p.evaluate(() => { location.hash = '#/notes' }); await p.waitForTimeout(500); await full(p); await expect(p.getByTestId('activity-line')).toContainText('Thinking about “'); await expect(p.getByTestId('activity-wait')).toContainText(/Still waiting for the answer/, { timeout: 12_000 }); await shot(p, '16-waiting'); await expect(p.getByTestId('activity-line')).toContainText('Writing the answer', { timeout: 6000 }); await expect(p.getByTestId('activity')).toHaveAttribute('data-stage', 'WRITING'); await expect(replies(p)).toHaveCount(1, { timeout: 8000 }); note('16-provider', { lines: await seen(p), operations: await did(p) }); expect((await did(p)).every((o) => o.ok)).toBe(true)
    await box(p).fill('And who built the first of them there?'); await box(p).press('Enter'); await expect(p.getByTestId('activity-line')).toContainText('Thinking about “'); await p.getByRole('button', { name: 'Stop', exact: true }).click(); await expect(p.getByTestId('activity')).toHaveCount(0); await expect(replies(p)).toHaveCount(2); await expect(bobo(p)).toContainText(/Stopped/)
    mode = 'fail'; await say(p, 'And how tall is the tallest one of them?'); const d = await did(p); note('16-failed', d); expect(d.some((o) => !o.ok && /API key/.test(o.error ?? ''))).toBe(true); expect(d.some((o) => o.ok && /answer/i.test(o.text))).toBe(false)
  })
})
test('2: web research counts what was really found and read', async ({ ready: p }) => {
  const site = (n: number) => ({ title: `Tool ${n} review`, url: `https://site${n}.example/tool`, snippet: `Tool ${n} is an AI tool for writing.` })
  await p.route('**/api/search?**', (r) => r.fulfill({ json: { configured: true, results: [site(1), site(2), site(3)] } })); await p.route('**/api/page?**', async (r) => { await new Promise((x) => setTimeout(x, 500)); return r.request().url().includes('site3') ? r.fulfill({ json: { state: 'failed', reason: 'No answer.' } }) : r.fulfill({ json: { state: 'ok', title: 'Review', text: 'AI tools compared. This AI tool costs 10 dollars a month and writes text for you. '.repeat(6) } }) })
  await research(p); await p.reload(); await full(p); const r = await run(p, 'web', 'Research the best AI tools for writing'); expect(r.text).toContain('Found 3 results'); expect(r.text).toContain('Read 2 of 3 sources'); expect(r.text).toContain('Compared 2 sources'); expect(r.lines.join()).not.toMatch(/Compar\w+ what 3/); await shot(p, '16-web')
})
