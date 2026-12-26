/** The record of what Bobo did in the live browser: enough to show, to continue after a refresh, and never to send twice. */
import { create } from 'zustand'
import { put, rows } from '../store'
import type { TaskRow, TaskState } from '../types'
import { hostOf } from '../url'
import { masked } from './guard'

interface State { /** The one being done, or the last one. */ task: TaskRow | null; past: TaskRow[]; loaded: boolean }
export const useTasks = create<State>(() => ({ task: null, past: [], loaded: false }))
const set = useTasks.setState, get = useTasks.getState, OVER: TaskState[] = ['COMPLETED', 'FAILED', 'CANCELLED']
export const isOver = (t: TaskRow) => OVER.includes(t.state)
const tidyUrl = (u: string) => { try { const x = new URL(u); if (x.search.length > 200) x.search = ''; return x.href } catch { return u } }

export async function loadTasks() {
  if (get().loaded) return; const all = ((await rows().catch(() => [])).filter((r) => r.kind === 'task') as TaskRow[]).sort((a, b) => b.at - a.at)
  if (get().loaded) return
  // work cannot survive a refresh, so a task found running was cut off. It is paused, not done.
  const fixed = all.map((t) => (isOver(t) || t.state === 'PAUSED' || t.state === 'WAITING_FOR_USER' && t.question ? t : { ...t, state: 'PAUSED' as const, now: undefined, error: 'Hobbay was closed or refreshed while this was running.' }))
  set({ loaded: true, past: fixed.slice(0, 30), task: get().task ?? (fixed[0] && Date.now() - fixed[0].at < 86_400_000 ? fixed[0] : null) })
}
export const resetTasks = () => set({ task: null, past: [], loaded: false })
export function begin(goal: string, from?: TaskRow | null): TaskRow {
  const at = Date.now(), t: TaskRow = from ? { ...from, state: 'UNDERSTANDING', updated: at, question: undefined, error: undefined, answer: undefined } : { kind: 'task', id: `t:${crypto.randomUUID?.() ?? at}`, at, updated: at, state: 'CREATED', goal: masked(goal), plan: [], steps: [], pages: [], items: [], notes: [], approvals: [], sent: [] }
  set({ task: t, past: [t, ...get().past.filter((x) => x.id !== t.id)].slice(0, 30) }); void put(t); return t
}
/** Changes the current record and writes it down. */
export function note(p: Partial<TaskRow>) { const was = get().task; if (!was) return; const t = { ...was, ...p, updated: Date.now() }; set({ task: t, past: get().past.map((x) => (x.id === t.id ? t : x)) }); void put(t) }
export const did = (label: string, ok: boolean, why?: string) => { const t = get().task; if (t) note({ steps: [...t.steps, { label, ok, ...(why ? { note: why.slice(0, 200) } : {}), at: Date.now() }].slice(-60), now: undefined }) }
export function visited(url: string, title: string, read: boolean) { const t = get().task; if (!t || !/^https?:/.test(url)) return; const u = tidyUrl(url), old = t.pages.find((p) => p.url === u); if (old && old.read >= read && old.title === title) return; note({ pages: [...t.pages.filter((p) => p.url !== u), { url: u, title: title.slice(0, 140), read: read || !!old?.read }].slice(-40) }) }
/** What really happened, in numbers taken from the record. */
export function tally(t: TaskRow): string { const read = t.pages.filter((p) => p.read), sites = new Set(read.map((p) => hostOf(p.url))).size; return read.length ? `Read ${read.length} page${read.length === 1 ? '' : 's'} on ${sites} website${sites === 1 ? '' : 's'}.` : '' }
export const unfinished = () => { const t = get().task; return t && !isOver(t) ? t : null }
