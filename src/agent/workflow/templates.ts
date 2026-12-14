/** Ready-made starting points. Using one only ever creates a draft: nothing runs until the person activates it. */
import type { Workflow, WorkflowStep, WorkflowTrigger } from '@/db/types'
import { newId } from '@/lib/game'

export const TEMPLATE_CATEGORIES = [
  'Productivity', 'Daily Routines', 'Personal Growth', 'Health & Habits', 'Learning', 'Task Management', 'Reminders',
  'Weekly Reports', 'Music & Entertainment', 'Smart Automation', 'AI-powered Workflows',
] as const
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number]

/** `id` and `dependsOn` are only given where the flow branches; otherwise each step follows the one before. */
export type TemplateStep = Omit<WorkflowStep, 'dependsOn' | 'id'> & { id?: string; dependsOn?: string[] }
export interface Template { id: string; name: string; description: string; categories: TemplateCategory[]; icon: string; trigger: WorkflowTrigger; steps: TemplateStep[]; /** Saved by the person from their own workflow. */ custom?: boolean }

const daily = (time: string, days: number[] = []): WorkflowTrigger => ({ type: 'schedule', time, days })
const on = (event: string, filter?: Record<string, unknown>): WorkflowTrigger => ({ type: 'event', event, ...(filter ? { filter } : {}) })
const step = (action: string, label: string, params: Record<string, unknown> = {}, extra: Partial<TemplateStep> = {}): TemplateStep => ({ action, label, params, ...extra })
const message = (label: string, text: string, extra: Partial<TemplateStep> = {}) => step('postAssistantMessage', label, { text }, extra)
const ifState = (ref: string, op: 'gt' | 'lt' | 'eq', value: number) => ({ source: 'state' as const, ref, op, value })
const ifAnswer = (ref: string, value: 'yes' | 'no') => ({ source: 'step' as const, ref, path: 'data.answer', op: 'eq' as const, value })
const weekdays = [1, 2, 3, 4, 5]

export const TEMPLATES: Template[] = [
  { id: 'morning', name: 'Morning Routine Automation', description: 'Start the day with your routines and tasks.', categories: ['Daily Routines', 'Productivity'], icon: 'sunrise', trigger: daily('06:30'), steps: [
    message('Say good morning', 'Good morning! Here is your day.'), step('getDailyRoutines', 'Show today’s routines'), step('showDailySummary', 'Show tasks, reminders and schedule'),
  ] },
  { id: 'night', name: 'Night Routine', description: 'Close the day with a short review.', categories: ['Daily Routines', 'Personal Growth'], icon: 'moon', trigger: daily('22:00'), steps: [
    step('summarizeCompletedTasks', 'Summarise what you finished'), message('Ask you to review your day', 'Time to review your day. What went well, and what will you do differently tomorrow?'),
  ] },
  { id: 'planner', name: 'Daily Task Organizer', description: 'Overdue work first; otherwise pick the one thing that matters.', categories: ['Task Management', 'Productivity'], icon: 'list', trigger: daily('09:00', weekdays), steps: [
    step('showDailySummary', 'Show tasks, reminders and schedule', {}, { id: 's1', dependsOn: [] }),
    message('Overdue: ask to clear them first', 'You have {{state.tasks.overdue}} overdue task(s). Shall we clear or move those first?', { id: 's2', dependsOn: ['s1'], when: ifState('tasks.overdue', 'gt', 0) }),
    message('Nothing overdue: ask for your top task', 'Nothing is overdue. Which one task would make today a success?', { id: 's3', dependsOn: ['s1'], when: ifState('tasks.overdue', 'eq', 0) }),
    step('startFocusSession', 'Start a 25-minute focus session', { minutes: 25 }, { id: 's4', dependsOn: ['s2', 's3'], join: 'any', delayMin: 10 }),
  ] },
  { id: 'weekly-review', name: 'Weekly Progress Report', description: 'Sunday evening: the week’s real totals, saved as a note.', categories: ['Weekly Reports', 'Productivity'], icon: 'chart', trigger: daily('18:00', [0]), steps: [
    step('getWeeklyProgress', 'Work out this week’s progress'), step('createNote', 'Save the summary as a note', { title: 'Week in review {{clock.today}}', body: '{{steps.s1.message}}' }), step('showWeeklyReport', 'Show the weekly report'),
  ] },
  { id: 'recovery', name: 'Missed Routine Recovery', description: 'When a routine slips, offer a new time, then check back.', categories: ['Daily Routines', 'Health & Habits', 'Smart Automation'], icon: 'rotate', trigger: on('routine.missed'), steps: [
    step('askToReschedule', 'Ask whether to reschedule it', { id: '{{payload.id}}' }),
    message('Two hours later, check back', 'Still have routines open today: {{state.routines.remaining}}. Even a short version counts.', { delayMin: 120, when: ifState('routines.remaining', 'gt', 0) }),
  ] },
  { id: 'learning', name: 'Learning Schedule', description: 'A fixed, focused study slot with a follow-up note.', categories: ['Learning', 'Personal Growth'], icon: 'book', trigger: daily('19:00', weekdays), steps: [
    message('Announce study time', 'Learning time. One topic, no distractions.'), step('startFocusSession', 'Start a 25-minute focus session', { minutes: 25 }),
    message('Ask what you learned', 'What is one thing you learned just now?', { delayMin: 30 }),
  ] },
  { id: 'weekly-goal', name: 'Goal Achievement Tracker', description: 'Friday check: celebrate a good week, or suggest a smaller plan.', categories: ['Personal Growth', 'Weekly Reports'], icon: 'target', trigger: daily('17:00', [5]), steps: [
    step('getWeeklyProgress', 'Work out this week’s progress', {}, { id: 's1', dependsOn: [] }),
    message('5 or more done: congratulate', '{{state.tasks.completedWeek}} tasks finished in 7 days. That is a strong week. 🎉', { id: 's2', dependsOn: ['s1'], when: ifState('tasks.completedWeek', 'gt', 4) }),
    message('Fewer: suggest a smaller plan', 'Only {{state.tasks.completedWeek}} tasks were finished in the last 7 days. Shall we make next week’s plan smaller? Nothing changes unless you ask.', { id: 's3', dependsOn: ['s1'], when: ifState('tasks.completedWeek', 'lt', 5) }),
    step('createNote', 'Keep a record', { title: 'Goal check {{clock.today}}', body: '{{steps.s1.message}}' }, { id: 's4', dependsOn: ['s2', 's3'], join: 'any' }),
  ] },
  { id: 'deadline', name: 'Task Deadline Reminder', description: 'A reminder before every high-priority deadline.', categories: ['Task Management', 'Reminders'], icon: 'bell', trigger: on('task.created', { priority: 'high' }), steps: [
    step('remindBeforeTaskDue', 'Remind you 60 minutes before its deadline', { taskId: '{{payload.id}}', leadMinutes: 60 }),
  ] },
  { id: 'assistant', name: 'Personal Productivity Assistant', description: 'Celebrates a finished day and shows where you stand.', categories: ['Smart Automation', 'Productivity'], icon: 'sparkles', trigger: on('routine.all_completed'), steps: [
    message('Congratulate you', 'Well done — every routine for today is complete. 🎉'), step('getDailyProgress', 'Update you on today’s progress'),
  ] },
  { id: 'habits', name: 'Smart Habit Tracker', description: 'Evening check that reacts to what is still open.', categories: ['Health & Habits', 'Daily Routines'], icon: 'check', trigger: daily('20:00'), steps: [
    step('getDailyRoutines', 'Show today’s routines', {}, { id: 's1', dependsOn: [] }),
    message('Still open: ask you to mark them', '{{state.routines.remaining}} routine(s) still open. Mark what you did, so your streaks stay true.', { id: 's2', dependsOn: ['s1'], when: ifState('routines.remaining', 'gt', 0) }),
    step('getRules', 'All done: show your streaks', {}, { id: 's3', dependsOn: ['s1'], when: ifState('routines.remaining', 'eq', 0) }),
  ] },
  { id: 'overdue', name: 'Overdue Task Rescue', description: 'When a deadline passes, nudge you and set a fresh reminder.', categories: ['Task Management', 'Reminders', 'Smart Automation'], icon: 'alert', trigger: on('task.overdue'), steps: [
    message('Tell you it is overdue', '“{{payload.title}}” is now overdue.'), step('createReminder', 'Remind you again tomorrow at 9', { title: 'Finish: {{payload.title}}', at: '{{clock.tomorrow}}T09:00:00' }),
  ] },
  { id: 'movement', name: 'Movement and Water Breaks', description: 'A stretch in the morning and water later in the day.', categories: ['Health & Habits', 'Reminders'], icon: 'heart', trigger: daily('11:00', weekdays), steps: [
    step('createReminder', 'Remind you to stretch', { title: 'Stand up and stretch', at: '{{clock.iso}}' }), step('createReminder', 'Remind you to drink water', { title: 'Drink water', at: '{{clock.iso}}' }, { delayMin: 240 }),
  ] },
  { id: 'focus-followup', name: 'Focus Follow-up', description: 'After a focus session, note it and take a break.', categories: ['Productivity', 'Learning'], icon: 'timer', trigger: on('focus.completed'), steps: [
    step('getDailyProgress', 'Check today’s progress'), message('Suggest a break', 'Good session. Take five minutes away from the screen.'),
  ] },
  { id: 'wind-down', name: 'Wind-down Music', description: 'Play your library at night, then call it a day.', categories: ['Music & Entertainment', 'Daily Routines'], icon: 'music', trigger: daily('22:30'), steps: [
    step('playMusic', 'Play your music library', { mode: 'all' }), message('Suggest bed', 'Winding down. Put the phone away when the next song ends.', { delayMin: 20 }),
  ] },
  { id: 'ai-briefing', name: 'AI Morning Briefing', description: 'Your AI provider turns today’s list into a short plan.', categories: ['AI-powered Workflows', 'Productivity'], icon: 'brain', trigger: daily('07:30', weekdays), steps: [
    step('showDailySummary', 'Read today’s tasks and schedule'), step('aiAssist', 'AI: summarise the day', { task: 'summarise', instruction: 'Summarise my day in three short lines, most important first.', input: '{{steps.s1.data.lines}}' }), message('Send you the briefing', '{{steps.s2.message}}'),
  ] },
  { id: 'ai-coach', name: 'AI Weekly Coach', description: 'The AI reads your week, decides if you need a lighter plan, and acts on the answer.', categories: ['AI-powered Workflows', 'Weekly Reports', 'Personal Growth'], icon: 'brain', trigger: daily('18:30', [0]), steps: [
    step('getWeeklyProgress', 'Read this week’s totals', {}, { id: 's1', dependsOn: [] }),
    step('aiAssist', 'AI decision: was the week too heavy?', { task: 'decide', instruction: 'Should next week’s plan be lighter?', input: '{{steps.s1.message}}' }, { id: 's2', dependsOn: ['s1'] }),
    message('Yes: suggest cutting back', 'Your AI coach suggests a lighter week. Which task can wait?', { id: 's3', dependsOn: ['s2'], when: ifAnswer('s2', 'yes') }),
    step('createTask', 'No: add a planning task', { title: 'Plan next week', priority: 'normal' }, { id: 's4', dependsOn: ['s2'], when: ifAnswer('s2', 'no') }),
  ] },
]

export const emptyWorkflow = (name = '', trigger: WorkflowTrigger = { type: 'manual' }): Workflow => ({ id: newId(), name, enabled: false, draft: true, trigger, steps: [], createdAt: Date.now(), updatedAt: Date.now(), source: 'you' })

export function templateSteps(steps: TemplateStep[]): WorkflowStep[] {
  const ids = steps.map((s, i) => s.id ?? `s${i + 1}`)
  return steps.map((s, i) => ({ ...structuredClone(s), id: ids[i], dependsOn: s.dependsOn ? [...s.dependsOn] : i ? [ids[i - 1]] : [] }))
}
export function fromTemplate(t: Template): Workflow {
  return { ...emptyWorkflow(t.name, structuredClone(t.trigger)), description: t.description, steps: templateSteps(t.steps) }
}
/** A person's own workflow kept for reuse. Only its shape is copied, never its history or on/off state. */
export function toTemplate(w: Workflow, id = newId()): Template {
  return { id: `my-${id}`, custom: true, name: w.name.trim() || 'My template', description: w.description?.trim() || 'Saved from your automation.', categories: [], icon: 'sparkles', trigger: structuredClone(w.trigger), steps: structuredClone(w.steps) }
}

export const usesAi = (t: Pick<Template, 'steps'>) => t.steps.some((s) => s.action === 'aiAssist')
export type Complexity = 'Simple' | 'Moderate' | 'Advanced'
/** Read off the shape: branches or AI need the most setting up, conditions and waits some. */
export function complexity(t: Pick<Template, 'steps'>): Complexity {
  const steps = templateSteps(t.steps)
  const parents = steps.map((s) => s.dependsOn.join())
  const branches = parents.some((p, i) => p && parents.indexOf(p) !== i)
  if (branches || usesAi(t)) return 'Advanced'
  return steps.length > 2 || steps.some((s) => s.when || s.delayMin) ? 'Moderate' : 'Simple'
}

/** "morning", "night routine", "weekly progress report" → that template. */
export function findTemplate(words: string): Template | undefined {
  const q = words.toLowerCase().replace(/\b(my|a|an|the|workflow|automation|routine)\b/g, ' ').replace(/\s+/g, ' ').trim()
  if (!q) return undefined
  return TEMPLATES.find((t) => t.id === q) ?? TEMPLATES.find((t) => t.name.toLowerCase().includes(q))
}
