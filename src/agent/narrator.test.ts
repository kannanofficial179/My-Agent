import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { ALL_ACTIONS, ACTIONS } from './actions/registry'
import { beginTurn, cancelActivity, during, finished, setActivity, setPart, useActivity } from './activity'
import { countIn, delay, outcome, tell } from './narrator'
import { runAction } from './pipeline'

const s = () => useActivity.getState()
afterEach(() => { cancelActivity(); delete ACTIONS.createProbe; vi.useRealTimers() })
const probe = (run: () => Promise<{ ok: boolean; message: string; data?: unknown }>, verify?: () => boolean) => { ACTIONS.createProbe = { name: 'createProbe', group: 'application', description: 'probe', risk: 'low', schema: z.object({ title: z.string().optional() }), run, verify } }

describe('sentences', () => {
  it('every action of the app can be described, without generic words', () => {
    for (const a of ALL_ACTIONS) { const t = tell(a.name, {}); expect(t, a.name).toBeTruthy(); expect(t!.now, a.name).toMatch(/^[A-Z][a-z]+(?: \S+)+…$/); expect(t!.now, a.name).not.toMatch(/processing|working on your request|undefined| {2}|tool|action\b/i); expect(t!.now, a.name).not.toBe(t!.done) }
  })
  it.each([['createTask', { title: 'Buy milk' }, 'Creating your task “Buy milk”…'], ['searchNotes', { query: 'rain' }, 'Searching your notes for “rain”…'], ['getWeather', { city: 'Chennai' }, 'Checking the weather for “Chennai”…'], ['playMusic', { mode: 'search', query: 'Harris Jayaraj' }, 'Finding “Harris Jayaraj” in your library…'], ['addSongToPlaylist', {}, 'Adding the song to your playlist…'], ['navigateTo', { page: 'notes' }, 'Opening notes…'], ['checkNewMail', {}, 'Checking your new mail…'], ['pauseMusic', {}, 'Pausing your music…']])('%s', (n, p, want) => expect(tell(n, p)!.now).toBe(want))
  it('an action added tomorrow is described from its name', () => expect(tell('deleteShoppingList', { name: 'Diwali' })!.now).toBe('Deleting your shopping list “Diwali”…'))
  it('never shows the text of a note, an answer or a key', () => { const t = tell('createNote', { title: 'Ideas', body: 'my secret', apiKey: 'sk-1' })!; expect(JSON.stringify(t)).not.toMatch(/secret|sk-1/) })
  it('a count is only said when the result has one', () => { const t = tell('searchNotes', { query: 'rain' })!; expect(outcome(t, { ids: ['a', 'b'] })).toBe('Searched your notes for “rain”: 2 found'); expect(outcome(t, { count: 0 })).toMatch(/nothing found/); expect(outcome(t)).toBe('Searched your notes for “rain”'); expect(countIn({ a: [1], b: [2] })).toBeUndefined() })
  it('a long wait is blamed on the right place', () => { expect(delay('provider', 12, true)).toBe('Still waiting for the answer (12 seconds).'); expect(delay('web', 12, false)).toMatch(/offline/); expect(delay('device', 90, false)).toMatch(/this device \(1 min\)/) })
})
describe('events', () => {
  it('an action that works is kept with its verification', async () => {
    probe(async () => ({ ok: true, message: 'ok' }), () => true); const end = beginTurn('make it', 'c1'); await runAction('createProbe', { title: 'X' }); const [a, b] = s().operations; end()
    expect(a).toMatchObject({ operation_type: 'createProbe', stage: 'CREATING', status: 'done', conversation_id: 'c1', text: 'Created your probe “X”' }); expect(a.completed_at).toBeGreaterThanOrEqual(a.started_at); expect(b).toMatchObject({ stage: 'VERIFYING', status: 'done' }); expect(a.execution_id).toBe(b.execution_id); expect(a.operation_id).not.toBe(b.operation_id)
  })
  it.each([['fails', async () => ({ ok: false, message: 'No space left' })], ['throws', async () => { throw new Error('No space left') }]])('one that %s is never listed as done', async (_n, run) => { probe(run as never); beginTurn('make it'); await runAction('createProbe', {}); expect(finished()).toEqual([expect.objectContaining({ ok: false, error: 'No space left', text: 'Creating your probe…' })]) })
  it('one that can’t be confirmed says so', async () => { probe(async () => ({ ok: true, message: 'ok' }), () => false); beginTurn('make it'); await runAction('createProbe', {}); expect(finished().map((x) => x.ok)).toEqual([true, false]) })
  it('steps inside an operation follow each other; counting goes on in one line', async () => {
    beginTurn('research'); await during('Searching the web…', async () => { setActivity('Searching the web for “a”…', { type: 'q1', done: 'Searched for “a”' }); setActivity('Reading a.com…', { type: 'read', done: 'Opened 3 sources' }); setActivity('Read 1 of 3 sources. Now reading b.com…', { type: 'read' }); setPart(1 / 3); expect(s().operations).toHaveLength(3); setActivity('Comparing what 3 sources say…', { type: 'cmp', stage: 'COMPARING' }) }, { done: 'Searched the web' })
    expect(finished().map((x) => x.text)).toEqual(['Searched for “a”', 'Opened 3 sources', 'Comparing what 3 sources say']); expect(s().part).toBeNull()
  })
  it('late work of an old request can’t touch the new one', async () => {
    let go!: () => void; const first = beginTurn('one'); const slow = during('Reading a…', () => new Promise<void>((r) => { go = r })); cancelActivity(); expect(s().operations[0]).toMatchObject({ status: 'failed', error: 'Stopped' }); beginTurn('two'); go(); await slow; first(); expect(s().operations).toEqual([]); expect(s().text).not.toBeNull()
  })
})
