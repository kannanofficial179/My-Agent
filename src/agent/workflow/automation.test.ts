import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Workflow, WorkflowStep } from '@/db/types'
import { closeDb } from '@/db/db'
import { useLife } from '@/life/store'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { dateKey } from '@/pa/logic'
import { ACTIONS } from '../actions/registry'
import type { Outcome } from '../actions/types'
import { bus } from '../bus'
import { dropContextCache, loadContext } from '../context'
import { handleMessage, setPreprocessor } from '../dialogue'
import { setNavigator } from '../nav'
import { CAPABILITIES, TRIGGERS, cleanParams, missingFields } from './capabilities'
import { workflowPreprocess } from './chat'
import { engine, repeatable, validateWorkflow, WorkflowEngine, type EngineDeps } from './engine'
import { planWithModel, readPlan } from './llmPlan'
import { nextRunAt } from './schedule'
import { derivedSubjects, readState } from './state'
import { TEMPLATES, fromTemplate } from './templates'

const NOW = new Date()
NOW.setHours(9, 0, 0, 0)
const say = (t: string) => handleMessage(t, { now: NOW })
const only = async () => { const all = await engine.list(); expect(all).toHaveLength(1); return all[0] }

beforeEach(async () => {
  engine.stop()
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); bus.clear(); window.location.hash = '#/'
  await useApp.getState().reload(); await usePA.getState().load(); await useLife.getState().load(); setPreprocessor(workflowPreprocess)
  await useApp.getState().patchSettings({ automationsPaused: false })
  setNavigator((to) => { window.location.hash = `#${to}` })
  await engine.start({ tickMs: 0 })
})

/** "yes" to the preview, then the stored automation. */
async function approve(request: string) {
  const ask = await say(request)
  expect(ask.pendingConfirm, `${request} → ${ask.text}`).toBe(true)
  expect(await engine.list()).toHaveLength(0)
  await say('yes')
  return only()
}
const actions = (w: Workflow) => w.steps.map((s) => s.action)

describe('the example goals become real automations', () => {
  it('1: a morning reminder keeps the whole list and does not ask for the time twice', async () => {
    const w = await approve('Every morning at 6 AM, remind me to wake up, drink water and exercise.')
    expect(w.trigger).toMatchObject({ type: 'schedule', time: '06:00' })
    expect(actions(w)).toEqual(['createReminder'])
    expect(String(w.steps[0].params.title).toLowerCase()).toContain('drink water and exercise')
  })
  it('2: a missed routine asks about rescheduling', async () => {
    const w = await approve('If I miss my daily routine, ask me whether I want to reschedule it.')
    expect(w.trigger).toMatchObject({ type: 'event', event: 'routine.missed' }); expect(actions(w)).toEqual(['askToReschedule'])
  })
  it('3: the Sunday review asks for the time, then analyses progress (not a chess game)', async () => {
    const q = await say('Every Sunday evening, analyze my weekly progress and prepare a summary.')
    expect(q.text).toMatch(/what time/i)
    const ask = await say('6 PM'); expect(ask.pendingConfirm).toBe(true); await say('yes')
    const w = await only()
    expect(w.trigger).toMatchObject({ type: 'schedule', time: '18:00', days: [0] })
    expect(actions(w)).toEqual(['getWeeklyProgress', 'createNote'])
  })
  it('4: a high-priority task gets a reminder before its deadline, and it really runs', async () => {
    const w = await approve('When I add a high-priority task, remind me before its deadline.')
    expect(w.trigger).toMatchObject({ type: 'event', event: 'task.created', filter: { priority: 'high' } })
    const due = dateKey(new Date(Date.now() + 2 * 86400000))
    await usePA.getState().addTask({ title: 'Low one', due, priority: 'low' })
    await usePA.getState().addTask({ title: 'Submit report', due, dueTime: '15:00', priority: 'high' })
    await vi.waitFor(() => expect(usePA.getState().reminders.map((r) => r.title)).toEqual(['Due soon: Submit report']))
    expect(new Date(usePA.getState().reminders[0].at).getHours()).toBe(14)
  })
  it('5: the nightly review', async () => {
    const w = await approve('Every night at 10 PM, ask me to review my day.')
    expect(w.trigger).toMatchObject({ type: 'schedule', time: '22:00' }); expect(actions(w)).toEqual(['postAssistantMessage', 'showDailySummary'])
  })
  it('6: completing every routine congratulates once, when the last one is done', async () => {
    const w = await approve('If I complete all my daily routines, congratulate me and update my progress.')
    expect(w.trigger).toMatchObject({ type: 'event', event: 'routine.all_completed' }); expect(actions(w)).toEqual(['postAssistantMessage', 'getDailyProgress'])
    const a = await useLife.getState().addRoutine({ name: 'Water', start: '07:00' }); const b = await useLife.getState().addRoutine({ name: 'Walk', start: '08:00' })
    await useLife.getState().markRoutine(a.id, dateKey(new Date()), 'done')
    expect(await engine.runs(w.id)).toHaveLength(0)
    await useLife.getState().markRoutine(b.id, dateKey(new Date()), 'done')
    await vi.waitFor(async () => expect((await engine.runs(w.id))[0]?.status).toBe('completed'))
    await useLife.getState().markRoutine(b.id, dateKey(new Date()), 'done')
    expect(await engine.runs(w.id)).toHaveLength(1)
  })
  it('"help me follow my healthy routine" builds the check-back step with its condition', async () => {
    const w = await approve('Every morning at 6 AM, help me follow my healthy routine.')
    expect(actions(w)).toEqual(['postAssistantMessage', 'getDailyRoutines', 'askToReschedule'])
    expect(w.steps[2]).toMatchObject({ delayMin: 120, when: { source: 'state', ref: 'routines.remaining' } })
  })
  it('Thanglish pause and run commands work', async () => {
    await say('ella automations um pause pannu'); expect(useApp.getState().settings.automationsPaused).toBe(true)
  })
})

describe('editing by conversation', () => {
  it('changes the preview before it is saved, without making a second workflow', async () => {
    await say('Every night at 10 PM, ask me to review my day.')
    const changed = await say('change the time to 9:30 pm'); expect(changed.pendingConfirm).toBe(true)
    await say('yes')
    expect((await only()).trigger).toMatchObject({ time: '21:30' })
  })
  it('keeps a draft from a template and follows it up: time, step, save, start tomorrow', async () => {
    const made = await say('create a morning workflow'); expect(made.text).toMatch(/draft/i)
    let w = await only(); expect(w.draft).toBe(true); expect(w.enabled).toBe(false)
    const steps = w.steps.length
    await say('change the time to 7'); await say('add exercise'); await say('save it')
    w = await only(); expect(w.trigger).toMatchObject({ time: '07:00' }); expect(w.steps).toHaveLength(steps + 1); expect(w.draft).toBe(true)
    dropContextCache()                                                 // as after a page refresh
    expect((await loadContext()).wfDraft?.id).toBe(w.id)
    const ask = await say('start it tomorrow'); expect(ask.pendingConfirm).toBe(true); expect((await only()).enabled).toBe(false)
    await say('yes')
    w = await only(); expect(w.enabled).toBe(true); expect(w.draft).toBeUndefined()
    expect(w.nextRunAt!).toBeGreaterThanOrEqual(w.startAt!)
  })
  it('does not swallow an ordinary request while a draft is open', async () => {
    await say('create a night workflow'); const steps = (await only()).steps.length
    await say('add a task to buy milk')
    expect((await only()).steps).toHaveLength(steps); expect(usePA.getState().tasks.map((t) => t.title.toLowerCase())).toContain('buy milk')
  })
  it('deleting needs approval', async () => {
    await say('create a night workflow')
    const ask = await say('delete night routine workflow'); expect(ask.pendingConfirm).toBe(true); expect(await engine.list()).toHaveLength(1)
    await say('yes'); expect(await engine.list()).toHaveLength(0)
  })
  it('runs, pauses and reports by name', async () => {
    await engine.save({ ...fromTemplate(TEMPLATES[1]), enabled: true, draft: false })
    const ran = await say('run my night workflow now'); expect(ran.ok, ran.text).toBe(true)
    await say('pause my night workflow'); expect((await only()).enabled).toBe(false)
    expect((await say('show failed workflows')).text).toMatch(/no failed/i)
  })
})

const ok = (): Outcome => ({ status: 'ok', result: { ok: true, message: 'ok', data: {} } })
let clock = 0
let called: string[] = []
let outcome: (a: string) => Outcome = ok
const fake = (extra: Partial<EngineDeps> = {}) => new WorkflowEngine({ exec: async (a) => { called.push(a); return outcome(a) }, now: () => clock, sleep: async () => {}, notify: () => {}, paused: () => false, ...extra })
const mk = (steps: Partial<WorkflowStep>[], extra: Partial<Workflow> = {}): Workflow => ({
  id: `w${Math.random().toString(36).slice(2, 8)}`, name: 'T', enabled: true, trigger: { type: 'manual' }, createdAt: 1, updatedAt: 1,
  steps: steps.map((s, i) => ({ id: `s${i + 1}`, action: 'createNote', params: {}, dependsOn: i ? [`s${i}`] : [], ...s })) as WorkflowStep[], ...extra,
})

describe('execution', () => {
  beforeEach(() => { engine.stop(); bus.clear(); clock = new Date(2026, 11, 14, 7, 0).getTime(); called = []; outcome = ok })

  it('waits for a delay, then judges the condition against real state', async () => {
    let remaining = 1
    const eng = fake({ state: async () => ({ 'routines.remaining': remaining }) })
    const w = mk([{}, { action: 'askToReschedule', delayMin: 60, when: { source: 'state', ref: 'routines.remaining', op: 'gt', value: 0 } }]); await eng.save(w)
    const run = await eng.startRun(w, { trigger: 'manual' }); expect(run.status).toBe('waiting'); expect(called).toEqual(['createNote'])
    clock += 59 * 60000; await eng.tick(); expect(called).toEqual(['createNote'])
    clock += 2 * 60000; await eng.tick(); expect(called).toEqual(['createNote', 'askToReschedule'])
    remaining = 0; const again = await eng.startRun(w, { trigger: 'manual', key: 'b' }); clock += 61 * 60000; await eng.tick()
    expect((await eng.getRun(again.id))!.steps[1].status).toBe('skipped')
  })
  it('two engines (two tabs) run a due occurrence once', async () => {
    const a = fake(); const b = fake()
    await a.save(mk([{}], { trigger: { type: 'schedule', time: '07:30', days: [] } }))
    clock += 31 * 60000
    await a.tick(); await b.tick(); await a.tick()
    expect(called).toEqual(['createNote'])
  })
  it('nothing automatic runs while everything is paused; running by hand still works', async () => {
    let paused = true
    const eng = fake({ paused: () => paused })
    await eng.save(mk([{}], { trigger: { type: 'schedule', time: '07:30', days: [] } }))
    clock += 31 * 60000; await eng.tick(); expect(called).toEqual([])
    paused = false; await eng.tick(); expect(called).toEqual([])          // the skipped occurrence is not replayed
    const [w] = await eng.list(); await eng.runNow(w.id); expect(called).toEqual(['createNote'])
  })
  it('respects the daily limit and switches off after three failed automatic runs', async () => {
    const eng = fake()
    const limited = mk([{}], { trigger: { type: 'event', event: 'note.created' }, limits: { maxRunsPerDay: 1 } }); await eng.save(limited)
    await eng.handleEvent('note.created', { id: '1' }); clock += 5000; await eng.handleEvent('note.created', { id: '2' })
    expect(called).toEqual(['createNote']); await eng.remove(limited.id)
    outcome = () => ({ status: 'failed', message: 'no' })
    await eng.save(mk([{}], { trigger: { type: 'event', event: 'note.created' } }))
    for (let i = 0; i < 4; i++) { clock += 5000; await eng.handleEvent('note.created', { id: `f${i}` }) }
    const [w] = await eng.list(); expect(w.enabled).toBe(false); expect(w.pausedReason).toMatch(/3 failed/); expect(await eng.runs(w.id)).toHaveLength(3)
  })
  it('a disconnected plugin blocks the run until it is connected and the person continues', async () => {
    let connected = false
    const eng = fake({ connected: () => connected })
    const w = mk([{ action: 'readPlugin', params: { plugin: 'todoist', op: 'list' } }, {}]); await eng.save(w)
    const run = await eng.startRun(w, { trigger: 'manual' }); expect(run.status).toBe('blocked'); expect(called).toEqual([])
    connected = true; await eng.unblock(run.id)
    expect((await eng.getRun(run.id))!.status).toBe('completed'); expect(called).toEqual(['readPlugin', 'createNote'])
  })
  it('after a restart, a step that may already have happened is not repeated', async () => {
    const { getDb } = await import('@/db/db')
    const eng = fake(); const w = mk([{ action: 'setChessDifficulty', params: { delta: 1 } }])
    await (await getDb()).put('workflowRuns', { id: 'r1', workflowId: w.id, workflowName: 'T', startedAt: clock, status: 'running', trigger: 'manual', idempotencyKey: 'k', def: w, steps: [{ stepId: 's1', status: 'running', attempts: 1 }] })
    await eng.recover(); await eng.getRun('r1')
    await vi.waitFor(async () => expect((await eng.getRun('r1'))!.status).toBe('failed'))
    expect(called).toEqual([]); expect(repeatable('setChessDifficulty')).toBe(false); expect(repeatable('createNote')).toBe(true)
  })
  it('monthly runs use the last day of a short month', () => {
    const at = nextRunAt({ type: 'monthly', day: 31, time: '09:00' }, new Date(2027, 1, 1).getTime())!
    expect(new Date(at).getDate()).toBe(28)
    expect(new Date(nextRunAt({ type: 'schedule', time: '06:00', days: [], tz: 'Asia/Kolkata' }, Date.UTC(2026, 11, 14, 0, 0))!).toISOString()).toBe('2026-12-14T00:30:00.000Z')
  })
  it('overdue tasks fire once each, and only if they became overdue after activation', async () => {
    const w = mk([{}], { trigger: { type: 'event', event: 'task.overdue' }, activatedAt: new Date(2026, 11, 14, 6, 0).getTime() })
    await usePA.getState().load()
    await usePA.getState().addTask({ title: 'Old', due: '2026-12-01' })
    await usePA.getState().addTask({ title: 'Fresh', due: '2026-12-14', dueTime: '06:30' })
    expect((await derivedSubjects(w, clock)).map((s) => s.payload.title)).toEqual(['Fresh'])
    expect((await readState(clock))['tasks.overdue']).toBe(2)
    const eng = fake(); await eng.save({ ...w, enabled: false }); await (await import('@/db/db')).getDb().then((db) => db.put('workflows', w))
    await eng.tick(); await eng.tick(); expect(called).toEqual(['createNote'])
  })
})

describe('registry, templates and untrusted plans', () => {
  it('every offered action exists and every template is valid', () => {
    for (const c of CAPABILITIES) expect(ACTIONS[c.action], c.action).toBeTruthy()
    for (const t of TEMPLATES) { const w = fromTemplate(t); expect(validateWorkflow(w), t.id).toEqual([]); expect(w.enabled).toBe(false); for (const s of w.steps) expect(ACTIONS[s.action].schema.safeParse({ ...s.params, taskId: 'x', id: undefined }).success, `${t.id} ${s.action}`).toBe(true) }
    expect(new Set(TRIGGERS.map((t) => t.id)).size).toBe(TRIGGERS.length)
  })
  it('builder input is converted and checked', () => {
    expect(cleanParams('startFocusSession', { minutes: '25', label: '' })).toEqual({ minutes: 25 })
    expect(missingFields({ action: 'createTask', params: { title: ' ' } })[0]).toMatch(/Task/)
  })
  it('a workflow cannot manage workflows', () => {
    expect(validateWorkflow(mk([{ action: 'deleteWorkflow' }]))[0]).toMatch(/only a person/)
  })
  it('a model plan is only accepted when every part is real, and stays a draft', async () => {
    expect(readPlan('{"name":"x","trigger":{"type":"manual"},"steps":[{"action":"runShell","params":{}}]}', 'x').ok).toBe(false)
    expect(readPlan('{"name":"x","trigger":{"type":"event","event":"webhook"},"steps":[{"action":"getDailyProgress"}]}', 'x').ok).toBe(false)
    const good = readPlan('{"name":"x","trigger":{"type":"schedule","time":"07:00"},"steps":[{"action":"getDailyProgress"}]}', 'x')
    expect(good.ok && good.workflow.enabled).toBe(false); expect(good.ok && good.workflow.draft).toBe(true)
    expect(await planWithModel('anything')).toBeNull()                  // no provider configured
  })
})
