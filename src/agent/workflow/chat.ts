import { setActivity } from '../activity'
import { short } from '../narrator'
import { loadContext, patchContext } from '../context'
import { engine } from './engine'
import { rememberDraft } from './flow'
import { planWithModel } from './llmPlan'
import { exec, type Reply } from '../dialogue'
import type { ParsedWhen } from '../nlp/dates'
import { parseWorkflow } from './nl'
import { previewLines } from './model'
import { emptyWorkflow } from './templates'

/** Chat glue: turns workflow-shaped sentences into real workflows through the same validated action pipeline. */
export async function workflowPreprocess(text: string, now: Date, opts: { when?: ParsedWhen; source?: 'chat' | 'voice' } = {}): Promise<Reply | null> {
  // "… at the same time" means the time of the automation just made or changed
  // a playlist is opened to be played
  let said = text.replace(/\bopen (?=(?:my |the )?[\p{L} ]{0,40}playlist\b)/iu, 'play ')
  if (/\b(at )?the same time\b|\bsame time\b/i.test(said)) {
    const last = (await loadContext()).lastSchedule?.ids[0]; const w = last ? await engine.get(last) : undefined
    if (w?.trigger.type === 'schedule') said = said.replace(/\b(?:at )?(?:the )?same time\b/i, `at ${w.trigger.time}`)
  }
  const r = parseWorkflow(said, now, { when: opts.when })
  switch (r.status) {
    case 'none': return null
    case 'error': {
      // the built-in language couldn't build it: let the configured AI propose a draft, checked like any other
      const planned = await planWithModel(said)
      if (!planned) return { text: r.message, source: 'local', ok: false }
      if (!planned.ok) {
        const partial = parseWorkflow(said, now, { when: opts.when, lenient: true })
        if (partial.status !== 'ready') return { text: `${r.message}\n\n${planned.message}`, source: 'local', ok: false }
        const d = partial.draft
        const kept = await engine.save({ ...emptyWorkflow(d.name, d.trigger), description: d.description, steps: d.steps, source: 'assistant' })
        if (!kept.ok) return { text: kept.errors.join(' '), source: 'local', ok: false }
        await rememberDraft(kept.workflow.id)
        return { text: `I saved a draft from what I understood. The steps marked “Set up” still need an action before it can be switched on.\n\n${planned.message}`, cards: [{ kind: 'workflow', title: `Draft · ${kept.workflow.name}`, lines: previewLines(kept.workflow), link: `/workflows/${kept.workflow.id}`, tone: 'info' }], source: 'local', ok: true }
      }
      const saved = await engine.save(planned.workflow)
      if (!saved.ok) return { text: saved.errors.join(' '), source: 'online', ok: false }
      await rememberDraft(saved.workflow.id)
      return { text: `Here is a draft, planned with AI. Nothing runs until you activate it: review it, or say “start it”.`, cards: [{ kind: 'workflow', title: `Draft · ${saved.workflow.name}`, lines: previewLines(saved.workflow), link: `/workflows/${saved.workflow.id}`, tone: 'info' }], source: 'online', ok: true }
    }
    case 'ask': {
      await patchContext({ frame: { kind: 'workflow', title: text, when: r.when, asking: r.missing === 'ampm' ? 'ampm' : 'time' } })
      const q = r.missing === 'ampm' ? `Did you mean ${r.when.ambiguousHour} AM or ${r.when.ambiguousHour} PM?` : `What time should the ${r.what} happen?`
      return { text: q, source: 'local', ok: true, chips: r.missing === 'ampm' ? [`${r.when.ambiguousHour} AM`, `${r.when.ambiguousHour} PM`] : ['9 AM', '6 PM', 'Cancel'] }
    }
    case 'ready': {
      const d = r.draft
      const n = d.steps.length; setActivity(`Working out the ${n === 1 ? 'step' : `${n} steps`} of ${d.immediate ? 'your request' : `“${short(d.name)}”`}…`, { type: 'plan', stage: 'PLANNING', done: `Planned ${n} step${n === 1 ? '' : 's'}` })
      if (d.immediate) return exec('runAdhocWorkflow', { name: d.name, description: d.description, steps: d.steps }, { source: opts.source })
      return exec('createWorkflow', { name: d.name, description: d.description, trigger: d.trigger, steps: d.steps, enabled: true }, { source: opts.source })
    }
  }
}
