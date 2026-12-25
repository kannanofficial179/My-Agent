/**
 * ActivityStatusManager: the one place that knows what the assistant is doing while it works.
 * Every real operation reports here when it starts, finishes or fails (pipeline.ts for actions, web search, the AI provider,
 * reading and making files), and narrator.ts puts it into words. Before anything has started, the line comes from the wording of
 * the request and only ever describes reading or thinking. There are no timers and no rotation, so it cannot claim to search,
 * fetch or save something it isn't.
 */
import { create } from 'zustand'
import { outcome, tell, type Stage, type Told, type Via } from './narrator'

/** One thing that was really done, or is being done. */
export interface Operation {
  execution_id: string; conversation_id?: string; operation_id: string
  /** The action's own name, or what kind of work it is. */ operation_type: string
  stage: Stage; status: 'running' | 'done' | 'failed' | 'waiting'
  /** The sentence for its present status. */ text: string; via: Via
  started_at: number; completed_at?: number
  /** It was done in steps that are listed themselves. */ steps?: boolean
  /** From the result itself. */ result?: { count?: number }; error?: string
}
interface ActivityState {
  /** What to show, or null when the assistant is idle. */
  text: string | null
  /** For a message with several commands in it: which one is running. */
  step: { n: number; of: number } | null
  /** Measured share of a long operation that is done, 0-1. Only set where the work can be counted. */
  part: number | null
  /** How the last turn finished. 'quiet' is a stop, a reset, or a question back to the user: nothing was completed. */
  ended: Ended | null
  /** What the shown line is: the orb moves with it. */ stage: Stage | null
  /** Everything this turn has done, in order. They stay until the next message. */ operations: Operation[]
}
export type Ended = 'ok' | 'failed' | 'quiet'
export const useActivity = create<ActivityState>(() => ({ text: null, step: null, part: null, ended: null, stage: null, operations: [] }))

let turn = 0
let execution = '', conversation: string | undefined
/** The last real operation of this turn, and when the turn began. */
let worked: { text: string; stage: Stage } | null = null
let startedAt = 0
const idle = (ended: Ended): Partial<ActivityState> => ({ text: null, step: null, part: null, ended, stage: null })
let controller = new AbortController()
/** Aborted when the user presses Stop. Network calls take it; no further action starts once it has fired. */
export const turnSignal = () => controller.signal
export const stopRequested = () => controller.signal.aborted

/** What a question is about, short enough for one status line: "who is indira gandhi?" → "indira gandhi". Null if it names nothing. */
export function topicOf(message: string): string | null {
  let t = message.trim().replace(/[?!.\s]+$/, '')
  for (let prev = ''; prev !== t;) {
    prev = t
    t = t.replace(/^(?:please|can you|could you|tell me|explain|describe|define|give me|more|about|who|what|where|when|why|which|how)(?:['’]s)?\b\s*/i, '')
      .replace(/^(?:is|are|was|were|does|do|did|can i|can|to|the|an?)\b\s*/i, '')
  }
  t = t.replace(/\s+/g, ' ')
  if (!t || /^(?:this|that|it|he|she|him|her|they|them|me|you)$/i.test(t)) return null
  return t.length > 38 ? `${t.slice(0, 37).trimEnd()}…` : t
}

/** The wording-based line shown until a real operation reports in. */
export function intentStatus(message: string): string {
  const t = message.toLowerCase().trim()
  if (/^what(?:['’]?s| is)? (?:the )?(?:time|date|day)\b/.test(t)) return /time/.test(t) ? 'Checking the time…' : 'Checking the date…'
  const open = /^(?:open|go to|take me to) (?:the |my )?([\p{L} ]{2,30})$/u.exec(t)
  if (open) return `Opening ${open[1]}…`
  if (/^(?:try again|retry|again|continue|go on|do it again)\b/.test(t)) return 'Resolving your follow-up request…'
  if (/\b(?:automation|workflow|every (?:day|morning|evening|night|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|whenever)\b/.test(t)) return 'Understanding your workflow…'
  if (/\b(?:this|current) (?:page|screen)\b|\bwhere (?:is|are|can i)\b|\bhere\b|\bintha\b|\benga\b/.test(t)) return 'Checking this screen…'
  if (/\bconnected\b/.test(t)) return 'Checking connection status…'
  if (/^(?:and|also|now)\b|\b(?:its|their)\b|^(?:\w+ ){0,3}(?:it|that|them)$/.test(t)) return 'Checking the conversation context…'
  if (/(?:\band then\b|\bthen\b|,.*\band\b)/.test(t)) return 'Breaking down your request…'
  if (/^(?:why|how|what|explain|which|who|when|where|tell me|define|describe)\b|\?$/.test(t)) { const about = topicOf(message); return about ? `Thinking about “${about}”…` : 'Analysing your question…' }
  return 'Understanding your request…'
}

/** The line for an action that is now actually running. */
export const actionStatus = (name: string, params?: unknown): string => tell(name, params)?.now ?? 'Working on your request…'
export const verifyStatus = (name: string, params?: unknown) => tell(name, params)?.check || 'Checking whether the action succeeded…'

/** A message from the user is being handled. Call the returned function when the reply is ready, whatever the outcome. */
export function beginTurn(message: string, conversationId?: string): (ended?: Ended) => void {
  const mine = ++turn
  controller = new AbortController()
  worked = null; startedAt = Date.now(); execution = `${startedAt.toString(36)}-${mine}`; conversation = conversationId; sub = null; within = null
  useActivity.setState({ text: intentStatus(message), step: null, part: null, ended: null, stage: 'UNDERSTANDING', operations: [] })
  return (ended = 'ok') => { if (mine === turn) { closeSub(ended === 'failed' ? 'failed' : 'done'); useActivity.setState(idle(ended)) } }
}

/**
 * On-device actions finish in milliseconds, before the working line has even faded in. Every reply keeps it up for a
 * moment, naming the operation that really ran (or the wording-based line if none did). Stop ends the wait at once.
 */
export async function settle(min = 1100): Promise<void> {
  const left = startedAt + min - Date.now()
  if (left <= 0 || controller.signal.aborted || useActivity.getState().text === null) return
  if (worked) useActivity.setState(worked)
  const signal = controller.signal
  await new Promise<void>((resolve) => {
    const done = () => { clearTimeout(t); signal.removeEventListener('abort', done); resolve() }
    const t = setTimeout(done, left)
    signal.addEventListener('abort', done)
  })
}
/** The conversation was reset or abandoned: drop the line at once. */
export function cancelActivity() { turn++; controller.abort(); sub = null; within = null; useActivity.setState({ ...idle('quiet'), operations: useActivity.getState().operations.map((o) => (o.status === 'running' ? { ...o, status: 'failed', error: 'Stopped', completed_at: Date.now() } : o)) }) }

let ids = 0
const change = (id: string, p: Partial<Operation>) => useActivity.setState((s) => ({ operations: s.operations.map((o) => (o.operation_id === id ? { ...o, ...p } : o)) }))
function open(type: string, stage: Stage, text: string, via: Via): string {
  const operation_id = `${execution}-${++ids}`; const o: Operation = { execution_id: execution, conversation_id: conversation, operation_id, operation_type: type, stage, status: 'running', text, via, started_at: Date.now() }
  useActivity.setState((s) => ({ text, stage, operations: [...s.operations, o].slice(-40) })); if (stage !== 'VERIFYING') worked = { text, stage }
  return operation_id
}
const isVerify = (text: string) => /^(?:Verifying|Checking (?:whether|that|the result))/.test(text)
/** For work that gives only its sentence: the stage follows from how it begins. */
export function stageOf(text: string): Stage {
  if (isVerify(text)) return 'VERIFYING'
  const m: [RegExp, Stage][] = [[/^(?:Searching|Looking|Finding|Discovering|Exploring)/, 'SEARCHING'], [/^(?:Reading|Opening)/, 'READING'], [/^Retrieving/, 'RETRIEVING'], [/^(?:Designing|Building|Breaking|Organising|Coordinating|Configuring|Planning)/, 'PLANNING'], [/^Understanding/, 'UNDERSTANDING'], [/^Comparing/, 'COMPARING'], [/^(?:Adding up|Calculating)/, 'CALCULATING'], [/^(?:Thinking|Analysing|Checking|Resolving|Evaluating|Reviewing|Working out|Asking)/, 'ANALYSING'], [/^(?:Writing|Preparing|Finalising|Summing)/, 'WRITING'], [/^(?:Creating|Saving|Drawing|Generating)/, 'CREATING'], [/^Waiting for your (?:answer|OK)/, 'WAITING_FOR_USER']]
  return m.find(([re]) => re.test(text))?.[1] ?? 'EXECUTING'
}
/** "Reading the page…" → "Reading the page". What a finished piece of work is listed as when it gave no other words. */
const bare = (t: string) => t.replace(/…$/, '')

export interface About { type?: string; stage?: Stage; via?: Via; /** Said once it is done. */ done?: string }
/** Show `text` for exactly as long as `work` takes, and keep it as an operation with its real outcome. Does nothing outside a chat turn (automations run silently). */
export async function during<T>(text: string, work: () => Promise<T>, about: About & { /** Judges the result: words for it, or why it failed. */ judge?: (r: T) => { text?: string; count?: number; error?: string } } = {}): Promise<T> {
  const mine = turn, was = useActivity.getState()
  if (was.text === null) return work()
  closeSub('done'); const id = open(about.type ?? 'work', about.stage ?? stageOf(text), text, about.via ?? 'device'); const outer = sub, around = within; sub = null; within = id
  const end = (p: Partial<Operation>) => { if (mine !== turn) return; closeSub(p.status === 'failed' ? 'failed' : 'done', p.error); sub = outer; within = around; change(id, { completed_at: Date.now(), ...p }); // back to what is around it; at the outermost level the last thing done stays until the next one starts, unless it failed
    useActivity.setState(around || p.status === 'failed' ? { text: was.text, stage: was.stage, part: null } : { part: null }) }
  try { const r = await work(); const j = about.judge?.(r); end(j?.error !== undefined ? { status: 'failed', error: j.error } : { status: 'done', text: j?.text ?? about.done ?? bare(text), result: j?.count === undefined ? undefined : { count: j.count } }); return r } catch (e) { end({ status: 'failed', error: e instanceof Error ? e.message : String(e) }); throw e }
}
/** An action of the app, described by the narrator. */
export function duringAction<T extends { ok: boolean; message: string; data?: unknown }>(name: string, params: unknown, work: () => Promise<T>): Promise<T> {
  const t: Told | null = tell(name, params)
  return during(actionStatus(name, params), work, { type: name, stage: t?.stage ?? 'EXECUTING', via: t?.via, judge: (r) => (r.ok ? { text: t ? outcome(t, r.data) : 'Did what you asked' } : { error: r.message }) })
}
/** The operation that is running now, around its steps. */
let within: string | null = null
/** The step inside an operation that is open now. A new one means the one before it is finished. */
let sub: { id: string; done?: string } | null = null
function closeSub(status: 'done' | 'failed', error?: string) { if (sub) { const o = useActivity.getState().operations.find((x) => x.operation_id === sub!.id); if (o?.status === 'running' || o?.status === 'waiting') change(sub.id, { status, error: status === 'failed' ? error : undefined, completed_at: Date.now(), ...(status === 'done' ? { text: sub.done ?? bare(o.text) } : {}) }) } sub = null }
/** Shows a real step of a longer operation (a page being read, a file being written). Does nothing outside a chat turn. */
export function setActivity(text: string, about: About = {}) {
  const s = useActivity.getState(); if (s.text === null) return
  const stage = about.stage ?? stageOf(text)
  // the same step going on ("Reading 2 of 5 pages"): the line changes, the list doesn't grow
  const same = sub && about.type && s.operations.find((o) => o.operation_id === sub!.id)?.operation_type === about.type
  if (same) { change(sub!.id, { text, stage }); sub!.done = about.done ?? sub!.done; if (s.text !== text) useActivity.setState({ text, stage }); if (stage !== 'VERIFYING') worked = { text, stage }; return }
  if (s.text === text && sub) return
  closeSub('done'); if (within) change(within, { steps: true }); sub = { id: open(about.type ?? 'step', stage, text, about.via ?? 'device'), done: about.done }
  if (stage === 'WAITING_FOR_USER') change(sub.id, { status: 'waiting' })
}
/** What the line says before any work has begun, now that it is known what the message is about. */
export function understood(text: string) { const s = useActivity.getState(); if (s.text !== null && !s.operations.length) { useActivity.setState({ text, stage: 'UNDERSTANDING' }) } }
/** Finished work in the order it was finished. A question answered in steps is told by its steps; the wrapper around them adds nothing. */
export const inOrder = (l: Operation[]) => l.filter((o) => (o.status === 'done' || o.status === 'failed') && !(o.status === 'done' && o.steps && !['CREATING', 'EXECUTING', 'VERIFYING'].includes(o.stage) && o.operation_type !== 'reviseDocument')).sort((a, b) => (a.completed_at ?? 0) - (b.completed_at ?? 0) || +!!a.steps - +!!b.steps)
/** What this turn really did, for the message that reports it. */
export const finished = () => inOrder(useActivity.getState().operations).map((o) => ({ text: o.text, ok: o.status === 'done', ms: Math.max(0, (o.completed_at ?? o.started_at) - o.started_at), ...(o.error ? { error: o.error.slice(0, 200) } : {}) }))
/** Real progress of the operation being shown. Null when there is nothing to count. */
export function setPart(part: number | null) { if (useActivity.getState().text !== null) useActivity.setState({ part: part === null ? null : Math.max(0, Math.min(1, part)) }) }
export function atStep(n: number, of: number) {
  if (useActivity.getState().text !== null) useActivity.setState({ step: { n, of } })
}
