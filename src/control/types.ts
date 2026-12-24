import type { ModuleId } from './allowlist'

/** The lifecycle every request goes through. */
export type Phase = 'UNDERSTAND' | 'PLAN' | 'VALIDATE' | 'NAVIGATE' | 'EXECUTE' | 'VERIFY' | 'COMPLETE'
export type StepStatus = 'pending' | 'running' | 'verifying' | 'done' | 'failed' | 'skipped' | 'cancelled'
export type Outcome = 'running' | 'completed' | 'failed' | 'stopped' | 'interrupted' | 'rejected'
/** What the glowing border shows. Always driven by real execution state. */
export type BorderState = 'idle' | 'active' | 'navigating' | 'typing' | 'saving' | 'verifying' | 'completed' | 'failed' | 'stopped' | 'paused'

export interface PlanStep {
  id: string
  kind: string
  module: ModuleId | null
  label: string
  params: Record<string, unknown>
  dependsOn: string[]
  status: StepStatus
  attempts: number
  result?: string
  error?: string
  verification?: string
  /** The small things inside this step, ticked off as they really happen. */
  micro?: { label: string; state: 'active' | 'done' | 'failed'; progress?: number }[]
  /** Measured share of this step that is finished, 0 to 1. Never goes back. */
  progress?: number
  startedAt?: number
  endedAt?: number
}
export interface Plan {
  id: string
  goal: string
  steps: PlanStep[]
  createdAt: number
  startedAt?: number
  endedAt?: number
  outcome: Outcome
  error?: string
}

export type Speed = 'fast' | 'normal' | 'slow'
export interface Prefs {
  enabled: boolean
  modules: ModuleId[]
  speed: Speed
  /** Colour of the glowing frame and pointer (#rrggbb). Empty means the default blue. */
  color: string
  /** Put a transparent shield over the app while Bobo drives it, so a stray tap can't disturb the run. */
  blockInput: boolean
  /** Run every Bobo command visibly through the interface (otherwise only when you ask, e.g. “use Bobo Control to …”). */
  runAll: boolean
  chess: { depth: number; moveMs: number; explain: boolean; opponentLevel: number }
}
export interface HistoryEntry { id: string; goal: string; outcome: Outcome; at: number; ms: number; error?: string; steps: Pick<PlanStep, 'id' | 'kind' | 'label' | 'status' | 'result' | 'error' | 'verification'>[] }

export type SessionStatus = 'off' | 'ready' | 'running' | 'paused'

/** Everything an action needs while it runs. */
export interface Ctx {
  signal: AbortSignal
  speed: Speed
  border: (b: BorderState) => void
  activity: (text: string) => void
  /** Report the next small action inside the current step; the one before it is ticked. */
  micro?: (label: string) => void
  /** Measured progress of the current step, and of the small action inside it, 0 to 1. */
  progress?: (step: number, item?: number) => void
  plan: Plan
}
