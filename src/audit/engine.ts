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
import { diagnose } from './diagnose'
import { clearLedger, markUndone, noteRecurrences, record, repairs, tripped } from './ledger'
import { clearErrors } from './errors'
import { PRIORITIES, type Area, type AreaState, type Audit, type Check, type CheckRecord, type Found, type RecordRef, type Risk, type Task } from './types'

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
    // audits saved before the health states were named this way
    const OLD: Record<string, AreaState> = { issues: 'warning', inaccessible: 'unknown', needs_permission: 'permission_required', needs_credentials: 'permission_required' }
    for (const a of rows) for (const x of a.areas) x.state = OLD[x.state] ?? x.state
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
const WORST: AreaState[] = ['failed', 'degraded', 'warning', 'permission_required', 'unknown', 'not_configured', 'healthy']
const worse = (a: AreaState, b: AreaState) => (WORST.indexOf(a) < WORST.indexOf(b) ? a : b)
/** What the findings say about the area, whatever the check called itself. */
const severity = (found: Found[]): AreaState => found.reduce<AreaState>((s, f) => worse(s, f.kind !== 'bug' || f.priority === 'low' || f.priority === 'optional' ? 'warning' : f.priority === 'medium' ? 'degraded' : 'failed'), 'healthy')
export const riskOf = (f: Found): Risk => (f.execution === 'approval' ? (f.reversible === false ? 'critical' : 'high') : f.fix?.touches ? 'medium' : 'low')
async function runCheck(c: Check) {
  try { return await c.run() } catch (e) { return { state: 'unknown' as const, note: `This check failed: ${e instanceof Error ? e.message : String(e)}`, findings: [] as Found[] } }
}

export async function scan(): Promise<{ areas: Area[]; checks: CheckRecord[]; found: (Found & { checkId: string })[] }> {
  const areas = new Map<string, Area>(); const found = new Map<string, Found & { checkId: string }>(); const checks: CheckRecord[] = []
  for (const c of registry) {
    const r = await runCheck(c)
    // a problem is looked for twice: one that doesn't show again is reported as not reproduced
    const again = r.findings?.length ? new Set(((await runCheck(c)).findings ?? []).map((f) => f.id)) : undefined
    const mine = (r.findings ?? []).map((f) => diagnose({ ...f, checkId: c.id, risk: riskOf(f), reproduced: again!.has(f.id) }))
    for (const f of mine) if (!found.has(f.id)) found.set(f.id, f)
    const state = mine.length ? severity(mine) : r.state
    checks.push({ id: c.id, module: c.area, expected: c.expected ?? 'No problem found.', state, evidence: r.note, at: Date.now(), found: mine.length })
    const had = areas.get(c.area)
    if (!had) areas.set(c.area, { name: c.area, state, note: r.note })
    else areas.set(c.area, { name: c.area, state: worse(state, had.state), note: had.state === 'healthy' && state !== 'healthy' ? r.note : state === 'healthy' ? had.note : `${had.note} ${r.note}` })
  }
  // came back after a verified repair: one level more urgent, and said so
  const back = await noteRecurrences([...found.keys()], owner())
  for (const [id, regression] of back) {
    const f = found.get(id)!
    found.set(id, { ...f, regression, kind: 'bug', priority: PRIORITIES[Math.max(0, PRIORITIES.indexOf(f.priority) - 1)], explanation: `${f.explanation} This was fixed on ${new Date(regression.fixedAt).toLocaleDateString()} and has come back.` })
  }
  const rank = (f: Found) => PRIORITIES.indexOf(f.priority) * 2 + (f.kind === 'bug' ? 0 : 1)
  return { areas: [...areas.values()], checks, found: [...found.values()].sort((a, b) => rank(a) - rank(b)) }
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
      const { areas, checks, found } = await scan()
      const now = Date.now()
      const tasks = found.map(({ fix: _fix, ...f }): Task => {
        const old = before?.tasks.find((t) => t.id === f.id)
        return { ...f, status: old?.status === 'skipped' ? 'skipped' : 'detected', firstSeenAt: old && old.status !== 'completed' ? old.firstSeenAt : now }
      })
      const audit: Audit = { id: newId(), at: now, owner: owner(), areas, checks, tasks, approvals: [], changed: [] }
      useAudit.setState((s) => ({ audits: [audit, ...s.audits].slice(0, KEEP) }))
      await save()
      return audit
    } finally { useAudit.setState({ scanning: false }) }
  })().finally(() => { scanJob = null }))
}

// ------------------------------------------------------------ choosing
export const runnable = (t: Task) => t.execution === 'auto' || t.execution === 'approval'
export const open = (t: Task) => t.status !== 'completed' && t.status !== 'unverified' && t.status !== 'running'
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
export async function execute(auditId: string, ids?: string[], trigger: 'you' | 'automatic' = 'you'): Promise<void> {
  await loadAudits()
  const a = getAudit(auditId); if (!a) return
  const wanted = ids ?? a.tasks.filter((t) => t.status === 'selected').map((t) => t.id)
  // "what went wrong?" is about this, whether you started it by asking or with the buttons
  if (trigger === 'you') await patchContext({ audit: { at: Date.now(), task: wanted[0] } })
  for (const id of wanted) if (trigger === 'automatic') unattended.add(id); else unattended.delete(id)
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
const unattended = new Set<string>()
/** The task being run finishes; nothing new starts. */
export async function cancel(auditId: string) {
  cancelled = true
  for (const t of getAudit(auditId)?.tasks ?? []) if (t.status === 'ready' || t.status === 'waiting_approval') await patch(auditId, t.id, { status: 'selected', message: 'Cancelled before it started.' })
}

/** The next queued task whose prerequisites are met; those that can never be met are marked blocked. */
async function next(auditId: string): Promise<Task | undefined> {
  const queue = () => getAudit(auditId)?.tasks.filter((t) => t.status === 'ready') ?? []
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
    if (!ran || !getAudit(auditId)) return
    await change(auditId, (a) => ({ ...a, finishedAt: Date.now() }))
    const finished = getAudit(auditId); if (!finished) return     // it can be cleared while the line above was saving
    outbox.post({ text: report(finished), cards: [{ kind: 'audit', title: 'App audit', auditId }] })
  })().finally(() => { pumping = null })
  pumping = job
  return job
}

const readRecord = async (r: RecordRef) => (await (await getDb()).get(r.store, r.key)) as unknown
interface Change extends RecordRef { before?: unknown; after?: unknown }
export interface Undo { auditId: string; taskId: string; title: string; at: number; owner: string; records: Change[] }

async function runTask(auditId: string, t: Task) {
  await patch(auditId, t.id, { status: 'running', message: undefined })
  const trigger = unattended.has(t.id) ? 'automatic' as const : 'you' as const
  let seen: Found | undefined
  /** Sets the outcome and writes it into the repair record. */
  const end = async (status: 'completed' | 'unverified' | 'failed' | 'rolled_back' | 'blocked', message: string, canUndo = false) => {
    await patch(auditId, t.id, { status, message })
    await record({ id: newId(), at: Date.now(), findingId: t.id, title: t.title, module: t.module, priority: t.priority, risk: t.risk ?? 'medium', cause: t.cause ?? '', confidence: t.confidence ?? 'unknown', change: (seen ?? t).changes.join(' '), trigger, outcome: status, result: message, canUndo, owner: owner() })
  }
  const records: Change[] = []
  try {
    const check = registry.find((c) => c.id === t.checkId)
    if (!check) return await end('blocked', 'This version of the app no longer has that check.')
    // is it still true? the app may have changed since the audit
    const before = await check.run()
    const now = (seen = before.findings?.find((f) => f.id === t.id))
    if (!now) return await patch(auditId, t.id, { status: 'completed', message: 'Already resolved; nothing needed changing.' })
    if (!now.fix) return await end('blocked', now.changes[0] ?? 'This can’t be done from inside the app.')
    // what you approved must still be what would happen
    if (now.execution === 'approval' && !approved(getAudit(auditId)!, t.id)) return await patch(auditId, t.id, { status: 'waiting_approval', changes: now.changes })
    for (const r of (await now.fix.touches?.()) ?? []) records.push({ ...r, before: await readRecord(r) })
    const message = await now.fix.run()
    for (const r of records) r.after = await readRecord(r)

    // verify: nothing lost, the original problem gone, and no new one created beside it
    const known = new Set((before.findings ?? []).map((f) => f.id))
    const lost = now.fix.deletes ? 0 : records.filter((r) => r.before !== undefined && r.after === undefined).length
    let wrong = lost ? `${lost} record${lost === 1 ? '' : 's'} went missing.` : ''
    let unknown = ''
    try {
      const after = await check.run()
      const fresh = (after.findings ?? []).filter((f) => !known.has(f.id))
      const solved = now.fix.verify ? await now.fix.verify() : !after.findings?.some((f) => f.id === t.id)
      if (!wrong && !solved) wrong = 'The problem is still there.'
      if (!wrong && fresh.length) wrong = `It caused a new problem: ${fresh[0].title}.`
    } catch (e) { unknown = e instanceof Error ? e.message : String(e) }

    if (wrong) {
      if (!records.length) return await end('failed', `${message} Checked again: ${wrong}`)
      const back = await restore(records)
      return await end(back.kept ? 'failed' : 'rolled_back', `${message} Checked again: ${wrong} ${back.kept ? `I could only put back ${back.restored} of ${back.restored + back.kept} records.` : 'I put everything back as it was.'}`)
    }
    const undoable = await remember(auditId, t, records)
    if (unknown) await end('unverified', `${message} I couldn’t check the result: ${unknown}`, undoable)
    else await end('completed', `${message} Checked again: ${now.fix.verify ? 'confirmed' : 'resolved'}.`, undoable)
    await change(auditId, (a) => ({ ...a, changed: [...a.changed, `${t.module}: ${message}`] }))
    await refresh()
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e)
    // a change that stopped half way is put back
    for (const r of records) r.after = await readRecord(r).catch(() => r.after)
    const half = records.filter((r) => canon(r.before ?? null) !== canon(r.after ?? null))
    const back = half.length ? await restore(half).catch(() => null) : null
    await end(back && !back.kept ? 'rolled_back' : 'failed', back ? `${why} The half-made change was put back.` : why)
    await refresh()
  }
}

/** Puts records back to how they were, leaving any that have changed since. */
async function restore(records: Change[]) {
  const db = await getDb(); let restored = 0; let kept = 0
  for (const r of records) {
    if (canon((await readRecord(r)) ?? null) !== canon(r.after ?? null)) { kept++; continue }
    if (r.before === undefined) await db.delete(r.store, r.key)
    else if (r.store === 'settings') { await db.put('settings', r.before, r.key); await useApp.getState().patchSettings({ [r.key]: r.before }) }
    else await db.put(r.store, r.before as never)
    restored++
  }
  return { restored, kept }
}

async function remember(auditId: string, t: Task, records: Change[]): Promise<boolean> {
  const changed = records.filter((r) => canon(r.before ?? null) !== canon(r.after ?? null))
  if (!changed.length) return false
  const stack = (await getContextRow<Undo[]>(UNDO)) ?? []
  await putContextRow(UNDO, [{ auditId, taskId: t.id, title: t.title, at: Date.now(), owner: owner(), records: changed }, ...stack].slice(0, UNDO_KEEP))
  return true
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
  const { restored, kept } = await restore(u.records)
  await putContextRow(UNDO, stack.filter((x) => x !== u))
  await patch(u.auditId, u.taskId, { status: 'detected', message: 'Undone.' })
  await markUndone(u.taskId, u.owner)
  await change(u.auditId, (a) => ({ ...a, changed: [...a.changed, `Undid: ${u.title}`] }))
  await refresh()
  return { ok: !kept, message: `Undid “${u.title}”: ${restored} record${restored === 1 ? '' : 's'} restored${kept ? `, ${kept} left alone because they changed since` : ''}.` }
}

/** Why an unattended repair of this finding is on hold, if it is. */
export const onHold = async (findingId: string) => tripped(await repairs(owner()), findingId)
export const repairHistory = () => repairs(owner())
/** Forgets what was learned about past failures: the repair record and the recorded errors. Your data is untouched. */
export async function clearDiagnostics() { await clearLedger(); clearErrors() }

// ------------------------------------------------------------ words
export const ALL_GOOD = 'Everything looks good. No action is needed right now.'
export function summarise(a: Audit): string {
  const unseen = a.areas.filter((x) => x.state === 'unknown').length
  const limits = `I checked ${a.areas.length - unseen} of ${a.areas.length} areas; the rest can’t be inspected from inside the app.`
  if (!a.tasks.length) return `${ALL_GOOD}\n${limits}`
  const bugs = a.tasks.filter((t) => t.kind === 'bug').length
  const mine = a.tasks.filter((t) => runnable(t) && open(t) && t.status !== 'skipped').length
  return `I found ${a.tasks.length} thing${a.tasks.length === 1 ? '' : 's'} worth attention: ${bugs} bug${bugs === 1 ? '' : 's'} and ${a.tasks.length - bugs} suggestion${a.tasks.length - bugs === 1 ? '' : 's'}. ${mine ? `I can carry out ${mine}; tick the ones you want.` : 'None of them can be done by me from inside the app.'}\n${limits}`
}

export function report(a: Audit): string {
  const of = (s: Task['status']) => a.tasks.filter((t) => t.status === s)
  const section = (title: string, list: Task[]) => (list.length ? [`\n${title}:`, ...list.map((t) => `• ${t.title}${t.message ? ` — ${t.message}` : ''}`)] : [])
  const done = of('completed'); const failed = [...of('failed'), ...of('rolled_back')]
  return [
    'Hobbay optimization report',
    ...section('Fixed and verified', done), ...section('Repaired, not verified', of('unverified')), ...section('Failed or rolled back', failed), ...section('Blocked', of('blocked')), ...section('Waiting for your approval', of('waiting_approval')), ...section('Skipped', of('skipped')), ...section('Not run', [...of('ready'), ...of('selected')]),
    ...(a.changed.length ? ['\nChanged on this device:', ...a.changed.map((c) => `• ${c}`)] : []),
    `\nVerification: ${done.length} check${done.length === 1 ? '' : 's'} passed, ${failed.length} failed. No source code was changed and no code tests were run.`,
  ].join('\n')
}
