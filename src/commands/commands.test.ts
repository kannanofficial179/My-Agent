import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '@/db/db'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { ACTIONS } from '@/agent/actions/registry'
import { dropContextCache } from '@/agent/context'
import { handleMessage, setPreprocessor } from '@/agent/dialogue'
import { setNavigator } from '@/agent/nav'
import { useControl, DEFAULT_PREFS } from '@/control/store'
import { stopNow } from '@/control/engine'
import { CATEGORIES, commands, resetCatalogCache } from './catalog'
import { findConflicts, matchPhrase, normalize, resolve, type Config } from './match'
import { preview, resetPending } from './run'
import { useCommands } from './store'

const defs = () => commands()
const cfgOf = (c: Config) => c

describe('catalogue is derived from the real registry', () => {
  it('every curated command maps to an existing capability, in the requested categories', () => {
    const list = defs().filter((d) => !d.discovered)
    for (const d of list) for (const n of d.needs) expect(ACTIONS[n], `${d.id} needs ${n}`).toBeTruthy()
    for (const d of list) for (const b of d.blocks) expect(ACTIONS[b.action], `${d.id} blocks ${b.action}`).toBeTruthy()
    const cats = new Set(list.map((d) => d.category))
    for (const c of CATEGORIES.filter((c) => c !== 'Other modules')) expect(cats.has(c), c).toBe(true)
    const ids = list.map((d) => d.id); expect(new Set(ids).size).toBe(ids.length)
    for (const id of ['control.start', 'notes.create', 'tasks.complete', 'budget.expense', 'music.next', 'stream.continue', 'auto.run', 'games.bobo_white']) expect(ids).toContain(id)
  })
  it('discovers every other registry action automatically, without inventing any', () => {
    const found = defs().filter((d) => d.discovered)
    expect(found.length).toBeGreaterThan(50)
    for (const d of found) expect(ACTIONS[d.run.kind === 'action' ? d.run.action : '']).toBeTruthy()
    const claimed = new Set(defs().filter((d) => !d.discovered).flatMap((d) => [...d.needs, ...d.blocks.map((b) => b.action)]))
    expect(found.some((d) => claimed.has(d.needs[0]))).toBe(false)
  })
  it('a new registry action shows up on its own', async () => {
    const { defineAction, ok } = await import('@/agent/actions/types')
    const { z } = await import('zod')
    ACTIONS.zzNewThing = defineAction({ name: 'zzNewThing', group: 'application', risk: 'low', description: 'A brand new capability.', schema: z.object({ what: z.string() }), run: async () => ok('done') })
    resetCatalogCache()
    const d = commands().find((x) => x.id === 'action:zzNewThing')!
    expect(d).toBeTruthy(); expect(d.takes).toBe('the what')
    delete ACTIONS.zzNewThing; resetCatalogCache()
  })
})

describe('matching', () => {
  it('matches a phrase at the start and keeps the rest, with its casing', () => {
    expect(matchPhrase('Start Browser and create a note about Shopping', 'start browser')).toMatchObject({ words: 2, exact: true, rest: 'create a note about Shopping' })
    expect(matchPhrase('please, hey bobo start browser', 'Start Browser')?.rest).toBe('')
    expect(matchPhrase('Start Browser: buy milk', 'start browser')?.rest).toBe('buy milk')
    expect(matchPhrase('I want to start browser', 'start browser')).toBeNull()
  })
  it('tolerates spelling and voice-transcription slips, but not different words', () => {
    expect(matchPhrase('start browsr create a note', 'start browser')?.exact).toBe(false)
    expect(matchPhrase('stat browser', 'start browser')).toBeNull()      // short words must be exact
    expect(matchPhrase('start brother', 'start browser')).toBeNull()
  })
  it('works for Tamil and Thanglish phrases', () => {
    expect(matchPhrase('குறிப்பு எழுது பால் வாங்க', 'குறிப்பு எழுது')?.rest).toBe('பால் வாங்க')
    expect(matchPhrase('Note podu paal vaanga', 'note podu')?.rest).toBe('paal vaanga')
    expect(normalize('  Hello,   WORLD! ')).toBe('hello world')
  })
  it('longest match wins, custom beats default, and a real tie is reported', () => {
    const cfg = cfgOf({ 'notes.create': { primary: 'jot', alts: [], enabled: true }, 'notes.search': { primary: 'jot down', alts: [], enabled: true } })
    const r = resolve('jot down milk', defs(), cfg)
    expect(r.kind === 'hit' && r.hit.def.id).toBe('notes.search')
    const r2 = resolve('jot milk', defs(), cfg)
    expect(r2.kind === 'hit' && r2.hit.def.id).toBe('notes.create')
    const tie = resolve('jot milk', defs(), cfgOf({ 'notes.create': { primary: 'jot', alts: [], enabled: true }, 'tasks.create': { primary: 'jot', alts: [], enabled: true } }))
    expect(tie.kind).toBe('conflict')
    // a custom phrase beats a default that matches equally well
    const beat = resolve('use bobo control create a note', defs(), cfgOf({ 'notes.create': { primary: 'use bobo control', alts: [], enabled: true } }))
    expect(beat.kind === 'hit' && beat.hit.def.id).toBe('notes.create')
  })
  it('“use bobo control to …” never switches Bobo Control on by itself', async () => { useControl.setState({ prefs: { ...DEFAULT_PREFS, enabled: false } }); const r = await handleMessage('use bobo control to create a note: x'); expect(r.text).toContain('turned off'); expect(useControl.getState().prefs.enabled).toBe(false) })
  it('does not touch ordinary sentences', () => {
    const cfg = cfgOf({ 'notes.create': { primary: 'jot', alts: ['scribble'], enabled: true } })
    for (const t of ['remind me to call mom tomorrow', 'play some music', 'what is the time', 'I jot things down']) expect(resolve(t, defs(), cfg).kind).toBe('none')
  })
  it('a changed primary replaces the default phrase for commands matched here', () => {
    expect(resolve('use bobo control', defs(), {}).kind).toBe('hit')
    expect(resolve('use bobo control', defs(), cfgOf({ 'control.start': { primary: 'Start Browser', alts: [], enabled: true } })).kind).toBe('none')
    expect(resolve('Start Browser', defs(), cfgOf({ 'control.start': { primary: 'Start Browser', alts: ['Bobo Control', 'Activate Browser'], enabled: true } })).kind).toBe('hit')
    expect(resolve('activate browser now', defs(), cfgOf({ 'control.start': { primary: 'Start Browser', alts: ['Bobo Control', 'Activate Browser'], enabled: true } })).kind).toBe('hit')
  })
  it('finds conflicts and overlaps without blocking overlaps', () => {
    const cfg = cfgOf({ 'notes.create': { primary: 'jot', alts: [], enabled: true } })
    expect(findConflicts('Jot', defs(), cfg, 'tasks.create').same[0].def.id).toBe('notes.create')
    expect(findConflicts('open notes', defs(), {}, 'tasks.create').same[0].def.id).toBe('nav.notes')      // another action's built-in phrase
    const o = findConflicts('jot down', defs(), cfg, 'tasks.create')
    expect(o.same).toHaveLength(0); expect(o.overlap[0].def.id).toBe('notes.create')
  })
})

describe('settings, persistence and live updates', () => {
  beforeEach(async () => { await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); useCommands.setState({ loaded: false, cfg: {} }); resetPending() })
  it('saves, survives a reload, and is applied immediately', async () => {
    const s = useCommands.getState()
    expect(await s.setPrimary('control.start', 'Start Browser')).toEqual({ ok: true })
    expect(await s.addAlt('control.start', 'Bobo Control')).toEqual({ ok: true })
    expect(await s.addAlt('control.start', 'Activate Browser')).toEqual({ ok: true })
    expect(resolve('bobo control', defs(), useCommands.getState().cfg).kind).toBe('hit')     // no restart needed
    useCommands.setState({ loaded: false, cfg: {} })                                         // as after a refresh
    await useCommands.getState().load()
    const o = useCommands.getState().cfg['control.start']
    expect(o.primary).toBe('Start Browser'); expect(o.alts).toEqual(['Bobo Control', 'Activate Browser']); expect(o.modifiedAt).toBeTruthy()
    await useCommands.getState().resetOne('control.start')
    expect(resolve('start browser', defs(), useCommands.getState().cfg).kind).toBe('none')
  })
  it('refuses duplicates, offers replace only for custom phrases, and never silently changes another action', async () => {
    const s = useCommands.getState()
    await s.setPrimary('notes.create', 'jot')
    const r = await s.setPrimary('tasks.create', 'JOT')
    expect(r).toMatchObject({ ok: false, reason: 'conflict', with: { id: 'notes.create', replaceable: true } })
    expect(useCommands.getState().cfg['notes.create'].primary).toBe('jot')
    const builtIn = await s.setPrimary('tasks.create', 'use bobo control')
    expect(builtIn).toMatchObject({ ok: false, reason: 'conflict', with: { id: 'control.start', replaceable: false } })
    expect(await s.setPrimary('tasks.create', 'JOT', { replace: true })).toEqual({ ok: true })
    expect(useCommands.getState().cfg['notes.create'].primary).toBeUndefined()
    expect(await s.setPrimary('tasks.create', 'x')).toMatchObject({ ok: false, reason: 'invalid' })
  })
  it('resets one command and all commands, and only saves real customisations', async () => {
    const s = useCommands.getState()
    await s.setPrimary('notes.create', 'jot'); await s.setEnabled('tasks.create', false)
    await s.resetOne('notes.create'); expect(useCommands.getState().cfg['notes.create']).toBeUndefined()
    await s.resetAll(); expect(useCommands.getState().cfg).toEqual({})
  })
  it('keeps customisations for commands that are not there (yet), by stable id', async () => {
    const { saveSettingsRaw } = await import('@/db/db')
    await saveSettingsRaw({ actionCommands: { v: 1, cfg: { 'future.thing': { primary: 'zap', alts: [], enabled: true } } } })
    useCommands.setState({ loaded: false, cfg: {} }); await useCommands.getState().load()
    expect(useCommands.getState().cfg['future.thing'].primary).toBe('zap')
  })
})

describe('test command preview (never executes)', () => {
  beforeEach(async () => { await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); useCommands.setState({ loaded: true, cfg: { 'notes.create': { primary: 'jot', alts: [], enabled: true }, 'notes.delete': { primary: 'bin note', alts: [], enabled: false } } }) })
  it('reports the action, trigger, arguments, destination and availability', () => {
    const p = preview('Jot need snacks in the evening')
    expect(p).toMatchObject({ kind: 'hit', id: 'notes.create', trigger: 'jot', custom: true, rest: 'need snacks in the evening', destination: '/notes', available: true })
    expect(p.kind === 'hit' && p.summary).toMatch(/create a note: need snacks in the evening/)
  })
  it('flags a switched-off action and an unanswered question, and finds nothing for ordinary talk', () => {
    expect(preview('bin note shopping')).toMatchObject({ kind: 'hit', id: 'notes.delete', available: false })
    expect(preview('jot')).toMatchObject({ kind: 'hit', ask: 'What should the note say?' })
    expect(preview('hello there')).toEqual({ kind: 'none' })
  })
})

describe('Bobo uses the configured commands', () => {
  beforeEach(async () => {
    await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); window.location.hash = '#/'
    await useApp.getState().reload(); await usePA.getState().load(); setPreprocessor(null)
    setNavigator((to) => { window.location.hash = `#${to}` })
    useCommands.setState({ loaded: false, cfg: {} }); resetPending()
    useControl.setState({ loaded: true, prefs: { ...DEFAULT_PREFS, enabled: false, speed: 'fast' }, session: 'off', history: [], plan: null })
  })
  afterEach(() => { stopNow() })
  const NOW = new Date(2026, 11, 6, 9, 0, 0)

  it('a new trigger creates a real note, immediately, and its details come from the rest of the sentence', async () => {
    await useCommands.getState().setPrimary('notes.create', 'Jot')
    const r = await handleMessage('Jot need some snacks in evening', { now: NOW })
    expect(r.ok).toBe(true)
    const notes = usePA.getState().notes
    expect(notes.some((n) => /need some snacks in evening/i.test(n.title + n.body))).toBe(true)
  })
  it('an alternative phrase does the same, and asks for what is missing', async () => {
    await useCommands.getState().setPrimary('tasks.create', 'chore')
    await useCommands.getState().addAlt('tasks.create', 'todo')
    const ask = await handleMessage('todo', { now: NOW })
    expect(ask.text).toMatch(/What is the task/)
    const done = await handleMessage('water the plants', { now: NOW })
    expect(done.ok).toBe(true)
    expect(usePA.getState().tasks.some((t) => /water the plants/i.test(t.title))).toBe(true)
  })
  it('switching an action off blocks it everywhere, even the built-in phrasing', async () => {
    await useCommands.getState().setEnabled('notes.create', false)
    const r = await handleMessage('create a note: this should not exist', { now: NOW })
    expect(r.ok).toBe(false); expect(r.text).toMatch(/switched off/)
    expect(usePA.getState().notes).toHaveLength(0)
    await useCommands.getState().setEnabled('notes.create', true)
    expect((await handleMessage('create a note: now it exists', { now: NOW })).ok).toBe(true)
  })
  it('a custom navigation phrase opens the page', async () => {
    await useCommands.getState().setPrimary('nav.tasks', 'chores page')
    const r = await handleMessage('chores page', { now: NOW })
    expect(r.ok).toBe(true); expect(window.location.hash).toBe('#/tasks')
  })
  it('a clash between two commands asks instead of guessing', async () => {
    useCommands.setState({ loaded: true, cfg: { 'notes.create': { primary: 'zap', alts: [], enabled: true }, 'tasks.create': { primary: 'zap', alts: [], enabled: true } } })
    const r = await handleMessage('zap buy milk', { now: NOW })
    expect(r.text).toMatch(/could mean/); expect(usePA.getState().notes).toHaveLength(0); expect(usePA.getState().tasks).toHaveLength(0)
    const pick = await handleMessage('Create note', { now: NOW })
    expect(pick.ok).toBe(true); expect(usePA.getState().notes.some((n) => /buy milk/i.test(n.title + n.body))).toBe(true)
  })
  it('the trigger and the task are separated: “Start Browser and create a note about shopping”', async () => {
    await useCommands.getState().setPrimary('control.start', 'Start Browser')
    // Bobo Control starts switched off in this test, so the phrase must switch it on and carry on with the task
    expect(useControl.getState().prefs.enabled).toBe(false)
    const planOnly = preview('Start Browser and create a note about shopping')
    expect(planOnly).toMatchObject({ kind: 'hit', id: 'control.start', rest: 'create a note about shopping' })
    const r = await handleMessage('Start Browser', { now: NOW })
    expect(r.text).toMatch(/Bobo Control is on/)
    expect(useControl.getState().prefs.enabled).toBe(true)
  })
  it('does not disturb normal conversation', async () => {
    await useCommands.getState().setPrimary('notes.create', 'jot')
    const r = await handleMessage('create a note: normal phrasing still works', { now: NOW })
    expect(r.ok).toBe(true); expect(usePA.getState().notes.length).toBe(1)
  })
})
