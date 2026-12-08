import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { useAuth } from '@/lib/auth'
import { dropContextCache, loadContext } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import { listMemories, putMemory } from './memory'
import * as memory from './memory'
import { extract } from './personalMemory'

const say = async (t: string) => (await handleMessage(t)).text
const reopen = async () => { await closeDb(); dropContextCache(); await useApp.getState().reload() }

beforeEach(async () => {
  vi.restoreAllMocks()
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); setPreprocessor(null); window.location.hash = '#/'; localStorage.clear(); useAuth.setState({ user: null })
  await useApp.getState().reload(); await usePA.getState().load()
})

describe('personal memory', () => {
  it('remembers a colour across a restart and updates it on correction', async () => {
    expect(await say('I love blue colour. It’s my favourite colour.')).toMatch(/remember/)
    await reopen()
    expect(await say('What is my favourite colour?')).toMatch(/blue/)
    expect(await say('What colour do I like most?')).toMatch(/blue/)
    expect(await say('Actually, black is my favourite colour now')).toMatch(/black.*blue/)
    await reopen()
    expect(await say('What is my favorite color?')).toMatch(/is black/)
    expect(await say('What was my previous favourite colour')).toMatch(/blue/)
  })
  it('recalls devices, likes and dislikes; a change of mind replaces the old one', async () => {
    await say('I use a Lenovo laptop'); expect(await say('Which laptop do I have?')).toMatch(/lenovo/)
    await say('I don’t like horror movies'); expect(await say('Do I like horror')).not.toMatch(/^Yes/)
    await say('I like cricket'); await say('I hate cricket')
    expect((await listMemories()).filter((m) => /cricket/.test(m.key)).map((m) => m.key)).toEqual(['dislikes cricket'])
  })
  it('forgets on request', async () => {
    await say('My favourite colour is blue'); await say('forget my favourite colour')
    expect(await say('What is my favourite colour?')).toMatch(/haven’t told me/)
  })
  it('does not save questions, guesses, commands or secrets, and asks first for private things', async () => {
    for (const t of ['maybe I like jazz', 'do you like blue', 'play my favourite songs', 'I love this song']) expect(extract(t), t).toBeNull()
    await say('My password is hunter2'); expect(await listMemories()).toEqual([])
    expect(await say('My salary is 50000')).toMatch(/private/); expect(await listMemories()).toEqual([])
    await say('no'); expect(await listMemories()).toEqual([])
  })
  it('temporary information expires', async () => {
    await putMemory({ kind: 'temporary', key: 'upcoming: x', value: 'meeting', source: 'learned', expiresAt: Date.now() - 1 })
    expect(await listMemories()).toEqual([])
  })
  it('one account never sees another’s memories', async () => {
    useAuth.setState({ user: { uid: 'a', name: 'A', email: '' } }); await say('My favourite colour is blue')
    useAuth.setState({ user: { uid: 'b', name: 'B', email: '' } }); expect(await listMemories()).toEqual([])
    await say('My favourite colour is red'); useAuth.setState({ user: { uid: 'a', name: 'A', email: '' } })
    expect(await say('What is my favourite colour?')).toMatch(/blue/)
  })
  it('never claims to remember when saving fails', async () => {
    vi.spyOn(memory, 'putMemory').mockRejectedValue(new Error('quota'))
    expect(await say('My favourite colour is blue')).toMatch(/couldn’t save/)
  })
  it('the movie chat keeps its subject, and memory shortens it', async () => {
    expect(await say('I want to watch a movie')).toMatch(/type of movie/)
    expect(await say('Comedy')).toMatch(/Tamil or English/)
    await say('Tamil'); expect((await loadContext()).watch).toBeUndefined()
    await say('I prefer Tamil movies'); await say('I like comedy movies')
    expect(await say('suggest a movie')).not.toMatch(/type of movie|Tamil or English/)
  })
  it('a preference for short answers changes the setting', async () => {
    await say('I prefer short answers'); expect(useApp.getState().settings.replyStyle).toBe('brief')
  })
})
