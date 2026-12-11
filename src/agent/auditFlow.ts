/** The conversation around an app audit. Repairs are queued and run in the background, so the chat never waits on them. */
import { approve, cancel, execute, getAudit, history, loadAudits, onHold, open, repairHistory, runAudit, runnable, skip, summarise, undoLast, useAudit } from '@/audit/engine'
import { AREA_STATE_NAME, RISK_NAME, type Area, type Audit, type Task } from '@/audit/types'
import { loadContext, patchContext } from './context'
import type { Reply } from './dialogue'
import { parseAudit, type Which } from './nlp/audit'

const FOCUS_MS = 30 * 60_000
const when = (at: number) => new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
const say = (text: string, ok = true, chips?: string[]): Reply => ({ text, ok, source: 'app', chips })

async function focus(task?: string, propose?: string[]) { await patchContext({ audit: { at: Date.now(), task, propose } }) }
const withList = (text: string, a: Audit, ok = true): Reply => ({ ...say(text, ok), cards: [{ kind: 'audit', title: 'App audit', auditId: a.id }] })

const pick = (a: Audit, w: Which, lastTask?: string): Task[] => {
  if (w === 'all') return a.tasks.filter((t) => runnable(t) && open(t) && t.status !== 'skipped')
  if (w === 'selected') return a.tasks.filter((t) => t.status === 'selected')
  if (typeof w === 'object' && 'lowRisk' in w) return a.tasks.filter((t) => t.risk === 'low' && runnable(t) && open(t) && t.status !== 'skipped')
  if (w === 'that') return a.tasks.filter((t) => t.id === lastTask)
  if ('priority' in w) return a.tasks.filter((t) => t.priority === w.priority && open(t) && t.status !== 'skipped')
  return w.n.map((n) => a.tasks[n - 1]).filter(Boolean)
}
const lines = (a: Audit, list: Task[]) => list.map((t) => `${a.tasks.indexOf(t) + 1}. ${t.title}`).join('\n')

async function start(a: Audit, list: Task[], lead = 'Started'): Promise<Reply> {
  const can = list.filter((t) => runnable(t) && open(t))
  const cannot = list.filter((t) => !runnable(t))
  const manual = cannot.length ? `\n\nI can’t do ${cannot.length === 1 ? 'this one' : 'these'} from inside the app:\n${cannot.map((t) => `• ${t.title}: ${t.changes[0] ?? ''}`).join('\n')}` : ''
  if (!can.length) return withList(`Nothing to run there.${manual}`, a, false)
  const asks = can.filter((t) => t.execution === 'approval')
  await focus(can[0].id)
  void execute(a.id, can.map((t) => t.id))
  const approval = asks.length ? `\n\nI need your approval first for:\n${asks.map((t) => `• ${t.title}: ${t.changes.join(' ')}`).join('\n')}\nUse Approve on each one, or say “yes”.` : ''
  return withList(`${lead} ${can.length} task${can.length === 1 ? '' : 's'}. You can keep using the app; I’ll report when it’s done.${approval}${manual}`, a)
}

/** Healthy, broken and untested are said separately: not tested is never reported as working. */
function healthWords(areas: Area[]): string {
  const of = (...s: Area['state'][]) => areas.filter((a) => s.includes(a.state))
  const part = (title: string, list: Area[], state = false) => (list.length ? `\n${title}: ${list.map((a) => (state ? `${a.name} (${AREA_STATE_NAME[a.state].toLowerCase()})` : a.name)).join(', ')}.` : '')
  const bad = of('failed', 'degraded', 'warning')
  return `${bad.length ? 'Not everything.' : 'Nothing I could check has a problem, but not everything could be checked.'}${part('Checked and healthy', of('healthy'))}${part('Needs attention', bad, true)}${part('Not tested', of('unknown'))}${part('Not set up or needs permission', of('not_configured', 'permission_required'))}`
}

export async function auditFlow(text: string): Promise<Reply | null> {
  const parsed = parseAudit(text)
  if (!parsed) return null
  const ctx = await loadContext()
  const since = ctx.audit?.at ?? 0
  const focused = !!since && Date.now() - since < FOCUS_MS && (ctx.lastDone?.at ?? 0) <= since && (ctx.pending?.at ?? 0) <= since
  if (!parsed.sure && !focused) return null
  const c = parsed.command

  if (c.kind === 'audit') {
    const a = await runAudit()
    await focus(a.tasks[0]?.id)
    return withList(useAudit.getState().running === a.id ? 'An optimization is still running. Here is where it stands.' : summarise(a), a)
  }
  if (c.kind === 'module' || c.kind === 'health' || c.kind === 'watch') {
    // looked at again now, so the answer is about the app as it is
    const a = await runAudit()
    if (c.kind === 'health') { await focus(a.tasks[0]?.id); return withList(healthWords(a.areas), a) }
    if (c.kind === 'watch') {
      await focus(a.tasks[0]?.id)
      const returned = a.tasks.filter((t) => t.regression)
      return withList(`${returned.length ? `These came back after being fixed:\n${lines(a, returned)}` : 'Nothing I fixed has come back as of this check.'}\nI check again every 30 minutes while the app is open; I can’t check while it’s closed.`, a)
    }
    const module = (c as { module: string }).module
    const mine = a.tasks.filter((t) => t.module.startsWith(module))
    if (!mine.length) return withList(`I checked again and found no ${module} problem I can see from inside the app. If something still looks wrong, tell me what you see.`, a)
    const can = mine.filter(runnable)
    await focus((can[0] ?? mine[0]).id, can.map((t) => t.id))
    const detail = await Promise.all(mine.slice(0, 4).map(async (t) => `${a.tasks.indexOf(t) + 1}. ${t.title}\n   Cause (${t.confidence ?? 'unknown'}): ${t.cause}\n   ${runnable(t) ? `Repair (${RISK_NAME[t.risk ?? 'medium'].toLowerCase()}): ${t.changes.join(' ')}` : `Needs ${t.execution === 'dev' ? 'a development environment' : 'you'}: ${t.changes.join(' ')}`}${(await onHold(t.id)) ? `\n   ${await onHold(t.id)}` : ''}`))
    return withList(`${detail.join('\n')}${can.length ? '\n\nShall I do the repair?' : ''}`, a)
  }
  if (c.kind === 'run' && typeof c.which === 'object' && 'lowRisk' in c.which) {
    const a = await runAudit(); const list = pick(a, c.which)
    await focus(list[0]?.id)
    return list.length ? start(a, list) : withList('There is no low-risk repair to run right now.', a)
  }
  await loadAudits()
  const all = history(); const a = all[0]
  if (!a) return say('I haven’t audited the app yet. Say “optimize now” to run one.', false, ['Optimize now'])
  const current = a.tasks.find((t) => t.id === ctx.audit?.task)
  // a bare "stop", "continue" or "yes" with nothing on the checklist for it to mean belongs to something else (the music, say)
  const has = (...s: Task['status'][]) => a.tasks.some((t) => s.includes(t.status))
  const proposed = a.tasks.filter((t) => ctx.audit?.propose?.includes(t.id) && open(t))
  if (c.kind === 'approve' && proposed.length && !has('waiting_approval')) return start(a, proposed)
  const idle = (c.kind === 'cancel' && !has('ready', 'running', 'waiting_approval')) || (c.kind === 'continue' && !has('selected', 'ready', 'waiting_approval'))
    || (c.kind === 'retry' && !has('failed', 'blocked')) || ((c.kind === 'approve' || c.kind === 'deny') && !has('waiting_approval'))
  if (idle && !parsed.sure) return null
  await focus(ctx.audit?.task)

  switch (c.kind) {
    case 'show': return withList(`Audit from ${when(a.at)}.`, a)
    case 'run': {
      const list = pick(a, c.which, current?.id)
      if (!list.length) return withList(c.which === 'selected' ? 'Nothing is ticked yet.' : 'I couldn’t match that to a task on the checklist.', a, false)
      return start(a, list)
    }
    case 'skip': {
      const list = pick(a, c.which, current?.id)
      if (!list.length) return withList('Which one should I skip? Say its number.', a, false)
      for (const t of list) await skip(a.id, t.id)
      return withList(`Skipped:\n${lines(a, list)}`, getAudit(a.id)!)
    }
    case 'approve': {
      const waiting = a.tasks.filter((t) => t.status === 'waiting_approval')
      if (!waiting.length) return say('Nothing is waiting for approval.', false)
      // one at a time, so "yes" is never read as approving something you weren't shown
      const t = waiting.find((x) => x.id === current?.id) ?? waiting[0]
      await focus(waiting.find((x) => x.id !== t.id)?.id ?? t.id)
      void approve(a.id, t.id, true)
      const more = waiting.filter((x) => x.id !== t.id)
      return withList(`Approved “${t.title}”.${more.length ? `\n\nNext, “${more[0].title}”: ${more[0].changes.join(' ')} Approve it?` : ''}`, a)
    }
    case 'deny': {
      const t = a.tasks.find((x) => x.status === 'waiting_approval' && x.id === current?.id) ?? a.tasks.find((x) => x.status === 'waiting_approval')
      if (!t) return null
      void approve(a.id, t.id, false)
      return withList(`Okay, I won’t do “${t.title}”.`, a)
    }
    case 'continue': {
      const unfinished = a.tasks.filter((t) => ['selected', 'ready'].includes(t.status))
      if (unfinished.length) return start(a, unfinished, 'Resumed')
      const waiting = a.tasks.filter((t) => t.status === 'waiting_approval')
      if (waiting.length) return withList(`Waiting for your approval:\n${lines(a, waiting)}`, a)
      return withList(a.tasks.some((t) => t.status === 'detected') ? 'Nothing is half-done. Tick the tasks you want, or say “fix all”.' : 'That audit has nothing left to continue.', a)
    }
    case 'retry': {
      const failed = a.tasks.filter((t) => ['failed', 'rolled_back', 'blocked'].includes(t.status))
      return failed.length ? start(a, failed, 'Retrying') : say('Nothing failed in the last audit.')
    }
    case 'wrong': {
      const failed = a.tasks.filter((t) => ['failed', 'rolled_back', 'blocked'].includes(t.status))
      if (failed.length) return say(failed.map((t) => `• ${t.title}: ${t.message}`).join('\n'), true, ['Retry failed tasks'])
      const past = (await repairHistory()).filter((r) => r.outcome !== 'completed').slice(0, 3)
      return say(past.length ? past.map((r) => `• ${when(r.at)}, ${r.title}: ${r.result}`).join('\n') : 'No repair has failed.')
    }
    case 'remaining': {
      const left = a.tasks.filter((t) => t.status !== 'completed' && t.status !== 'skipped')
      return left.length ? withList(`${left.length} still open from ${when(a.at)}:\n${lines(a, left)}`, a) : say('Nothing is left open.')
    }
    case 'cancel': {
      if (!a.tasks.some((t) => ['ready', 'running', 'waiting_approval'].includes(t.status))) return say('Nothing is queued.')
      await cancel(a.id)
      return withList('Cancelled. A task already running will finish; nothing new will start.', a)
    }
    case 'undo': { const r = await undoLast(); return say(r.message, r.ok) }
    case 'fixed': {
      const done = all.flatMap((x) => x.tasks.filter((t) => t.status === 'completed').map((t) => `• ${when(x.at)}: ${t.title}`))
      return say(done.length ? `Fixed and checked:\n${done.slice(0, 12).join('\n')}` : 'I haven’t completed any fix yet.')
    }
    case 'yesterday': {
      const day = new Date(Date.now() - 86400_000).toDateString()
      const asked = /yesterday/i.test(text)
      const x = asked ? all.find((y) => new Date(y.at).toDateString() === day) : a
      if (!x) return say(`I didn’t run an audit yesterday. The last one was ${when(a.at)}.`, false, ['Show the audit'])
      return say(x.tasks.length ? `On ${when(x.at)} I found:\n${x.tasks.map((t) => `• ${t.title} (${t.status.replace('_', ' ')})`).join('\n')}` : `On ${when(x.at)} everything looked good.`)
    }
    case 'compare': {
      const before = all[1]
      if (!before) return say('There is only one audit so far, so there is nothing to compare it with.', false)
      const was = new Map(before.tasks.map((t) => [t.id, t])); const is = new Set(a.tasks.map((t) => t.id))
      const added = a.tasks.filter((t) => !was.has(t.id)); const gone = before.tasks.filter((t) => !is.has(t.id)); const still = a.tasks.filter((t) => was.has(t.id))
      const part = (title: string, list: Task[]) => `${title}: ${list.length ? `\n${list.map((t) => `• ${t.title}`).join('\n')}` : 'none'}`
      return say(`${when(a.at)} compared with ${when(before.at)}.\n\n${part('New', added)}\n\n${part('No longer found', gone)}\n\n${part('Still open', still)}`)
    }
  }
}
