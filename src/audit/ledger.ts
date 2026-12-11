/**
 * Every repair ever attempted: what, why, how it ended, and whether the problem came back. It is how a returning problem
 * is recognised and how an automatic repair knows to stop trying. Names the user typed are blanked out before saving.
 */
import { getContextRow, putContextRow } from '@/agent/storage'
import type { Confidence, Priority, Risk, TaskStatus } from './types'

export interface Repair {
  id: string; at: number; findingId: string; title: string; module: string; priority: Priority; risk: Risk
  cause: string; confidence: Confidence
  /** What the repair set out to change. */ change: string
  trigger: 'you' | 'automatic'
  outcome: Extract<TaskStatus, 'completed' | 'unverified' | 'failed' | 'rolled_back' | 'blocked'>
  /** What happened, including how it was verified. */ result: string
  canUndo: boolean
  owner: string
  recurredAt?: number
  undoneAt?: number
}
const KEY = 'repair-ledger'; const KEEP = 200
const scrub = (s: string) => s.replace(/“[^”]*”/g, '“…”').slice(0, 300)

let queue: Promise<unknown> = Promise.resolve()
const write = <T>(fn: (all: Repair[]) => { next?: Repair[]; out: T }): Promise<T> => {
  const job = queue.then(async () => { const { next, out } = fn((await getContextRow<Repair[]>(KEY)) ?? []); if (next) await putContextRow(KEY, next); return out })
  queue = job.catch(() => {})
  return job
}

export const repairs = (owner: string) => write((all) => ({ out: all.filter((r) => r.owner === owner) }))
export const record = (r: Repair) => write((all) => ({ next: [{ ...r, title: scrub(r.title), change: scrub(r.change), result: scrub(r.result), cause: scrub(r.cause) }, ...all].slice(0, KEEP), out: undefined }))
export const markUndone = (findingId: string, owner: string) => write((all) => {
  const i = all.findIndex((r) => r.findingId === findingId && r.owner === owner && !r.undoneAt && r.outcome !== 'rolled_back')
  return { next: i < 0 ? undefined : all.map((r, n) => (n === i ? { ...r, undoneAt: Date.now() } : r)), out: undefined }
})
export const clearLedger = () => write(() => ({ next: [], out: undefined }))

/**
 * Called with what a scan found. A problem whose last repair was verified, and which you didn't undo, has come back:
 * that repair is stamped, and the count of returns is reported.
 */
export function noteRecurrences(ids: string[], owner: string, now = Date.now()): Promise<Map<string, { fixedAt: number; times: number }>> {
  return write((all) => {
    const out = new Map<string, { fixedAt: number; times: number }>(); let changed = false
    for (const id of ids) {
      const mine = all.filter((r) => r.findingId === id && r.owner === owner)
      const last = mine.find((r) => r.outcome === 'completed' && !r.undoneAt)
      if (!last) continue
      if (!last.recurredAt) { last.recurredAt = now; changed = true }
      out.set(id, { fixedAt: last.at, times: mine.filter((r) => r.outcome === 'completed' && r.recurredAt).length })
    }
    return { next: changed ? [...all] : undefined, out }
  })
}

const DAY = 86400_000
/** Stop automatic attempts that aren't working: two failures in a day, or three returns in a week. */
export function tripped(history: Repair[], findingId: string, now = Date.now()): string | null {
  const mine = history.filter((r) => r.findingId === findingId)
  const failed = mine.filter((r) => (r.outcome === 'failed' || r.outcome === 'rolled_back') && now - r.at < DAY).length
  if (failed >= 2) return `It failed ${failed} times in the last day, so I’ve stopped retrying it by myself until tomorrow.`
  const back = mine.filter((r) => r.recurredAt && now - r.recurredAt < 7 * DAY).length
  if (back >= 3) return `It came back ${back} times this week, so repairing it again won’t help. Something keeps recreating it.`
  return null
}
