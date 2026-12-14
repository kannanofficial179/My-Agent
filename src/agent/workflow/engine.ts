import type { StepRun, Workflow, WorkflowRun, WorkflowStep } from '@/db/types'
import { newId } from '@/lib/game'
import { useApp } from '@/store/app'
import { status as pluginStatus } from '@/plugins/center/manager'
import { dateKey } from '@/pa/logic'
import { ACTIONS } from '../actions/registry'
import type { Outcome } from '../actions/types'
import { bus, EVENT_LABELS, type EventName } from '../bus'
import { runAction } from '../pipeline'
import { deleteRunsFor, deleteWorkflowRow, getRun, listRuns, listWorkflows, putRun, putWorkflow } from '../storage'
import { nextRunAt } from './schedule'
import { derivedSubjects, readState } from './state'
import { evalCondition, resolveValue, type Scope } from './template'

export interface EngineDeps {
  exec: (action: string, params: Record<string, unknown>, o: { confirmed?: boolean }) => Promise<Outcome>
  now: () => number
  sleep: (ms: number) => Promise<void>
  notify?: (text: string) => void
  /** The master "pause all automations" switch. */ paused?: () => boolean
  state?: (now: number) => Promise<Record<string, number>>
  connected?: (plugin: string) => boolean
}
const defaultDeps: EngineDeps = {
  paused: () => !!useApp.getState().settings.automationsPaused,
  state: readState,
  connected: (id) => ['connected', 'ready'].includes(pluginStatus(id)),
  exec: (a, p, o) => runAction(a, p, { source: 'workflow', confirmed: o.confirmed }),
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
}

const TERMINAL = new Set(['completed', 'failed', 'cancelled', 'skipped'])
/** A scheduled run that is later than this when the app finally opens is skipped (and recorded as missed). */
export const MISSED_AFTER_MS = 6 * 3600_000
export const EVENTS = Object.keys(EVENT_LABELS) as EventName[]
/** Three failed automatic runs in a row switch a workflow off instead of letting it fail for ever. */
export const MAX_FAIL_STREAK = 3
/** A workflow may not edit, start or delete workflows, or wipe the assistant: that only happens when a person asks. */
export const NOT_A_STEP = new Set(['createWorkflow', 'saveWorkflowDraft', 'updateWorkflow', 'activateWorkflow', 'setWorkflowEnabled', 'deleteWorkflow', 'runWorkflow', 'runAdhocWorkflow', 'retryWorkflow', 'cancelWorkflow', 'pauseAllWorkflows', 'clearAssistantHistory', 'createAssistant', 'updateAssistant', 'deleteAssistant', 'activateAssistant', 'setDefaultAssistant'])

/** Safe to run a second time: reads nothing into the world, or the action itself refuses duplicates by key. */
export function repeatable(action: string): boolean {
  const def = ACTIONS[action]; if (!def) return false
  const shape = (def.schema as unknown as { shape?: Record<string, unknown> }).shape
  return def.risk === 'low' || !!shape?.idempotencyKey
}

/** One tab at a time, where the browser can arrange it (Web Locks). `ifFree` gives up instead of queueing. */
async function withLock<T>(name: string, fn: () => Promise<T>, ifFree = false): Promise<T | undefined> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (!locks) return fn()
  return locks.request(name, { ifAvailable: ifFree }, async (lock) => (lock ? fn() : undefined))
}

export function validateWorkflow(w: Pick<Workflow, 'name' | 'steps' | 'trigger'>): string[] {
  const errors: string[] = []
  if (!w.name.trim()) errors.push('A workflow needs a name.')
  if (!w.steps.length) errors.push('A workflow needs at least one step.')
  const ids = new Set<string>()
  for (const s of w.steps) {
    if (ids.has(s.id)) errors.push(`Duplicate step id “${s.id}”.`)
    ids.add(s.id)
    if (!ACTIONS[s.action]) errors.push(`Step “${s.id}” uses an unknown action “${s.action}”.`)
    else if (NOT_A_STEP.has(s.action)) errors.push(`Step “${s.id}” uses “${s.action}”, which only a person can ask for.`)
    if (s.delayMin !== undefined && !(s.delayMin >= 0 && s.delayMin <= 10080)) errors.push('A delay can be at most 7 days.')
  }
  for (const s of w.steps) for (const d of s.dependsOn) if (!ids.has(d)) errors.push(`Step “${s.id}” depends on a missing step “${d}”.`)
  // cycle check
  const visiting = new Set<string>(), seen = new Set<string>()
  const byId = new Map(w.steps.map((s) => [s.id, s]))
  const visit = (id: string): boolean => {
    if (seen.has(id)) return false; if (visiting.has(id)) return true
    visiting.add(id); const cyc = (byId.get(id)?.dependsOn ?? []).some(visit); visiting.delete(id); seen.add(id); return cyc
  }
  if (w.steps.some((s) => visit(s.id))) errors.push('The steps depend on each other in a loop.')
  if (w.trigger.type === 'event' && !EVENTS.includes(w.trigger.event as EventName)) errors.push(`Unknown event “${w.trigger.event}”.`)
  if (w.trigger.type === 'monthly' && !(w.trigger.day >= 1 && w.trigger.day <= 31)) errors.push('Pick a day of the month from 1 to 31.')
  if ((w.trigger.type === 'schedule' || w.trigger.type === 'monthly') && !/^([01]\d|2[0-3]):[0-5]\d$/.test(w.trigger.time)) errors.push('Pick a time of day.')
  return errors
}

type Listener = () => void

export class WorkflowEngine {
  private live = new Map<string, WorkflowRun>()
  private driving = new Set<string>()
  private again = new Set<string>()
  private starting = new Map<string, Promise<WorkflowRun>>()
  private listeners = new Set<Listener>()
  private wake: ReturnType<typeof setTimeout> | null = null
  private unsubs: (() => void)[] = []
  private timer: ReturnType<typeof setInterval> | null = null
  private deps: EngineDeps
  constructor(deps: EngineDeps = defaultDeps) { this.deps = { ...defaultDeps, ...deps } }

  configure(d: Partial<EngineDeps>) { this.deps = { ...this.deps, ...d } }
  subscribe(l: Listener): () => void { this.listeners.add(l); return () => this.listeners.delete(l) }
  private changed() { this.listeners.forEach((l) => l()) }

  // ------------------------------------------------------------ lifecycle
  /** Recover unfinished runs, wire event triggers and start the scheduler tick. */
  async start(opts: { tickMs?: number } = {}) {
    await this.recover()
    await this.primeSchedules()
    this.unsubs.forEach((u) => u()); this.unsubs = EVENTS.map((e) => bus.on(e, (p) => { void this.handleEvent(e, p) }))
    if (this.timer) clearInterval(this.timer)
    if (opts.tickMs !== 0) {
      this.timer = setInterval(() => { void this.tick().then(() => this.arm()) }, opts.tickMs ?? 15000)
      // background tabs are throttled: catch up the moment the app is looked at or comes back online
      if (typeof document !== 'undefined') {
        const wakeUp = () => { if (!document.hidden) void this.tick().then(() => this.arm()) }
        document.addEventListener('visibilitychange', wakeUp); window.addEventListener('online', wakeUp)
        this.unsubs.push(() => { document.removeEventListener('visibilitychange', wakeUp); window.removeEventListener('online', wakeUp) })
      }
    }
    await this.tick()
    if (opts.tickMs !== 0) await this.arm()
  }
  stop() { this.unsubs.forEach((u) => u()); this.unsubs = []; if (this.timer) clearInterval(this.timer); this.timer = null; if (this.wake) clearTimeout(this.wake); this.wake = null }
  /** Wake exactly when the next scheduled run or delayed step is due, not only on the 15-second beat. */
  private async arm() {
    if (this.wake) clearTimeout(this.wake); this.wake = null
    if (!this.timer) return
    const times = [...(await listWorkflows()).filter((w) => w.enabled && w.nextRunAt).map((w) => w.nextRunAt!), ...[...this.live.values()].flatMap((r) => r.steps.filter((s) => s.status === 'waiting' && s.resumeAt).map((s) => s.resumeAt!))]
    if (!times.length) return
    const wait = Math.min(3600_000, Math.max(500, Math.min(...times) - this.deps.now()))
    this.wake = setTimeout(() => { void this.tick().then(() => this.arm()) }, wait)
  }

  /** After a restart: interrupted steps become pending again (idempotency keys prevent duplicates) and runs continue. */
  async recover() {
    for (const r of await listRuns()) {
      if (!['running', 'waiting', 'blocked', 'paused'].includes(r.status) || !r.def) continue
      // another open tab is running it right now: leave it alone
      await withLock(`hobbay-wf-run-${r.id}`, async () => {
        for (const s of r.steps) {
          if (s.status !== 'running') continue
          const action = r.def!.steps.find((d) => d.id === s.stepId)?.action ?? ''
          if (repeatable(action)) s.status = 'pending'
          else { s.status = 'failed'; s.error = s.message = 'Interrupted while running. It may already have happened, so it was not repeated. Check, then retry if needed.' }
        }
        this.live.set(r.id, r)
        await putRun(r)
      }, true)
      if (this.live.has(r.id) && r.status !== 'paused') void this.drive(r.id)
    }
    this.changed()
  }

  private async primeSchedules() {
    for (const w of await listWorkflows()) {
      if (w.enabled && !w.nextRunAt && w.trigger.type !== 'manual' && w.trigger.type !== 'event') {
        const n = this.nextFor(w); if (n) await putWorkflow({ ...w, nextRunAt: n })
      }
    }
  }

  // ------------------------------------------------------------ definitions
  async save(w: Workflow): Promise<{ ok: true; workflow: Workflow } | { ok: false; errors: string[] }> {
    const errors = validateWorkflow(w); if (errors.length) return { ok: false, errors }
    const now = this.deps.now()
    if (w.enabled && w.trigger.type === 'once' && w.trigger.at <= now) return { ok: false, errors: ['That date and time are already past.'] }
    if (w.enabled && w.steps.some((s) => s.unresolved)) return { ok: false, errors: ['Some steps still need setting up, so it can’t be switched on yet.'] }
    const prev = await this.get(w.id)
    const switchedOn = w.enabled && !prev?.enabled
    const row: Workflow = {
      ...w, updatedAt: now, version: (prev?.version ?? 0) + 1, draft: w.enabled ? undefined : w.draft,
      activatedAt: switchedOn ? now : w.activatedAt, failStreak: switchedOn ? 0 : w.failStreak, pausedReason: w.enabled ? undefined : w.pausedReason,
    }
    row.nextRunAt = row.enabled ? this.nextFor(row) : undefined
    await putWorkflow(row); this.changed(); void this.arm(); return { ok: true, workflow: row }
  }
  async list() { return listWorkflows() }
  async get(id: string) { return (await listWorkflows()).find((w) => w.id === id) }
  private nextFor(w: Workflow, from = this.deps.now()) { return nextRunAt(w.trigger, Math.max(from, (w.startAt ?? 0) - 1)) }
  async setEnabled(id: string, enabled: boolean) { const w = await this.get(id); if (!w) return false; return (await this.save({ ...w, enabled })).ok }
  async duplicate(id: string) { const w = await this.get(id); if (!w) return null; const c: Workflow = { ...w, id: newId(), name: `${w.name} (copy)`, enabled: false, draft: true, createdAt: this.deps.now(), nextRunAt: undefined, lastRunAt: undefined, lastStatus: undefined, activatedAt: undefined, failStreak: 0, pausedReason: undefined }; await putWorkflow(c); this.changed(); return c }
  async remove(id: string) {
    for (const r of [...this.live.values()]) if (r.workflowId === id && !TERMINAL.has(r.status)) await this.cancel(r.id)
    await deleteWorkflowRow(id); await deleteRunsFor(id); this.changed()
  }

  // ------------------------------------------------------------ runs
  /** Start a run. The same idempotency key never starts a second run. */
  async startRun(w: Workflow, o: { trigger: string; payload?: unknown; key?: string }): Promise<WorkflowRun> {
    const key = o.key ?? `${w.id}:${o.trigger}:${this.deps.now()}`
    const flying = this.starting.get(`${w.id}|${key}`); if (flying) return flying
    const p = this.startRunOnce(w, o, key); this.starting.set(`${w.id}|${key}`, p)
    try { return await p } finally { this.starting.delete(`${w.id}|${key}`) }
  }
  private async startRunOnce(w: Workflow, o: { trigger: string; payload?: unknown }, key: string): Promise<WorkflowRun> {
    // the check and the first save happen as one claim, so two tabs cannot both start it
    const claim = (await withLock('hobbay-wf-claim', () => this.claim(w, o, key)))!
    if (!claim.fresh) return claim.run
    const run = claim.run
    const stored = (await this.get(w.id)) ?? w
    await putWorkflow({ ...stored, lastRunAt: run.startedAt, lastStatus: 'running' })
    this.changed()
    await this.drive(run.id)
    return this.live.get(run.id) ?? run
  }
  private async claim(w: Workflow, o: { trigger: string; payload?: unknown }, key: string): Promise<{ run: WorkflowRun; fresh: boolean }> {
    const existing = (await listRuns(w.id)).find((r) => r.idempotencyKey === key)
    if (existing) return { run: existing, fresh: false }
    const run: WorkflowRun = {
      id: newId(), workflowId: w.id, workflowName: w.name, startedAt: this.deps.now(), status: 'running', trigger: o.trigger, idempotencyKey: key, payload: o.payload, def: structuredClone(w),
      steps: w.steps.map((s): StepRun => ({ stepId: s.id, status: 'pending', attempts: 0 })),
    }
    this.live.set(run.id, run); await putRun(run)
    return { run, fresh: true }
  }
  /** Automatic runs respect the start date, end date and daily limit. Running by hand does not. */
  private async allowed(w: Workflow): Promise<boolean> {
    const now = this.deps.now()
    if (w.startAt && now < w.startAt) return false
    if (w.limits?.endDate && dateKey(new Date(now)) > w.limits.endDate) {
      await putWorkflow({ ...w, enabled: false, nextRunAt: undefined, pausedReason: 'Reached its end date.' }); this.changed(); return false
    }
    if (w.limits?.maxRunsPerDay) {
      const today = dateKey(new Date(now))
      const n = (await listRuns(w.id)).filter((r) => r.trigger !== 'manual' && dateKey(new Date(r.startedAt)) === today).length
      if (n >= w.limits.maxRunsPerDay) return false
    }
    return true
  }
  /** Continue a run that was waiting for a plugin to be connected. */
  async unblock(runId: string) {
    const r = await this.runOf(runId); if (!r || r.status !== 'blocked') return false
    r.status = 'running'; for (const s of r.steps) if (s.blocked) { s.blocked = false; s.status = 'pending' }
    await this.persist(r); await this.drive(runId); return true
  }
  async runNow(id: string) { const w = await this.get(id); if (!w) return null; return this.startRun(w, { trigger: 'manual' }) }

  async pause(runId: string) { const r = await this.runOf(runId); if (!r || TERMINAL.has(r.status)) return false; r.status = 'paused'; for (const s of r.steps) if (s.status === 'pending') s.status = 'paused'; await this.persist(r); return true }
  async resume(runId: string) {
    const r = await this.runOf(runId); if (!r || r.status !== 'paused') return false
    r.status = 'running'; for (const s of r.steps) if (s.status === 'paused') s.status = 'pending'
    await this.persist(r); await this.drive(runId); return true
  }
  async cancel(runId: string) {
    const r = await this.runOf(runId); if (!r || TERMINAL.has(r.status)) return false
    for (const s of r.steps) if (!TERMINAL.has(s.status)) { s.status = 'cancelled'; s.finishedAt = this.deps.now() }
    r.status = 'cancelled'; r.finishedAt = this.deps.now(); r.summary = this.summarise(r)
    await this.persist(r); await this.finishWorkflow(r); return true
  }
  /** A high-risk step is held until the user approves it here. */
  async approve(runId: string, stepId: string) {
    const r = await this.runOf(runId); const s = r?.steps.find((x) => x.stepId === stepId)
    if (!r || !s || !s.approval || s.status !== 'waiting') return false
    s.approved = true; s.approval = false; s.status = 'pending'; r.status = 'running'; await this.persist(r); await this.drive(runId); return true
  }
  async reject(runId: string, stepId: string) {
    const r = await this.runOf(runId); const s = r?.steps.find((x) => x.stepId === stepId)
    if (!r || !s || s.status !== 'waiting') return false
    s.status = 'cancelled'; s.approval = false; s.message = 'Not approved'; await this.persist(r); await this.drive(runId); return true
  }
  async retryFailed(runId: string) {
    const r = await this.runOf(runId); if (!r || r.status !== 'failed') return false
    for (const s of r.steps) if (s.status === 'failed' || (s.status === 'skipped' && /did not finish/.test(s.error ?? ''))) { s.status = 'pending'; s.error = undefined; s.attempts = 0 }
    r.status = 'running'; r.finishedAt = undefined; await this.persist(r); await this.drive(runId); return true
  }

  async runs(workflowId?: string) { const rows = await listRuns(workflowId); return rows.map((r) => this.live.get(r.id) ?? r) }
  async getRun(id: string) { return this.live.get(id) ?? (await getRun(id)) }

  private async runOf(id: string): Promise<WorkflowRun | undefined> {
    // while this tab is running it, its copy is the current one; otherwise another tab may have moved it on
    if (this.driving.has(id)) return this.live.get(id)
    const r = (await getRun(id)) ?? this.live.get(id); if (r) this.live.set(id, r); return r
  }
  private async persist(r: WorkflowRun) { await putRun(r); this.changed() }

  // ------------------------------------------------------------ events & scheduling
  async handleEvent(event: EventName, payload: unknown) {
    // 1. steps waiting for this event
    for (const r of [...this.live.values()]) {
      if (TERMINAL.has(r.status) || r.status === 'paused' || !r.def) continue
      let hit = false
      for (const s of r.steps) {
        const def = r.def.steps.find((d) => d.id === s.stepId)
        if (s.status === 'waiting' && def?.awaitEvent?.event === event && this.matches(def.awaitEvent.filter, payload)) {
          s.status = 'completed'; s.finishedAt = this.deps.now(); s.result = { ok: true, message: 'Event received', data: payload }; s.message = 'Event received'; hit = true
        }
      }
      if (hit) { await this.persist(r); await this.drive(r.id) }
    }
    // 2. workflows triggered by this event
    if (this.deps.paused?.()) return
    for (const w of await listWorkflows()) {
      if (!w.enabled || w.trigger.type !== 'event' || w.trigger.event !== event || !this.matches(w.trigger.filter, payload)) continue
      if (!(await this.allowed(w))) continue
      await this.startRun(w, { trigger: `event:${event}`, payload, key: `${w.id}:${event}:${stable(payload)}:${Math.floor(this.deps.now() / 2000)}` })
    }
  }
  private matches(filter: Record<string, unknown> | undefined, payload: unknown): boolean {
    if (!filter) return true
    return Object.entries(filter).every(([k, v]) => k === 'leadMinutes' || (payload as Record<string, unknown> | undefined)?.[k] === v)
  }

  /** Run every scheduled workflow whose time has come (also used after the app was closed). */
  async tick(at = this.deps.now()) {
    const paused = !!this.deps.paused?.()
    // claim due occurrences first: a second tab then reads the new next-run time and leaves them alone
    const due = (await withLock('hobbay-wf-tick', async () => {
      const out: { w: Workflow; due: number }[] = []
      for (const w of await listWorkflows()) {
        if (!w.enabled || !w.nextRunAt || w.nextRunAt > at) continue
        const when = w.nextRunAt
        const next = this.nextFor(w, at)
        const once = w.trigger.type === 'once'
        if (paused) { await putWorkflow({ ...w, nextRunAt: next, enabled: once ? false : w.enabled, lastStatus: 'missed' }); this.changed(); continue }
        if (at - when > MISSED_AFTER_MS) {
          await putWorkflow({ ...w, nextRunAt: next, lastStatus: 'missed', enabled: once ? false : w.enabled }); this.changed()
          this.deps.notify?.(`“${w.name}” was due while the app was closed, so it was skipped.`); continue
        }
        const row = { ...w, nextRunAt: next, enabled: once ? false : w.enabled }
        await putWorkflow(row)
        out.push({ w: row, due: when })
      }
      return out
    })) ?? []
    for (const { w, due: when } of due) if (await this.allowed(w)) await this.startRun(w, { trigger: w.trigger.type, key: `${w.id}@${when}` })
    if (paused) return
    // triggers worked out from records: overdue or nearly-due tasks, routines whose time has passed
    for (const w of await listWorkflows()) {
      if (!w.enabled) continue
      for (const s of await derivedSubjects(w, at)) if (await this.allowed(w)) await this.startRun(w, { trigger: `event:${w.trigger.type === 'event' ? w.trigger.event : ''}`, payload: s.payload, key: `${w.id}:${s.key}` })
    }
    // delayed steps whose wait is over, and runs held back while everything was paused
    for (const r of [...this.live.values()]) {
      if (TERMINAL.has(r.status) || r.status === 'paused') continue
      let due = false
      for (const s of r.steps) if (s.status === 'waiting' && s.resumeAt && s.resumeAt <= at) { s.status = 'pending'; due = true }
      if (due) { r.status = 'running'; await this.persist(r) }
      if (due || (r.status === 'running' && !this.driving.has(r.id) && r.steps.some((s) => s.status === 'pending'))) await this.drive(r.id)
    }
  }

  // ------------------------------------------------------------ execution
  private async drive(runId: string) {
    if (this.driving.has(runId)) { this.again.add(runId); return }
    this.driving.add(runId)
    try {
      await withLock(`hobbay-wf-run-${runId}`, async () => { do { this.again.delete(runId); await this.pass(runId) } while (this.again.has(runId)) }, true)
    } finally { this.driving.delete(runId) }
  }

  private scope(r: WorkflowRun): Scope {
    const now = new Date(this.deps.now()); const p = (n: number) => String(n).padStart(2, '0'); const key = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
    const tom = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const steps: Scope['steps'] = {}
    for (const s of r.steps) if (s.result) steps[s.stepId] = s.result as Scope['steps'][string]
    return { payload: r.payload, steps, clock: { iso: now.toISOString(), hour: now.getHours(), weekday: now.getDay(), today: key(now), tomorrow: key(tom) } }
  }

  private async pass(runId: string) {
    const r = this.live.get(runId); if (!r || !r.def || TERMINAL.has(r.status) || r.status === 'paused') return
    if (r.trigger !== 'manual' && r.trigger !== 'chat' && this.deps.paused?.()) return
    const defs = new Map(r.def.steps.map((s) => [s.id, s]))
    for (let guard = 0; guard < 200; guard++) {
      if ((r.status as string) === 'paused' || (r.status as string) === 'cancelled') return
      let progressed = false
      for (const sr of r.steps) {
        if (sr.status !== 'pending') continue
        const def = defs.get(sr.stepId)!
        const deps = def.dependsOn.map((d) => r.steps.find((x) => x.stepId === d)!)
        // where branches meet, one finished path is enough once every path has settled
        const any = def.join === 'any' && deps.length > 1
        if (any && !deps.every((d) => TERMINAL.has(d.status))) continue
        if (any ? !deps.some((d) => d.status === 'completed') : deps.some((d) => d.status === 'failed' || d.status === 'cancelled' || d.status === 'skipped')) {
          sr.status = 'skipped'; sr.finishedAt = this.deps.now(); sr.error = deps.some((d) => d.status === 'failed') ? 'A step it depends on did not finish' : undefined
          sr.message = deps.some((d) => d.status === 'failed') ? 'Not run: an earlier step failed' : 'Not run'; progressed = true; continue
        }
        if (!any && !deps.every((d) => d.status === 'completed')) continue
        await this.runStep(r, def, sr); progressed = true
        await this.persist(r)
        if ((r.status as string) === 'paused' || (r.status as string) === 'cancelled') return
      }
      if (!progressed) break
    }
    await this.settle(r)
  }

  private async runStep(r: WorkflowRun, def: WorkflowStep, sr: StepRun) {
    // the wait comes first, so a condition is judged when the time is up, not before
    if (def.delayMin && sr.resumeAt === undefined) {
      sr.resumeAt = this.deps.now() + def.delayMin * 60000; sr.status = 'waiting'; sr.message = `Waiting until ${new Date(sr.resumeAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}`
      return
    }
    const scope = this.scope(r)
    if (def.when?.source === 'state' || JSON.stringify(def.params).includes('{{state.')) scope.state = await this.deps.state?.(this.deps.now())
    if (def.when && !evalCondition(def.when, scope)) { sr.status = 'skipped'; sr.message = 'Condition not met'; sr.finishedAt = this.deps.now(); return }
    sr.startedAt ??= this.deps.now()
    if (def.unresolved) { sr.status = 'failed'; sr.message = sr.error = `Not set up yet: “${def.unresolved}”`; sr.finishedAt = this.deps.now(); return }
    if (def.awaitEvent) { sr.status = 'waiting'; sr.message = `Waiting for: ${def.awaitEvent.event.replace('.', ' ')}`; return }
    sr.status = 'running'; await this.persist(r)
    const params = resolveValue(def.params, scope) as Record<string, unknown>
    sr.input = short(params)
    if ((def.action === 'readPlugin' || def.action === 'writePlugin') && this.deps.connected && !this.deps.connected(String(params.plugin))) {
      sr.status = 'waiting'; sr.blocked = true; sr.message = `Connect ${String(params.plugin)} in Settings → Plugins, then press Continue.`
      this.deps.notify?.(`“${r.workflowName}” is waiting: ${sr.message}`)
      return
    }
    const attempts = 1 + Math.max(0, def.retry?.max ?? 0)
    let last: Outcome | null = null
    for (let i = 0; i < attempts; i++) {
      sr.attempts++
      try { last = await this.deps.exec(def.action, { ...params, idempotencyKey: `${r.id}:${def.id}` }, { confirmed: sr.approved }) }
      catch (e) { last = { status: 'failed', message: e instanceof Error ? e.message : String(e) } }
      if (last.status === 'ok' || last.status === 'needs_confirmation' || last.status === 'invalid' || last.status === 'unknown_action') break
      if (i < attempts - 1) await this.deps.sleep(def.retry?.delayMs ?? 0)
    }
    sr.finishedAt = this.deps.now()
    if (last?.status === 'ok') { sr.verified = !!ACTIONS[def.action]?.verify; sr.status = 'completed'; sr.message = last.result.message; sr.result = { ok: true, message: last.result.message, data: last.result.data }; return }
    if (last?.status === 'needs_confirmation') { sr.status = 'waiting'; sr.approval = true; sr.finishedAt = undefined; sr.message = `Needs your approval: ${last.message}`; this.deps.notify?.(`“${r.workflowName}” needs your approval. Open Automations to review it.`); return }
    sr.status = 'failed'; sr.error = last && 'message' in last ? last.message : 'The action failed'; sr.message = sr.error; sr.result = { ok: false, message: sr.error }
  }

  /** Decide the run's overall status. A run is never "completed" while any required step failed. */
  private async settle(r: WorkflowRun) {
    const st = r.steps.map((s) => s.status)
    const open = st.some((s) => !TERMINAL.has(s))
    const failed = st.includes('failed')
    if (open) {
      r.status = r.steps.some((s) => s.blocked) ? 'blocked' : st.includes('waiting') ? 'waiting' : 'running'
      await this.persist(r); return
    }
    r.status = failed ? 'failed' : st.every((s) => s === 'cancelled') ? 'cancelled' : 'completed'
    r.finishedAt = this.deps.now(); r.summary = this.summarise(r)
    await this.persist(r); await this.finishWorkflow(r)
    this.deps.notify?.(failed ? `Workflow “${r.workflowName}” did not finish: ${r.summary}` : `Workflow “${r.workflowName}” finished: ${r.summary}`)
  }

  private summarise(r: WorkflowRun): string {
    const done = r.steps.filter((s) => s.status === 'completed').length; const failed = r.steps.filter((s) => s.status === 'failed')
    const f = failed[0] ? ` — “${r.def?.steps.find((d) => d.id === failed[0].stepId)?.label ?? failed[0].stepId}” failed: ${failed[0].error}` : ''
    return `${done} of ${r.steps.length} steps completed${f}`
  }
  private async finishWorkflow(r: WorkflowRun) {
    const w = (await listWorkflows()).find((x) => x.id === r.workflowId)
    if (!w) return
    const automatic = r.trigger !== 'manual' && r.trigger !== 'chat'
    const failStreak = r.status === 'failed' && automatic ? (w.failStreak ?? 0) + 1 : r.status === 'completed' ? 0 : (w.failStreak ?? 0)
    const stop = w.enabled && failStreak >= MAX_FAIL_STREAK
    await putWorkflow({ ...w, lastRunAt: r.startedAt, lastStatus: r.status, failStreak, ...(stop ? { enabled: false, nextRunAt: undefined, pausedReason: `Switched off after ${failStreak} failed runs in a row.` } : {}) })
    if (stop) this.deps.notify?.(`“${w.name}” failed ${failStreak} times in a row, so I switched it off. Open Automations to see why.`)
    this.changed()
  }
}

const stable = (p: unknown) => { try { return JSON.stringify(p) } catch { return '' } }
/** What a step was given, without keys or long text. */
const short = (p: Record<string, unknown>) => stable(Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'idempotencyKey').map(([k, v]) => [k, typeof v === 'string' && v.length > 80 ? `${v.slice(0, 80)}…` : v]))).slice(0, 300)

export const engine = new WorkflowEngine()
