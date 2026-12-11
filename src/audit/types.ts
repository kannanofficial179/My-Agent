import type { StoreName } from '@/db/db'

export type Priority = 'critical' | 'high' | 'medium' | 'low' | 'optional'
export const PRIORITIES: Priority[] = ['critical', 'high', 'medium', 'low', 'optional']
export const PRIORITY_NAME: Record<Priority, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', optional: 'Optional improvement' }

/** Who can carry a task out: the app on its own, the app after you approve, only you, or only someone with the source code. */
export type Execution = 'auto' | 'approval' | 'user' | 'dev'
/** `unknown` means not tested here. It is never counted as healthy. */
export type AreaState = 'healthy' | 'warning' | 'degraded' | 'failed' | 'unknown' | 'not_configured' | 'permission_required'
export const AREA_STATE_NAME: Record<AreaState, string> = {
  healthy: 'Healthy', warning: 'Warning', degraded: 'Degraded', failed: 'Failed', unknown: 'Unknown', not_configured: 'Not configured', permission_required: 'Permission required',
}
/** `completed` means fixed and verified. */
export type TaskStatus = 'detected' | 'selected' | 'waiting_approval' | 'ready' | 'running' | 'completed' | 'unverified' | 'failed' | 'rolled_back' | 'blocked' | 'skipped'
export const STATUS_NAME: Record<TaskStatus, string> = {
  detected: 'Unresolved', selected: 'Selected', waiting_approval: 'Waiting for approval', ready: 'Pending', running: 'Repairing', completed: 'Fixed and verified', unverified: 'Repaired, not verified', failed: 'Failed', rolled_back: 'Rolled back', blocked: 'Blocked', skipped: 'Skipped',
}
/** LOW runs unattended if you allow it; MEDIUM only for operations you allow by name; HIGH and CRITICAL always ask. */
export type Risk = 'low' | 'medium' | 'high' | 'critical'
export const RISK_NAME: Record<Risk, string> = { low: 'Low risk', medium: 'Medium risk', high: 'High risk', critical: 'Critical risk' }
export type Confidence = 'confirmed' | 'likely' | 'unknown'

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
  /** Why it happens, and how sure that is. `unknown` says the cause couldn't be established. */
  cause?: string
  confidence?: Confidence
  risk?: Risk
  /** Still there when checked a second time. */
  reproduced?: boolean
  /** It was fixed before and has come back. */
  regression?: { fixedAt: number; times: number }
}

export interface RecordRef { store: StoreName; key: string }
export interface Fix {
  /** Records this will rewrite or delete; saved first so the change can be undone. */
  touches?: () => Promise<RecordRef[]>
  run: () => Promise<string>
  /** Removing records is the point, so a vanished record is not damage. */
  deletes?: boolean
  /** Defaults to: the check no longer reports this finding. */
  verify?: () => Promise<boolean>
}
export type Found = Finding & { fix?: Fix }

export interface CheckResult { state: AreaState; note: string; findings?: Found[] }
export interface Check { id: string; area: string; /** What a pass looks like. */ expected?: string; run: () => Promise<CheckResult> }

export interface Area { name: string; state: AreaState; note: string }
export interface CheckRecord { id: string; module: string; expected: string; state: AreaState; evidence: string; at: number; found: number }
export interface Task extends Finding { checkId: string; status: TaskStatus; message?: string; firstSeenAt: number }
export interface Approval { taskId: string; at: number; approved: boolean }
export interface Audit {
  id: string
  at: number
  /** Signed-in account it was run for; '' means this device. */
  owner: string
  areas: Area[]
  checks?: CheckRecord[]
  tasks: Task[]
  approvals: Approval[]
  /** What was changed on this device. */
  changed: string[]
  finishedAt?: number
}
