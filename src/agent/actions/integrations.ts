import { z } from 'zod'
import { pluginById } from '@/plugins/center/catalog'
import { runOp } from '@/plugins/center/manager'
import { IntegrationError } from '@/plugins/center/http'
import { defineAction, fail, ok, type ActionResult } from './types'
import { cut } from './util'

const schema = z.object({ plugin: z.string().min(1).max(40), op: z.string().min(1).max(40), input: z.string().max(500).default('') })
async function run(p: z.infer<typeof schema>, write: boolean): Promise<ActionResult> {
  const def = pluginById(p.plugin); const op = def?.ops?.find((o) => o.id === p.op)
  if (!def || !op || !!op.write !== write) return fail('That plugin action isn’t available.')
  try {
    const items = await runOp(p.plugin, p.op, p.input)
    if (write) return ok(`Done in ${def.name}: ${cut(items[0]?.title ?? p.input, 120)}`, { data: { count: 1 } })
    if (!items.length) return ok(`${def.name}: nothing found.`, { data: { count: 0 } })
    const lines = items.map((i) => `${cut(i.title, 70)}${i.detail ? ` — ${cut(i.detail, 40)}` : ''}`)
    return ok(`${def.name} · ${op.label}:\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`, { data: { count: items.length }, card: { kind: 'plugin', title: def.name, lines, link: items[0].url ?? `/settings?s=plugins&p=${def.id}`, tone: 'info' } })
  } catch (e) {
    return fail(e instanceof IntegrationError ? e.message : `${def.name} didn’t work just now.`, { card: { kind: 'plugin', title: `${def.name} setup`, link: `/settings?s=plugins&p=${def.id}`, tone: 'warn' } })
  }
}
export const readPlugin = defineAction({ name: 'readPlugin', group: 'application', risk: 'low', description: 'Read from a connected plugin (GitHub, Todoist, Trello, Asana, Notion, Dropbox, GitLab, Google Tasks/Drive, Microsoft To Do/Outlook/OneDrive, Spotify, News, Expenses…).', schema, run: (p) => run(p, false) })
export const writePlugin = defineAction({
  name: 'writePlugin', group: 'application', risk: 'high', description: 'Send or create something through a connected plugin (always asks first).', schema,
  confirmText: (p) => `${p.plugin === 'telegram' ? 'Send this Telegram message to your chat' : `${['slack', 'microsoft-teams', 'zapier', 'webhooks'].includes(p.plugin) ? 'Send this to' : 'Add this to'} ${pluginById(p.plugin)?.name ?? p.plugin}`}?\n“${p.input}”`,
  run: (p) => run(p, true),
})
export const INTEGRATION_ACTIONS = [readPlugin, writePlugin]
