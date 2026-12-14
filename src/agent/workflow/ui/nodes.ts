/** How each kind of node looks, shared by the gallery previews and the canvas. */
import { Bell, Brain, CheckSquare, Database, MessageSquare, Music, Play, Plug, Sparkles, TrendingUp, Zap, type LucideIcon } from 'lucide-react'
import type { WorkflowStep } from '@/db/types'
import { STATE_REFS, type StateRef } from '../state'

export interface Kind { Icon: LucideIcon; tint: string; name: string }
const kind = (Icon: LucideIcon, tint: string, name: string): Kind => ({ Icon, tint, name })
export const TRIGGER_KIND = kind(Play, 't-task', 'Trigger')

export function nodeKind(action: string): Kind {
  if (action === 'aiAssist') return kind(Brain, 't-games', 'AI')
  if (/^(create|complete|update|delete)Task$/.test(action)) return kind(CheckSquare, 't-task', 'Task')
  if (/reminder|remind/i.test(action)) return kind(Bell, 't-remind', 'Reminder')
  if (/^(createNote|searchApplication|readPlugin|getRules|getDailyRoutines|showDailySummary)$/.test(action)) return kind(Database, 't-cal', 'Data')
  if (/Progress|Report|History|summarize|completeRoutine|completeRule/i.test(action)) return kind(TrendingUp, 't-cal', 'Progress')
  if (/^(postAssistantMessage|askToReschedule)$/.test(action)) return kind(MessageSquare, 't-note', 'Message')
  if (action === 'playMusic') return kind(Music, 't-alarm', 'Music')
  if (action === 'writePlugin') return kind(Plug, 't-alarm', 'Plugin')
  if (action === 'startFocusSession') return kind(Zap, 't-focus', 'Focus')
  return kind(Sparkles, 't-note', 'Action')
}

/** The condition in a few words, for the label on a branch. */
export function conditionText(s: Pick<WorkflowStep, 'when'>): string {
  const w = s.when
  if (!w) return ''
  const op = { eq: '=', neq: '≠', gt: '>', lt: '<', in: 'in' }[w.op]
  if (w.source === 'state') return `${STATE_REFS[w.ref as StateRef] ?? w.ref} ${op} ${String(w.value)}`
  if (w.path === 'data.answer') return `AI said ${String(w.value)}`
  return 'Earlier result matches'
}
