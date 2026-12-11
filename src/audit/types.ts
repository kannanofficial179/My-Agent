import type { StoreName } from '@/db/db'

export type Priority = 'critical' | 'high' | 'medium' | 'low' | 'optional'
export const PRIORITIES: Priority[] = ['critical', 'high', 'medium', 'low', 'optional']
export const PRIORITY_NAME: Record<Priority, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', optional: 'Optional improvement' }

/** Who can carry a task out: the app on its own, the app after you approve, only you, or only someone with the source code. */
export type Execution = 'auto' | 'approval' | 'user' | 'dev'
export type AreaState = 'healthy' | 'issues' | 'inaccessible' | 'not_configured' | 'needs_permission' | 'needs_credentials'
export const AREA_STATE_NAME: Record<AreaState, string> = {
  healthy: 'Healthy', issues: 'Issues found', inaccessible: 'Not accessible', not_configured: 'Not configured', needs_permission: 'Needs your permission', needs_credentials: 'Needs sign-in or a key',
}
export type TaskStatus = 'detected' | 'selected' | 'waiting_approval' | 'ready' | 'running' | 'completed' | 'failed' | 'blocked' | 'skipped'
export const STATUS_NAME: Record<TaskStatus, string> = {
  detected: 'Detected', selected: 'Selected', waiting_approval: 'Waiting for approval', ready: 'Pending', running: 'Running', completed: 'Completed', failed: 'Failed', blocked: 'Blocked', skipped: 'Skipped',
}

export interface Finding {
  /** Stable across audits: the same problem always has the same id. */
  id: string
  title: string
  explanation: string
  module: string
  priority: Priority
  kind: 'bug' | 'suggestion'
  improvement: string
  complexity: 'small' | 'medium' | 'large'
  execution: Execution
  /** Exactly what carrying it out will change. */
  changes: string[]
  reversible?: boolean
  /** Must be completed first. */
  dependsOn?: string[]
  /** Runs after these when they are selected too. */
  after?: string[]
  /** The screen where you can look or act yourself. */
  link?: string
}

export interface RecordRef { store: StoreName; key: string }
export interface Fix {
  /** Records this will rewrite or delete; saved first so the change can be undone. */
  touches?: () => Promise<RecordRef[]>
  run: () => Promise<string>
  /** Defaults to: the check no longer reports this finding. */
  verify?: () => Promise<boolean>
}
export type Found = Finding & { fix?: Fix }

export interface CheckResult { state: AreaState; note: string; findings?: Found[] }
export interface Check { id: string; area: string; run: () => Promise<CheckResult> }

export interface Area { name: string; state: AreaState; note: string }
export interface Task extends Finding { checkId: string; status: TaskStatus; message?: string; firstSeenAt: number }
export interface Approval { taskId: string; at: number; approved: boolean }
export interface Audit {
  id: string
  at: number
  /** Signed-in account it was run for; '' means this device. */
  owner: string
  areas: Area[]
  tasks: Task[]
  approvals: Approval[]
  /** What was changed on this device. */
  changed: string[]
  finishedAt?: number
}
