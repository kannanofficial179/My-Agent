/** Personal rules and daily routines: stored rows. Dates are local "YYYY-MM-DD", times local "HH:MM". */
export const LIFE_SCHEMA = 1

export type Priority = 'low' | 'normal' | 'high'
export type Frequency = 'daily' | 'weekdays' | 'weekly' | 'custom'
export type RuleStatus = 'active' | 'paused' | 'completed' | 'archived'

export const RULE_CATEGORIES = ['Health & Lifestyle', 'Discipline', 'Productivity', 'Finance', 'Learning', 'Fitness', 'Digital Wellbeing', 'Personal Boundaries'] as const

export interface PersonalRule {
  id: string; schema: number
  title: string; description: string
  /** One of RULE_CATEGORIES or any name the person typed. */
  category: string
  frequency: Frequency
  /** Weekdays (0 = Sunday) for `custom`; for `weekly` the one weekday it falls on. */
  days: number[]
  startDate: string; endDate?: string
  reminderOn: boolean; reminderTime?: string
  priority: Priority
  target?: { count: number; unit: string }
  status: RuleStatus
  /** While set and in the future, the rule is not due. */
  pausedUntil?: string
  createdAt: number; updatedAt: number
}
/** One line of history. The title is copied in so history still reads properly after the rule is deleted. */
export interface RuleEntry {
  id: string
  ruleId: string; ruleTitle: string
  date: string
  status: 'followed' | 'missed' | 'skipped'
  reason?: string
  at: number
}

export type RoutineCategory = 'Morning Routine' | 'Afternoon Routine' | 'Evening Routine' | 'Night Routine' | 'Health' | 'Fitness' | 'Study' | 'Work' | 'Personal Growth' | 'Custom'
export const ROUTINE_CATEGORIES: RoutineCategory[] = ['Morning Routine', 'Afternoon Routine', 'Evening Routine', 'Night Routine', 'Health', 'Fitness', 'Study', 'Work', 'Personal Growth', 'Custom']

export interface Routine {
  id: string; schema: number
  name: string; description: string
  category: string
  start: string; end?: string; durationMin?: number
  repeat: Frequency
  days: number[]
  /** Wanted in-app reminder. It shows while Hobbay is open; the browser cannot promise background delivery. */
  reminderOn: boolean; reminderLeadMin: number
  priority: Priority
  /** A personal rule this routine counts towards. */
  ruleId?: string
  target?: { count: number; unit: string }
  status: 'active' | 'paused'
  order: number
  createdAt: number; updatedAt: number
}
export interface RoutineCompletion {
  id: string
  routineId: string; routineName: string
  date: string
  status: 'done' | 'skipped'
  reason?: string
  /** Progress towards a target, when the routine has one. */
  count?: number
  at: number
}
