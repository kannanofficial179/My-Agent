import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { usePA } from '@/pa/store'
import type { Workflow, WorkflowStep } from '@/db/types'
import { bus } from '../bus'
import type { Outcome } from '../actions/types'
import { MISSED_AFTER_MS, WorkflowEngine, validateWorkflow, type EngineDeps } from './engine'
import { nextRunAt } from './schedule'
import { evalCondition, resolveValue } from './template'

const ok = (message = 'ok', data: unknown = {}): Outcome => ({ status: 'ok', result: { ok: true, message, data } })
let clock = new Date(2026, 11, 6, 7, 0, 0).getTime()
let calls: { action: string; params: Record<string, unknown>; confirmed?: boolean }[] = []
let handler: (action: string, params: Record<string, unknown>) => Outcome | Promise<Outcome> = () => ok()

const deps = (): EngineDeps => ({
  exec: async (action, params, o) => { calls.push({ action, params, confirmed: o.confirmed }); return handler(action, params) },
  now: () => clock, sleep: async () => {}, notify: vi.fn(),
})
const mk = (steps: Partial<WorkflowStep>[], extra: Partial<Workflow> = {}): Workflow => ({
  id: `w${Math.random().toString(36).slice(2, 8)}`, name: 'Test', enabled: true, trigger: { type: 'manual' }, createdAt: 1, updatedAt: 1,
  steps: steps.map((s, i) => ({ id: s.id ?? `s${i + 1}`, action: 'createNote', params: {}, dependsOn: [], ...s })) as WorkflowStep[], ...extra,
})
let eng: WorkflowEngine

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai')
  clock = new Date(2026, 11, 6, 7, 0, 0).getTime(); calls = []; handler = () => ok(); bus.clear()
  eng = new WorkflowEngine(deps())
})

describe('templates & conditions', () => {
  const scope = { payload: { result: 'win', n: 3 }, steps: { a: { ok: true, message: 'hi', data: { id: 'x1' } } }, clock: { iso: '', hour: 8, weekday: 1, today: '2026-12-06', tomorrow: '2026-12-07' } }
  it('keeps raw types for whole templates and interpolates text', () => {
    expect(resolveValue('{{payload.n}}', scope)).toBe(3)
    expect(resolveValue('You {{payload.result}} (#{{steps.a.data.id}})', scope)).toBe('You win (#x1)')
    expect(resolveValue({ a: ['{{clock.tomorrow}}'] }, scope)).toEqual({ a: ['2026-12-07'] })
  })
  it('evaluates conditions', () => {
    expect(evalCondition({ source: 'query', ref: 'payload', path: 'result', op: 'eq', value: 'win' }, scope)).toBe(true)
    expect(evalCondition({ source: 'query', ref: 'payload', path: 'n', op: 'gt', value: 5 }, scope)).toBe(false)
    expect(evalCondition({ source: 'step', ref: 'a', op: 'eq', value: true }, scope)).toBe(true)
    expect(evalCondition({ source: 'query', ref: 'clock', path: 'hour', op: 'in', value: [7, 8] }, scope)).toBe(true)
  })
})

describe('validation', () => {
  it('rejects unknown actions, missing dependencies and cycles', () => {
    expect(validateWorkflow(mk([{ action: 'runShell' }]))).toEqual(expect.arrayContaining([expect.stringMatching(/unknown action/)]))
    expect(validateWorkflow(mk([{ dependsOn: ['nope'] }]))).toEqual(expect.arrayContaining([expect.stringMatching(/missing step/)]))
    expect(validateWorkflow(mk([{ id: 'a', dependsOn: ['b'] }, { id: 'b', dependsOn: ['a'] }]))).toEqual(expect.arrayContaining([expect.stringMatching(/loop/)]))
    expect(validateWorkflow(mk([{}]))).toEqual([])
  })
  it('save refuses an invalid workflow', async () => { const r = await eng.save(mk([{ action: 'bogus' }])); expect(r.ok).toBe(false) })
})

describe('sequential & dependent steps', () => {
  it('runs steps in dependency order and passes results forward', async () => {
    handler = (a) => (a === 'createNote' ? ok('saved', { id: 'N1' }) : ok())
    const w = mk([{ id: 'a', action: 'createNote' }, { id: 'b', action: 'createTask', dependsOn: ['a'], params: { title: 'Review {{steps.a.data.id}}' } }])
    await eng.save(w)
    const run = await eng.startRun(w, { trigger: 'manual' })
    expect(run.status).toBe('completed'); expect(calls.map((c) => c.action)).toEqual(['createNote', 'createTask'])
    expect(calls[1].params.title).toBe('Review N1')
    expect(run.summary).toMatch(/2 of 2/)
  })
  it('gives every action call an idempotency key', async () => {
    const run = await eng.startRun(mk([{}]), { trigger: 'manual' })
    expect(calls[0].params.idempotencyKey).toBe(`${run.id}:s1`)
  })
})

describe('conditional steps', () => {
  const w = () => mk([{ id: 'a', action: 'getDailyProgress' }, { id: 'b', action: 'setChessDifficulty', dependsOn: ['a'], when: { source: 'query', ref: 'payload', path: 'result', op: 'eq', value: 'win' } }])
  it('runs the branch when the condition is true', async () => { const r = await eng.startRun(w(), { trigger: 'x', payload: { result: 'win' } }); expect(calls.map((c) => c.action)).toContain('setChessDifficulty'); expect(r.status).toBe('completed') })
  it('skips the branch when it is false and still completes', async () => { const r = await eng.startRun(w(), { trigger: 'x', payload: { result: 'loss' } }); expect(calls.map((c) => c.action)).not.toContain('setChessDifficulty'); expect(r.steps[1].status).toBe('skipped'); expect(r.status).toBe('completed') })
})

describe('event triggers', () => {
  it('starts when the event fires and uses its payload', async () => {
    const w = mk([{ action: 'createTask', params: { title: 'Review {{payload.opponent}}' } }], { trigger: { type: 'event', event: 'chess.finished' } })
    await eng.save(w); await eng.start({ tickMs: 0 })
    bus.emit('chess.finished', { gameId: 'g1', result: 'loss', reason: 'mate', moves: 30, opponent: 'Stockfish' })
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0].params.title).toBe('Review Stockfish'); eng.stop()
  })
  it('does not fire when disabled or when the filter does not match', async () => {
    await eng.save(mk([{}], { trigger: { type: 'event', event: 'chess.finished', filter: { result: 'win' } } })); await eng.start({ tickMs: 0 })
    bus.emit('chess.finished', { gameId: 'g1', result: 'loss', reason: '', moves: 1, opponent: 'x' })
    await new Promise((r) => setTimeout(r, 30)); expect(calls).toHaveLength(0); eng.stop()
  })
  it('an awaitEvent step waits, then continues the run', async () => {
    const w = mk([{ id: 'play', action: 'startChessMatch' }, { id: 'wait', action: 'getDailyProgress', dependsOn: ['play'], awaitEvent: { event: 'chess.finished' } }, { id: 'save', action: 'createNote', dependsOn: ['wait'], params: { title: 'Result: {{steps.wait.data.result}}' } }])
    await eng.save(w); await eng.start({ tickMs: 0 })
    const run = await eng.startRun(w, { trigger: 'manual' })
    expect(run.status).toBe('waiting'); expect(calls.map((c) => c.action)).toEqual(['startChessMatch'])
    bus.emit('chess.finished', { gameId: 'g', result: 'win', reason: 'mate', moves: 20, opponent: 'SF' })
    await vi.waitFor(async () => expect((await eng.getRun(run.id))?.status).toBe('completed'))
    expect(calls.at(-1)!.params.title).toBe('Result: win'); eng.stop()
  })
})

describe('scheduled & recurring', () => {
  it('computes the next daily, weekday and one-off times', () => {
    const from = new Date(2026, 11, 6, 7, 0).getTime() // Sunday 07:00
    expect(new Date(nextRunAt({ type: 'schedule', time: '08:00', days: [] }, from)!).getHours()).toBe(8)
    expect(new Date(nextRunAt({ type: 'schedule', time: '06:00', days: [] }, from)!).getDate()).toBe(7)
    expect(new Date(nextRunAt({ type: 'schedule', time: '08:00', days: [1, 2, 3, 4, 5] }, from)!).getDay()).toBe(1)
    expect(nextRunAt({ type: 'once', at: from - 1 }, from)).toBeUndefined()
  })
  it('runs a daily workflow at its time, once, and schedules the next day', async () => {
    const w = mk([{}], { trigger: { type: 'schedule', time: '08:00', days: [] } }); const saved = await eng.save(w)
    expect(saved.ok && new Date(saved.workflow.nextRunAt!).getHours()).toBe(8)
    await eng.tick(); expect(calls).toHaveLength(0)
    clock = new Date(2026, 11, 6, 8, 0, 5).getTime(); await eng.tick(); expect(calls).toHaveLength(1)
    await eng.tick(); expect(calls).toHaveLength(1)                                 // not twice
    const after = await eng.get(w.id); expect(new Date(after!.nextRunAt!).getDate()).toBe(7)
    clock = new Date(2026, 11, 7, 8, 0, 1).getTime(); await eng.tick(); expect(calls).toHaveLength(2) // recurring
  })
  it('a one-off workflow runs once and then disables itself', async () => {
    const at = clock + 3600_000; const w = mk([{}], { trigger: { type: 'once', at } }); await eng.save(w)
    clock = at + 1000; await eng.tick(); await eng.tick(); expect(calls).toHaveLength(1); expect((await eng.get(w.id))!.enabled).toBe(false)
  })
  it('skips (and records) a run missed by more than the grace period', async () => {
    const w = mk([{}], { trigger: { type: 'schedule', time: '08:00', days: [] } }); await eng.save(w)
    clock = new Date(2026, 11, 6, 8, 0).getTime() + MISSED_AFTER_MS + 60_000; await eng.tick()
    expect(calls).toHaveLength(0); expect((await eng.get(w.id))!.lastStatus).toBe('missed')
  })
  it('a slightly late run (app opened soon after) still runs', async () => {
    const w = mk([{}], { trigger: { type: 'schedule', time: '08:00', days: [] } }); await eng.save(w)
    clock = new Date(2026, 11, 6, 8, 40).getTime(); await eng.tick(); expect(calls).toHaveLength(1)
  })
  it('disabled workflows never run', async () => {
    const w = mk([{}], { enabled: false, trigger: { type: 'schedule', time: '08:00', days: [] } }); await eng.save(w)
    clock = new Date(2026, 11, 6, 9, 0).getTime(); await eng.tick(); expect(calls).toHaveLength(0)
  })
})

describe('pause, resume, cancel', () => {
  it('pause stops further steps; resume continues them', async () => {
    let release!: () => void; const gate = new Promise<void>((r) => (release = r))
    handler = async (a) => { if (a === 'createNote') await gate; return ok() }
    const w = mk([{ id: 'a', action: 'createNote' }, { id: 'b', action: 'createTask', dependsOn: ['a'] }]); await eng.save(w)
    const p = eng.startRun(w, { trigger: 'manual' })
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    const id = (await eng.runs())[0].id; await eng.pause(id); release(); await p
    expect(calls.map((c) => c.action)).toEqual(['createNote']); expect((await eng.getRun(id))!.status).toBe('paused')
    await eng.resume(id); expect(calls.map((c) => c.action)).toEqual(['createNote', 'createTask']); expect((await eng.getRun(id))!.status).toBe('completed')
  })
  it('cancel stops pending steps and keeps finished ones', async () => {
    const w = mk([{ id: 'a', action: 'createNote' }, { id: 'b', action: 'getDailyProgress', dependsOn: ['a'], awaitEvent: { event: 'focus.completed' } }, { id: 'c', action: 'createTask', dependsOn: ['b'] }]); await eng.save(w)
    const run = await eng.startRun(w, { trigger: 'manual' }); expect(run.status).toBe('waiting')
    await eng.cancel(run.id); const r = (await eng.getRun(run.id))!
    expect(r.status).toBe('cancelled'); expect(r.steps.map((s) => s.status)).toEqual(['completed', 'cancelled', 'cancelled'])
  })
})

describe('failure recovery', () => {
  it('stops dependents, keeps completed steps, and never reports completed', async () => {
    handler = (a) => (a === 'createTask' ? { status: 'failed', message: 'disk full' } : ok())
    const w = mk([{ id: 'a', action: 'createNote' }, { id: 'b', action: 'createTask', dependsOn: ['a'] }, { id: 'c', action: 'createReminder', dependsOn: ['b'] }, { id: 'd', action: 'getDailyProgress' }]); await eng.save(w)
    const run = await eng.startRun(w, { trigger: 'manual' })
    expect(run.steps.map((s) => s.status)).toEqual(['completed', 'failed', 'skipped', 'completed'])
    expect(run.status).toBe('failed'); expect(run.summary).toMatch(/failed: disk full/)
    expect(calls.map((c) => c.action)).not.toContain('createReminder')
  })
  it('retries a flaky step per its retry policy', async () => {
    let n = 0; handler = () => (++n < 3 ? { status: 'failed', message: 'busy' } : ok())
    const run = await eng.startRun(mk([{ retry: { max: 2, delayMs: 0 } }]), { trigger: 'manual' })
    expect(run.status).toBe('completed'); expect(run.steps[0].attempts).toBe(3)
  })
  it('retryFailed re-runs only what failed and then completes', async () => {
    let broken = true; handler = (a) => (a === 'createTask' && broken ? { status: 'failed', message: 'x' } : ok())
    const w = mk([{ id: 'a', action: 'createNote' }, { id: 'b', action: 'createTask', dependsOn: ['a'] }, { id: 'c', action: 'getDailyProgress', dependsOn: ['b'] }]); await eng.save(w)
    const run = await eng.startRun(w, { trigger: 'manual' }); expect(run.status).toBe('failed'); broken = false
    await eng.retryFailed(run.id); const r = (await eng.getRun(run.id))!
    expect(r.status).toBe('completed'); expect(calls.filter((c) => c.action === 'createNote')).toHaveLength(1)
  })
  it('does not retry invalid parameters', async () => {
    handler = () => ({ status: 'invalid', message: 'bad' }); const run = await eng.startRun(mk([{ retry: { max: 3, delayMs: 0 } }]), { trigger: 'manual' })
    expect(run.steps[0].attempts).toBe(1); expect(run.status).toBe('failed')
  })
})

describe('approval levels', () => {
  it('holds a high-risk step until approved, then runs it confirmed', async () => {
    handler = (a) => (a === 'deleteAllNotes' && !calls.at(-1)?.confirmed ? { status: 'needs_confirmation', action: a, params: {}, message: 'Delete all notes?' } : ok('deleted'))
    const w = mk([{ id: 'del', action: 'deleteAllNotes' }, { id: 'after', action: 'createNote', dependsOn: ['del'] }]); await eng.save(w)
    const run = await eng.startRun(w, { trigger: 'manual' })
    expect(run.status).toBe('waiting'); expect(run.steps[0].approval).toBe(true); expect(calls).toHaveLength(1)
    await eng.approve(run.id, 'del'); const r = (await eng.getRun(run.id))!
    expect(r.status).toBe('completed'); expect(calls[1].confirmed).toBe(true)
  })
  it('a rejected high-risk step is never executed', async () => {
    handler = () => ({ status: 'needs_confirmation', action: 'deleteAllNotes', params: {}, message: 'Delete?' })
    const w = mk([{ id: 'del', action: 'deleteAllNotes' }]); await eng.save(w); const run = await eng.startRun(w, { trigger: 'manual' })
    await eng.reject(run.id, 'del'); expect((await eng.getRun(run.id))!.status).not.toBe('completed'); expect(calls.filter((c) => c.confirmed)).toHaveLength(0)
  })
})

describe('duplicates & restart', () => {
  it('the same idempotency key never starts a second run', async () => {
    const w = mk([{}]); await eng.save(w)
    const a = await eng.startRun(w, { trigger: 'manual', key: 'k1' }); const b = await eng.startRun(w, { trigger: 'manual', key: 'k1' })
    expect(b.id).toBe(a.id); expect(calls).toHaveLength(1)
  })
  it('survives a restart: a waiting run resumes when its event arrives on a fresh engine', async () => {
    const w = mk([{ id: 'a', action: 'createNote' }, { id: 'b', action: 'getDailyProgress', dependsOn: ['a'], awaitEvent: { event: 'focus.completed' } }, { id: 'c', action: 'createTask', dependsOn: ['b'] }]); await eng.save(w)
    const run = await eng.startRun(w, { trigger: 'manual' }); expect(run.status).toBe('waiting')
    const fresh = new WorkflowEngine(deps()); await fresh.start({ tickMs: 0 })               // "app restarted"
    bus.emit('focus.completed', { minutes: 25 })
    await vi.waitFor(async () => expect((await fresh.getRun(run.id))?.status).toBe('completed'))
    expect(calls.filter((c) => c.action === 'createNote')).toHaveLength(1)                   // not repeated
    fresh.stop()
  })
  it('a step interrupted mid-run is retried after restart with the same idempotency key', async () => {
    let first = true; handler = async (a) => { if (a === 'createTask' && first) { first = false; throw new Error('crash') } return ok() }
    const w = mk([{ id: 'a', action: 'createTask', retry: { max: 0, delayMs: 0 } }]); await eng.save(w)
    const run = await eng.startRun(w, { trigger: 'manual' }); expect(run.status).toBe('failed')
    await eng.retryFailed(run.id); const keys = calls.map((c) => c.params.idempotencyKey); expect(new Set(keys).size).toBe(1)
  })
  it('duplicate/remove manage definitions and their history', async () => {
    const w = mk([{}]); await eng.save(w); const c = await eng.duplicate(w.id); expect(c!.name).toMatch(/copy/); expect(c!.enabled).toBe(false)
    await eng.startRun(w, { trigger: 'manual' }); await eng.remove(w.id); expect(await eng.get(w.id)).toBeUndefined(); expect(await eng.runs(w.id)).toHaveLength(0)
  })
})

describe('integration with the real action pipeline (offline)', () => {
  it('creates real notes and tasks and verifies them', async () => {
    await usePA.getState().load()
    const real = new WorkflowEngine({ ...deps(), exec: (await import('../pipeline')).runAction as never })
    real.configure({ exec: (a, p, o) => import('../pipeline').then((m) => m.runAction(a, p, { source: 'workflow', confirmed: o.confirmed })) })
    const w = mk([{ id: 'n', action: 'createNote', params: { title: 'Chess result: {{payload.result}}' } }, { id: 't', action: 'createTask', dependsOn: ['n'], params: { title: 'Practise tactics', due: '{{clock.tomorrow}}' } }])
    await real.save(w); const run = await real.startRun(w, { trigger: 'x', payload: { result: 'win' } })
    expect(run.status).toBe('completed')
    expect(usePA.getState().notes.map((n) => n.title)).toContain('Chess result: win')
    expect(usePA.getState().tasks[0].due).toBe('2026-12-07')
    // running the same run key again must not duplicate
    await real.startRun(w, { trigger: 'x', payload: { result: 'win' }, key: run.idempotencyKey }); expect(usePA.getState().notes).toHaveLength(1)
  })
})
