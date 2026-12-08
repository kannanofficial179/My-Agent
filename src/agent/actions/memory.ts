import { z } from 'zod'
import { deleteMemory, findMemories, listMemories, putMemory } from '../memory'
import { defineAction, fail, ok } from './types'

const SECRET = /\b(password|passcode|otp|pin|cvv|api[ _-]?key|secret|token)\b|sk-[A-Za-z0-9_-]{16,}|AIza[\w-]{20,}|\b(?:\d[ -]?){13,19}\b/i
export const rememberFact = defineAction({
  name: 'rememberFact', group: 'application', risk: 'normal', description: 'Remember something about the user (a fact or preference). Not a reminder.',
  schema: z.object({ text: z.string().min(2).max(400), kind: z.enum(['fact', 'preference', 'routine']).default('fact') }),
  async run(p) {
    if (SECRET.test(p.text)) return fail('I don’t save passwords, codes, keys or card numbers.')
    const m = await putMemory({ kind: p.kind, key: p.text.length > 40 ? `${p.text.slice(0, 37)}…` : p.text, value: p.text, source: 'you' })
    return ok(`Memory updated. I’ll remember: ${m.value}`, { data: { id: m.id }, card: { kind: 'memory', title: 'Remembered', lines: [m.value], link: '/settings?s=memory' } })
  },
  verify: async (_p, r) => (await listMemories()).some((m) => m.id === (r.data as { id: string }).id),
})
export const forgetMemory = defineAction({
  name: 'forgetMemory', group: 'application', risk: 'high', description: 'Forget a remembered item.', schema: z.object({ query: z.string().min(1).max(120) }),
  confirmText: (p) => `Forget what I remember about “${p.query}”?`,
  async run(p) {
    const hits = await findMemories(p.query); if (!hits.length) return fail(`I don’t have anything remembered about “${p.query}”.`)
    for (const h of hits) await deleteMemory(h.id)
    return ok(`Forgot ${hits.length} item${hits.length === 1 ? '' : 's'}.`, { data: { ids: hits.map((h) => h.id) } })
  },
  verify: async (_p, r) => { const left = new Set((await listMemories()).map((m) => m.id)); return (r.data as { ids: string[] }).ids.every((i) => !left.has(i)) },
})
export const listMemoriesAction = defineAction({
  name: 'listMemories', group: 'application', risk: 'low', description: 'Show what the assistant remembers.', schema: z.object({}),
  async run() {
    const all = await listMemories()
    return ok(all.length ? `I remember ${all.length} thing${all.length === 1 ? '' : 's'} about you.` : 'I’m not remembering anything yet.', { card: { kind: 'memory', title: 'Memory', lines: all.slice(0, 8).map((m) => `${m.key}: ${m.value}`), link: '/settings?s=memory' } })
  },
})
export const MEMORY_ACTIONS = [rememberFact, forgetMemory, listMemoriesAction]
