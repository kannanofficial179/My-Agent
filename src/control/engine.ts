/**
 * The executor. UNDERSTAND and PLAN happen in planner.ts; this runs VALIDATE → NAVIGATE → EXECUTE → VERIFY → COMPLETE.
 * Success is only ever reported after a step's own verification has read the stored state and found the result.
 */
import { currentPath, go } from '@/agent/nav'
import { checkPath } from './allowlist'
import { Blocked, NotFound, Stopped, hidePointer, installNavigationGuard, pause, sleep } from './driver'
import { REGISTRY } from './skills'
import { markRunning, useControl } from './store'
import type { BorderState, Ctx, Phase, Plan, PlanStep } from './types'

let current: { plan: Plan; abort: AbortController } | null = null
let paused = false
let confirmResolve: ((ok: boolean) => void) | null = null

export const isRunning = () => !!current
export const activePlan = () => current?.plan ?? null
export const isPaused = () => paused

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`)
export function newPlan(goal: string, steps: { kind: string; params: Record<string, unknown>; dependsOn?: string[] }[]): Plan {
  const made: PlanStep[] = steps.map((s, i) => ({ id: `s${i + 1}`, kind: s.kind, module: REGISTRY[s.kind]?.module ?? null, label: REGISTRY[s.kind]?.label(s.params) ?? s.kind, params: { ...s.params }, dependsOn: s.dependsOn ?? (i ? [`s${i}`] : []), status: 'pending', attempts: 0 }))
  return { id: uid(), goal, steps: made, createdAt: Date.now(), outcome: 'running' }
}

/** Checked before anything moves: unknown actions, disallowed modules/routes, bad parameters, bad ordering. */
export function validatePlan(plan: Plan, enabled: readonly string[]): string | null {
  const seen = new Set<string>()
  for (const s of plan.steps) {
    const def = REGISTRY[s.kind]
    if (!def) return `“${s.kind}” is not an action Bobo Control knows.`
    if (def.module && !enabled.includes(def.module)) return `${def.module} is not allowed in Bobo Control settings.`
    const bad = def.validate(s.params); if (bad) return bad
    if (s.kind === 'navigate') { const v = checkPath(String(s.params.path), enabled as never); if (!v.ok) return v.reason }
    for (const d of s.dependsOn) if (!seen.has(d)) return `Step ${s.id} depends on ${d}, which does not come before it.`
    seen.add(s.id)
  }
  return null
}

function set(p: Partial<ReturnType<typeof useControl.getState>>) { useControl.getState().set(p) }
const flash = (b: BorderState, ms: number) => { set({ border: b }); setTimeout(() => { if (useControl.getState().border === b && !current) set({ border: 'idle' }) }, ms) }

export function stopNow(reason = 'Stopped by you') {
  if (!current) return false
  current.abort.abort()
  confirmResolve?.(false); confirmResolve = null
  paused = false; clearResume()
  set({ border: 'stopped', activity: reason, confirm: null })
  useControl.getState().say(reason)
  return true
}
let resumeTimer: ReturnType<typeof setTimeout> | null = null
export const RESUME_MS = 3000
const clearResume = () => { if (resumeTimer) clearTimeout(resumeTimer); resumeTimer = null }
/** Pausing is instant. Resuming first shows a short "retrieving previous actions" state, then carries on where it stopped. */
export function setPaused(p: boolean) {
  if (!current) return
  clearResume()
  if (p) { paused = true; set({ session: 'paused', border: 'paused', activity: 'You have the app — tap resume when ready' }); return }
  if (!paused) return
  set({ session: 'running', border: 'active', activity: 'Retrieving previous actions…' })
  const run = current
  resumeTimer = setTimeout(() => {
    resumeTimer = null
    if (current !== run) return
    paused = false
    set({ activity: 'Resumed' })
  }, RESUME_MS)
}
export const answerConfirm = (ok: boolean) => { confirmResolve?.(ok); confirmResolve = null; set({ confirm: null }) }

async function waitWhilePaused(signal: AbortSignal) { while (paused) await sleep(120, signal) }

function askConfirm(text: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((res) => {
    confirmResolve = res
    signal.addEventListener('abort', () => res(false), { once: true })
    set({ confirm: { id: uid(), text }, border: 'active', activity: 'Waiting for your confirmation' })
  })
}

const phase = (p: Phase) => useControl.getState().say(p)

export interface RunResult { plan: Plan; ok: boolean; summary: string }

/** Runs one validated plan to the end (or until stopped). Only one plan runs at a time. */
export async function runPlan(plan: Plan): Promise<RunResult> {
  const store = useControl.getState()
  const enabled = store.prefs.modules
  const own = plan.steps.length > 0 && plan.steps.every((s) => REGISTRY[s.kind]?.gate)
  if (own) { for (const s of plan.steps) { const no = REGISTRY[s.kind].gate!(s.params); if (no) return reject(plan, no) } }
  else if (!store.prefs.enabled) return reject(plan, 'Bobo Control is turned off. Turn it on in Settings → Bobo Control.')
  if (current) return reject(plan, 'Bobo is already working on something. Stop it first, or wait for it to finish.')
  phase('VALIDATE')
  const bad = validatePlan(plan, enabled)
  if (bad) return reject(plan, bad)

  const abort = new AbortController()
  current = { plan, abort }
  plan.startedAt = Date.now(); plan.outcome = 'running'
  markRunning(plan)
  set({ session: 'running', plan, border: 'active', activity: 'Starting', notice: null })
  const unguard = installNavigationGuard((why) => { useControl.getState().say(`Blocked: ${why}`); set({ blocked: [why, ...useControl.getState().blocked].slice(0, 20) }) })
  const ctx: Ctx = { signal: abort.signal, speed: store.prefs.speed, plan, border: (b) => { if (!abort.signal.aborted) set({ border: b }) }, activity: (t) => { if (!abort.signal.aborted) set({ activity: t }) } }
  let cur: PlanStep = plan.steps[0]
  ctx.micro = (label) => { const m = (cur.micro ??= []); for (const x of m) if (x.state === 'active') x.state = 'done'; m.push({ label, state: 'active' }); touch() }
  ctx.progress = (step, item) => {
    const clamp = (n: number) => Math.max(0, Math.min(1, n)), seen = (n?: number) => Math.floor((n ?? 0) * 100), m = cur.micro?.find((x) => x.state === 'active'), was = [seen(cur.progress), seen(m?.progress)]
    cur.progress = Math.max(cur.progress ?? 0, clamp(step)); if (m && item !== undefined) m.progress = Math.max(m.progress ?? 0, clamp(item))
    if (!abort.signal.aborted && (seen(cur.progress) !== was[0] || seen(m?.progress) !== was[1])) touch()
  }
  const touch = () => { set({ plan: { ...plan, steps: plan.steps.map((s) => ({ ...s })) } }); markRunning(plan) }
  let failure = ''

  try {
    for (const step of plan.steps) {
      if (abort.signal.aborted) throw new Stopped()
      await waitWhilePaused(abort.signal)
      const blocked = step.dependsOn.find((d) => plan.steps.find((x) => x.id === d)?.status !== 'done')
      if (blocked) { step.status = 'skipped'; step.error = `Skipped because ${blocked} did not finish.`; touch(); continue }
      const def = REGISTRY[step.kind]
      cur = step
      step.startedAt = Date.now(); step.status = 'running'; touch()
      set({ activity: step.label })

      if (def.destructive) {
        phase('VALIDATE')
        const ok = await askConfirm(`${step.label}? This cannot be undone.`, abort.signal)
        if (!ok) { if (abort.signal.aborted) throw new Stopped(); step.status = 'cancelled'; step.error = 'You declined.'; touch(); failure = 'You declined, so nothing was deleted.'; break }
      }

      let verified: string | null = null
      for (let attempt = 1; attempt <= 3 && verified === null; attempt++) {
        step.attempts = attempt
        try {
          // duplicate prevention: never run again if the first try already got there
          const done = attempt > 1 || step.kind === 'navigate' ? null : await def.already?.(ctx, step.params)
          if (done) { step.result = 'Already done'; verified = done; break }
          if (attempt > 1) { const d = await def.already?.(ctx, step.params); if (d) { verified = d; break } }
          // NAVIGATE: make sure the page this step works on is the one on screen (also the recovery path after a failed navigation)
          const page = def.page?.(step.params)
          if (page && currentPath() !== page.split(/[?#]/)[0]) {
            phase('NAVIGATE'); ctx.border('navigating'); ctx.activity(`Going to ${page}`); ctx.micro?.(`Go to ${page}`)
            const v = checkPath(page, enabled); if (!v.ok) throw new Blocked(v.reason)
            if (!(await go(page))) throw new NotFound(`Could not open ${page}.`)
            await pause(ctx)
          }
          phase('EXECUTE')
          const r = await def.run(ctx, step.params)
          if (typeof r === 'string') step.result = r
          step.status = 'verifying'; touch(); phase('VERIFY'); ctx.border('verifying'); ctx.activity('Checking it really happened')
          verified = await def.verify(ctx, step.params)
        } catch (e) {
          if (e instanceof Stopped || abort.signal.aborted) throw new Stopped()
          if (e instanceof NotFound && attempt < 3) { useControl.getState().say(`Retrying ${step.label}: ${e.message}`); await sleep(250 * attempt, abort.signal); continue }
          throw e
        }
      }
      for (const x of step.micro ?? []) x.state = 'done'
      step.status = 'done'; step.verification = verified ?? undefined; step.endedAt = Date.now(); touch()
    }
    phase('COMPLETE')
    plan.outcome = failure ? 'failed' : 'completed'; plan.error = failure || undefined
  } catch (e) {
    if (e instanceof Stopped || abort.signal.aborted) {
      plan.outcome = 'stopped'; plan.error = 'Stopped before it finished.'
      for (const s of plan.steps) if (s.status === 'running' || s.status === 'verifying' || s.status === 'pending') { s.status = 'cancelled'; s.error = 'Stopped' }
    } else {
      plan.outcome = 'failed'; plan.error = e instanceof Error ? e.message : String(e)
      const s = plan.steps.find((x) => x.status === 'running' || x.status === 'verifying')
      if (s) { s.status = 'failed'; s.error = plan.error; s.endedAt = Date.now(); for (const x of s.micro ?? []) if (x.state === 'active') x.state = 'failed' }
      for (const x of plan.steps) if (x.status === 'pending') { x.status = 'skipped'; x.error = 'Not run because an earlier step failed.' }
    }
  } finally {
    unguard(); hidePointer()
  }
  return finish(plan)
}

function finish(plan: Plan): RunResult {
  plan.endedAt = Date.now()
  current = null; paused = false; markRunning(null)
  const s = useControl.getState()
  s.pushHistory(plan)
  const ok = plan.outcome === 'completed'
  set({ session: s.prefs.enabled ? 'ready' : 'off', plan: { ...plan }, activity: ok ? 'Done' : plan.outcome === 'stopped' ? 'Stopped' : plan.error ?? 'Failed', notice: plan.outcome === 'stopped' ? null : { kind: ok ? 'ok' : 'error', text: ok ? plan.steps.filter((x) => x.kind !== 'navigate').map((x) => x.verification).filter(Boolean).join(' · ') || 'Done' : plan.error ?? 'Failed' } })
  if (ok) flash('completed', 1300)
  else if (plan.outcome === 'stopped') flash('stopped', 450)
  else flash('failed', 2600)
  const done = plan.steps.filter((x) => x.status === 'done' && x.kind !== 'navigate')
  const summary = ok ? (done.map((x) => x.verification).filter(Boolean).join('. ') || 'Done') + '.' : plan.outcome === 'stopped' ? `Stopped. ${done.length ? `Already finished and verified: ${done.map((x) => x.verification).join('; ')}.` : 'Nothing was changed.'}` : `That did not work: ${plan.error}${done.length ? ` (Finished before the problem: ${done.map((x) => x.verification).join('; ')}.)` : ''}`
  return { plan, ok, summary }
}

function reject(plan: Plan, why: string): RunResult {
  plan.outcome = 'rejected'; plan.error = why; plan.endedAt = Date.now()
  useControl.getState().say(`Rejected: ${why}`)
  return { plan, ok: false, summary: why }
}

/** Ask the person to approve something mid-run. Resolves false if they decline or stop the run. */
export const confirmFromUser = askConfirm
