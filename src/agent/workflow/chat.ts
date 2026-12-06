import { patchContext } from '../context'
import { exec, type Reply } from '../dialogue'
import type { ParsedWhen } from '../nlp/dates'
import { parseWorkflow } from './nl'

/** Chat glue: turns workflow-shaped sentences into real workflows through the same validated action pipeline. */
export async function workflowPreprocess(text: string, now: Date, opts: { when?: ParsedWhen; source?: 'chat' | 'voice' } = {}): Promise<Reply | null> {
  const r = parseWorkflow(text, now, { when: opts.when })
  switch (r.status) {
    case 'none': return null
    case 'error': return { text: r.message, source: 'local', ok: false }
    case 'ask': {
      await patchContext({ frame: { kind: 'workflow', title: text, when: r.when, asking: r.missing === 'ampm' ? 'ampm' : 'time' } })
      const q = r.missing === 'ampm' ? `Did you mean ${r.when.ambiguousHour} AM or ${r.when.ambiguousHour} PM?` : `What time should the ${r.what} happen?`
      return { text: q, source: 'local', ok: true, chips: r.missing === 'ampm' ? [`${r.when.ambiguousHour} AM`, `${r.when.ambiguousHour} PM`] : ['9 AM', '6 PM', 'Cancel'] }
    }
    case 'ready': {
      const d = r.draft
      if (d.immediate) return exec('runAdhocWorkflow', { name: d.name, description: d.description, steps: d.steps }, { source: opts.source })
      return exec('createWorkflow', { name: d.name, description: d.description, trigger: d.trigger, steps: d.steps, enabled: true }, { source: opts.source })
    }
  }
}
