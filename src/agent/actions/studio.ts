/**
 * Bobo's capabilities for custom assistants. Creating, editing, deleting and defaulting need Bobo itself (a custom assistant can't widen assistants);
 * listing and switching are open so anyone can get back to Bobo. The online AI model is never offered or allowed to call any of these (see llm.ts).
 */
import { z } from 'zod'
import { BOBO_ID, useStudio } from '@/studio/store'
import { TEMPLATES } from '@/studio/templates'
import type { CustomAssistant } from '@/studio/types'
import { pageContext } from '../page/context'
import { defineAction, fail, ok, type ActionResult } from './types'

const S = () => useStudio.getState()
const ensure = async () => { if (!S().loaded) await S().load() }
const msg = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.')
const caps = z.enum(['life', 'people', 'music', 'games', 'web', 'notes'])
const fields = {
  description: z.string().max(300).optional(), personality: z.string().max(500).optional(), tone: z.enum(['friendly', 'professional']).optional(), length: z.enum(['concise', 'detailed']).optional(), motivation: z.enum(['motivational', 'neutral']).optional(),
  style: z.enum(['direct', 'explanatory']).optional(), language: z.enum(['english', 'tamil', 'thanglish']).optional(), instructions: z.string().max(2000).optional(), expertise: z.array(z.string().max(60)).max(20).optional(), capabilities: z.array(caps).max(6).optional(), askClarifying: z.boolean().optional(), useContext: z.boolean().optional(),
}
function pickAssistant(p: { id?: string; query?: string }): { row: CustomAssistant } | { error: ActionResult } {
  const all = S().assistants
  if (p.id) { const row = all.find((a) => a.id === p.id); return row ? { row } : { error: fail('I couldn’t find that assistant.') } }
  if (p.query?.trim()) {
    if (/^bobo$/i.test(p.query.trim())) return { error: fail('Bobo is built in, so it can’t be edited or removed. You can make it the default, though.') }
    const hits = S().find(p.query); if (!hits.length) return { error: fail(`I couldn’t find an assistant called “${p.query}”.`) }
    return hits.length > 1 ? { error: fail(`Which assistant: ${hits.map((h) => h.name).join(', ')}?`) } : { row: hits[0] }
  }
  const on = pageContext().entity; if (on?.type === 'assistant') { const row = all.find((a) => a.id === on.id); if (row) return { row } }
  return { error: fail('Which assistant? Tell me its name, or open it in Settings first.') }
}

export const createAssistant = defineAction({
  name: 'createAssistant', group: 'studio', risk: 'normal', description: 'Create a custom assistant persona, optionally from a template (coach, study, fitness, productivity, career, research, coding, creative).',
  schema: z.object({ name: z.string().min(1).max(40), template: z.enum(TEMPLATES.map((t) => t.template) as [string, ...string[]]).optional(), ...fields }),
  async run(p) {
    await ensure(); try { const a = await S().add(p); return ok(`Created the assistant “${a.name}”. It can use: ${a.capabilities.length ? a.capabilities.join(', ') : 'nothing yet'}. You can fine-tune it in Settings → Assistant → My assistants.`, { data: { id: a.id }, card: { kind: 'assistant', title: a.name, lines: [a.description || 'Custom assistant'], link: '/settings?s=assistant', tone: 'ok' } }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => S().assistants.some((a) => a.id === (r.data as { id: string }).id),
})
export const updateAssistant = defineAction({
  name: 'updateAssistant', group: 'studio', risk: 'normal', description: 'Change a custom assistant: name, tone, length, style, language, instructions, expertise or allowed capabilities.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), name: z.string().min(1).max(40).optional(), ...fields }),
  async run(p) {
    await ensure(); const t = pickAssistant(p); if ('error' in t) return t.error
    const { id: _i, query: _q, ...patch } = p; void _i; void _q
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<CustomAssistant>
    if (!Object.keys(clean).length) return fail('Tell me what to change.')
    try { const a = await S().update(t.row.id, clean); return ok(`Updated “${a.name}”.`, { data: { id: a.id, patch: clean }, card: { kind: 'assistant', title: a.name, lines: Object.entries(clean).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).slice(0, 5), link: '/settings?s=assistant' } }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => { const d = r.data as { id: string; patch: Record<string, unknown> }; const a = S().assistants.find((x) => x.id === d.id) as unknown as Record<string, unknown> | undefined; return !!a && Object.entries(d.patch).every(([k, v]) => JSON.stringify(a[k]) === JSON.stringify(k === 'capabilities' ? [...new Set(v as string[])] : v)) },
})
export const deleteAssistant = defineAction({
  name: 'deleteAssistant', group: 'studio', risk: 'high', description: 'Delete a custom assistant (asks first). Bobo cannot be deleted.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional() }),
  confirmText: (p) => { const t = pickAssistant(p); return 'row' in t ? `Delete the assistant “${t.row.name}”?` : 'Delete this assistant?' },
  async run(p) { await ensure(); const t = pickAssistant(p); if ('error' in t) return t.error; try { await S().remove(t.row.id); return ok(`Deleted “${t.row.name}”.`, { data: { id: t.row.id } }) } catch (e) { return fail(msg(e)) } },
  verify: (_p, r) => !S().assistants.some((a) => a.id === (r.data as { id: string }).id),
})
export const activateAssistant = defineAction({
  name: 'activateAssistant', group: 'application', risk: 'normal', description: 'Switch an assistant on or off, or start talking to it. Bobo is always available.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), active: z.boolean().default(true), use: z.boolean().default(false), bobo: z.boolean().optional() }),
  async run(p) {
    await ensure()
    if (p.bobo) { S().use(BOBO_ID); return ok('You’re talking to Bobo.', { data: { current: BOBO_ID } }) }
    const t = pickAssistant(p); if ('error' in t) return t.error
    try { await S().setActive(t.row.id, p.active); if (p.use && p.active) S().use(t.row.id); return ok(p.use && p.active ? `Now talking to ${t.row.name}.` : `${t.row.name} is ${p.active ? 'on' : 'off'}.`, { data: { id: t.row.id, active: p.active, current: p.use && p.active ? t.row.id : S().currentId } }) } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => { const d = r.data as { id?: string; active?: boolean; current?: string }; return d.id ? S().assistants.find((a) => a.id === d.id)?.active === d.active && (!d.current || S().currentId === d.current || d.current !== d.id) : S().currentId === d.current },
})
export const getAssistants = defineAction({
  name: 'getAssistants', group: 'application', risk: 'low', description: 'List the assistants, which one is the default and which is answering now.',
  schema: z.object({}),
  async run() {
    await ensure(); const s = S(); const name = (id: string) => (id === BOBO_ID ? 'Bobo' : s.assistants.find((a) => a.id === id)?.name ?? 'Bobo')
    const lines = ['Bobo (built in)', ...s.assistants.map((a) => `${a.name}${a.active ? '' : ' (off)'}`)]
    return ok(`You have Bobo${s.assistants.length ? ` and ${s.assistants.length} custom assistant${s.assistants.length === 1 ? '' : 's'}` : ''}. Default: ${name(s.defaultId)}. Answering now: ${name(s.currentId)}.`, { data: { ids: s.assistants.map((a) => a.id) }, card: { kind: 'assistant', title: 'Assistants', lines, link: '/settings?s=assistant' } })
  },
})
export const setDefaultAssistant = defineAction({
  name: 'setDefaultAssistant', group: 'studio', risk: 'normal', description: 'Choose which assistant answers by default.',
  schema: z.object({ id: z.string().optional(), query: z.string().optional(), bobo: z.boolean().optional() }),
  async run(p) {
    await ensure(); try {
      if (p.bobo) { S().setDefault(BOBO_ID); return ok('Bobo is your default assistant.', { data: { id: BOBO_ID } }) }
      const t = pickAssistant(p); if ('error' in t) return t.error; S().setDefault(t.row.id); return ok(`${t.row.name} is now your default assistant.`, { data: { id: t.row.id } })
    } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => S().defaultId === (r.data as { id: string }).id,
})
export const STUDIO_ACTIONS = [createAssistant, updateAssistant, deleteAssistant, activateAssistant, getAssistants, setDefaultAssistant]
