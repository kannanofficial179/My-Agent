import { z } from 'zod'
import type { Workflow, WorkflowRun } from '@/db/types'
import { useApp } from '@/store/app'
import { newId } from '@/lib/game'
import { engine } from '../workflow/engine'
import { changeWorkflow, matchesFilter, previewLines } from '../workflow/model'
import { missingFields } from '../workflow/capabilities'
import { describeTrigger } from '../workflow/schedule'
import { defineAction, fail, ok } from './types'
import { pickBest } from './util'

const step = z.object({
  id: z.string().min(1).max(40), action: z.string().min(1), params: z.record(z.string(), z.unknown()).default({}), dependsOn: z.array(z.string()).default([]),
  delayMin: z.number().int().min(0).max(10080).optional(),
  join: z.literal('any').optional(),
  unresolved: z.string().max(300).optional(),
  when: z.object({ source: z.enum(['step', 'query', 'state']), ref: z.string(), path: z.string().optional(), op: z.enum(['eq', 'neq', 'gt', 'lt', 'in']), value: z.unknown() }).optional(),
  awaitEvent: z.object({ event: z.string(), filter: z.record(z.string(), z.unknown()).optional() }).optional(),
  retry: z.object({ max: z.number().int().min(0).max(5), delayMs: z.number().int().min(0).max(60000) }).optional(),
  label: z.string().max(120).optional(),
})
const trigger = z.discriminatedUnion('type', [
  z.object({ type: z.literal('manual') }),
  z.object({ type: z.literal('event'), event: z.string(), filter: z.record(z.string(), z.unknown()).optional() }),
  z.object({ type: z.literal('schedule'), time: z.string().regex(/^\d{2}:\d{2}$/), days: z.array(z.number().int().min(0).max(6)).default([]), tz: z.string().optional() }),
  z.object({ type: z.literal('once'), at: z.number() }),
  z.object({ type: z.literal('monthly'), time: z.string().regex(/^\d{2}:\d{2}$/), day: z.number().int().min(1).max(31), tz: z.string().optional() }),
])
const def = z.object({ name: z.string().min(1).max(80), description: z.string().max(300).optional(), trigger, steps: z.array(step).min(1).max(12), enabled: z.boolean().default(true), idempotencyKey: z.string().optional() })

const toWorkflow = (p: z.infer<typeof def>): Workflow => ({ id: newId(), name: p.name, description: p.description, enabled: p.enabled, trigger: p.trigger as Workflow['trigger'], steps: p.steps as Workflow['steps'], createdAt: Date.now(), updatedAt: Date.now(), source: 'assistant' })
async function find(p: { id?: string; query?: string }) {
  const all = await engine.list()
  if (p.id) return all.find((w) => w.id === p.id) ?? null
  if (p.query) return pickBest(all, (w) => w.name, p.query).best
  return all.length === 1 ? all[0] : null
}

export const createWorkflow = defineAction({
  name: 'createWorkflow', group: 'application', risk: 'high', description: 'Create an automation (scheduled or event-triggered). It runs by itself later, so it needs your confirmation.',
  schema: def,
  confirmText: (p) => `Create this automation?\n• ${p.name}\n• ${describeTrigger(p.trigger as Workflow['trigger'])}\n${p.steps.map((s, i) => `  ${i + 1}. ${s.label ?? s.action}`).join('\n')}\nIt only runs while the app is open. You can also say “change the time to …”, “add …” or “save as draft”.`,
  async run(p) {
    const dup = (await engine.list()).find((w) => w.name === p.name && JSON.stringify(w.trigger) === JSON.stringify(p.trigger) && w.steps.length === p.steps.length)
    if (dup) return ok(`You already have an automation called “${dup.name}”.`, { data: { id: dup.id }, duplicate: true })
    const r = await engine.save(toWorkflow(p))
    if (!r.ok) return fail(r.errors.join(' '))
    return ok(`Automation “${r.workflow.name}” is on — ${describeTrigger(r.workflow.trigger).toLowerCase()}. It runs while the app is open.`, { data: { id: r.workflow.id }, card: { kind: 'workflow', title: r.workflow.name, lines: [describeTrigger(r.workflow.trigger), ...r.workflow.steps.map((s) => s.label ?? s.action)], link: '/workflows', tone: 'ok' } })
  },
  verify: async (_p, r) => !!(await engine.get((r.data as { id: string }).id)),
})

export const runAdhocWorkflow = defineAction({
  name: 'runAdhocWorkflow', group: 'application', risk: 'normal', description: 'Run a multi-step request right now (kept in Workflow history).',
  schema: def.omit({ trigger: true, enabled: true }),
  async run(p) {
    const w = toWorkflow({ ...p, trigger: { type: 'manual' }, enabled: false })
    const saved = await engine.save(w); if (!saved.ok) return fail(saved.errors.join(' '))
    const run = await engine.startRun(saved.workflow, { trigger: 'chat', key: p.idempotencyKey })
    const lines = run.steps.map((s, i) => `${i + 1}. ${w.steps[i].label ?? w.steps[i].action} — ${s.status}${s.message ? ` (${s.message})` : ''}`)
    const card = { kind: 'workflow', title: p.name, lines, link: '/workflows', tone: run.status === 'failed' ? 'warn' as const : 'ok' as const }
    if (run.status === 'failed') return fail(`Some steps did not finish — ${run.summary}.`, { data: { runId: run.id, status: run.status }, card })
    return ok(run.status === 'waiting' ? 'Started. I’ll continue the remaining steps automatically.' : `Done — ${run.summary}.`, { data: { runId: run.id, status: run.status }, card })
  },
})

const target = z.object({ id: z.string().optional(), query: z.string().optional() })
export const runWorkflow = defineAction({
  name: 'runWorkflow', group: 'application', risk: 'normal', description: 'Run an automation now.', schema: target,
  async run(p) { const w = await find(p); if (!w) return fail('I couldn’t find that automation.'); const r = await engine.runNow(w.id); return r?.status === 'failed' ? fail(`It didn’t finish: ${r.summary}`) : ok(`Ran “${w.name}” — ${r?.summary ?? r?.status}.`, { data: { runId: r?.id } }) },
})
export const setWorkflowEnabled = defineAction({
  name: 'setWorkflowEnabled', group: 'application', risk: 'normal', description: 'Turn an automation on or off.', schema: target.extend({ enabled: z.boolean() }),
  async run(p) { const w = await find(p); if (!w) return fail('I couldn’t find that automation.'); if (p.enabled && w.draft) return fail(`“${w.name}” is still a draft. Say “activate ${w.name}” to review and start it.`); if (!(await engine.setEnabled(w.id, p.enabled))) return fail(`I couldn’t turn “${w.name}” ${p.enabled ? 'on' : 'off'}.`); return ok(`“${w.name}” is now ${p.enabled ? 'on' : 'off'}.`, { data: { id: w.id } }) },
  verify: async (p, r) => (await engine.get((r.data as { id: string }).id))?.enabled === p.enabled,
})
export const deleteWorkflow = defineAction({
  name: 'deleteWorkflow', group: 'application', risk: 'high', description: 'Delete an automation and its run history.', schema: target,
  confirmText: () => 'Delete this automation and its history?',
  async run(p) { const w = await find(p); if (!w) return fail('I couldn’t find that automation.'); await engine.remove(w.id); return ok(`Deleted “${w.name}”.`, { data: { id: w.id } }) },
  verify: async (_p, r) => !(await engine.get((r.data as { id: string }).id)),
})
export const listWorkflowsAction = defineAction({
  name: 'listWorkflows', group: 'application', risk: 'low', description: 'List your automations (all, active, paused, drafts or failed).', schema: z.object({ filter: z.enum(['all', 'active', 'paused', 'drafts', 'failed']).default('all') }),
  async run(p) {
    const every = await engine.list()
    if (!every.length) return ok('You have no automations yet. Try “Every morning at 8 show my tasks”.')
    const all = every.filter((w) => matchesFilter(w, p.filter))
    const label = p.filter === 'all' ? '' : p.filter === 'drafts' ? 'draft ' : `${p.filter} `
    if (!all.length) return ok(`You have no ${label}automations.`, { data: { ids: [] } })
    return ok(`You have ${all.length} ${label}automation${all.length === 1 ? '' : 's'}.`, { data: { ids: all.map((w) => w.id) }, card: { kind: 'workflow', title: 'Automations', lines: all.slice(0, 8).map((w) => `${w.enabled ? '●' : '○'} ${w.name} — ${w.draft ? 'draft' : describeTrigger(w.trigger)}`), link: '/workflows' } })
  },
})
export const saveWorkflowDraft = defineAction({
  name: 'saveWorkflowDraft', group: 'application', risk: 'normal', description: 'Save an automation as a draft. A draft never runs until it is activated.',
  schema: def.omit({ enabled: true }),
  async run(p) {
    const w: Workflow = { ...toWorkflow({ ...p, enabled: false }), draft: true }
    const r = await engine.save(w); if (!r.ok) return fail(r.errors.join(' '))
    return ok(`Draft “${w.name}” saved. It will not run until you activate it.`, { data: { id: w.id }, card: { kind: 'workflow', title: `Draft · ${w.name}`, lines: previewLines(r.workflow), link: `/workflows/${w.id}`, tone: 'info' } })
  },
  verify: async (_p, r) => !!(await engine.get((r.data as { id: string }).id))?.draft,
})
export const activateWorkflow = defineAction({
  name: 'activateWorkflow', group: 'application', risk: 'high', description: 'Switch a draft or paused automation on, optionally from a start date. It asks for your approval first.',
  schema: target.extend({ startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
  confirmText: (p) => `Activate this automation${p.startDate ? ` from ${p.startDate}` : ''}?`,
  async run(p) {
    const w = await find(p); if (!w) return fail('I couldn’t find that automation.')
    const missing = w.steps.flatMap(missingFields); if (missing.length) return fail(missing.join(' '))
    const r = await engine.save({ ...w, enabled: true, startAt: p.startDate ? new Date(`${p.startDate}T00:00:00`).getTime() : undefined })
    if (!r.ok) return fail(r.errors.join(' '))
    const next = r.workflow.nextRunAt ? ` Next run: ${new Date(r.workflow.nextRunAt).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}.` : ''
    return ok(`“${w.name}” is on.${next} It runs while the app is open.`, { data: { id: w.id }, card: { kind: 'workflow', title: w.name, lines: previewLines(r.workflow), link: '/workflows', tone: 'ok' } })
  },
  verify: async (_p, r) => !!(await engine.get((r.data as { id: string }).id))?.enabled,
})

export const updateWorkflow = defineAction({
  name: 'updateWorkflow', group: 'application', risk: 'high', description: 'Change an existing automation: name, time, days, add a step or remove a step.',
  schema: target.extend({ name: z.string().min(1).max(80).optional(), time: z.string().regex(/^\d{2}:\d{2}$/).optional(), days: z.array(z.number().int().min(0).max(6)).optional(), addStep: step.omit({ id: true, dependsOn: true }).optional(), removeStep: z.number().int().min(1).optional() }),
  confirmText: (p) => `Change the automation${p.query ? ` “${p.query}”` : ''}?\n${[p.name && `• New name: ${p.name}`, p.time && `• New time: ${p.time}`, p.days && `• New days`, p.addStep && `• Add: ${p.addStep.label ?? p.addStep.action}`, p.removeStep && `• Remove step ${p.removeStep}`].filter(Boolean).join('\n')}`,
  async run(p) {
    const w = await find(p); if (!w) return fail('I couldn’t find that automation.')
    const r = await engine.save(changeWorkflow(w, p)); if (!r.ok) return fail(r.errors.join(' '))
    return ok(`Updated “${r.workflow.name}”.`, { data: { id: w.id }, card: { kind: 'workflow', title: r.workflow.name, lines: previewLines(r.workflow), link: '/workflows', tone: 'ok' } })
  },
  verify: async (_p, r) => !!(await engine.get((r.data as { id: string }).id)),
})
export const pauseAllWorkflows = defineAction({
  name: 'pauseAllWorkflows', group: 'application', risk: 'normal', description: 'Pause every automation at once, or let them run again.', schema: z.object({ paused: z.boolean() }),
  async run(p) {
    await useApp.getState().patchSettings({ automationsPaused: p.paused })
    if (!p.paused) await engine.tick()
    return ok(p.paused ? 'All automations are paused. Nothing will run by itself until you resume them.' : 'Automations are running again.', { data: { paused: p.paused } })
  },
  verify: (p) => useApp.getState().settings.automationsPaused === p.paused,
})

const lastRun = async (w: Workflow, status: WorkflowRun['status'][]) => (await engine.runs(w.id)).find((r) => status.includes(r.status))
export const retryWorkflow = defineAction({
  name: 'retryWorkflow', group: 'application', risk: 'normal', description: 'Retry the failed steps of an automation’s last failed run. Steps that succeeded are not repeated.', schema: target,
  async run(p) {
    const w = await find(p); if (!w) return fail('I couldn’t find that automation.')
    const r = await lastRun(w, ['failed']); if (!r) return fail(`“${w.name}” has no failed run to retry.`)
    await engine.retryFailed(r.id); const after = await engine.getRun(r.id)
    return after?.status === 'failed' ? fail(`It failed again: ${after.summary}`) : ok(`Retried “${w.name}” — ${after?.summary ?? after?.status}.`, { data: { runId: r.id } })
  },
})
export const cancelWorkflow = defineAction({
  name: 'cancelWorkflow', group: 'application', risk: 'normal', description: 'Stop the run that is in progress for an automation.', schema: target,
  async run(p) {
    const w = await find(p); if (!w) return fail('I couldn’t find that automation.')
    const r = await lastRun(w, ['running', 'waiting', 'blocked', 'paused']); if (!r) return fail(`“${w.name}” isn’t running.`)
    await engine.cancel(r.id); return ok(`Stopped “${w.name}”.`, { data: { runId: r.id } })
  },
})
export const getWorkflowStatus = defineAction({
  name: 'getWorkflowStatus', group: 'application', risk: 'low', description: 'Details and recent execution history of one automation.', schema: target,
  async run(p) {
    const w = await find(p); if (!w) return fail('I couldn’t find that automation.')
    const runs = (await engine.runs(w.id)).slice(0, 5)
    const lines = [w.draft ? 'Draft (not running)' : w.enabled ? 'On' : w.pausedReason ?? 'Paused', ...previewLines(w), ...runs.map((r) => `${new Date(r.startedAt).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })} — ${r.status}${r.summary ? `: ${r.summary}` : ''}`)]
    return ok(`“${w.name}”: ${lines[0].toLowerCase()}, ${runs.length ? `last run ${runs[0].status}` : 'never run'}.`, { data: { id: w.id }, card: { kind: 'workflow', title: w.name, lines, link: `/workflows/${w.id}` } })
  },
})
export const WORKFLOW_ACTIONS = [createWorkflow, runAdhocWorkflow, runWorkflow, setWorkflowEnabled, deleteWorkflow, listWorkflowsAction, saveWorkflowDraft, activateWorkflow, updateWorkflow, pauseAllWorkflows, retryWorkflow, cancelWorkflow, getWorkflowStatus]
