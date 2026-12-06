import { z } from 'zod'
import type { Workflow } from '@/db/types'
import { newId } from '@/lib/game'
import { engine } from '../workflow/engine'
import { describeTrigger } from '../workflow/schedule'
import { defineAction, fail, ok } from './types'
import { pickBest } from './util'

const step = z.object({
  id: z.string().min(1).max(40), action: z.string().min(1), params: z.record(z.string(), z.unknown()).default({}), dependsOn: z.array(z.string()).default([]),
  when: z.object({ source: z.enum(['step', 'query']), ref: z.string(), path: z.string().optional(), op: z.enum(['eq', 'neq', 'gt', 'lt', 'in']), value: z.unknown() }).optional(),
  awaitEvent: z.object({ event: z.string(), filter: z.record(z.string(), z.unknown()).optional() }).optional(),
  retry: z.object({ max: z.number().int().min(0).max(5), delayMs: z.number().int().min(0).max(60000) }).optional(),
  label: z.string().max(120).optional(),
})
const trigger = z.discriminatedUnion('type', [
  z.object({ type: z.literal('manual') }),
  z.object({ type: z.literal('event'), event: z.string(), filter: z.record(z.string(), z.unknown()).optional() }),
  z.object({ type: z.literal('schedule'), time: z.string().regex(/^\d{2}:\d{2}$/), days: z.array(z.number().int().min(0).max(6)).default([]), tz: z.string().optional() }),
  z.object({ type: z.literal('once'), at: z.number() }),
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
  confirmText: (p) => `Create this automation?\n• ${p.name}\n• ${describeTrigger(p.trigger as Workflow['trigger'])}\n${p.steps.map((s, i) => `  ${i + 1}. ${s.label ?? s.action}`).join('\n')}\nIt only runs while the app is open.`,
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
  async run(p) { const w = await find(p); if (!w) return fail('I couldn’t find that automation.'); await engine.setEnabled(w.id, p.enabled); return ok(`“${w.name}” is now ${p.enabled ? 'on' : 'off'}.`, { data: { id: w.id } }) },
  verify: async (p, r) => (await engine.get((r.data as { id: string }).id))?.enabled === p.enabled,
})
export const deleteWorkflow = defineAction({
  name: 'deleteWorkflow', group: 'application', risk: 'high', description: 'Delete an automation and its run history.', schema: target,
  confirmText: () => 'Delete this automation and its history?',
  async run(p) { const w = await find(p); if (!w) return fail('I couldn’t find that automation.'); await engine.remove(w.id); return ok(`Deleted “${w.name}”.`, { data: { id: w.id } }) },
  verify: async (_p, r) => !(await engine.get((r.data as { id: string }).id)),
})
export const listWorkflowsAction = defineAction({
  name: 'listWorkflows', group: 'application', risk: 'low', description: 'List your automations.', schema: z.object({}),
  async run() {
    const all = await engine.list()
    if (!all.length) return ok('You have no automations yet. Try “Every morning at 8 show my tasks”.')
    return ok(`You have ${all.length} automation${all.length === 1 ? '' : 's'}.`, { card: { kind: 'workflow', title: 'Automations', lines: all.slice(0, 8).map((w) => `${w.enabled ? '●' : '○'} ${w.name} — ${describeTrigger(w.trigger)}`), link: '/workflows' } })
  },
})
export const WORKFLOW_ACTIONS = [createWorkflow, runAdhocWorkflow, runWorkflow, setWorkflowEnabled, deleteWorkflow, listWorkflowsAction]
