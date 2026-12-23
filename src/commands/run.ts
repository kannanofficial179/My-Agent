/**
 * Action Commands at run time. Sits in front of Bobo's own language engine: a configured trigger phrase is resolved to a
 * command id, the rest of the sentence becomes its arguments, and the real action runs through the existing services.
 * Nothing here understands language beyond the phrases the person configured — everything else is passed on untouched.
 */
import type { Reply } from '@/agent/dialogue'
import { ACTIONS } from '@/agent/actions/registry'
import { controlFlow, playChessAs } from '@/control/bobo'
import { isRunning, setPaused, stopNow } from '@/control/engine'
import { useControl } from '@/control/store'
import { commands, commandById, type CommandDef } from './catalog'
import { normalize, resolve, type Hit } from './match'
import { isEnabled, useCommands } from './store'

export interface Deps {
  exec(action: string, params: unknown, opts?: { source?: 'chat' | 'voice' }): Promise<Reply>
  /** Hand a rewritten sentence to Bobo's normal understanding (which will not look for custom triggers again). */
  say(text: string): Promise<Reply>
}

const reply = (text: string, ok = true, extra: Partial<Reply> = {}): Reply => ({ text, source: 'app', ok, ...extra })
const isAsk = (p: Record<string, unknown> | { ask: string }): p is { ask: string } => typeof (p as { ask?: unknown }).ask === 'string' && Object.keys(p).length === 1
const FRESH = 5 * 60_000
let pendingArgs: { id: string; at: number } | null = null
let pendingPick: { ids: string[]; rest: string; at: number } | null = null
export const resetPending = () => { pendingArgs = null; pendingPick = null }

/** What running this command with `rest` would do — computed without doing it. */
export function describe(def: CommandDef, rest: string): { summary: string; args?: Record<string, unknown>; ask?: string } {
  const r = def.run
  if (r.kind === 'action') {
    const p = r.params(rest)
    if (isAsk(p)) return { summary: `Run “${def.name}”, but it first needs: ${p.ask}`, ask: p.ask }
    return { summary: `Run the action ${r.action}`, args: p }
  }
  if (r.kind === 'say') {
    if (!rest.trim() && r.ask) return { summary: `Ask: “${r.ask}”`, ask: r.ask }
    return { summary: `Hand “${r.say(rest.trim())}” to Bobo`, args: { text: r.say(rest.trim()) } }
  }
  if (r.kind === 'chess') return { summary: `Bobo plays ${r.side === 'w' ? 'White' : 'Black'} on the real board${rest ? `, then: ${rest}` : ''}` }
  const ops = { enable: 'Turn Chromium Control on', disable: 'Turn Chromium Control off', start: 'Turn Chromium Control on and start a session', stop: 'Stop the current run', pause: 'Pause the current run', resume: 'Resume the current run' }
  return { summary: ops[r.op] + (rest && r.op === 'start' ? `, then do: ${rest}` : '') }
}

export function availability(def: CommandDef): { ok: boolean; why?: string } {
  const missing = def.needs.find((n) => !ACTIONS[n])
  if (missing) return { ok: false, why: `The capability “${missing}” is not available.` }
  if (!isEnabled(useCommands.getState().cfg, def.id)) return { ok: false, why: 'Switched off in Action Commands.' }
  return { ok: true }
}

export type Preview =
  | { kind: 'none' }
  | { kind: 'conflict'; options: { id: string; name: string; phrase: string }[] }
  | { kind: 'hit'; id: string; name: string; trigger: string; custom: boolean; rest: string; summary: string; args?: Record<string, unknown>; ask?: string; destination?: string; available: boolean; why?: string; also: { id: string; name: string }[] }

/** For “Test command”: resolves exactly as Bobo would and reports it. It never runs anything. */
export function preview(text: string): Preview {
  const res = resolve(text, commands(), useCommands.getState().cfg)
  if (res.kind === 'none') return { kind: 'none' }
  if (res.kind === 'conflict') return { kind: 'conflict', options: res.hits.map((h) => ({ id: h.def.id, name: h.def.name, phrase: h.phrase })) }
  const h = res.hit, d = describe(h.def, h.rest), a = availability(h.def)
  return { kind: 'hit', id: h.def.id, name: h.def.name, trigger: h.phrase, custom: h.custom, rest: h.rest, summary: d.summary, args: d.args, ask: d.ask, destination: h.def.destination, available: a.ok, why: a.why, also: res.others.filter((o) => o.def.id !== h.def.id).slice(0, 3).map((o) => ({ id: o.def.id, name: o.def.name })) }
}

async function runControl(def: CommandDef, op: string, rest: string, now: Date): Promise<Reply> {
  const c = useControl.getState()
  if (!c.loaded) await c.load()
  const prefs = () => useControl.getState().prefs
  if (op === 'enable') { await useControl.getState().setEnabled(true); return reply('Chromium Control is on. Bobo can now operate Hobbay on screen when you ask.') }
  if (op === 'disable') { stopNow('Chromium Control turned off'); await useControl.getState().setEnabled(false); return reply('Chromium Control is off.') }
  if (op === 'stop') return reply(stopNow() ? 'Stopped. Anything already finished stays; nothing else will be changed.' : 'Nothing is running.')
  if (op === 'pause') { if (!isRunning()) return reply('Nothing is running.'); setPaused(true); return reply('Paused. Say your resume phrase to carry on.') }
  if (op === 'resume') { if (!isRunning()) return reply('Nothing is paused.'); setPaused(false); return reply('Carrying on.') }
  // start: switch on if needed, open a session, then do whatever followed the phrase
  if (!prefs().enabled) await useControl.getState().setEnabled(true)
  useControl.getState().startSession()
  if (!rest.trim()) return reply('Chromium Control is on and ready. Tell me what to do and I will do it on screen.', true, { chips: ['Create a note', 'Add a task'] })
  const done = await controlFlow(`use chromium control to ${rest}`, now)
  return done ? reply(done.text, done.ok, { chips: done.chips }) : reply('Chromium Control is on, but I could not turn that into an action I can do on screen.', false)
  void def
}

async function execute(hit: Hit | { def: CommandDef; rest: string }, deps: Deps, now: Date, source: 'chat' | 'voice'): Promise<Reply> {
  const { def } = hit, rest = hit.rest
  const a = availability(def)
  if (!a.ok) return reply(a.why === 'Switched off in Action Commands.' ? `“${def.name}” is switched off. You can turn it back on in Settings → Action Commands.` : (a.why ?? 'That is not available.'), false)
  const r = def.run
  if (r.kind === 'control') return runControl(def, r.op, rest, now)
  if (r.kind === 'chess') {
    if (!useControl.getState().prefs.enabled) return reply('Chromium Control is off, so Bobo cannot play on the board. Turn it on in Settings → Chromium Control, or use your start phrase first.', false)
    const lvl = /\b(?:level\s*([1-8])|beginner|easy|casual|intermediate|advanced|expert|master|grand ?master)\b/i.exec(rest)
    const map: Record<string, number> = { beginner: 1, easy: 2, casual: 3, intermediate: 4, advanced: 5, expert: 6, master: 7, grandmaster: 8 }
    const level = lvl ? (lvl[1] ? Number(lvl[1]) : map[lvl[0].toLowerCase().replace(/\s/g, '')]) : undefined
    const c = playChessAs(r.side, level, true)
    return reply(c.text, c.ok, { chips: c.chips })
  }
  if (r.kind === 'say') {
    if (!rest.trim() && r.ask) { pendingArgs = { id: def.id, at: Date.now() }; return reply(r.ask) }
    return deps.say(r.say(rest.trim()))
  }
  const p = r.params(rest)
  if (isAsk(p)) { pendingArgs = { id: def.id, at: Date.now() }; return reply(p.ask) }
  return deps.exec(r.action, p, { source })
}

const CANCEL = /^(?:cancel|never ?mind|no|nope|stop|forget it|leave it)\b/i

/** Returns a reply when a configured phrase (or an answer to our question) owns this message, otherwise null. */
export async function commandFlow(text: string, now: Date, source: 'chat' | 'voice', deps: Deps): Promise<Reply | null> {
  const st = useCommands.getState()
  if (!st.loaded) await st.load()
  const defs = commands(), cfg = useCommands.getState().cfg

  // an answer to “which one did you mean?”
  if (pendingPick && Date.now() - pendingPick.at < FRESH) {
    const pick = pendingPick; pendingPick = null
    if (CANCEL.test(text.trim())) return reply('Okay — I did not do anything.')
    const t = normalize(text)
    const chosen = pick.ids.map((id) => commandById(id)!).filter(Boolean).filter((d) => t.includes(normalize(d.name)) || normalize(d.name).includes(t) || /^[12345]$/.test(t) && pick.ids[Number(t) - 1] === d.id)
    if (chosen.length === 1) return execute({ def: chosen[0], rest: pick.rest }, deps, now, source)
    pendingPick = null
  } else pendingPick = null

  const res = resolve(text, defs, cfg)
  if (res.kind === 'conflict') {
    pendingPick = { ids: res.hits.map((h) => h.def.id), rest: res.hits[0].rest, at: Date.now() }
    const names = res.hits.map((h) => `“${h.def.name}”`)
    return reply(`“${res.hits[0].phrase}” could mean ${names.slice(0, -1).join(', ')} or ${names.at(-1)}. Which one do you want?`, true, { chips: res.hits.map((h) => h.def.name) })
  }
  if (res.kind === 'hit') {
    // the built-in “use Chromium Control to …” sentence belongs to Chromium Control's own planner, which also handles it when switched off
    if (res.hit.def.id === 'control.start' && !res.hit.custom && /^(?:control\s+)?to\b/i.test(res.hit.rest)) return null
    pendingArgs = null; return execute(res.hit, deps, now, source)
  }

  // the answer to a question we asked ("What should the note say?")
  if (pendingArgs && Date.now() - pendingArgs.at < FRESH) {
    const p = pendingArgs; pendingArgs = null
    if (CANCEL.test(text.trim())) return reply('Okay — I did not do anything.')
    const def = commandById(p.id)
    if (def) return execute({ def, rest: text.trim() }, deps, now, source)
  }
  return null
}
