import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { useChat } from '@/agent/ui/chatStore'
import { buildContext } from '@/agent/chatContext'
import { useApp } from '@/store/app'
import { useAuth } from '@/lib/auth'
import { FORMAT_NAME, render } from './create'
import { outline, revise, sampleExpenses } from './create/report'
import { read } from './extract/read'
import { identify } from './extract'
import { readAsk } from './request'
import { allFiles, blobOf, filesOf, getFile, patchFile, putFile, removeFile } from './storage'
import { bytesOf, docOf, put } from './testkit'
import { newConversation } from '@/agent/storage'
import * as A from './analyse'
import type { ChatFile, Format } from './types'

const chat = () => useChat.getState(); const none = { findings: [], files: [] }
beforeEach(async () => { await useApp.getState().reload(); await chat().clearHistory() })
const row = (x: Partial<ChatFile>): ChatFile => ({ id: 'a', conversationId: 'c', origin: 'upload', name: 'a.txt', mime: 'text/plain', size: 3, kind: 'txt', hash: 'h1', status: 'ready', at: 1, ...x })

describe('what a file is', () => {
  it('goes by the contents, not the name', () => {
    expect(identify('x.pdf', bytesOf('Project_Report_A.pdf')).kind).toBe('pdf'); expect(() => identify('x.pdf', new TextEncoder().encode('hello'))).toThrow(/contents aren’t/); expect(() => identify('run.exe', bytesOf('Program.exe'))).toThrow(/\.exe/); expect(() => identify('a.txt', new Uint8Array())).toThrow(/empty/)
  })
  it('a damaged document is refused with a reason', () => { expect(() => read('docx', bytesOf('Broken.docx'), 'Broken.docx')).toThrow(/damaged|incomplete/) })
})
describe('making files', () => {
  it.each(['docx', 'xlsx', 'csv', 'pptx', 'txt', 'md', 'pdf'] as Format[])('%s can be read back', async (f) => {
    const sheet = f === 'xlsx' || f === 'csv'; const b = await render(sheet ? sampleExpenses() : outline('Plan அட்டவணை'), f); expect(b.size).toBeGreaterThan(20); expect(FORMAT_NAME[f]).toBeTruthy(); const bytes = new Uint8Array(await b.arrayBuffer())
    if (f === 'pdf') { expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe('%PDF-'); return }
    const c = read(f, bytes, `x.${f}`); expect(JSON.stringify(c)).toContain(sheet ? 'Electricity' : 'அட்டவணை')
  })
  it('a change that needs words asks for them instead of inventing', () => { expect(revise(outline('Plan'), 'Add an introduction', none)).toMatchObject({ want: 'text', about: 'Introduction' }); const r = revise(outline('Plan'), 'Add an introduction: Hello there.', none); expect(r && 'spec' in r && r.spec.markdown).toContain('Hello there.') })
})
describe('understanding requests', () => {
  it.each([['இந்த PDF-ஐ சுருக்கமாக சொல்லு.', 'summary'], ['Indha file la important dates enna?', 'dates'], ['Previous document oda compare pannu.', 'compare'], ['Andha second point explain pannu.', 'explain'], ['Idha PDF ah create pannu.', 'create'], ['Generate the final version.', 'revise'], ['Which document has the later deadline?', 'which'], ['Who is responsible for completing it?', 'who']])('%s', (t, kind) => { expect(readAsk(t).kind).toBe(kind) })
  it('says so when a document doesn’t hold the answer', async () => { expect(A.answer([await docOf('Library_Plan.docx')], 'What does it say about parking fees?').found).toBe(false) })
})
describe('keeping files', () => {
  it('two chats share one copy, which goes with the last of them', async () => {
    const b = new Blob(['abc']); await putFile(row({}), b); await putFile(row({ id: 'b', conversationId: 'd' }), b); await removeFile('a'); expect(await blobOf({ hash: 'h1' })).toBeTruthy(); await removeFile('b'); expect(await blobOf({ hash: 'h1' })).toBeUndefined()
  })
  it('sending and finishing a read at the same moment keep both changes', async () => { await putFile(row({ status: 'reading' })); await Promise.all([patchFile('a', { messageId: 'm' }), patchFile('a', { status: 'ready' })]); expect(await getFile('a')).toMatchObject({ messageId: 'm', status: 'ready' }); await removeFile('a'); expect(await patchFile('a', { status: 'ready' })).toBeUndefined(); expect(await getFile('a')).toBeUndefined() })
  it('another account’s files stay hidden', async () => { await putFile(row({ id: 'z', owner: 'someone' })); expect(await getFile('z')).toBeUndefined(); expect(await filesOf('c')).toEqual([]); expect((await allFiles()).map((f) => f.id)).not.toContain('z'); useAuth.setState({ user: { uid: 'someone' } as never }); expect(await getFile('z')).toBeTruthy(); useAuth.setState({ user: null as never }); await removeFile('z') })
})
describe('what a provider is sent', () => {
  it('a file that was left out goes nowhere, not even inside an earlier reply', async () => {
    await useApp.getState().patchSettings({ agentOnlineEnabled: true, agentOnlineUrl: 'https://ai.example/v1', agentShareFiles: true }); const id = (await newConversation('Garden')).id; await put(id, 'Garden_Notes.txt'); await chat().openConversation(id); await chat().send('Summarise this document'); const f = (await filesOf(id))[0]
    let c = await buildContext(id, 'roses'); expect(c.about).toMatch(/roses/); expect(JSON.stringify(c.history)).toMatch(/roses/); expect(c.sent).toEqual([f.id])
    await chat().toggleOut(`file:${f.id}`); c = await buildContext(id, 'roses'); expect(JSON.stringify([c.about, c.history])).not.toMatch(/roses|ferns/i); expect(c.held).toBe(1); expect(c.sent).toEqual([]); expect(await getFile(f.id)).toBeTruthy()
    await useApp.getState().patchSettings({ agentOnlineEnabled: false, agentShareFiles: false })
  })
})
