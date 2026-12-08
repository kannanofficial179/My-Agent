import type { ParsedWhen, PartOfDay } from './nlp/dates'
import { getContextRow, putContextRow } from './storage'

export interface Ref { id: string; title: string }

/** A half-finished request waiting for one missing piece of information. */
export interface Frame {
  kind: 'reminder' | 'event' | 'alarm' | 'task' | 'note' | 'workflow'
  title?: string
  when: ParsedWhen
  asking: 'time' | 'ampm' | 'date' | 'title'
  hint?: PartOfDay
}
export interface PendingConfirm { action: string; params: unknown; text: string }

export interface AgentContext {
  lastReminder?: Ref; lastTask?: Ref; lastNote?: Ref; lastEvent?: Ref
  frame?: Frame
  confirm?: PendingConfirm
  /** Offer made by the assistant that "yes" accepts (e.g. open a game after explaining). */
  offer?: { action: string; params: unknown; text: string; /** what "no" does instead */ otherwise?: { action: string; params: unknown } }
  lastTopic?: string
  /** Something the user said they will do ("naalaikku QMS poganum"). A later "remind me" with no details is about this. Not a reminder yet. */
  topic?: { items: string[]; when: ParsedWhen; at: number; lang: string }
  /** The language the user last wrote in (en / thanglish / ta). */
  lastLang?: string
  /** The assistant asked "which song?" and listed these track ids, in order. */
  pickSong?: string[]
  /** Track ids from the last playlist import, so "what are the 4 songs?" has an answer. */
  lastImport?: { added: string[]; existing: string[] }
  /** The mail last shown (codes and passwords hidden), for "explain this". */
  lastMail?: import('./mailText').LastMail
  mailThanglish?: boolean
  /** A mail request that failed because Zoho was signed out; "try again" re-runs it. */
  pendingMail?: { action: string; params: unknown }
  /** The automation(s) made or changed just now, for "change it to 7" / "also light mode". */
  lastSchedule?: { ids: string[]; at: number }
  /** A recurring request waiting for "AM or PM?". */
  pendingSchedule?: { text: string; hour: number }
}

const KEY = 'ctx'
let cache: AgentContext | null = null

export async function loadContext(): Promise<AgentContext> {
  if (!cache) cache = (await getContextRow<AgentContext>(KEY)) ?? {}
  return cache
}
export async function patchContext(p: Partial<AgentContext>): Promise<AgentContext> {
  const cur = await loadContext()
  cache = { ...cur, ...p }
  for (const k of Object.keys(cache) as (keyof AgentContext)[]) if (cache[k] === undefined) delete cache[k]
  await putContextRow(KEY, cache)
  return cache
}
export async function resetContext() { cache = {}; await putContextRow(KEY, {}) }
/** Drop the in-memory copy (tests / after clearing the store). */
export function dropContextCache() { cache = null }
