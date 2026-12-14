/**
 * Talking about automations: commands ("pause all my automations"), follow-ups on the draft being built
 * ("change the time to 7", "add exercise", "start it tomorrow") and changes to a preview awaiting "yes".
 * Every change goes through the registered actions or the engine.
 */
import type { Workflow, WorkflowStep } from '@/db/types'
import { newId } from '@/lib/game'
import { addDays, dateKey } from '@/pa/logic'
import { changeWorkflow, previewLines, type WorkflowChange } from './model'
import { loadContext, patchContext } from '../context'
import type { Reply } from '../dialogue'
import { parseWhen } from '../nlp/dates'
import { readClock } from '../schedule'
import { describeStep } from './capabilities'
import { engine } from './engine'
import { parseWorkflow } from './nl'
import { fromTemplate, findTemplate } from './templates'

type Exec = (action: string, params: unknown, opts?: { confirmed?: boolean; source?: 'chat' | 'voice' }) => Promise<Reply>
const say = (text: string, extra: Partial<Reply> = {}): Reply => ({ text, source: 'local', ok: true, ...extra })
const DRAFT_MS = 30 * 60_000

const card = (w: Workflow) => ({ kind: 'workflow' as const, title: `${w.draft ? 'Draft · ' : ''}${w.name}`, lines: previewLines(w), link: `/workflows/${w.id}`, tone: 'info' as const })
export const rememberDraft = (id: string) => patchContext({ wfDraft: { id, at: Date.now() } })

/** A step from a few words: what the workflow language understands, otherwise a reminder with those words. */
function stepFrom(words: string, w: Workflow, now: Date): { step: Omit<WorkflowStep, 'id' | 'dependsOn'>; plain: boolean } {
  const r = parseWorkflow(`every day at 9 am ${words}`, now)
  if (r.status === 'ready' && r.draft.steps.length === 1) { const { id: _i, dependsOn: _d, ...step } = r.draft.steps[0]; return { step, plain: false } }
  const title = words.charAt(0).toUpperCase() + words.slice(1)
  return { step: { action: 'createReminder', params: { title, at: '{{clock.iso}}' }, label: describeStep('createReminder', { title }) }, plain: w.trigger.type !== 'manual' }
}

/** Reads one edit, or null when the message is not about changing the automation. */
export function readEdit(t: string, w: Workflow, now: Date): { change: WorkflowChange; note: string } | { error: string } | null {
  let m: RegExpExecArray | null
  if ((m = /^(?:(?:please )?(?:change|move|set|make) (?:the )?(?:time|it)(?: to| at)? |(?:time|neram)(?: ah)? )(.+?)(?: (?:ku )?(?:maathu|mathu)(?:nga)?)?$/.exec(t))) {
    let { time, ambiguousHour } = readClock(m[1])
    // "change it to 7" keeps the current half of the day
    if (!time && ambiguousHour !== undefined && (w.trigger.type === 'schedule' || w.trigger.type === 'monthly')) time = readClock(`${m[1]} ${Number(w.trigger.time.slice(0, 2)) >= 12 ? 'pm' : 'am'}`).time
    if (!time) return { error: 'I didn’t catch the new time. Try “change the time to 7 AM”.' }
    return { change: { time }, note: 'Time changed.' }
  }
  if ((m = /^(?:add|also add|and add|include)(?: (?:one more|another|a|an))?(?: (?:step|action))?(?: to)?:? (.+?)(?: (?:too|also|as well|step))?$/.exec(t)) || (m = /^(.+?) (?:um )?add pannu(?:nga)?$/.exec(t))) {
    // "add a task …", "add this song to my playlist" are requests of their own, unless "step" is said
    if (!/\bstep\b/.test(t) && /\b(task|note|song|playlist|rule|event|calendar|routine|list|queue|favou?rites?|workflow|automation)\b/.test(m[1])) return null
    if (/^(?:it|this|that|one more|another|(?:one more |another )?(?:action|step))$/.test(m[1])) return { error: 'What should the new step do?' }
    const { step, plain } = stepFrom(m[1], w, now)
    return { change: { addStep: step }, note: plain ? `Added “${m[1]}” as a reminder.` : 'Step added.' }
  }
  if ((m = /^(?:remove|delete|drop) (?:the )?(?:(\d+)(?:st|nd|rd|th)? step|step (\d+)|(.+?) step|last step)$/.exec(t))) {
    const n = m[1] ?? m[2] ? Number(m[1] ?? m[2]) : m[3] ? w.steps.findIndex((s) => (s.label ?? s.action).toLowerCase().includes(m![3])) + 1 : w.steps.length
    if (!w.steps[n - 1]) return { error: 'I couldn’t find that step.' }
    return { change: { removeStep: n }, note: `Removed step ${n}.` }
  }
  if ((m = /^(?:rename|call|name) (?:it|this) (?:to |as )?(.+)$/.exec(t))) return { change: { name: m[1].slice(0, 80) }, note: 'Renamed.' }
  return null
}

const startDay = (words: string | undefined, now: Date): string | undefined => {
  if (!words) return undefined
  if (/tomorrow|naalai/.test(words)) return addDays(dateKey(now), 1)
  return parseWhen(words, now).date
}

/** A preview is waiting for "yes": let it be changed or kept as a draft instead. */
export async function reviseConfirm(pending: { action: string; params: unknown }, text: string, now: Date, exec: Exec, source: 'chat' | 'voice'): Promise<Reply | null> {
  if (pending.action !== 'createWorkflow') return null
  const t = text.toLowerCase().replace(/[.!]+$/, '').trim()
  const p = pending.params as Pick<Workflow, 'name' | 'description' | 'trigger' | 'steps'>
  const w: Workflow = { ...p, id: newId(), enabled: false, createdAt: 0, updatedAt: 0 }
  if (/^(?:just )?(?:save|keep)(?: (?:it|this))?(?: (?:as )?(?:a )?draft)?$|^save pannu(?:nga)?$/.test(t)) {
    const r = await exec('saveWorkflowDraft', { name: p.name, description: p.description, trigger: p.trigger, steps: p.steps }, { source })
    const saved = (await engine.list()).find((x) => x.name === p.name && x.draft); if (saved) await rememberDraft(saved.id)
    return r
  }
  const edit = readEdit(t, w, now)
  if (!edit) return null
  if ('error' in edit) return exec('createWorkflow', p, { source }).then((r) => ({ ...r, text: `${edit.error}\n\n${r.text}` }))
  const next = changeWorkflow(w, edit.change)
  return exec('createWorkflow', { name: next.name, description: next.description, trigger: next.trigger, steps: next.steps, enabled: true }, { source }).then((r) => ({ ...r, text: `${edit.note}\n\n${r.text}` }))
}

const KIND = '(?:workflows?|automations?)'
const clean = (s: string) => s.replace(/^(?:my|the|a|an)\s+/, '').trim()

export async function automationFlow(textIn: string, now: Date, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const t = textIn.toLowerCase().replace(/[’‘]/g, "'").replace(/^(?:hey |ok )?bobo[, ]+/, '').replace(/[.!?]+$/, '').replace(/\s+/g, ' ').trim()
  let m: RegExpExecArray | null

  // ---- everything at once
  if (new RegExp(`^(?:pause|stop|disable|turn off) all(?: of)?(?: my| the)? ${KIND}$`).test(t) || new RegExp(`^(?:ella|all) ${KIND}(?: ?um)? (?:pause|stop|niruthu)(?: pannu)?(?:nga)?$`).test(t)) return exec('pauseAllWorkflows', { paused: true }, { source })
  if (new RegExp(`^(?:resume|unpause|restart|start|enable|turn on) all(?: of)?(?: my| the)? ${KIND}(?: again)?$`).test(t)) return exec('pauseAllWorkflows', { paused: false }, { source })
  if ((m = new RegExp(`^(?:show|list|which|what)(?: me)?(?: are)?(?: all)?(?: of)?(?: my| the)? (failed|paused|active|running|draft) ${KIND}$`).exec(t))) return exec('listWorkflows', { filter: m[1] === 'running' ? 'active' : m[1] === 'draft' ? 'drafts' : m[1] }, { source })

  // ---- one of them, by name
  if ((m = new RegExp(`^(?:run|start|execute|trigger) (.+?) ${KIND}(?: now)?$`).exec(t)) || (m = new RegExp(`^(.+?) ${KIND} (?:ah )?run pannu(?:nga)?$`).exec(t))) return exec('runWorkflow', { query: clean(m[1]) }, { source })
  if ((m = new RegExp(`^(?:pause|disable|turn off|switch off) (.+?) ${KIND}$`).exec(t))) return exec('setWorkflowEnabled', { query: clean(m[1]), enabled: false }, { source })
  if ((m = new RegExp(`^(?:resume|enable|turn on|switch on|unpause) (.+?) ${KIND}$`).exec(t))) return exec('setWorkflowEnabled', { query: clean(m[1]), enabled: true }, { source })
  if ((m = new RegExp(`^activate (.+?) ${KIND}$`).exec(t))) return exec('activateWorkflow', { query: clean(m[1]) }, { source })
  if ((m = new RegExp(`^retry (.+?) ${KIND}$`).exec(t))) return exec('retryWorkflow', { query: clean(m[1]) }, { source })
  if ((m = new RegExp(`^(?:show |what is |what's )?(?:the )?(?:status|history|details) of (.+?) ${KIND}$`).exec(t))) return exec('getWorkflowStatus', { query: clean(m[1]) }, { source })
  if ((m = new RegExp(`^(?:delete|remove) (.+?) ${KIND}$`).exec(t)) && !/\b(dark|light|that|this)\b/.test(m[1])) return exec('deleteWorkflow', { query: clean(m[1]) }, { source })
  if ((m = new RegExp(`^add (.+?) (?:to|into) (?:my |the )?(.+?) ${KIND}$`).exec(t))) {
    const { step } = stepFrom(m[1].replace(/^(?:a|an) /, ''), { trigger: { type: 'manual' } } as Workflow, now)
    return exec('updateWorkflow', { query: clean(m[2]), addStep: step }, { source })
  }

  // ---- a new draft from a ready-made shape
  if ((m = new RegExp(`^(?:create|make|build|set up|start)(?: me)?(?: a| an| my)? (.+?) ${KIND}$`).exec(t))) {
    const tpl = findTemplate(m[1])
    if (tpl) {
      const w = fromTemplate(tpl); w.source = 'assistant'
      const r = await engine.save(w); if (!r.ok) return say(r.errors.join(' '), { ok: false })
      await rememberDraft(w.id)
      return say(`I made a draft “${w.name}”. It won’t run until you activate it. You can say “change the time to 7”, “add exercise” or “start it tomorrow”.`, { cards: [card(r.workflow)], source: 'app' })
    }
  }

  // ---- follow-ups on the draft being built
  const ctx = await loadContext()
  if (ctx.wfDraft && Date.now() - ctx.wfDraft.at < DRAFT_MS) {
    const w = await engine.get(ctx.wfDraft.id)
    if (!w?.draft) await patchContext({ wfDraft: undefined })
    else {
      if (/^(?:save|keep)(?: (?:it|this|the draft))?$|^save pannu(?:nga)?$/.test(t)) return say(`“${w.name}” is saved as a draft. Say “start it” when you want it to run.`, { cards: [card(w)] })
      if (/^(?:discard|cancel|delete) (?:it|this|the draft)$/.test(t)) { await engine.remove(w.id); await patchContext({ wfDraft: undefined }); return say(`Discarded the draft “${w.name}”.`) }
      if ((m = /^(?:start|activate|enable|turn on|run) (?:it|this)(?: (?:from )?(.+))?$/.exec(t))) return exec('activateWorkflow', { id: w.id, startDate: startDay(m[1], now) }, { source })
      const edit = readEdit(t, w, now)
      if (edit) {
        if ('error' in edit) return say(edit.error, { ok: false })
        const r = await engine.save({ ...changeWorkflow(w, edit.change), enabled: false, draft: true })
        if (!r.ok) return say(r.errors.join(' '), { ok: false })
        await rememberDraft(w.id)
        return say(edit.note, { cards: [card(r.workflow)], source: 'app' })
      }
    }
  }
  return null
}
