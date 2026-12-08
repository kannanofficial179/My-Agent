import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { acceptToken, loadZoho, patchZoho } from '@/plugins/zoho'
import { dropContextCache, loadContext, patchContext } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import { listMemories, deleteMemory, updateMemory } from './memory'
import { capabilityOf } from './followUp'

const say = (t: string) => handleMessage(t)
let calls: string[] = []
const mailbox = () => vi.stubGlobal('fetch', vi.fn(async (url: string) => { calls.push(String(url)); return new Response(JSON.stringify({ data: [{ accountId: '1', primaryEmailAddress: 'me@example.com', messageId: '9', sender: 'Divya', fromAddress: 'divya@example.com', subject: 'Website review', receivedTime: String(Date.now()) }] }), { status: 200 }) }))

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); setPreprocessor(null); window.location.hash = '#/'; localStorage.clear(); vi.unstubAllGlobals(); calls = []
  await useApp.getState().reload(); await usePA.getState().load()
  patchZoho({ enabled: true })
})

describe('an unfinished request', () => {
  it('survives a refresh, runs after the plugin is connected, and runs only once', async () => {
    const first = await say('Check my mail'); expect(first.ok).toBe(false)
    expect((await loadContext()).pending).toMatchObject({ request: 'Check my mail', capability: 'zoho' })
    const still = await say('try again'); expect(still.text).toMatch(/still have your request/)
    dropContextCache()                                   // a page refresh
    acceptToken('t', 3600); mailbox()
    const r = await say('Try again'); expect(r.text).toMatch(/Website review/)
    expect((await loadContext()).pending).toBeUndefined()
    const n = calls.length; const again = await say('try again'); expect(again.text).toMatch(/already finished/); expect(calls.length).toBe(n)
  })
  it.each(['Continue', 'Do it now', 'Zoho connected', 'Use the plugin I just connected'])('"%s" resumes it', async (phrase) => {
    await say('Check my mail'); acceptToken('t', 3600); mailbox()
    expect((await say(phrase)).text).toMatch(/Website review/)
  })
  it('an expired sign-in is reported again instead of pretending', async () => {
    await say('Check my mail'); acceptToken('t', -10); mailbox()
    const r = await say('try again'); expect(r.ok).toBe(false); expect(r.text).toMatch(/sign in again|isn’t connected/); expect(calls).toEqual([])
  })
  it('is kept while other things happen, can be cancelled, and expires', async () => {
    await say('Check my mail'); await say('create a note called shopping'); expect((await loadContext()).pending?.action).toBe('checkNewMail')
    await say('cancel that'); expect((await loadContext()).pending).toBeUndefined()
    await say('Check my mail'); await patchContext({ pending: { ...(await loadContext()).pending!, at: Date.now() - 25 * 3600_000 } })
    expect((await say('try again')).text).not.toMatch(/Website/); expect((await loadContext()).pending).toBeUndefined()
  })
  it('knows which plugin each action needs', () => {
    expect(capabilityOf('checkGmail', {})).toBe('google'); expect(capabilityOf('readPlugin', { plugin: 'github' })).toBe('github'); expect(capabilityOf('createNote', {})).toBeUndefined()
  })
})

describe('long-lasting Zoho sign-in', () => {
  const server = (refresh: number) => vi.stubGlobal('fetch', vi.fn(async (url: string, o?: RequestInit) => {
    calls.push(String(url))
    if (String(url).endsWith('api/zoho-token') && o?.method === 'POST') return new Response(JSON.stringify(refresh === 200 ? { access_token: 'new', expires_in: 3600 } : { error: 'invalid_code' }), { status: refresh })
    return new Response(JSON.stringify({ data: [{ accountId: '1', messageId: '9', sender: 'Divya', subject: 'Website review', receivedTime: String(Date.now()) }] }), { status: 200 })
  }))
  it('renews an expired access token by itself', async () => {
    patchZoho({ token: 'old', refreshToken: 'keep', expiresAt: Date.now() - 40 * 24 * 3600_000 }); server(200)
    expect((await say('Check my mail')).text).toMatch(/Website review/); expect(calls[0]).toMatch(/zoho-token/); expect(loadZoho().token).toBe('new')
  })
  it('asks to sign in again only when Zoho refuses the refresh', async () => {
    patchZoho({ token: 'old', refreshToken: 'revoked', expiresAt: 0 }); server(401)
    expect((await say('Check my mail')).text).toMatch(/expired/); expect(loadZoho().refreshToken).toBeUndefined()
  })
})

describe('follow-ups and memory', () => {
  it('"tomorrow morning" is the time of the reminder being made, not its text', async () => {
    await say('Create a reminder'); const r = await say('tomorrow morning'); expect(r.text).toMatch(/remind you about/i)
  })
  it('"add this to my notes" saves the last answer', async () => {
    await say('what is 12 * 12'); await say('add this to my notes'); expect(usePA.getState().notes[0]?.body).toMatch(/144/)
  })
  it('saves, edits and deletes a memory, and refuses secrets', async () => {
    const r = await say('remember that I prefer Hindi songs'); expect(r.text).toMatch(/Memory updated/)
    const [m] = await listMemories(); expect(m.value).toMatch(/Hindi/i)
    await updateMemory(m.id, { value: 'I prefer Tamil songs' }); expect((await listMemories())[0].value).toMatch(/Tamil/)
    await deleteMemory(m.id); expect(await listMemories()).toEqual([])
    await say('remember that my password is hunter2'); expect(await listMemories()).toEqual([])
  })
})
