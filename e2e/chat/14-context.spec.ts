/** Does Bobo follow a conversation? Every message is typed into the real chat. This half runs without any AI provider. */
import type { Page } from '@playwright/test'
import { add, bobo, box, expect, fresh, full, items, made, note, replies, rows, say, setting, shot, test } from './kit'

const NOT_LOST = /search Wikipedia|didn’t quite get|Sorry if that wasn’t clear|couldn’t find that in/
async function talk(p: Page, steps: [string, RegExp, ...string[]][], name: string) {
  const log: { said: string; expected: string; got: string }[] = []
  for (const [t, want, ...files] of steps) { const got = await say(p, t, ...files); log.push({ said: t, expected: String(want), got }); note(name, log); expect(got, `after “${t}”`).toMatch(want); expect(got, `after “${t}”`).not.toMatch(NOT_LOST) }
  return log
}
test('A: a natural conversation', async ({ ready: p }) => {
  await full(p)
  await talk(p, [['Explain AI File Intelligence.', /lets you add a file/], ['What are its advantages?', /Saves reading time[\s\S]*Private by default/], ['Give me an example.', /example of AI File Intelligence/], ['Is it free?', /^Yes, it is free/], ['What about offline?', /works offline/], ['Explain the second advantage.', /Number 2 is Answers show their source/], ['Make it simpler.', /Simply put: Every answer names the page/], ['Why?', /matters because a wrong date/], ['What about its disadvantages?', /limits[\s\S]*30 MB/]], '14-A'); await shot(p, '14-A')
})
test('B: points of a list', async ({ ready: p }) => {
  await full(p)
  await talk(p, [['Give me five advantages of AI File Intelligence.', /5 main advantages/], ['Explain the third one.', /Number 3 is Reads many kinds of files/], ['Why does it matter?', /Reads many kinds of files” matters because/], ['Give an example of the third advantage.', /reads many kinds of files: You compare/], ['the previous one', /Number 2 is/], ['explain the ninth one', /has 5 points\. Which one/]], '14-B'); await shot(p, '14-B')
})
test('C: other parts of the app in between', async ({ ready: p }) => {
  await full(p); await talk(p, [['Explain AI File Intelligence', /lets you add a file/], ['What are its advantages?', /Saves reading time/]], '14-C1')
  for (const h of ['#/notes', '#/games', '#/']) { await p.evaluate((x) => { location.hash = x }, h); await p.waitForTimeout(400) }
  await full(p); await talk(p, [['Explain the second advantage', /Number 2 is Answers/], ['add task buy milk', /Buy milk/i], ['Is it free?', /Files are read on your own device/]], '14-C2')
})
test('D: after a refresh', async ({ ready: p }) => {
  await full(p); await talk(p, [['Explain AI File Intelligence', /lets you add/], ['What are its advantages?', /Saves reading time/]], '14-D1'); await p.reload(); await full(p); await expect(replies(p)).toHaveCount(2)
  await talk(p, [['Explain the third one', /Number 3 is Reads many/], ['Is it free?', /^Yes, it is free/]], '14-D2')
})
test('D: from the messages alone, when nothing else was kept', async ({ ready: p }) => {
  await full(p); await talk(p, [['Explain AI File Intelligence', /lets you add/], ['What are its advantages?', /Saves reading time/]], '14-D3')
  await p.evaluate(() => new Promise<void>((res, rej) => { const o = indexedDB.open('grandmaster-ai'); o.onsuccess = () => { const d = o.result; const names = [...d.objectStoreNames].filter((n) => /context/i.test(n)); if (!names.length) { d.close(); res(); return } const t = d.transaction(names, 'readwrite'); for (const n of names) t.objectStore(n).clear(); t.oncomplete = () => { d.close(); res() }; t.onerror = () => rej(t.error) } })); await p.reload(); await full(p)
  await talk(p, [['Explain the second one', /Number 2 is Answers/]], '14-D4')
})
test('E: changing the subject and coming back; two chats stay apart', async ({ ready: p }) => {
  await full(p)
  await talk(p, [['Explain AI File Intelligence', /lets you add/], ['What are its advantages?', /Saves reading time/], ['What are music recommendations?', /Hobbay’s player/], ['What are its advantages?', /Picks by mood/], ['Go back to AI File Intelligence', /Back to AI File Intelligence/], ['Does it work offline?', /reading text in pictures/], ['Compare both', /Music in Hobbay[\s\S]*Best thing/], ['is it free?', /Do you mean .* or /], ['Music', /no paid plan/]], '14-E'); await shot(p, '14-E')
  await fresh(p); await talk(p, [['Explain Budget Manager', /keeps a budget/], ['What are its advantages?', /Splits shared costs/]], '14-E2'); await items(p).getByText(/Explain AI File/).first().click(); await expect(replies(p)).toHaveCount(9); await talk(p, [['Explain the first advantage of AI File Intelligence', /Saves reading time/]], '14-E3')
  await items(p).getByText(/Explain Budget/).first().click(); await expect(replies(p)).toHaveCount(2); await talk(p, [['Explain the second one', /Number 2 is Shows what is left/]], '14-E4')
})
test('F: English, Thanglish, Tamil and back', async ({ ready: p }) => {
  await full(p)
  await talk(p, [['Explain AI File Intelligence', /lets you add/], ['idhoda advantages enna?', /Saves reading time/], ['rendavadhu explain pannu', /Number 2 is Answers/], ['idhu free ah?', /it is free/], ['internet illama work aaguma?', /works offline/], ['தமிழில் விளக்கு', /கோப்பை இந்த அரட்டையில்/], ['இதன் நன்மைகள் என்ன?', /படிக்கும் நேரம் குறையும்/], ['Now in English, give me an example', /Here is an example of AI File Intelligence/]], '14-F'); await shot(p, '14-F')
})
test('G: 36 exchanges, and what was said first is still known', async ({ ready: p }) => {
  test.setTimeout(120_000); await full(p); await talk(p, [['Explain AI File Intelligence', /lets you add/], ['We decided to call the project Blue Heron.', /./]], '14-G1')
  const about = ['Chess in Hobbay', 'Budget Manager', 'automations', 'focus sessions', 'Bobo features', 'AI File Intelligence']; for (const a of about) { for (const q of [`What is ${a}?`, 'What are its advantages?', 'Explain the second one', 'Is it free?', 'What about offline?']) expect(await say(p, q), `${a}: ${q}`).not.toMatch(NOT_LOST) }
  await talk(p, [['What did we decide to call the project?', /Blue Heron/], ['What are its advantages?', /Saves reading time/], ['Go back to Chess in Hobbay', /Back to Chess/], ['Why?', /matters because/]], '14-G2')
  const m = await rows<{ role: string }>(p, 'messages'); expect(m.filter((x) => x.role === 'user').length).toBe(36); expect(m.filter((x) => x.role === 'assistant').length).toBe(36)
})
test('H: files, without naming them again', async ({ ready: p }) => {
  await full(p)
  await talk(p, [['Could you please explain me', /Project Lotus[\s\S]*15 March 2027/, 'Project_Report_A.pdf'], ['What is the deadline?', /15 March 2027/], ['Who is responsible for it?', /Priya Raman/], ['Is AI File Intelligence free?', /it is free/], ['Compare this with the previous one', /30 April 2027/, 'Project_Report_B.pdf'], ['Explain the second difference', /480,000|525,000|Priya|April/], ['Summarise everything we discussed so far', /Project_Report_A[\s\S]*Project_Report_B/]], '14-H'); await shot(p, '14-H')
})
test('the two screenshots: “explain me” with a PDF, and “retry” after a document was made', async ({ ready: p }) => {
  await full(p); await say(p, 'Create a presentation about cartoons'); expect(await say(p, 'add an introduction')).toMatch(/What should|introduc/i)
  const a = await say(p, 'Could you please explain me', 'Project_Report_A.pdf'); expect(a).toMatch(/Project Lotus/); expect(a).not.toMatch(/couldn’t find that/)
  const b = await say(p, 'retry'); note('14-retry', [a, b]); expect(b).toMatch(/Project Lotus/); expect(b).not.toMatch(/Introduction|version/); await shot(p, '14-retry')
  const f = (await rows<{ origin: string; version?: number; spec?: unknown }>(p, 'chatFiles').catch(() => [])).filter((x) => x.origin === 'generated'); expect(JSON.stringify(f)).not.toMatch(/retry/i)
})
test('the third screenshot: “good need another colour”', async ({ ready: p }) => {
  await full(p); await say(p, 'Create an Excel spreadsheet with sample expense data'); await talk(p, [['good need another colour', /version 2: it is blue now/], ['make it green', /version 3: it is green now/], ['make it nicer', /not sure what to change in Sample_expenses/]], '14-colour')
  await made(p).getByRole('button', { name: 'Preview' }).click(); const pv = p.getByTestId('file-preview'); await expect(pv.locator('[data-colour=green]')).toBeVisible(); expect(await pv.locator('th').first().evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(221, 240, 226)'); await p.waitForTimeout(700); await shot(p, '14-colour')
})
test('I: Stop, retry and go on', async ({ ready: p }) => {
  await full(p); await say(p, 'Explain AI File Intelligence'); await box(p).fill('What are its advantages?'); await p.getByLabel('Send message').click(); await p.getByRole('button', { name: 'Stop', exact: true }).click({ timeout: 1500 }).catch(() => undefined); await expect(p.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  const n = await replies(p).count(); expect(n).toBe(2); expect(await say(p, 'retry')).toMatch(/Saves reading time/); expect(await say(p, 'Explain the second one')).toMatch(/Number 2 is Answers/); await expect(p.getByTestId('user-message')).toHaveCount(4)
  // two presses in the same moment
  await box(p).fill('Is it free?'); await p.evaluate(() => { const b = document.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!; b.click(); b.click() }); await expect(bobo(p)).toContainText('it is free'); await expect(p.getByTestId('user-message')).toHaveCount(5)
})
test('with history off, the chat still follows', async ({ ready: p }) => {
  await full(p); await setting(p, { agentHistory: false }); await p.reload(); await full(p); await talk(p, [['Explain AI File Intelligence', /lets you add/], ['What are its advantages?', /Saves/], ['Explain the last one', /Private by default/]], '14-off'); void add
})
