import { z } from 'zod'
import { fetchUnread, ZohoError } from '@/plugins/zoho'
import { defineAction, fail, ok } from './types'
import { cut } from './util'

const when = (ms: number) => (ms ? new Date(ms).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '')
export const checkNewMail = defineAction({
  name: 'checkNewMail', group: 'application', risk: 'low', description: 'Read your newest unread Zoho Mail messages (needs the Zoho Mail plugin connected in Settings → Plugins). Read-only.',
  schema: z.object({ limit: z.number().int().min(1).max(10).default(5) }),
  async run(p) {
    try {
      const { items, email } = await fetchUnread(p.limit)
      if (!items.length) return ok(`No unread mail${email ? ` in ${email}` : ''}.`, { data: { count: 0 } })
      const lines = items.map((m) => `${cut(m.from.replace(/<.*>/, '').trim() || m.from, 28)} — ${cut(m.subject, 60)}${m.at ? ` (${when(m.at)})` : ''}`)
      return ok(`You have unread mail${email ? ` in ${email}` : ''}. Latest ${items.length}:\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`, { data: { count: items.length }, card: { kind: 'mail', title: `${items.length} unread`, lines, link: '/settings', tone: 'info' } })
    } catch (e) {
      if (e instanceof ZohoError) return fail(e.message, { data: { code: e.code } })
      return fail('I couldn’t read your mail right now.')
    }
  },
})
export const PLUGIN_ACTIONS = [checkNewMail]
