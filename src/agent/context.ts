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
/** A request that couldn't finish, kept until it succeeds, is cancelled or replaced, or a day passes. */
export interface Pending { request: string; action: string; params: unknown; capability?: string; error: string; at: number }

export interface AgentContext {
  lastReminder?: Ref; lastTask?: Ref; lastNote?: Ref; lastEvent?: Ref
  frame?: Frame
  confirm?: PendingConfirm
  /** Offer made by the assistant that "yes" accepts (e.g. open a game after explaining). */
  offer?: { action: string; params: unknown; text: string; /** what "no" does instead */ otherwise?: { action: string; params: unknown } }
  lastTopic?: string
  /** The guide, diagram or pictures shown last, and the step the person is at. */ visual?: import('@/visual/flow').Showing
  /** What this conversation is about: subject, lists, facts. */ talk?: import('./talk/state').Talk
  /** The last picture Bobo made, so "make it brighter" or "another one" know what to change. */
  lastImage?: { req: { prompt: string; negative?: string; style?: string; ratio: string; size: 'standard' | 'hd'; count: number }; at: number; id?: string; needsChoice?: boolean }
  /** Bobo asked what the picture should show; the next message is the answer. */
  imageAsk?: { at: number; style?: string; ratio?: string }
  /** Life guidance is asking one question at a time. */
  guidanceAsk?: { step: 'area' | 'minutes'; area?: import('@/guidance/types').LifeArea; goal: string; at: number }
  /** Something the user said they will do ("naalaikku QMS poganum"). A later "remind me" with no details is about this. Not a reminder yet. */
  topic?: { items: string[]; when: ParsedWhen; at: number; lang: string }
  /** The language the user last wrote in (en / thanglish / ta). */
  lastLang?: string
  /** The files being talked about, and what "it", "the second one" and "the previous document" mean. */
  docs?: import('@/files/flow').DocState
  /** The assistant asked "which song?" and listed these track ids, in order. */
  pickSong?: string[]
  /** Track ids from the last playlist import, so "what are the 4 songs?" has an answer. */
  lastImport?: { added: string[]; existing: string[] }
  /** The mail last shown (codes and passwords hidden), for "explain this". */
  lastMail?: import('./mailText').LastMail
  mailThanglish?: boolean
  pending?: Pending
  /** The app checklist is being talked about ("fix the first one"). */
  audit?: { at: number; task?: string; /** Repairs just proposed, waiting for "yes". */ propose?: string[] }
  /** The playlist being talked about ("add the remaining two"). */
  musicList?: { playlistId: string; at: number }
  /** What was last put into a playlist, for "what did you add", "remove it" and "remove them". */
  lastAdded?: { playlistId: string; ids: string[]; at: number }
  /** The song last added, removed or named, for "add it here". */
  lastTrack?: { id: string }
  /** The last change made to the thing on screen, for "do the same". */
  lastPageAction?: { action: string; params: Record<string, unknown>; key: 'playlistId' | 'collectionId'; at: number }
  /** An unfinished request about a particular record, kept with its id so it finishes on that record from any screen. */
  pageAsk?: ({ kind: 'song'; playlistId: string; ids: string[] } | { kind: 'film'; playlistId: string; films: { title: string; page: string; year?: number }[] } | { kind: 'meaning'; playlistId: string; query: string } | { kind: 'note'; noteId: string } | { kind: 'task'; ids: string[] }) & { at: number }
  /** "Which film did you mean?" */
  musicChoice?: { options: { page: string; title: string; year?: number; description: string }[]; play: boolean; at: number }
  /** The movie chat: what is known so far. */
  watch?: { genre?: string; language?: string; at: number }
  lastDone?: { action: string; request: string; at: number; link?: string }
  /** The assistant's last answer, for "add this to my notes". */
  lastReply?: string
  /** The automation(s) made or changed just now, for "change it to 7" / "also light mode". */
  lastSchedule?: { ids: string[]; at: number }
  /** The automation draft being built in the chat, for "change the time", "add one more step", "start it". */
  wfDraft?: { id: string; at: number }
  /** A recurring request waiting for "AM or PM?". */
  pendingSchedule?: { text: string; hour: number }
}

/** The row of a chat that isn't saved yet (or never will be). Each saved conversation has its own, so a "yes" in one can't answer a question asked in another. */
const NEW = 'ctx'
let KEY = NEW
let cache: AgentContext | null = null
const rowOf = (id: string) => `ctx:${id}`
/** Moves to another conversation's context. The context of a chat that has just been saved (or one from before contexts were kept apart) goes with it. */
export async function switchContext(id: string | null) {
  const key = id && !id.startsWith('temp-') ? rowOf(id) : NEW; if (key === KEY) return
  if (key !== NEW && KEY === NEW && !(await getContextRow(key))) { const cur = await loadContext(); if (Object.keys(cur).length) { await putContextRow(key, cur); await putContextRow(NEW, {}) } }
  KEY = key; cache = null
}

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
