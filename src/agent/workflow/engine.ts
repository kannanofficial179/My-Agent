import type { StepRun, Workflow, WorkflowRun, WorkflowStep } from '@/db/types'
import { newId } from '@/lib/game'
import { ACTIONS } from '../actions/registry'
import type { Outcome } from '../actions/types'
import { bus, type EventName } from '../bus'
import { runAction } from '../pipeline'
import { deleteRunsFor, deleteWorkflowRow, getRun, listRuns, listWorkflows, putRun, putWorkflow } from '../storage'
import { nextRunAt } from './schedule'
import { evalCondition, resolveValue, type Scope } from './template'

export interface EngineDeps {
  exec: (action: string, params: Record<string, unknown>, o: { confirmed?: boolean }) => Promise<Outcome>
  now: () => number
  sleep: (ms: number) => Promise<void>
  notify?: (text: string) => void
}
const defaultDeps: EngineDeps = {
  exec: (a, p, o) => runAction(a, p, { source: 'workflow', confirmed: o.confirmed }),
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
}

const TERMINAL = new Set(['completed', 'failed', 'cancelled', 'skipped'])
/** A scheduled run that is later than this when the app finally opens is skipped (and recorded as missed). */
export const MISSED_AFTER_MS = 6 * 3600_000
const EVENTS: EventName[] = ['task.completed', 'reminder.dismissed', 'focus.completed', 'game.completed', 'chess.finished', 'note.created']

export function validateWorkflow(w: Pick<Workflow, 'name' | 'steps' | 'trigger'>): string[] {
  const errors: string[] = []
  if (!w.name.trim()) errors.push('A workflow needs a name.')
  if (!w.steps.length) errors.push('A workflow needs at least one step.')
  const ids = new Set<string>()
  for (const s of w.steps) {
    if (ids.has(s.id)) errors.push(`Duplicate step id “${s.id}”.`)
    ids.add(s.id)
    if (!ACTIONS[s.action]) errors.push(`Step “${s.id}” uses an unknown action “${s.action}”.`)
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
  return errors
}

type Listener = () => void

export class WorkflowEngine {
  private live = new Map<string, WorkflowRun>()
  private driving = new Set<string>()
  private again = new Set<string>()
  private starting = new Map<string, Promise<WorkflowRun>>()
  private listeners = new Set<Listener>()
  private unsubs: (() => void)[] = []
  private timer: ReturnType<typeof setInterval> | null = null
  constructor(private deps: EngineDeps = defaultDeps) {}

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
    if (opts.tickMs !== 0) this.timer = setInterval(() => { void this.tick() }, opts.tickMs ?? 15000)
    await this.tick()
  }
  stop() { this.unsubs.forEach((u) => u()); this.unsubs = []; if (this.timer) clearInterval(this.timer); this.timer = null }

  /** After a restart: interrupted steps become pending again (idempotency keys prevent duplicates) and runs continue. */
  async recover() {
    for (const r of await listRuns()) {
      if (!['running', 'waiting', 'paused'].includes(r.status) || !r.def) continue
      for (const s of r.steps) if (s.status === 'running') s.status = 'pending'
      this.live.set(r.id, r)
      await putRun(r)
      if (r.status !== 'paused') void this.drive(r.id)
    }
    this.changed()
  }

  private async primeSchedules() {
    for (const w of await listWorkflows()) {
      if (w.enabled && !w.nextRunAt && (w.trigger.type === 'schedule' || w.trigger.type === 'once')) {
        const n = nextRunAt(w.trigger, this.deps.now()); if (n) await putWorkflow({ ...w, nextRunAt: n })
      }
    }
  }

  // ------------------------------------------------------------ definitions
  async save(w: Workflow): Promise<{ ok: true; workflow: Workflow } | { ok: false; errors: string[] }> {
    const errors = validateWorkflow(w); if (errors.length) return { ok: false, errors }
    const row: Workflow = { ...w, updatedAt: this.deps.now(), nextRunAt: w.enabled ? nextRunAt(w.trigger, this.deps.now()) : undefined }
    await putWorkflow(row); this.changed(); return { ok: true, workflow: row }
  }
  async list() { return listWorkflows() }
  async get(id: string) { return (await listWorkflows()).find((w) => w.id === id) }
  async setEnabled(id: string, enabled: boolean) { const w = await this.get(id); if (!w) return false; await this.save({ ...w, enabled }); return true }
  async duplicate(id: string) { const w = await this.get(id); if (!w) return null; const c: Workflow = { ...w, id: newId(), name: `${w.name} (copy)`, enabled: false, createdAt: this.deps.now(), nextRunAt: undefined, lastRunAt: undefined, lastStatus: undefined }; await putWorkflow(c); this.changed(); return c }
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
    const existing = (await listRuns(w.id)).find((r) => r.idempotencyKey === key)
    if (existing) return existing
    const run: WorkflowRun = {
      id: newId(), workflowId: w.id, workflowName: w.name, startedAt: this.deps.now(), status: 'running', trigger: o.trigger, idempotencyKey: key, payload: o.payload, def: structuredClone(w),
      steps: w.steps.map((s): StepRun => ({ stepId: s.id, status: 'pending', attempts: 0 })),
    }
    this.live.set(run.id, run); await putRun(run)
    const stored = (await this.get(w.id)) ?? w
    await putWorkflow({ ...stored, lastRunAt: run.startedAt, lastStatus: 'running' })
    this.changed()
    await this.drive(run.id)
    return this.live.get(run.id) ?? run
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
    const l = this.live.get(id); if (l) return l
    const r = await getRun(id); if (r) this.live.set(id, r); return r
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
    for (const w of await listWorkflows()) {
      if (!w.enabled || w.trigger.type !== 'event' || w.trigger.event !== event || !this.matches(w.trigger.filter, payload)) continue
      await this.startRun(w, { trigger: `event:${event}`, payload, key: `${w.id}:${event}:${stable(payload)}:${Math.floor(this.deps.now() / 2000)}` })
    }
  }
  private matches(filter: Record<string, unknown> | undefined, payload: unknown): boolean {
    if (!filter) return true
    return Object.entries(filter).every(([k, v]) => (payload as Record<string, unknown> | undefined)?.[k] === v)
  }

  /** Run every scheduled workflow whose time has come (also used after the app was closed). */
  async tick(at = this.deps.now()) {
    for (const w of await listWorkflows()) {
      if (!w.enabled || !w.nextRunAt || w.nextRunAt > at) continue
      const due = w.nextRunAt
      const next = nextRunAt(w.trigger, at)
      if (at - due > MISSED_AFTER_MS) { await putWorkflow({ ...w, nextRunAt: next, lastStatus: 'missed' }); this.changed(); continue }
      await putWorkflow({ ...w, nextRunAt: next, enabled: w.trigger.type === 'once' ? false : w.enabled })
      await this.startRun({ ...w, nextRunAt: next }, { trigger: w.trigger.type, key: `${w.id}@${due}` })
    }
  }

  // ------------------------------------------------------------ execution
  private async drive(runId: string) {
    if (this.driving.has(runId)) { this.again.add(runId); return }
    this.driving.add(runId)
    try { do { this.again.delete(runId); await this.pass(runId) } while (this.again.has(runId)) } finally { this.driving.delete(runId) }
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
    const defs = new Map(r.def.steps.map((s) => [s.id, s]))
    for (let guard = 0; guard < 200; guard++) {
      if ((r.status as string) === 'paused' || (r.status as string) === 'cancelled') return
      let progressed = false
      for (const sr of r.steps) {
        if (sr.status !== 'pending') continue
        const def = defs.get(sr.stepId)!
        const deps = def.dependsOn.map((d) => r.steps.find((x) => x.stepId === d)!)
        if (deps.some((d) => d.status === 'failed' || d.status === 'cancelled' || d.status === 'skipped')) {
          sr.status = 'skipped'; sr.finishedAt = this.deps.now(); sr.error = deps.some((d) => d.status === 'failed') ? 'A step it depends on did not finish' : undefined
          sr.message = deps.some((d) => d.status === 'failed') ? 'Not run: an earlier step failed' : 'Not run'; progressed = true; continue
        }
        if (!deps.every((d) => d.status === 'completed')) continue
        await this.runStep(r, def, sr); progressed = true
        await this.persist(r)
        if ((r.status as string) === 'paused' || (r.status as string) === 'cancelled') return
      }
      if (!progressed) break
    }
    await this.settle(r)
  }

  private async runStep(r: WorkflowRun, def: WorkflowStep, sr: StepRun) {
    const scope = this.scope(r)
    if (def.when && !evalCondition(def.when, scope)) { sr.status = 'skipped'; sr.message = 'Condition not met'; sr.finishedAt = this.deps.now(); return }
    sr.startedAt ??= this.deps.now()
    if (def.awaitEvent) { sr.status = 'waiting'; sr.message = `Waiting for: ${def.awaitEvent.event.replace('.', ' ')}`; return }
    sr.status = 'running'; await this.persist(r)
    const params = resolveValue(def.params, scope) as Record<string, unknown>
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
    if (last?.status === 'ok') { sr.status = 'completed'; sr.message = last.result.message; sr.result = { ok: true, message: last.result.message, data: last.result.data }; return }
    if (last?.status === 'needs_confirmation') { sr.status = 'waiting'; sr.approval = true; sr.finishedAt = undefined; sr.message = `Needs your approval: ${last.message}`; return }
    sr.status = 'failed'; sr.error = last && 'message' in last ? last.message : 'The action failed'; sr.message = sr.error; sr.result = { ok: false, message: sr.error }
  }

  /** Decide the run's overall status. A run is never "completed" while any required step failed. */
  private async settle(r: WorkflowRun) {
    const st = r.steps.map((s) => s.status)
    const open = st.some((s) => !TERMINAL.has(s))
    const failed = st.includes('failed')
    if (open) {
      r.status = st.includes('waiting') ? 'waiting' : 'running'
      if (failed && !st.includes('waiting')) r.status = 'running'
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
    if (w) await putWorkflow({ ...w, lastRunAt: r.startedAt, lastStatus: r.status })
  }
}

const stable = (p: unknown) => { try { return JSON.stringify(p) } catch { return '' } }

export const engine = new WorkflowEngine()
