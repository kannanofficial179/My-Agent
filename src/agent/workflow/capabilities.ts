/**
 * The capability registry for automations: what the builder offers as triggers, conditions and actions.
 * Every action here is a real entry in the Agent Action Registry (a test enforces it). Anything not listed
 * has no working implementation, so it is not offered.
 */
import type { WorkflowStep, WorkflowTrigger } from '@/db/types'
import { ACTIONS } from '../actions/registry'
import { STATE_REFS } from './state'
import { LANGS } from '@/music/mood'

export type FieldType = 'text' | 'long' | 'number' | 'select' | 'time' | 'when'
export interface Field { key: string; label: string; type: FieldType; required?: boolean; options?: { value: string; label: string }[]; placeholder?: string }
export interface Capability { action: string; label: string; category: string; fields: Field[]; defaults: Record<string, unknown> }

const opt = (...v: string[]) => v.map((x) => ({ value: x, label: x.charAt(0).toUpperCase() + x.slice(1) }))
const text = (key: string, label: string, placeholder?: string, required = true): Field => ({ key, label, type: 'text', placeholder, required })
const PRIORITY: Field = { key: 'priority', label: 'Priority', type: 'select', options: opt('low', 'normal', 'high') }
const c = (category: string, action: string, label: string, fields: Field[] = [], defaults: Record<string, unknown> = {}): Capability => ({ category, action, label, fields, defaults })

export const CAPABILITIES: Capability[] = [
  c('Productivity', 'createTask', 'Add a task', [text('title', 'Task'), PRIORITY], { title: '', priority: 'normal' }),
  c('Productivity', 'completeTask', 'Complete a task', [text('query', 'Task name')], { query: '' }),
  c('Productivity', 'updateTask', 'Change a task', [text('query', 'Task name'), PRIORITY], { query: '', priority: 'high' }),
  c('Productivity', 'deleteTask', 'Delete a task (asks first)', [text('query', 'Task name')], { query: '' }),
  c('Productivity', 'createReminder', 'Create a reminder', [text('title', 'Remind me to'), { key: 'at', label: 'When', type: 'when', required: true }], { title: '', at: '{{clock.iso}}' }),
  c('Productivity', 'remindBeforeTaskDue', 'Remind me before the task’s deadline', [{ key: 'leadMinutes', label: 'Minutes before', type: 'number' }], { taskId: '{{payload.id}}', leadMinutes: 60 }),
  c('Productivity', 'createNote', 'Write a note', [text('title', 'Title'), { key: 'body', label: 'Text', type: 'long' }], { title: '', body: '' }),
  c('Productivity', 'createRoutine', 'Add a daily routine', [text('name', 'Routine'), { key: 'start', label: 'Time', type: 'time', required: true }], { name: '', start: '07:00' }),
  c('Productivity', 'completeRoutine', 'Record a routine as done', [text('query', 'Routine name')], { query: '' }),
  c('Productivity', 'getDailyRoutines', 'Show today’s routines'),
  c('Productivity', 'askToReschedule', 'Ask whether to move a missed routine'),
  c('Productivity', 'startFocusSession', 'Start a focus session', [{ key: 'minutes', label: 'Minutes', type: 'number', required: true }], { minutes: 25 }),

  c('Progress', 'showDailySummary', 'Show today’s tasks, reminders and schedule'),
  c('Progress', 'summarizeCompletedTasks', 'Summarise tasks completed today'),
  c('Progress', 'getDailyProgress', 'Check today’s progress'),
  c('Progress', 'getApiUsageReport', 'Report API usage and limits', [{ key: 'days', label: 'Days to cover', type: 'number' }], { days: 7 }),
  c('Progress', 'getWeeklyProgress', 'Work out this week’s totals'),
  c('Progress', 'showWeeklyReport', 'Show the weekly report'),
  c('Progress', 'getRoutineHistory', 'Review routine consistency', [{ key: 'days', label: 'Days back', type: 'number' }], { days: 7 }),

  c('Rules', 'createRule', 'Create a rule', [text('title', 'Rule')], { title: '' }),
  c('Rules', 'getRules', 'Check rules and streaks'),
  c('Rules', 'completeRule', 'Record a rule as followed or missed', [text('query', 'Rule name'), { key: 'status', label: 'Outcome', type: 'select', options: opt('followed', 'missed', 'skipped') }], { query: '', status: 'followed' }),

  c('AI', 'aiAssist', 'Ask the AI', [{ key: 'task', label: 'Kind', type: 'select', options: opt('analyse', 'decide', 'generate', 'summarise') }, { key: 'instruction', label: 'Instruction', type: 'long', required: true }, { key: 'input', label: 'Give it (may use {{steps.s1.message}})', type: 'long' }], { task: 'summarise', instruction: '', input: '' }),

  c('Assistant', 'searchApplication', 'Search your app data', [text('query', 'Search for')], { query: '' }),
  c('Assistant', 'postAssistantMessage', 'Send me a message', [{ key: 'text', label: 'Message', type: 'long', required: true }], { text: '' }),
  c('Assistant', 'searchWeb', 'Research a topic', [text('query', 'Topic')], { query: '' }),
  c('Assistant', 'generateLearningPath', 'Prepare a learning plan', [text('topic', 'Topic')], { topic: '' }),

  c('Music and streaming', 'navigateTo', 'Open a screen', [{ key: 'path', label: 'Screen', type: 'select', options: [{ value: '/music', label: 'Music' }, { value: '/streaming', label: 'Streaming' }, { value: '/', label: 'Home' }, { value: '/tasks', label: 'Tasks' }, { value: '/progress', label: 'Progress' }] }], { path: '/music' }),
  c('Music and streaming', 'generateMusicQueue', 'Play songs in a language', [{ key: 'language', label: 'Language', type: 'select', options: LANGS.map((l) => ({ value: l, label: l[0].toUpperCase() + l.slice(1) })) }], { mode: 'surprise', language: 'tamil' }),
  c('Music and streaming', 'playMusic', 'Play music', [text('query', 'Song or playlist (empty = your library)', undefined, false)], { mode: 'all' }),

  c('Integrations', 'writePlugin', 'Send through a connected plugin (asks first)', [text('plugin', 'Plugin id', 'telegram'), text('op', 'Operation'), text('input', 'Content')], { plugin: 'telegram', op: 'send', input: '' }),
  c('Integrations', 'readPlugin', 'Read from a connected plugin', [text('plugin', 'Plugin id', 'todoist'), text('op', 'Operation'), text('input', 'Search', undefined, false)], { plugin: '', op: '', input: '' }),
]
export const capability = (action: string) => CAPABILITIES.find((x) => x.action === action)
export const needsApproval = (action: string) => ACTIONS[action]?.risk === 'high'
export const stepLabel = (s: Pick<WorkflowStep, 'action' | 'label'>) => s.label ?? capability(s.action)?.label ?? s.action

/** The label a step gets when it is added or edited in the builder. */
export function describeStep(action: string, params: Record<string, unknown>): string {
  const cap = capability(action); if (!cap) return action
  const main = cap.fields.find((f) => f.type === 'text' || f.type === 'long')
  const v = main ? String(params[main.key] ?? '').trim() : ''
  return v && !v.includes('{{') ? `${cap.label}: ${v.slice(0, 60)}` : cap.label
}

/** Turns what was typed into exactly what the action accepts (numbers as numbers, empty values left out). */
export function cleanParams(action: string, params: Record<string, unknown>): Record<string, unknown> {
  const cap = capability(action)
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(params)) {
    if (v === '' || v === undefined || v === null) continue
    out[k] = cap?.fields.find((f) => f.key === k)?.type === 'number' ? Number(v) : v
  }
  if (action === 'playMusic') out.mode = out.query ? 'search' : 'all'
  return out
}

/** What still has to be filled in before a step can run. */
export function missingFields(s: Pick<WorkflowStep, 'action' | 'params' | 'label'>): string[] {
  return (capability(s.action)?.fields ?? []).filter((f) => f.required && !String(s.params[f.key] ?? '').trim()).map((f) => `${stepLabel(s)} needs “${f.label}”.`)
}

export interface TriggerOption { id: string; label: string; make: () => WorkflowTrigger }
const event = (name: string, label: string, filter?: Record<string, unknown>): TriggerOption => ({ id: `event:${name}`, label, make: () => ({ type: 'event', event: name, ...(filter ? { filter } : {}) }) })
export const TRIGGERS: TriggerOption[] = [
  { id: 'manual', label: 'When I press Run', make: () => ({ type: 'manual' }) },
  { id: 'schedule', label: 'Daily or weekly', make: () => ({ type: 'schedule', time: '07:00', days: [] }) },
  { id: 'monthly', label: 'Monthly', make: () => ({ type: 'monthly', day: 1, time: '09:00' }) },
  { id: 'once', label: 'Once, on a date', make: () => ({ type: 'once', at: Date.now() + 86400000 }) },
  event('task.created', 'A task is added'),
  event('task.completed', 'A task is completed'),
  event('task.due_soon', 'A task deadline is near', { leadMinutes: 60 }),
  event('task.overdue', 'A task becomes overdue'),
  event('routine.completed', 'A routine is completed'),
  event('routine.all_completed', 'All of today’s routines are done'),
  event('routine.missed', 'A routine is missed'),
  event('rule.missed', 'I report missing a rule'),
  event('reminder.fired', 'A reminder goes off'),
  event('reminder.dismissed', 'A reminder is dismissed'),
  event('focus.completed', 'A focus session ends'),
  event('note.created', 'A note is created'),
  event('game.completed', 'A game is completed'),
  event('chess.finished', 'A chess game ends'),
]
export const triggerId = (t: WorkflowTrigger) => (t.type === 'event' ? `event:${t.event}` : t.type)

export const CONDITIONS = Object.entries(STATE_REFS).map(([ref, label]) => ({ ref, label }))
export const OPERATORS = [{ value: 'gt', label: 'is more than' }, { value: 'lt', label: 'is less than' }, { value: 'eq', label: 'is exactly' }, { value: 'neq', label: 'is not' }] as const
