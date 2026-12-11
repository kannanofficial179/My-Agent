/**
 * Scans, plans, runs and remembers audits. It lives outside React, so work continues when you move between screens, and
 * every step is saved, so a refresh loses nothing. A task is "completed" only after its check agrees the problem is gone.
 */
import { create } from 'zustand'
import { getDb } from '@/db/db'
import { canon } from '@/music/merge'
import { notifyLibrary } from '@/music/library'
import { patchContext } from '@/agent/context'
import { outbox } from '@/agent/outbox'
import { getContextRow, putContextRow } from '@/agent/storage'
import { useAuth } from '@/lib/auth'
import { newId } from '@/lib/game'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { CHECKS } from './checks'
import { PRIORITIES, type Area, type AreaState, type Audit, type Check, type Found, type RecordRef, type Task } from './types'

const HISTORY = 'audits'; const UNDO = 'audit-undo'
const KEEP = 15; const UNDO_KEEP = 5
const owner = () => useAuth.getState().user?.uid ?? ''

export const useAudit = create<{ audits: Audit[]; loaded: boolean; scanning: boolean; running: string | null }>(() => ({ audits: [], loaded: false, scanning: false, running: null }))

let registry: Check[] = CHECKS
/** Tests run the engine against their own checks. */
export function setChecks(checks: Check[] = CHECKS) { registry = checks }
/** Tests: forget the in-memory copy, as a page refresh would. */
export function forgetAudits() { useAudit.setState({ audits: [], loaded: false, scanning: false, running: null }); pumping = null; cancelled = false }

let saving: Promise<unknown> = Promise.resolve()
const save = () => (saving = saving.then(() => putContextRow(HISTORY, useAudit.getState().audits)).catch(() => {}))

export async function loadAudits(): Promise<Audit[]> {
  if (!useAudit.getState().loaded) {
    const rows = (await getContextRow<Audit[]>(HISTORY)) ?? []
    // anything still "running" was cut off by closing or refreshing the app
    for (const a of rows) for (const t of a.tasks) if (t.status === 'running') { t.status = 'ready'; t.message = 'Interrupted before it finished.' }
    if (!useAudit.getState().loaded) useAudit.setState({ audits: rows, loaded: true })
  }
  return useAudit.getState().audits
}
/** This account's audits, newest first. */
export const history = () => useAudit.getState().audits.filter((a) => a.owner === owner())
export const latest = () => history()[0] as Audit | undefined
export const getAudit = (id: string) => useAudit.getState().audits.find((a) => a.id === id)

function change(id: string, fn: (a: Audit) => Audit) {
  useAudit.setState((s) => ({ audits: s.audits.map((a) => (a.id === id ? fn(a) : a)) }))
  return save()
}
const patch = (auditId: string, taskId: string, p: Partial<Task>) => change(auditId, (a) => ({ ...a, tasks: a.tasks.map((t) => (t.id === taskId ? { ...t, ...p } : t)) }))
const task = (auditId: string, taskId: string) => getAudit(auditId)?.tasks.find((t) => t.id === taskId)

// "clear assistant history" clears this too; without this the in-memory copy would be written back
if (typeof window !== 'undefined') window.addEventListener('agent-history-cleared', () => useAudit.setState({ audits: [], loaded: true }))

// ------------------------------------------------------------ scanning
const WORST: AreaState[] = ['issues', 'needs_permission', 'needs_credentials', 'inaccessible', 'not_configured', 'healthy']
async function runCheck(c: Check) {
  try { return await c.run() } catch (e) { return { state: 'inaccessible' as const, note: `This check failed: ${e instanceof Error ? e.message : String(e)}`, findings: [] as Found[] } }
}

export async function scan(): Promise<{ areas: Area[]; found: (Found & { checkId: string })[] }> {
  const areas = new Map<string, Area>(); const found = new Map<string, Found & { checkId: string }>()
  for (const c of registry) {
    const r = await runCheck(c)
    for (const f of r.findings ?? []) if (!found.has(f.id)) found.set(f.id, { ...f, checkId: c.id })
    const had = areas.get(c.area)
    if (!had) areas.set(c.area, { name: c.area, state: r.state, note: r.note })
    else areas.set(c.area, { name: c.area, state: WORST.indexOf(r.state) < WORST.indexOf(had.state) ? r.state : had.state, note: had.state === 'healthy' && r.state !== 'healthy' ? r.note : r.state === 'healthy' ? had.note : `${had.note} ${r.note}` })
  }
  const rank = (f: Found) => PRIORITIES.indexOf(f.priority) * 2 + (f.kind === 'bug' ? 0 : 1)
  return { areas: [...areas.values()], found: [...found.values()].sort((a, b) => rank(a) - rank(b)) }
}

/**
 * A fresh look at the app. Old findings are not copied forward: each is only listed if it is still there now, keeping
 * when it was first seen and whether you had skipped it. Earlier audits stay as history.
 */
let scanJob: Promise<Audit> | null = null
export function runAudit(): Promise<Audit> {
  return (scanJob ??= (async () => {
    await loadAudits()
    const busy = useAudit.getState().running
    if (busy) return getAudit(busy)!
    useAudit.setState({ scanning: true })
    try {
      const before = latest()
      const { areas, found } = await scan()
      const now = Date.now()
      const tasks = found.map(({ fix: _fix, ...f }): Task => {
        const old = before?.tasks.find((t) => t.id === f.id)
        return { ...f, status: old?.status === 'skipped' ? 'skipped' : 'detected', firstSeenAt: old && old.status !== 'completed' ? old.firstSeenAt : now }
      })
      const audit: Audit = { id: newId(), at: now, owner: owner(), areas, tasks, approvals: [], changed: [] }
      useAudit.setState((s) => ({ audits: [audit, ...s.audits].slice(0, KEEP) }))
      await save()
      return audit
    } finally { useAudit.setState({ scanning: false }) }
  })().finally(() => { scanJob = null }))
}

// ------------------------------------------------------------ choosing
export const runnable = (t: Task) => t.execution === 'auto' || t.execution === 'approval'
export const open = (t: Task) => t.status !== 'completed' && t.status !== 'running'
export function toggle(auditId: string, taskId: string, on?: boolean) {
  const t = task(auditId, taskId)
  if (!t || !runnable(t) || !open(t) || t.status === 'ready' || t.status === 'waiting_approval') return Promise.resolve()
  return patch(auditId, taskId, { status: (on ?? t.status !== 'selected') ? 'selected' : 'detected', message: undefined })
}
export async function selectAll(auditId: string, on = true) { for (const t of getAudit(auditId)?.tasks ?? []) if (t.status !== 'skipped') await toggle(auditId, t.id, on) }
export const skip = (auditId: string, taskId: string) => (task(auditId, taskId)?.status === 'running' ? Promise.resolve() : patch(auditId, taskId, { status: 'skipped', message: 'You skipped it.' }))

// ------------------------------------------------------------ running
const approved = (a: Audit, taskId: string) => a.approvals.filter((x) => x.taskId === taskId).at(-1)?.approved === true

/** Queues exactly these tasks (or the selected ones). Anything needing approval waits for it. */
export async function execute(auditId: string, ids?: string[]): Promise<void> {
  await loadAudits()
  const a = getAudit(auditId); if (!a) return
  const wanted = ids ?? a.tasks.filter((t) => t.status === 'selected').map((t) => t.id)
  // "what went wrong?" is about this, whether you started it by asking or with the buttons
  await patchContext({ audit: { at: Date.now(), task: wanted[0] } })
  for (const id of wanted) {
    const t = task(auditId, id)
    if (!t || !runnable(t) || !open(t)) continue
    // an approval is for one attempt: trying again asks again
    await patch(auditId, id, { status: t.execution === 'approval' && !(t.status === 'ready' && approved(getAudit(auditId)!, id)) ? 'waiting_approval' : 'ready', message: undefined })
  }
  cancelled = false
  return pump(auditId)
}

export async function approve(auditId: string, taskId: string, yes: boolean): Promise<void> {
  const t = task(auditId, taskId); if (!t || t.status !== 'waiting_approval') return
  await change(auditId, (a) => ({ ...a, approvals: [...a.approvals, { taskId, at: Date.now(), approved: yes }] }))
  await patch(auditId, taskId, yes ? { status: 'ready' } : { status: 'skipped', message: 'You didn’t approve it.' })
  cancelled = false
  return pump(auditId)
}

let cancelled = false
/** The task being run finishes; nothing new starts. */
export async function cancel(auditId: string) {
  cancelled = true
  for (const t of getAudit(auditId)?.tasks ?? []) if (t.status === 'ready' || t.status === 'waiting_approval') await patch(auditId, t.id, { status: 'selected', message: 'Cancelled before it started.' })
}

/** The next queued task whose prerequisites are met; those that can never be met are marked blocked. */
async function next(auditId: string): Promise<Task | undefined> {
  const queue = () => getAudit(auditId)!.tasks.filter((t) => t.status === 'ready')
  const seen = new Set<string>()
  const resolve = async (t: Task): Promise<Task | undefined> => {
    if (seen.has(t.id)) return t                                   // a loop: run it rather than wait forever
    seen.add(t.id)
    for (const id of t.dependsOn ?? []) {
      const d = task(auditId, id)
      if (!d || d.status === 'completed') continue
      if (d.status === 'ready') return resolve(d)
      if (d.status === 'waiting_approval') return undefined
      await patch(auditId, t.id, { status: 'blocked', message: `Needs “${d.title}” to be completed first.` })
      return undefined
    }
    for (const id of t.after ?? []) { const d = task(auditId, id); if (d?.status === 'ready') return resolve(d) }
    return t
  }
  for (const t of queue()) { seen.clear(); const r = await resolve(t); if (r && task(auditId, r.id)?.status === 'ready') return r }
  return undefined
}

let pumping: Promise<void> | null = null
function pump(auditId: string): Promise<void> {
  if (pumping) return pumping.then(() => (getAudit(auditId)?.tasks.some((t) => t.status === 'ready') && !cancelled ? pump(auditId) : undefined))
  const job = (async () => {
    let ran = 0
    useAudit.setState({ running: auditId })
    try {
      for (let t = await next(auditId); t && !cancelled; t = await next(auditId)) { await runTask(auditId, t); ran++ }
    } finally { useAudit.setState({ running: null }) }
    if (!ran) return
    await change(auditId, (a) => ({ ...a, finishedAt: Date.now() }))
    outbox.post({ text: report(getAudit(auditId)!), cards: [{ kind: 'audit', title: 'App audit', auditId }] })
  })().finally(() => { pumping = null })
  pumping = job
  return job
}

const readRecord = async (r: RecordRef) => (await (await getDb()).get(r.store, r.key)) as unknown
interface Change extends RecordRef { before?: unknown; after?: unknown }
export interface Undo { auditId: string; taskId: string; title: string; at: number; owner: string; records: Change[] }

async function runTask(auditId: string, t: Task) {
  await patch(auditId, t.id, { status: 'running', message: undefined })
  try {
    const check = registry.find((c) => c.id === t.checkId)
    if (!check) return await patch(auditId, t.id, { status: 'blocked', message: 'This version of the app no longer has that check.' })
    // is it still true? the app may have changed since the audit
    const before = await check.run()
    const now = before.findings?.find((f) => f.id === t.id)
    if (!now) return await patch(auditId, t.id, { status: 'completed', message: 'Already resolved; nothing needed changing.' })
    if (!now.fix) return await patch(auditId, t.id, { status: 'blocked', message: now.changes[0] ?? 'This can’t be done from inside the app.' })
    // what you approved must still be what would happen
    if (now.execution === 'approval' && !approved(getAudit(auditId)!, t.id)) return await patch(auditId, t.id, { status: 'waiting_approval', changes: now.changes })
    const records: Change[] = []
    for (const r of (await now.fix.touches?.()) ?? []) records.push({ ...r, before: await readRecord(r) })
    let message: string
    try { message = await now.fix.run() }
    finally { if (records.length) await remember(auditId, t, records) }          // a half-done change can be undone too
    const verified = now.fix.verify ? await now.fix.verify() : !(await check.run()).findings?.some((f) => f.id === t.id)
    await patch(auditId, t.id, verified ? { status: 'completed', message: `${message} Checked again: ${now.fix.verify ? 'confirmed' : 'resolved'}.` } : { status: 'failed', message: `${message} Checked again: the problem is still there.` })
    await change(auditId, (a) => ({ ...a, changed: [...a.changed, `${t.module}: ${message}`] }))
    await refresh()
  } catch (e) {
    await patch(auditId, t.id, { status: 'failed', message: e instanceof Error ? e.message : String(e) })
  }
}

async function remember(auditId: string, t: Task, records: Change[]) {
  for (const r of records) r.after = await readRecord(r)
  const changed = records.filter((r) => canon(r.before ?? null) !== canon(r.after ?? null))
  if (!changed.length) return
  const stack = (await getContextRow<Undo[]>(UNDO)) ?? []
  await putContextRow(UNDO, [{ auditId, taskId: t.id, title: t.title, at: Date.now(), owner: owner(), records: changed }, ...stack].slice(0, UNDO_KEEP))
}

/** Screens that keep their own copy of the data read it again. */
async function refresh() {
  notifyLibrary()
  if (usePA.getState().loaded) await usePA.getState().load().catch(() => {})
}

/** Puts back what the last safe change rewrote. A record you have edited since is left as it is. */
export async function undoLast(): Promise<{ ok: boolean; message: string }> {
  await loadAudits()
  const stack = (await getContextRow<Undo[]>(UNDO)) ?? []
  const u = stack.find((x) => x.owner === owner())
  if (!u) return { ok: false, message: 'There is no change I can undo.' }
  const db = await getDb(); let restored = 0; let kept = 0
  for (const r of u.records) {
    if (canon((await readRecord(r)) ?? null) !== canon(r.after ?? null)) { kept++; continue }
    if (r.before === undefined) await db.delete(r.store, r.key)
    else if (r.store === 'settings') { await db.put('settings', r.before, r.key); await useApp.getState().patchSettings({ [r.key]: r.before }) }
    else await db.put(r.store, r.before as never)
    restored++
  }
  await putContextRow(UNDO, stack.filter((x) => x !== u))
  await patch(u.auditId, u.taskId, { status: 'detected', message: 'Undone.' })
  await change(u.auditId, (a) => ({ ...a, changed: [...a.changed, `Undid: ${u.title}`] }))
  await refresh()
  return { ok: !kept, message: `Undid “${u.title}”: ${restored} record${restored === 1 ? '' : 's'} restored${kept ? `, ${kept} left alone because they changed since` : ''}.` }
}

// ------------------------------------------------------------ words
export const ALL_GOOD = 'Everything looks good. No action is needed right now.'
export function summarise(a: Audit): string {
  const unseen = a.areas.filter((x) => x.state === 'inaccessible').length
  const limits = `I checked ${a.areas.length - unseen} of ${a.areas.length} areas; the rest can’t be inspected from inside the app.`
  if (!a.tasks.length) return `${ALL_GOOD}\n${limits}`
  const bugs = a.tasks.filter((t) => t.kind === 'bug').length
  const mine = a.tasks.filter((t) => runnable(t) && open(t) && t.status !== 'skipped').length
  return `I found ${a.tasks.length} thing${a.tasks.length === 1 ? '' : 's'} worth attention: ${bugs} bug${bugs === 1 ? '' : 's'} and ${a.tasks.length - bugs} suggestion${a.tasks.length - bugs === 1 ? '' : 's'}. ${mine ? `I can carry out ${mine}; tick the ones you want.` : 'None of them can be done by me from inside the app.'}\n${limits}`
}

export function report(a: Audit): string {
  const of = (s: Task['status']) => a.tasks.filter((t) => t.status === s)
  const section = (title: string, list: Task[]) => (list.length ? [`\n${title}:`, ...list.map((t) => `• ${t.title}${t.message ? ` — ${t.message}` : ''}`)] : [])
  const done = of('completed'); const failed = of('failed')
  return [
    'Hobbay optimization report',
    ...section('Completed', done), ...section('Failed', failed), ...section('Blocked', of('blocked')), ...section('Waiting for your approval', of('waiting_approval')), ...section('Skipped', of('skipped')), ...section('Not run', [...of('ready'), ...of('selected')]),
    ...(a.changed.length ? ['\nChanged on this device:', ...a.changed.map((c) => `• ${c}`)] : []),
    `\nVerification: ${done.length} check${done.length === 1 ? '' : 's'} passed, ${failed.length} failed. No source code was changed and no code tests were run.`,
  ].join('\n')
}
