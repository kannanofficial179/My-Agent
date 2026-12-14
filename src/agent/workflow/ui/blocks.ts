/** The canvas toolbox. Every block maps to a working trigger or registered action (a test enforces it). */
import type { WorkflowStep, WorkflowTrigger } from '@/db/types'
import { capability } from '../capabilities'

export type NewStep = Omit<WorkflowStep, 'id' | 'dependsOn'>
export type Block = { id: string; label: string } & ({ trigger: () => WorkflowTrigger; steps?: never } | { steps: () => NewStep[]; trigger?: never })
export interface BlockGroup { name: string; hint?: string; blocks: Block[] }

const step = (action: string, label?: string, params: Record<string, unknown> = {}, extra: Partial<NewStep> = {}): NewStep => ({ action, params: { ...capability(action)!.defaults, ...params }, label: label ?? capability(action)!.label, ...extra })
const one = (id: string, label: string, action: string): Block => ({ id, label, steps: () => [step(action)] })
const event = (id: string, label: string, name: string): Block => ({ id, label, trigger: () => ({ type: 'event', event: name }) })
const ai = (id: string, label: string, task: string, instruction: string): Block => ({ id, label, steps: () => [step('aiAssist', label, { task, instruction })] })
const overdue = (op: 'gt' | 'eq'): Partial<NewStep> => ({ when: { source: 'state', ref: 'tasks.overdue', op, value: 0 } })

export const BLOCK_GROUPS: BlockGroup[] = [
  { name: 'Triggers', hint: 'Replaces the current trigger', blocks: [
    { id: 'schedule', label: 'Schedule', trigger: () => ({ type: 'schedule', time: '07:00', days: [] }) },
    { id: 'manual', label: 'Manual', trigger: () => ({ type: 'manual' }) },
    event('task-event', 'Task event', 'task.completed'), event('routine-event', 'Routine event', 'routine.completed'), event('condition-event', 'Task overdue', 'task.overdue'),
  ] },
  { name: 'Logic', blocks: [{ id: 'branch', label: 'If / else branch', steps: () => [
    step('postAssistantMessage', 'If tasks are overdue', { text: 'You have overdue tasks.' }, overdue('gt')),
    step('postAssistantMessage', 'Otherwise', { text: 'Nothing is overdue.' }, overdue('eq')),
  ] }] },
  { name: 'AI', hint: 'Needs an AI provider', blocks: [
    ai('ai-analyse', 'AI Analysis', 'analyse', 'What stands out here?'), ai('ai-decide', 'AI Decision', 'decide', 'Does this need my attention today?'),
    ai('ai-write', 'AI Content', 'generate', 'Write a short encouraging message.'), ai('ai-summary', 'AI Summary', 'summarise', 'Summarise this in three lines.'),
  ] },
  { name: 'Actions', blocks: [
    one('create-task', 'Create task', 'createTask'), one('create-reminder', 'Create reminder', 'createReminder'), one('progress', 'Complete routine', 'completeRoutine'),
    one('notify', 'Send notification', 'postAssistantMessage'), one('plugin', 'Plugin action', 'writePlugin'),
  ] },
  { name: 'Data', blocks: [one('read', 'Read data', 'showDailySummary'), one('save', 'Save data', 'createNote'), one('update', 'Update data', 'updateTask'), one('search', 'Search data', 'searchApplication')] },
]
