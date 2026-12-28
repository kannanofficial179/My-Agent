import type { z } from 'zod'
import type { ChatCard } from '@/db/types'

export type Risk = 'low' | 'normal' | 'high'

export interface ActionResult {
  ok: boolean
  message: string
  data?: unknown
  card?: ChatCard
  /** For idempotent creators: true when an identical earlier request already did the work. */
  duplicate?: boolean
  /** What the chat shows with the words: files made, places in files, chips. */
  reply?: import('@/files/work').Extra
}

/** One authorized, documented capability the agent can use. The agent never touches the DOM, DB or arbitrary code. */
export interface ActionDef<S extends z.ZodType = z.ZodType> {
  name: string
  group: 'personal' | 'games' | 'chess' | 'sudoku' | 'progress' | 'application' | 'music' | 'life' | 'people' | 'studio' | 'research' | 'guidance'
  description: string
  risk: Risk
  schema: S
  run: (params: z.infer<S>) => Promise<ActionResult>
  /** Optional independent check that the action really did what it claims. */
  verify?: (params: z.infer<S>, result: ActionResult) => boolean | Promise<boolean>
  /** About health or what someone ate: the activity log keeps only that it ran, never the details. */
  private?: boolean
  /** Text shown when confirmation is required (high-risk actions). */
  confirmText?: (params: z.infer<S>) => string
}

export const ok = (message: string, extra: Partial<ActionResult> = {}): ActionResult => ({ ok: true, message, ...extra })
export const fail = (message: string, extra: Partial<ActionResult> = {}): ActionResult => ({ ok: false, message, ...extra })

export function defineAction<S extends z.ZodType>(def: ActionDef<S>): ActionDef<S> { return def }

export type Outcome =
  | { status: 'ok'; result: ActionResult }
  | { status: 'failed'; message: string; result?: ActionResult }
  | { status: 'invalid'; message: string }
  | { status: 'needs_confirmation'; message: string; action: string; params: unknown }
  | { status: 'unknown_action'; message: string }
