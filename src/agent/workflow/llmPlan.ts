/**
 * Optional flexible planning through the AI provider the person configured. The model only proposes: its answer is
 * checked against the capability registry and the engine's validation, and can only ever become a draft.
 */
import { z } from 'zod'
import type { Workflow } from '@/db/types'
import { newId } from '@/lib/game'
import { chat, llmEnabled, type ChatOptions, type ProviderErrorKind } from '../llm'
import { isOnline } from '../online'
import { CAPABILITIES, TRIGGERS, capability, describeStep } from './capabilities'
import { validateWorkflow } from './engine'
import { STATE_REFS } from './state'

const plan = z.object({
  name: z.string().min(1).max(80),
  trigger: z.discriminatedUnion('type', [
    z.object({ type: z.literal('manual') }),
    z.object({ type: z.literal('schedule'), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), days: z.array(z.number().int().min(0).max(6)).default([]) }),
    z.object({ type: z.literal('monthly'), day: z.number().int().min(1).max(31), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
    z.object({ type: z.literal('event'), event: z.string(), filter: z.record(z.string(), z.unknown()).optional() }),
  ]),
  steps: z.array(z.object({
    action: z.string(), params: z.record(z.string(), z.unknown()).default({}), delayMin: z.number().int().min(1).max(10080).optional(),
    when: z.object({ ref: z.string(), op: z.enum(['gt', 'lt', 'eq', 'neq']), value: z.number() }).optional(),
  })).min(1).max(12),
})

export function planPrompt(): string {
  return [
    'You turn a request into ONE automation for a personal app. The request may be English, Tamil or Thanglish, with spelling or speech-to-text mistakes.',
    'Reply with ONLY JSON: {"name": string, "trigger": {...}, "steps": [{"action": string, "params": {...}, "delayMin"?: number, "when"?: {"ref": string, "op": "gt"|"lt"|"eq"|"neq", "value": number}}]}',
    'If the request needs a time or anything else you were not given, or cannot be done with these actions, reply {"error": "one short question or explanation"}.',
    `Triggers: {"type":"manual"} | {"type":"schedule","time":"HH:MM","days":[0-6]} | {"type":"monthly","day":1-31,"time":"HH:MM"} | {"type":"event","event": ${TRIGGERS.filter((t) => t.id.startsWith('event:')).map((t) => t.id.slice(6)).join('|')}}`,
    `Condition refs: ${Object.keys(STATE_REFS).join(', ')}`,
    'Actions (use no others):',
    ...CAPABILITIES.map((c) => `- ${c.action}(${c.fields.map((f) => f.key).join(', ')}): ${c.label}`),
  ].join('\n')
}

export type PlanResult = { ok: true; workflow: Workflow } | { ok: false; message: string; kind?: ProviderErrorKind }

/** Checks untrusted model output. */
export function readPlan(raw: string, request: string): PlanResult {
  let json: unknown
  try { json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) } catch { return { ok: false, kind: 'INVALID_RESPONSE', message: 'The AI provider’s answer could not be read.' } }
  const refused = (json as { error?: unknown }).error
  if (typeof refused === 'string') return { ok: false, message: refused.slice(0, 300) }
  const p = plan.safeParse(json)
  if (!p.success) return { ok: false, kind: 'INVALID_RESPONSE', message: 'The AI provider proposed something that isn’t a valid automation.' }
  const unknown = p.data.steps.find((s) => !capability(s.action))
  if (unknown) return { ok: false, message: `That would need “${unknown.action.slice(0, 40)}”, which this app can’t do.` }
  const known = new Set(TRIGGERS.map((t) => t.id))
  if (p.data.trigger.type === 'event' && !known.has(`event:${p.data.trigger.event}`)) return { ok: false, message: 'That trigger isn’t one this app can watch for.' }
  const now = Date.now()
  const workflow: Workflow = {
    id: newId(), name: p.data.name, description: request.slice(0, 280), enabled: false, draft: true, trigger: p.data.trigger, createdAt: now, updatedAt: now, source: 'assistant',
    steps: p.data.steps.map((s, i) => ({ id: `s${i + 1}`, action: s.action, params: s.params, dependsOn: i ? [`s${i}`] : [], label: describeStep(s.action, s.params), delayMin: s.delayMin, when: s.when ? { source: 'state' as const, ...s.when } : undefined })),
  }
  const errors = validateWorkflow(workflow)
  return errors.length ? { ok: false, message: errors.join(' ') } : { ok: true, workflow }
}

/** null when no provider is set up or reachable. Only the request and the capability list are sent. */
export async function planWithModel(request: string, f: typeof fetch = fetch, o: ChatOptions = {}): Promise<PlanResult | null> {
  if (!llmEnabled() || !isOnline()) return null
  const res = await chat(planPrompt(), request, f, o)
  return 'error' in res ? { ok: false, message: res.error, kind: res.kind } : readPlan(res.text, request)
}
