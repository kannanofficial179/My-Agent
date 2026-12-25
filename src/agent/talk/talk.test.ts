import 'fake-indexeddb/auto'
import { put } from '@/files/testkit'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useChat } from '../ui/chatStore'
import { digest, isSmall } from '../chatContext'
import { loadContext, patchContext } from '../context'
import { asMessages, systemPrompt, talkPrompt } from '../llm'
import { rebuild, after, listIn, factsIn } from './state'
import { read } from './resolve'
import { featureById } from './features'
import { colourAsk, nextColour, paint } from '@/files/create/colour'
import { render } from '@/files/create'
import { bareAsk, readAsk } from '@/files/request'
import type { ChatMessage } from '@/db/types'

const chat = () => useChat.getState(); const say = async (t: string) => (await chat().send(t))?.text ?? '(none)'
const FILES = { title: 'AI File Intelligence', id: 'files', by: 'feature' as const }
const on = after(after(undefined, 'Explain AI File Intelligence', { text: 'It reads files.', topic: FILES, aspect: 'what' }), 'What are its advantages?', { text: '1. One\n2. Two\n3. Three', topic: FILES, aspect: 'good' })
beforeEach(async () => { await chat().newChat() })

describe('what a message leans on', () => {
  it.each([['What are its advantages?', 'good'], ['What about its disadvantages?', 'bad'], ['Is it free?', 'free'], ['What about offline?', 'offline'], ['Make it simpler.', 'simple'], ['shorter please', 'short'], ['Why?', 'why'], ['How?', 'how'], ['Continue', 'more'], ['Explain more', 'more'], ['Give me an example', 'example'], ['compare both', 'compare'],
    ['idhoda advantages enna?', 'good'], ['idhu free ah?', 'free'], ['internet illama work aaguma?', 'offline'], ['oru example kudu', 'example'], ['innum sollu', 'more'], ['simple ah sollu', 'simple'], ['yen?', 'why'],
    ['இதன் நன்மைகள் என்ன?', 'good'], ['இது இலவசமா?', 'free'], ['ஒரு உதாரணம் கொடு', 'example'], ['ஏன்?', 'why'], ['தமிழில் விளக்கு', 'what'], ['சுருக்கமாக சொல்லு', 'short']])('%s', (t, aspect) => { const a = read(t, on); expect(a.follow).toBe(true); expect(a.aspect).toBe(aspect) })
  it.each([['Explain the second advantage', 2], ['the third one', 3], ['last one', -1], ['2', 2], ['rendavadhu explain pannu', 2], ['மூன்றாவது என்ன?', 3]])('%s points at an item', (t, n) => expect(read(t, on).n).toBe(n))
  it.each(['What is photosynthesis?', 'Why is the sky blue?', 'Add task buy milk', 'Play a song', 'Is parking free in Chennai?', 'open notes', 'Give me an example of a metaphor'])('%s stands on its own', (t) => expect(read(t, on).follow).toBe(false))
  it('leans on nothing when nothing was said', () => expect(read('What are its advantages?').follow).toBe(false))
})
describe('the state of a conversation', () => {
  const m = (role: 'user' | 'assistant', text: string, x: Partial<ChatMessage> = {}): ChatMessage => ({ id: text, conversationId: 'c', role, text, at: 0, ...x })
  it('is the same when worked out from the messages alone', () => {
    const t = rebuild([m('user', 'Explain AI File Intelligence'), m('assistant', 'It reads files.', { topic: FILES, aspect: 'what', source: 'knowledge' }), m('user', 'What are its advantages?'), m('assistant', '1. One\n2. Two\n3. Three', { topic: FILES, aspect: 'good', source: 'knowledge' })])!
    expect({ topic: t.topic, lists: t.lists, aspect: t.aspect, covered: t.covered, question: t.question }).toEqual({ topic: on.topic, lists: on.lists, aspect: on.aspect, covered: on.covered, question: on.question })
  })
  it('a failure changes the question but not the subject', () => { const t = after(on, 'Is it free?', { text: 'No connection', ok: false }); expect(t.topic).toEqual(FILES); expect(t.question).toBe('Is it free?'); expect(t.answer).toBe(on.answer); expect(on.question).toBe('What are its advantages?') })
  it('keeps lists in order and facts word for word', () => { expect(listIn('Two:\n\n1. A\n2. **B**\n\nDone')).toEqual(['A', 'B']); expect(factsIn('We decided to call it Blue Heron. What is next?')).toEqual(['We decided to call it Blue Heron.']) })
})
describe('what a provider is sent', () => {
  const m = (role: 'user' | 'assistant', text: string) => ({ m: { id: text, conversationId: 'c', role, text, at: 0 } as ChatMessage, text })
  it('takes turns, starts with the person and loses nothing', () => { const x = asMessages('S', [{ role: 'assistant', content: 'old' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b' }, { role: 'assistant', content: 'c' }], 'd'); expect(x.map((y) => [y.role, y.content])).toEqual([['system', 'S'], ['user', 'a\n\nb'], ['assistant', 'c'], ['user', 'd']]) })
  it('older messages are shortened, found again, and what is missing is admitted', () => {
    const l = Array.from({ length: 60 }, (_, i) => [m('user', i === 3 ? 'The otter project is called Blue Heron' : `Question ${i} ${'x '.repeat(80)}`), m('assistant', `Answer ${i} ${'y '.repeat(80)}`)]).flat(); const d = digest(l, 'What was the otter project called?', 1200)
    expect(d.length).toBeLessThan(2000); expect(d).toContain('Blue Heron'); expect(d).toMatch(/the \d+ oldest are not listed/)
  })
  it('a small model isn’t sent every tool', () => { const all = systemPrompt(new Date(), '/'), few = systemPrompt(new Date(), '/', 'remind me to call'); expect(few.length).toBeLessThan(all.length / 3); expect(few).toContain('createReminder'); expect(talkPrompt(new Date()).length).toBeLessThan(2000); expect(isSmall('x', 'http://localhost:11434/v1')).toBe(true); expect(isSmall('gpt-4o', 'https://api.openai.com/v1')).toBe(false) })
})
describe('the real chat', () => {
  it('follows points, subjects and going back', async () => {
    await say('Explain AI File Intelligence'); expect(await say('What are its advantages?')).toContain('Saves reading time'); expect(await say('Explain the second advantage')).toMatch(/^Number 2/); expect(await say('Why?')).toContain('matters because')
    await say('What are music recommendations?'); expect(await say('What are its advantages?')).toContain('Picks by mood'); await say('Go back to AI File Intelligence'); expect(await say('is it free?')).toContain('your own device'); expect(await say('Explain the first advantage of AI File Intelligence')).toContain('Saves reading time')
  })
  it('two chats keep their own subject, and an edited chat forgets what was cut', async () => {
    await say('Explain AI File Intelligence'); const a = chat().conversationId!; await chat().newChat(); await say('Explain Budget Manager'); await chat().openConversation(a); expect(await say('What are its advantages?')).toContain('Saves reading time')
    const first = chat().messages.find((x) => x.role === 'user')!; await chat().resend(first.id, 'Explain Budget Manager'); expect(await say('What are its advantages?')).toContain('Splits shared costs')
  })
  it('a chat whose state is gone picks up from its messages', async () => { await say('Explain AI File Intelligence'); await say('What are its advantages?'); await patchContext({ talk: undefined }); expect(await say('Explain the third one')).toContain('Reads many kinds'); expect((await loadContext()).talk?.topic?.id).toBe('files') })
  it('says so instead of inventing a reason', async () => { await say('What is photosynthesis?'); const r = await say('What are its advantages?'); expect(r).toContain('don’t cover'); expect(r).toContain('Photosynthesis advantages') })
  it('never repeats an action on “retry”', async () => { await say('add task buy milk'); expect(await say('retry')).toMatch(/already finished/) })
  it('“explain me” with a file explains the file, and “retry” does it again', async () => {
    await say('Create a presentation about cartoons'); await say('add an introduction'); await put(chat().conversationId!, 'Project_Report_A.pdf'); const r = await say('Could you please explain me'); expect(r).toContain('Project Lotus'); expect(await say('retry')).toContain('Project Lotus')
  }, 20_000)
  it('“good need another colour” recolours the file just made', async () => { await say('Create an Excel spreadsheet with sample expense data'); expect(await say('good need another colour')).toMatch(/version 2.*blue now/); expect(await say('vera colour venum')).toMatch(/version 3.*green now/); expect(await say('switch to dark mode')).toMatch(/dark mode/i) })
})
describe('asking and colours', () => {
  it('a list in words is not a document', () => { expect(readAsk('Give me five advantages of AI File Intelligence').kind).not.toBe('create'); expect(readAsk('Give me a Word document').kind).toBe('create'); expect(readAsk('Give me the advantages as a Word document').kind).toBe('create'); expect(bareAsk('Could you please explain me')).toBe(true); expect(bareAsk('explain the deadline')).toBe(false) })
  it('knows a colour wish from other words', () => { expect(colourAsk('good need another colour')).toEqual({ to: undefined, other: true }); expect(colourAsk('make it blue')?.to).toBe('blue'); for (const t of ['change the theme colour', 'What colour is the sky?', 'The green energy report covers wind, sun and water power in detail']) expect(colourAsk(t)).toBeNull() })
  it('paints decoration, never words', async () => { const s = { title: 'T', colour: 'blue', markdown: '# T\n\nCode F1E9D8 stays' }; expect(paint('<a fill="F1E9D8" rgb="FFF1E9D8">F1E9D8</a>', s)).toBe('<a fill="DCE8F7" rgb="FFDCE8F7">F1E9D8</a>'); expect(nextColour(s, [undefined]).id).toBe('green'); for (const f of ['docx', 'pptx', 'pdf'] as const) expect((await render(s, f)).size).toBeGreaterThan(500) })
  it('every feature has what a conversation needs', () => { for (const id of ['files', 'music', 'chess', 'planner', 'automations', 'budget', 'focus', 'bobo']) expect(featureById(id)!.good.length).toBeGreaterThanOrEqual(3); void vi })
})
