/**
 * Image-generation jobs for the chat. A job is created the moment a request is understood, shown as a card straight away, runs through the
 * same runGeneration() as everything else (real Cloudflare call through /api/image), and is saved so the card survives a refresh.
 * Status text comes only from steps that really happen. There is no progress number because the provider reports none.
 */
import { create } from 'zustand'
import { useAuth } from '@/lib/auth'
import { runGeneration, type GenRequest, type Hooks } from './generate'
import { getJob, putJob, type JobRecord } from './gallery'
import type { ModelInfo } from './api'

interface State { jobs: Record<string, JobRecord>; load: (id: string) => Promise<void> }
export const useJobs = create<State>((set, get) => ({
  jobs: {},
  async load(id) {
    if (get().jobs[id]) return
    const uid = useAuth.getState().user?.uid ?? 'local'; const j = await getJob(uid, id); if (!j) return
    // a job that was running when the app closed can't be resumed: say so instead of showing a spinner forever
    const stale = (j.status === 'QUEUED' || j.status === 'PROCESSING') && !running.has(id)
    const fixed: JobRecord = stale ? { ...j, status: 'FAILED', statusText: '', completedAt: Date.now(), error: { code: 'interrupted', message: 'The app was closed while this was being made. It may have used one free image. You can try again.', charged: 0 } } : j
    if (stale) await putJob(fixed)
    set((s) => ({ jobs: { ...s.jobs, [id]: fixed } }))
  },
}))

const running = new Map<string, AbortController>()
const TIMEOUT_MS = 75_000
const newId = () => `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
const save = (j: JobRecord) => { useJobs.setState((s) => ({ jobs: { ...s.jobs, [j.id]: j } })); void putJob(j).catch(() => {}) }
const patch = (id: string, p: Partial<JobRecord>) => { const cur = useJobs.getState().jobs[id]; if (cur) save({ ...cur, ...p }) }
const same = (a: GenRequest, b: GenRequest) => a.prompt === b.prompt && a.ratio === b.ratio && a.style === b.style && a.count === b.count && a.size === b.size

type Extra = Pick<Hooks, 'access' | 'confirmPaid' | 'verify'>

/** Creates the job and starts it. An identical request that is already running returns that job instead of starting another. */
export function startJob(req: GenRequest, extra: Extra = {}, uid = useAuth.getState().user?.uid ?? 'local'): string {
  for (const j of Object.values(useJobs.getState().jobs)) if (j.uid === uid && (j.status === 'QUEUED' || j.status === 'PROCESSING') && same(j.req, req)) return j.id
  const id = newId(); const now = Date.now()
  save({ id, uid, status: 'QUEUED', statusText: 'Understanding your image idea…', req: { ...req }, creationIds: [], createdAt: now, attempt: 1 })
  void run(id, extra)
  return id
}
/** Runs the same job again (Retry, Regenerate, an edited prompt). The earlier pictures stay in My Creations. */
export function rerun(id: string, changes: Partial<GenRequest> = {}, extra: Extra = {}) {
  const j = useJobs.getState().jobs[id]; if (!j || running.has(id)) return
  save({ ...j, req: { ...j.req, ...changes }, status: 'QUEUED', statusText: 'Understanding your image idea…', error: undefined, partial: undefined, needsChoice: false, completedAt: undefined, attempt: j.attempt + 1 })
  void run(id, extra)
}
export function cancelJob(id: string) { running.get(id)?.abort() }
export const isRunning = (id: string) => running.has(id)

async function run(id: string, extra: Extra) {
  const j0 = useJobs.getState().jobs[id]; if (!j0) return
  const ctl = new AbortController(); running.set(id, ctl)
  const timer = setTimeout(() => ctl.abort('timeout'), TIMEOUT_MS)
  patch(id, { status: 'PROCESSING', startedAt: Date.now() })
  try {
    const o = await runGeneration(j0.req, { ...extra, uid: j0.uid, signal: ctl.signal, onStatus: (s) => patch(id, { statusText: s }) })
    const now = Date.now()
    if (o.state === 'done') patch(id, { status: 'COMPLETED', statusText: '', completedAt: now, access: o.access, provider: o.model.provider, model: o.model.label, creationIds: o.made.map((m) => m.id), width: o.width, height: o.height, charged: o.charged, remaining: o.quota?.remaining, partial: o.partial, error: undefined })
    else if (o.state === 'cancelled') patch(id, { status: 'CANCELLED', statusText: '', completedAt: now })
    else if (o.state === 'needs-choice') patch(id, { status: 'FAILED', statusText: '', completedAt: now, needsChoice: true, personalReady: o.personalReady, error: { code: 'quota-exhausted', message: o.reason, charged: 0 } })
    else patch(id, { status: 'FAILED', statusText: '', completedAt: now, error: { code: o.code, message: o.message, charged: o.charged } })
  } catch {
    patch(id, { status: 'FAILED', statusText: '', completedAt: Date.now(), error: { code: 'failed', message: 'Image generation failed.', charged: 0 } })
  } finally {
    clearTimeout(timer); running.delete(id)
    // an abort by the timer is a failure the person can retry; an abort by Cancel is a cancellation
    const j = useJobs.getState().jobs[id]
    if (j?.status === 'CANCELLED' && ctl.signal.reason === 'timeout') patch(id, { status: 'FAILED', error: { code: 'timeout', message: 'The image took too long, so I stopped waiting. If it was made anyway, it may have used a free image. You can try again.', charged: 0 } })
  }
}
export type { ModelInfo }
