export type LifeArea = 'health' | 'discipline' | 'career' | 'education' | 'finance' | 'relationships' | 'confidence' | 'habits' | 'productivity' | 'growth'
export interface PlanRoutine { name: string; start: string; category: string; repeat: 'daily' | 'weekdays' | 'custom'; days: number[]; minutes: number; /** The week it first appears. */ week: number }
export interface PlanRule { title: string; category: string }
export interface Milestone { week: number; text: string; done: boolean }
export interface LifePlan {
  id: string; schema: number
  area: LifeArea; goal: string; minutesPerDay: number
  summary: string
  shortTerm: string[]
  routines: PlanRoutine[]; rules: PlanRule[]; milestones: Milestone[]
  /** Searches worth running for videos and articles. */
  topics: string[]
  /** draft: only proposed. approved: the person kept it. applied: its routines and rules were created. */
  status: 'draft' | 'approved' | 'applied'
  applied: { rules: string[]; routines: string[] }
  startedOn?: string
  createdAt: number; updatedAt: number
}
