import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setNavigator } from '@/agent/nav'
import { checkElement, checkPath, forbiddenRequest } from './allowlist'
import { Blocked, NotFound, typeInto } from './driver'
import { answerConfirm, newPlan, runPlan, stopNow, validatePlan } from './engine'
import { hasMarker, parseControl, stripMarker } from './intent'
import { clauses, planFromText } from './planner'
import { registerAction, type ActionDef } from './skills'
import { DEFAULT_PREFS, useControl } from './store'

const on = (extra: object = {}) => useControl.setState({ prefs: { ...DEFAULT_PREFS, enabled: true, speed: 'fast', ...extra }, session: 'ready', history: [], plan: null, confirm: null, border: 'idle' })
beforeEach(() => { localStorage.clear(); window.location.hash = '#/'; setNavigator((to) => { window.location.hash = '#' + to }); on() })
afterEach(() => { stopNow(); setNavigator(null) })

describe('allowlist (enforced in the executor, not the UI)', () => {
  it('accepts Hobbay routes only', () => {
    expect(checkPath('/notes').ok).toBe(true)
    expect(checkPath('/notes?tab=budget').ok).toBe(true)
    expect(checkPath('/g/sudoku').ok).toBe(true)
    for (const bad of ['https://mail.google.com', 'http://evil.test', '//evil.test', 'javascript:alert(1)', '/\\evil', '/../etc/passwd', '/notes/../../x', 'file:///c:/', 'mailto:a@b.c', '/unknown', '', 'drive.google.com'])
      expect(checkPath(bad).ok, bad).toBe(false)
  })
  it('refuses modules the person switched off', () => {
    const v = checkPath('/music', ['notes'])
    expect(v.ok).toBe(false)
  })
  it('refuses requests aimed at other sites, tabs, files and shells', () => {
    for (const t of ['open gmail and read my mail', 'go to https://example.com', 'open google drive', 'switch to another tab', 'run a shell command', 'open powershell'])
      expect(forbiddenRequest(t), t).toBeTruthy()
    expect(forbiddenRequest('create a note called groceries')).toBeNull()
  })
  it('does not operate external links, frames or its own controls', () => {
    document.body.innerHTML = '<a id="x" href="https://example.com">x</a><a id="n" href="#/notes">n</a><a id="b" href="/x" target="_blank">b</a><div data-control-ui><button id="s">stop</button></div><iframe id="f"></iframe>'
    expect(checkElement(document.getElementById('x')).ok).toBe(false)
    expect(checkElement(document.getElementById('n')).ok).toBe(true)
    expect(checkElement(document.getElementById('b')).ok).toBe(false)
    expect(checkElement(document.getElementById('s')).ok).toBe(false)
    expect(checkElement(null).ok).toBe(false)
  })
  it('types into React-style fields and refuses non-fields', async () => {
    document.body.innerHTML = '<input id="i" /><div id="d"></div>'
    const seen: string[] = []; document.getElementById('i')!.addEventListener('input', (e) => seen.push((e.target as HTMLInputElement).value))
    const ctx = { signal: new AbortController().signal, speed: 'fast' as const, border: () => undefined }
    await typeInto(document.getElementById('i'), 'hello', ctx)
    expect((document.getElementById('i') as HTMLInputElement).value).toBe('hello')
    expect(seen.at(-1)).toBe('hello')
    await expect(typeInto(document.getElementById('d'), 'x', ctx)).rejects.toBeInstanceOf(Blocked)
  })
})

describe('understanding', () => {
  it('splits multi-action requests', () => {
    expect(clauses('create a note buy milk and then add a task call mom')).toEqual(['create a note buy milk', 'add a task call mom'])
    expect(clauses('create a note buy milk and add a task call mom')).toHaveLength(2)
    expect(clauses('create a note bread and butter')).toHaveLength(1)
  })
  it('plans note, task, budget, focus and navigation with dependency order', () => {
    const p = planFromText('create a note: buy milk and then add a task call mom', new Date('2026-01-05T10:00:00'))
    if (!('plan' in p)) throw new Error(JSON.stringify(p))
    expect(p.plan.steps.map((s) => s.kind)).toEqual(['navigate', 'notes.create', 'navigate', 'tasks.create'])
    expect(p.plan.steps[1].params.title).toMatch(/buy milk/i)
    expect(p.plan.steps[3].dependsOn).toEqual(['s3'])
    const b = planFromText('create a budget called Goa trip for 5000')
    expect('plan' in b && b.plan.steps.map((s) => s.kind)).toEqual(['navigate', 'budgets.create'])
    expect('plan' in b && b.plan.steps[1].params).toMatchObject({ title: expect.stringMatching(/goa/i), total: '5000' })
    const f = planFromText('start a 30 minute focus session')
    expect('plan' in f && f.plan.steps.at(-1)!.params.minutes).toBe(30)
  })
  it('understands the short “note …” form', () => {
    for (const t of ['note need some snacks in evening', 'Note down need some snacks in evening', 'note: need some snacks in evening']) {
      const p = planFromText(t)
      expect('plan' in p && p.plan.steps.map((s) => s.kind)).toEqual(['navigate', 'notes.create'])
      expect('plan' in p && p.plan.steps[1].params.title).toBe('Need some snacks in evening')
    }
  })
  it('asks instead of guessing, and refuses outside requests', () => {
    expect(planFromText('remind me to call mom')).toHaveProperty('reply')
    expect(planFromText('go to https://example.com and create a note x')).toHaveProperty('reply', expect.stringMatching(/only operates Hobbay/))
    expect(planFromText('dance for me')).toHaveProperty('reply')
    expect(planFromText('dance for me', new Date(), true)).toBeNull()
  })
  it('parses chess and session commands', () => {
    const o = { running: false, hasChess: false }
    expect(parseControl('Act as White and beat the chess AI', o)).toEqual({ kind: 'chess-start', side: 'w', levelId: undefined })
    expect(parseControl('Play as Black against the chess ai on expert', o)).toEqual({ kind: 'chess-start', side: 'b', levelId: 6 })
    expect(parseControl('play chess as black vs stockfish level 3', o)).toMatchObject({ side: 'b', levelId: 3 })
    expect(parseControl('continue playing', o)).toEqual({ kind: 'chess-continue' })
    expect(parseControl('stop', o)).toBeNull()                       // nothing running: "stop" is for Bobo's other features
    expect(parseControl('stop', { running: true, hasChess: true })).toEqual({ kind: 'stop' })
    expect(parseControl('stop the music', { running: true, hasChess: true })).toBeNull()
    expect(parseControl('pause', { running: true, hasChess: true })).toEqual({ kind: 'pause' })
    expect(parseControl('resume', { running: true, hasChess: true })).toEqual({ kind: 'resume' })
    expect(parseControl('Explain your last move', { running: false, hasChess: true })).toEqual({ kind: 'explain' })
    expect(parseControl('create a note as white', o)).toBeNull()
    expect(hasMarker('use Chromium Control to create a note x')).toBe(true)
    expect(stripMarker('use Chromium Control to create a note x')).toBe('create a note x')
  })
})

// A scripted action so the executor's behaviour can be checked without a page.
function def(kind: string, over: Partial<ActionDef> = {}): ActionDef {
  const a: ActionDef = { kind, module: 'notes', label: () => kind, validate: () => null, async run() { /* nothing */ }, async verify() { return `${kind} verified` }, ...over }
  registerAction(a); return a
}

describe('executor', () => {
  it('runs steps in order, verifies each, and records history', async () => {
    const order: string[] = []
    def('t.a', { async run() { order.push('a') } }); def('t.b', { async run() { order.push('b') } })
    const r = await runPlan(newPlan('two things', [{ kind: 't.a', params: {} }, { kind: 't.b', params: {} }]))
    expect(r.ok).toBe(true); expect(order).toEqual(['a', 'b'])
    expect(r.plan.steps.map((s) => s.verification)).toEqual(['t.a verified', 't.b verified'])
    expect(useControl.getState().history[0].outcome).toBe('completed')
    expect(useControl.getState().session).toBe('ready')
  })
  it('never reports success when verification fails', async () => {
    def('t.lie', { async run() { /* claims nothing */ }, async verify() { throw new Error('not in storage') } })
    const r = await runPlan(newPlan('lie', [{ kind: 't.lie', params: {} }]))
    expect(r.ok).toBe(false); expect(r.summary).toMatch(/not in storage/); expect(r.plan.steps[0].status).toBe('failed')
  })
  it('rejects bad plans before anything runs (unknown action, disabled module, external path)', async () => {
    let ran = false; def('t.x', { async run() { ran = true } })
    expect((await runPlan(newPlan('x', [{ kind: 'nope', params: {} }]))).ok).toBe(false)
    expect((await runPlan(newPlan('x', [{ kind: 't.x', params: {} }, { kind: 'navigate', params: { path: 'https://example.com' } }]))).plan.outcome).toBe('rejected')
    on({ modules: ['tasks'] })
    expect((await runPlan(newPlan('x', [{ kind: 't.x', params: {} }]))).summary).toMatch(/not allowed/)
    expect(ran).toBe(false)
    expect(validatePlan({ ...newPlan('x', [{ kind: 't.x', params: {} }]), steps: [{ ...newPlan('x', [{ kind: 't.x', params: {} }]).steps[0], dependsOn: ['s9'] }] }, ['notes'])).toMatch(/depends on/)
  })
  it('does nothing while Chromium Control is off', async () => {
    useControl.setState({ prefs: { ...DEFAULT_PREFS, enabled: false } })
    let ran = false; def('t.off', { async run() { ran = true } })
    const r = await runPlan(newPlan('x', [{ kind: 't.off', params: {} }]))
    expect(r.ok).toBe(false); expect(ran).toBe(false); expect(r.summary).toMatch(/turned off/)
  })
  it('stops midway: the running step is cancelled, later steps never run, finished ones are kept', async () => {
    const ran: string[] = []
    def('t.one', { async run() { ran.push('one') } })
    def('t.slow', { async run(ctx) { ran.push('slow'); await new Promise((res, rej) => { const t = setTimeout(res, 5000); ctx.signal.addEventListener('abort', () => { clearTimeout(t); rej(new Error('x')) }) }) } })
    def('t.never', { async run() { ran.push('never') } })
    const p = runPlan(newPlan('stop me', [{ kind: 't.one', params: {} }, { kind: 't.slow', params: {} }, { kind: 't.never', params: {} }]))
    await new Promise((r) => setTimeout(r, 120))
    expect(stopNow()).toBe(true)
    const r = await p
    expect(r.plan.outcome).toBe('stopped'); expect(ran).toEqual(['one', 'slow'])
    expect(r.plan.steps.map((s) => s.status)).toEqual(['done', 'cancelled', 'cancelled'])
    expect(useControl.getState().border).toBe('stopped')
    expect(r.summary).toMatch(/Stopped/)
  })
  it('retries a missing control safely, without doing the step twice', async () => {
    let tries = 0, effects = 0, stored = false
    def('t.flaky', {
      async already() { return stored ? 'it is there' : null },
      async run() { tries++; if (tries < 2) throw new NotFound('button not found yet'); effects++; stored = true },
    })
    const r = await runPlan(newPlan('flaky', [{ kind: 't.flaky', params: {} }]))
    expect(r.ok).toBe(true); expect(effects).toBe(1); expect(r.plan.steps[0].attempts).toBe(2)
  })
  it('does not repeat an effect that already landed even when the step then errors', async () => {
    let effects = 0, stored = false
    def('t.dup', { async already() { return stored ? 'saved once' : null }, async run() { effects++; stored = true; throw new NotFound('screen glitch after saving') } })
    const r = await runPlan(newPlan('dup', [{ kind: 't.dup', params: {} }]))
    expect(r.ok).toBe(true); expect(effects).toBe(1); expect(r.plan.steps[0].verification).toBe('saved once')
  })
  it('recovers from a failed navigation by navigating again before retrying', async () => {
    let navs = 0; setNavigator((to) => { navs++; if (navs > 1) window.location.hash = '#' + to })   // first navigation is "lost"
    def('t.page', { page: () => '/tasks', module: 'tasks', async run() { /* on the page now */ }, async verify() { if (!location.hash.startsWith('#/tasks')) throw new Error('not on tasks'); return 'on tasks' } })
    const r = await runPlan(newPlan('nav', [{ kind: 't.page', params: {} }]))
    expect(r.ok).toBe(true); expect(navs).toBeGreaterThanOrEqual(2)
  })
  it('asks before a destructive step and does nothing when declined', async () => {
    let did = false; def('t.del', { destructive: true, async run() { did = true } })
    const p = runPlan(newPlan('delete', [{ kind: 't.del', params: {} }]))
    await new Promise((r) => setTimeout(r, 60))
    expect(useControl.getState().confirm?.text).toMatch(/cannot be undone/)
    answerConfirm(false)
    const r = await p
    expect(did).toBe(false); expect(r.ok).toBe(false); expect(r.plan.steps[0].status).toBe('cancelled')
    const p2 = runPlan(newPlan('delete', [{ kind: 't.del', params: {} }]))
    await new Promise((r) => setTimeout(r, 60)); answerConfirm(true)
    expect((await p2).ok).toBe(true); expect(did).toBe(true)
  })
  it('blocks links that would leave Hobbay while a run is active', async () => {
    document.body.innerHTML = '<a id="out" href="https://example.com">out</a>'
    def('t.link', { async run() { document.getElementById('out')!.click() } })
    await runPlan(newPlan('link', [{ kind: 't.link', params: {} }]))
    expect(useControl.getState().blocked[0]).toMatch(/External links are blocked/)
  })
  it('drives the border from real state: completed → green flash, failed → red, stopped → gone', async () => {
    def('t.ok'); def('t.bad', { async verify() { throw new Error('nope') } })
    await runPlan(newPlan('ok', [{ kind: 't.ok', params: {} }])); expect(useControl.getState().border).toBe('completed')
    await runPlan(newPlan('bad', [{ kind: 't.bad', params: {} }])); expect(useControl.getState().border).toBe('failed')
  })
  it('marks a run that was in flight at refresh as interrupted and never resumes it', async () => {
    const plan = newPlan('half done', [{ kind: 't.ok', params: {} }]); plan.startedAt = Date.now()
    localStorage.setItem('gm-control-run', JSON.stringify(plan))
    useControl.setState({ loaded: false })
    await useControl.getState().load()
    expect(useControl.getState().history[0]).toMatchObject({ goal: 'half done', outcome: 'interrupted' })
    expect(localStorage.getItem('gm-control-run')).toBeNull()
  })
})
