/** Pure helpers about a stored automation, shared by the actions, the chat and the screens. */
import type { Workflow } from '@/db/types'
import { newId } from '@/lib/game'
import { ACTIONS } from '../actions/registry'
import { removeStep } from './graph'
import { describeTrigger } from './schedule'

export function matchesFilter(w: Workflow, f: 'all' | 'active' | 'paused' | 'scheduled' | 'drafts' | 'failed') {
  switch (f) {
    case 'all': return true
    case 'active': return w.enabled
    case 'paused': return !w.enabled && !w.draft
    case 'scheduled': return w.enabled && !!w.nextRunAt
    case 'drafts': return !!w.draft
    case 'failed': return w.lastStatus === 'failed' || !!w.pausedReason?.includes('failed')
  }
}

export const previewLines = (w: Workflow) => [describeTrigger(w.trigger), ...w.steps.map((s, i) => `${i + 1}. ${s.label ?? s.action}${s.delayMin ? ` (after ${s.delayMin} min)` : ''}${s.when ? ' (only if the condition holds)' : ''}${ACTIONS[s.action]?.risk === 'high' ? ' — asks you each time' : ''}`)]

export interface WorkflowChange { name?: string; time?: string; days?: number[]; addStep?: Omit<Workflow['steps'][number], 'id' | 'dependsOn'>; removeStep?: number }
/** The pure edit, shared by the action and by draft follow-ups in the chat. */
export function changeWorkflow(w: Workflow, c: WorkflowChange): Workflow {
  let { trigger } = w; let steps = w.steps
  if (c.time && (trigger.type === 'schedule' || trigger.type === 'monthly')) trigger = { ...trigger, time: c.time }
  else if (c.time && trigger.type === 'manual') trigger = { type: 'schedule', time: c.time, days: c.days ?? [] }
  if (c.days && trigger.type === 'schedule') trigger = { ...trigger, days: c.days }
  if (c.addStep) steps = [...steps, { ...c.addStep, id: `s${newId().slice(0, 8)}`, dependsOn: steps.length ? [steps[steps.length - 1].id] : [] }]
  if (c.removeStep && steps[c.removeStep - 1]) steps = removeStep(steps, steps[c.removeStep - 1].id)
  // a name the app made from the time follows the new time
  const before = 'time' in w.trigger ? w.trigger.time : ''
  const name = c.name ?? (before && 'time' in trigger ? w.name.replace(before, trigger.time) : w.name)
  return { ...w, name, trigger, steps }
}
