import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '@/db/db'
import type { Playlist, Task as Todo, Track } from '@/db/types'
import { dropContextCache } from '@/agent/context'
import { handleMessage } from '@/agent/dialogue'
import { parseAudit } from '@/agent/nlp/audit'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { CHECKS } from './checks'
import { ALL_GOOD, approve, cancel, execute, forgetAudits, getAudit, history, loadAudits, runAudit, selectAll, setChecks, toggle, undoLast, useAudit } from './engine'
import { clearErrors, noteError } from './errors'
import type { Check, Found } from './types'

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); forgetAudits(); setChecks()
  localStorage.clear(); window.location.hash = '#/'
  await useApp.getState().reload(); await usePA.getState().load()
})

const track = (id: string, over: Partial<Track> = {}): Track => ({ id, kind: 'youtube', title: `Song ${id}`, ytVideoId: `vid-${id}`, url: 'u', addedAt: 1, favourite: false, playCount: 0, ...over })
const list = (id: string, trackIds: string[], over: Partial<Playlist> = {}): Playlist => ({ id, name: `List ${id}`, trackIds, favourite: false, createdAt: 1, updatedAt: 1, ...over })
const put = async (store: 'tracks' | 'playlists' | 'tasks' | 'workflows' | 'messages' | 'daily' | 'events' | 'videoCollections', row: unknown) => { await (await getDb()).put(store, row as never) }
const brokenTask = { id: 'k1', title: 'Pay rent', priority: 'urgent', deadline: false, done: false, createdAt: 1 } as unknown as Todo
const ids = async () => (await runAudit()).tasks.map((t) => t.id)
const status = (audit: string, task: string) => getAudit(audit)!.tasks.find((t) => t.id === task)!.status

describe('what the words mean', () => {
  it.each([
    'Optimize now.', 'Optimize it.', 'Analyze whole app.', 'Analyze Hobbay.', 'Check my application.', 'Run app health check.', 'Find bugs.', 'Find performance issues.', 'Check everything.', 'Audit and suggest improvements.', 'Fix available issues.',
    'optimise now', 'optimze now', 'analyse the whole aplication', 'hey bobo can you optimize the app', 'opti mize now',
    'app-a check pannu', 'full app analyze pannunga', 'hobbay ah optimize pannu', 'bug irukka paaru', 'ellam check pannu', 'ஆப்பை சோதிக்கவும்', 'ஆப் செக் பண்ணு', 'ஆப்டிமைஸ் பண்ணு',
  ])('“%s” starts an audit', (said) => { expect(parseAudit(said)).toEqual({ command: { kind: 'audit' }, sure: true }) })

  it.each(['check my mail', 'analyse my game', 'check my tasks', 'optimize my day', 'play music', 'open settings', 'find notes about bugs', 'remind me to check the app tomorrow', 'undo', 'skip', 'next song'])('“%s” is not an audit', (said) => {
    expect(parseAudit(said)?.command.kind).not.toBe('audit')
  })

  it('reads follow-ups', () => {
    expect(parseAudit('Fix the first one')?.command).toEqual({ kind: 'run', which: { n: [1] } })
    expect(parseAudit('Do all high-priority tasks')?.command).toEqual({ kind: 'run', which: { priority: 'high' } })
    expect(parseAudit('fix 2 and 3')?.command).toEqual({ kind: 'run', which: { n: [2, 3] } })
    expect(parseAudit('Skip that')?.command).toEqual({ kind: 'skip', which: 'that' })
    for (const [said, kind] of [['Continue', 'continue'], ['What went wrong?', 'wrong'], ['Retry failed tasks', 'retry'], ['Show remaining tasks', 'remaining'], ['Undo the last safe change', 'undo'], ['What did you find yesterday?', 'yesterday'], ['Show unfinished optimization tasks', 'remaining'], ['Continue the previous optimization', 'continue'], ['What have you fixed?', 'fixed'], ['Run the same audit again', 'audit'], ['Compare this audit with the last audit', 'compare']]) expect(parseAudit(said)?.command.kind, said).toBe(kind)
  })
})

describe('the audit of the real app', () => {
  it('looks at every module, and says what it cannot see', async () => {
    const a = await runAudit()
    const names = a.areas.map((x) => x.name)
    for (const m of ['Home', 'Music', 'Streaming', 'Games', 'Notes', 'Tasks', 'Progress', 'Settings', 'Assistant', 'Navigation', 'Authentication', 'Account sync', 'IndexedDB', 'Backend APIs', 'Security', 'Performance']) expect(names).toContain(m)
    expect(a.areas.find((x) => x.name === 'Source code & server logs')?.state).toBe('inaccessible')
    expect(a.areas.find((x) => x.name === 'Navigation')?.state).toBe('inaccessible')
    expect(new Set(CHECKS.map((c) => c.id)).size).toBe(CHECKS.length)
  })

  it('a healthy app says all is good, through the chat', async () => {
    const r = await handleMessage('Optimize now')
    expect(getAudit(r.cards![0].auditId!)!.tasks).toEqual([])
    expect(r.text).toContain(ALL_GOOD)
  })

  it('“Analyze whole app” does the same thing', async () => {
    const r = await handleMessage('Analyze whole app')
    expect(r.cards?.[0].kind).toBe('audit')
  })

  it('lists only what is really there: two problems, two tasks', async () => {
    await put('tasks', brokenTask); await put('playlists', list('p', ['gone']))
    expect(await ids()).toEqual(['music.deadRefs', 'tasks.fields'])
  })

  it('lists five or more when five or more exist, most urgent first, without repeats', async () => {
    await put('tasks', brokenTask)
    await put('tracks', track('a')); await put('tracks', track('b', { ytVideoId: 'vid-a' }))
    await put('playlists', list('p', ['gone']))
    await put('events', { id: 'e', title: 'Exam', date: 'soon', createdAt: 1 })
    await put('workflows', { id: 'w', name: 'Morning', enabled: true, trigger: { type: 'manual' }, steps: [{ id: 's', action: 'noSuchAction', params: {}, dependsOn: [] }], createdAt: 1, updatedAt: 1 })
    await put('messages', { id: 'm', conversationId: 'none', role: 'user', text: 'hi', at: 1 })
    const a = await runAudit()
    expect(a.tasks.length).toBeGreaterThanOrEqual(6)
    expect(new Set(a.tasks.map((t) => t.id)).size).toBe(a.tasks.length)
    expect(a.tasks[0].priority).toBe('high')
    expect(a.tasks.at(-1)!.priority).toBe('low')
  })

  it('reports errors the app really hit, as work for a developer', async () => {
    noteError('TypeError: x is undefined', 'Music.tsx:1'); noteError('Failed to fetch')
    const a = await runAudit()
    expect(a.tasks).toHaveLength(1)
    expect(a.tasks[0]).toMatchObject({ execution: 'dev', module: 'Error handling' })
    await selectAll(a.id)
    expect(status(a.id, a.tasks[0].id)).toBe('detected')             // can't be ticked or run
    clearErrors()
  })
})

describe('choosing and running', () => {
  it('runs only what was selected, and checks it worked', async () => {
    await put('tasks', brokenTask); await put('daily', { day: '2026-12-01', practiceMs: 1, xp: null, puzzles: 0, puzzlesSolved: 0, games: 0, lessons: 0, training: 0 })
    const a = await runAudit()
    await toggle(a.id, 'tasks.fields')
    expect(status(a.id, 'tasks.fields')).toBe('selected')
    await execute(a.id)
    expect(status(a.id, 'tasks.fields')).toBe('completed')
    expect(status(a.id, 'progress.data')).toBe('detected')
    expect((await (await getDb()).get('tasks', 'k1'))?.priority).toBe('normal')
    expect((await (await getDb()).get('daily', '2026-12-01'))?.xp).toBeNull()
    expect(getAudit(a.id)!.changed).toEqual(['Tasks: Repaired 1 task.'])
  })

  it('select all ticks everything runnable', async () => {
    await put('tasks', brokenTask); await put('playlists', list('p', ['gone']))
    const a = await runAudit()
    await selectAll(a.id)
    expect(getAudit(a.id)!.tasks.map((t) => t.status)).toEqual(['selected', 'selected'])
    await selectAll(a.id, false)
    expect(getAudit(a.id)!.tasks.map((t) => t.status)).toEqual(['detected', 'detected'])
  })

  it('deletes nothing without approval, and nothing at all when refused', async () => {
    await put('tracks', track('a', { playCount: 2 })); await put('tracks', track('b', { ytVideoId: 'vid-a', playCount: 1 })); await put('playlists', list('p', ['b']))
    const a = await runAudit()
    await execute(a.id, ['music.duplicateSongs'])
    expect(status(a.id, 'music.duplicateSongs')).toBe('waiting_approval')
    expect(await (await getDb()).count('tracks')).toBe(2)
    await approve(a.id, 'music.duplicateSongs', false)
    expect(status(a.id, 'music.duplicateSongs')).toBe('skipped')
    expect(await (await getDb()).count('tracks')).toBe(2)

    await execute(a.id, ['music.duplicateSongs'])
    await approve(a.id, 'music.duplicateSongs', true)
    expect(status(a.id, 'music.duplicateSongs')).toBe('completed')
    expect(await (await getDb()).count('tracks')).toBe(1)
    expect((await (await getDb()).get('tracks', 'a'))?.playCount).toBe(3)
    expect((await (await getDb()).get('playlists', 'p'))?.trackIds).toEqual(['a'])
    expect(getAudit(a.id)!.approvals.map((x) => x.approved)).toEqual([false, true])
  })

  it('undoes the last change, but not a record edited since', async () => {
    await put('tasks', brokenTask)
    const a = await runAudit()
    await execute(a.id, ['tasks.fields'])
    expect((await undoLast()).ok).toBe(true)
    expect((await (await getDb()).get('tasks', 'k1'))?.priority).toBe('urgent')
    expect(status(a.id, 'tasks.fields')).toBe('detected')

    await execute(a.id, ['tasks.fields'])
    await put('tasks', { ...(await (await getDb()).get('tasks', 'k1'))!, title: 'Edited by me' })
    expect((await undoLast()).message).toContain('left alone')
    expect((await (await getDb()).get('tasks', 'k1'))?.title).toBe('Edited by me')
  })
})

/** Stand-in problems, to drive failure, ordering and cancelling on purpose. */
function fake(specs: { id: string; fails?: boolean; useless?: boolean; dependsOn?: string[]; after?: string[]; onRun?: () => void | Promise<void> }[], ran: string[]): Check[] {
  const fixed = new Set<string>()
  return specs.map((s): Check => ({
    id: s.id, area: 'Test',
    async run() {
      const f: Found = { id: s.id, title: s.id, explanation: '', module: 'Test', priority: 'medium', kind: 'bug', improvement: '', complexity: 'small', execution: 'auto', changes: [], dependsOn: s.dependsOn, after: s.after, fix: { run: async () => { ran.push(s.id); await s.onRun?.(); if (s.fails) throw new Error('boom'); if (!s.useless) fixed.add(s.id); return 'Done.' } } }
      return { state: 'healthy', note: '', findings: fixed.has(s.id) ? [] : [f] }
    },
  }))
}

describe('order, failure and progress', () => {
  it('runs prerequisites first and blocks what depends on a failure; others carry on', async () => {
    const ran: string[] = []
    setChecks(fake([{ id: 'b', dependsOn: ['a'] }, { id: 'a' }, { id: 'd', dependsOn: ['c'] }, { id: 'c', fails: true }, { id: 'e' }, { id: 'f', after: ['e'] }], ran))
    const a = await runAudit()
    await execute(a.id, ['b', 'a', 'd', 'c', 'f', 'e'])
    expect(ran.indexOf('a')).toBeLessThan(ran.indexOf('b'))
    expect(ran.indexOf('e')).toBeLessThan(ran.indexOf('f'))
    expect(ran).not.toContain('d')
    expect(getAudit(a.id)!.tasks.map((t) => [t.id, t.status])).toEqual([['b', 'completed'], ['a', 'completed'], ['d', 'blocked'], ['c', 'failed'], ['e', 'completed'], ['f', 'completed']])
  })

  it('does not run a task whose prerequisite was not chosen', async () => {
    const ran: string[] = []
    setChecks(fake([{ id: 'a' }, { id: 'b', dependsOn: ['a'] }], ran))
    const a = await runAudit()
    await execute(a.id, ['b'])
    expect(ran).toEqual([])
    expect(status(a.id, 'b')).toBe('blocked')
  })

  it('a change that does not solve the problem is failed, not completed', async () => {
    setChecks(fake([{ id: 'a', useless: true }], []))
    const a = await runAudit()
    await execute(a.id, ['a'])
    expect(status(a.id, 'a')).toBe('failed')
    expect((await handleMessage('what went wrong')).text).toContain('still there')
  })

  it('shows progress while running and can be cancelled, then continued', async () => {
    const ran: string[] = []; const seen: string[] = []; let auditId = ''
    setChecks(fake([{ id: 'a', onRun: async () => { seen.push(status(auditId, 'a'), status(auditId, 'b')); await cancel(auditId) } }, { id: 'b' }], ran))
    const a = await runAudit(); auditId = a.id
    await execute(a.id, ['a', 'b'])
    expect(seen).toEqual(['running', 'ready'])
    expect(ran).toEqual(['a'])
    expect(status(a.id, 'b')).toBe('selected')
    forgetAudits(); dropContextCache()                                 // a page refresh
    await loadAudits()
    await handleMessage('continue the previous optimization')
    await settled(a.id)
    expect(ran).toEqual(['a', 'b'])
  })
})

async function settled(audit: string) { for (let i = 0; i < 100 && (useAudit.getState().running || getAudit(audit)!.tasks.some((t) => t.status === 'ready')); i++) await new Promise((r) => setTimeout(r, 10)) }

describe('history', () => {
  it('survives a refresh, and a repeat audit has no duplicate open tasks', async () => {
    await put('tasks', brokenTask); await put('playlists', list('p', ['gone']))
    const first = await runAudit()
    await execute(first.id, ['tasks.fields'])
    forgetAudits()
    await loadAudits()
    expect(history()).toHaveLength(1)
    const second = await runAudit()
    expect(second.tasks.map((t) => t.id)).toEqual(['music.deadRefs'])          // the fixed one was checked again and is gone
    expect(second.tasks[0].firstSeenAt).toBe(first.tasks[0].firstSeenAt)
    expect(history()).toHaveLength(2)
    expect((await handleMessage('compare this audit with the last audit')).text).toContain('Still open')
    expect((await handleMessage('what have you fixed?')).text).toContain('Repair 1 damaged task')
  })

  it('“fix the first one” and “skip that” use the checklist on screen', async () => {
    await put('tasks', brokenTask); await put('playlists', list('p', ['gone']))
    const r = await handleMessage('optimize now'); const id = r.cards![0].auditId!
    await handleMessage('fix the second one'); await settled(id)
    expect(status(id, 'tasks.fields')).toBe('completed')
    await handleMessage('skip the first one')
    expect(status(id, 'music.deadRefs')).toBe('skipped')
  })

  it('says yes only to what is waiting for approval', async () => {
    await put('playlists', list('p', ['gone']))
    const id = (await handleMessage('optimize now')).cards![0].auditId!
    const asked = await handleMessage('fix all')
    expect(asked.text).toContain('approval')
    await settled(id)
    expect(status(id, 'music.deadRefs')).toBe('waiting_approval')
    await handleMessage('yes'); await settled(id)
    for (let i = 0; i < 100 && status(id, 'music.deadRefs') !== 'completed'; i++) await new Promise((r) => setTimeout(r, 10))
    expect(status(id, 'music.deadRefs')).toBe('completed')
  })

  it('leaves “stop” and “continue” to the rest of the app when nothing is queued', async () => {
    await put('playlists', list('p', ['gone']))
    await handleMessage('optimize now')
    for (const said of ['stop', 'continue', 'yes', 'try again']) expect((await handleMessage(said)).cards?.[0]?.auditId, said).toBeUndefined()
  })

  it('leaves “continue” and “skip that” alone when no checklist is being discussed', async () => {
    expect((await handleMessage('skip that')).cards?.[0]?.auditId).toBeUndefined()
    expect((await handleMessage('fix the first one')).cards?.[0]?.auditId).toBeUndefined()
  })
})
