import { z } from 'zod'
import { fetchLatestFrom, fetchUnread, listMail, ZohoError } from '@/plugins/zoho'
import { patchContext } from '../context'
import { redact } from '../mailText'
import { defineAction, fail, ok } from './types'
import { cut } from './util'

const signedOut = async (e: ZohoError, action: string, params: unknown) => {
  if (e.code !== 'expired' && e.code !== 'not-connected') return fail(e.message, { data: { code: e.code } })
  await patchContext({ pendingMail: { action, params } })
  return fail(`${e.message} Then say “try again” and I’ll run this request.`, { data: { code: e.code } })
}
const when = (ms: number) => (ms ? new Date(ms).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : '')
export const checkNewMail = defineAction({
  name: 'checkNewMail', group: 'application', risk: 'low', description: 'Read your newest unread Zoho Mail messages (needs the Zoho Mail plugin connected in Settings → Plugins). Read-only.',
  schema: z.object({ limit: z.number().int().min(1).max(10).default(5), thanglish: z.boolean().optional() }),
  async run(p) {
    try {
      const { items, email } = await fetchUnread(p.limit)
      if (!items.length) return ok(p.thanglish ? `Pudhu mail onnum illa${email ? ` (${email})` : ''}.` : `No unread mail${email ? ` in ${email}` : ''}.`, { data: { count: 0 } })
      if (p.thanglish) {
        const tl = items.map((m, i) => `${i + 1}. ${cut(m.from.replace(/<.*>/, '').trim() || m.from, 28)} kitta irundhu — “${cut(m.subject, 60)}”${m.at ? ` (${when(m.at)})` : ''}`)
        return ok(`Unga mailbox-la ${items.length} padikkaadha mail irukku:\n${tl.join('\n')}`, { data: { count: items.length }, card: { kind: 'mail', title: `${items.length} unread`, lines: tl, link: '/settings', tone: 'info' } })
      }
      const lines = items.map((m) => `${cut(m.from.replace(/<.*>/, '').trim() || m.from, 28)} — ${cut(m.subject, 60)}${m.at ? ` (${when(m.at)})` : ''}`)
      return ok(`You have unread mail${email ? ` in ${email}` : ''}. Latest ${items.length}:\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`, { data: { count: items.length }, card: { kind: 'mail', title: `${items.length} unread`, lines, link: '/settings', tone: 'info' } })
    } catch (e) {
      if (e instanceof ZohoError) return signedOut(e, 'checkNewMail', p)
      return fail('I couldn’t read your mail right now.')
    }
  },
})
export const readMailFrom = defineAction({
  name: 'readMailFrom', group: 'application', risk: 'low', description: 'Show the latest Zoho Mail message from a sender, with its text and downloadable attachments (read-only).',
  schema: z.object({ from: z.string().min(1).max(80), thanglish: z.boolean().optional() }),
  async run(p) {
    try {
      const m = await fetchLatestFrom(p.from)
      if (!m) return ok(`I couldn’t find any mail from “${p.from}” in your Zoho Mail.`, { data: { found: false } })
      const who = m.from.replace(/<.*>/, '').trim() || m.from
      const clean = redact(m.body || m.summary)
      await patchContext({ lastMail: { from: who, subject: redact(m.subject), body: clean.slice(0, 3000), at: m.at, attachments: m.attachments.map((a) => a.name) }, mailThanglish: !!p.thanglish })
      const body = cut(clean, 700)
      const head = `Latest ${m.matchedBy === 'sender' ? `mail from ${who}` : `mail mentioning “${p.from}” (no sender matched exactly)`}${m.at ? ` — ${when(m.at)}` : ''}\nSubject: ${m.subject}`
      const att = m.attachments.length ? `\n\n📎 ${m.attachments.length} attachment${m.attachments.length === 1 ? '' : 's'}: ${m.attachments.map((a) => a.name).join(', ')} — tap to download.` : m.hasAttachment ? '\n\n📎 Zoho says it has an attachment but did not list it.' : '\n\nNo attachments.'
      if (p.thanglish) {
        const n = m.attachments.length
        const tAtt = n ? `\n\n📎 ${n} attachment irukku: ${m.attachments.map((a) => a.name).join(', ')} — download panna tap pannunga.` : m.hasAttachment ? '\n\n📎 Attachment irukkunu Zoho sollidhu, aana list panla.' : '\n\nAttachment illa.'
        const tHead = `${who} kitta irundhu vandha latest mail${m.matchedBy === 'sender' ? '' : ` (“${p.from}” nu mention aana mail)`}${m.at ? ` — ${when(m.at)}` : ''}\nSubject: ${m.subject}`
        return ok(`${tHead}\n\nMail-la irukkadhu (original text — ennala auto-translate panna mudiyaadhu, offline assistant):\n${body || '(text illa)'}${tAtt}`, { data: { found: true, id: m.id, attachments: n },
          card: { kind: 'mail', title: cut(m.subject, 48), lines: [who, when(m.at)].filter(Boolean), tone: 'info', attachments: m.attachments.map((a) => ({ name: a.name, size: a.size, ref: `${m.folderId}|${m.id}|${a.id}|${a.name}` })) } })
      }
      return ok(`${head}\n\n${body || '(no text)'}${att}`, { data: { found: true, id: m.id, attachments: m.attachments.length },
        card: { kind: 'mail', title: cut(m.subject, 48), lines: [who, when(m.at)].filter(Boolean), tone: 'info', attachments: m.attachments.map((a) => ({ name: a.name, size: a.size, ref: `${m.folderId}|${m.id}|${a.id}|${a.name}` })) } })
    } catch (e) {
      if (e instanceof ZohoError) return signedOut(e, 'readMailFrom', p)
      return fail('I couldn’t read that mail right now.')
    }
  },
})
export const searchMail = defineAction({
  name: 'searchMail', group: 'application', risk: 'low', description: 'List Zoho Mail from today, about a topic, or replies from a sender (read-only).',
  schema: z.object({ about: z.string().min(1).max(80).optional(), today: z.boolean().optional(), repliesFrom: z.string().min(1).max(80).optional(), thanglish: z.boolean().optional() }),
  async run(p) {
    try {
      let items = await listMail(25, p.about ? `entire:${p.about}` : p.repliesFrom ? `sender:${p.repliesFrom}` : undefined)
      if (p.today) { const d = new Date(); d.setHours(0, 0, 0, 0); items = items.filter((m) => m.at >= d.getTime()) }
      if (p.repliesFrom) items = items.filter((m) => /^re\s*:/i.test(m.subject))
      const what = p.today ? 'from today' : p.about ? `about “${p.about}”` : `replies from ${p.repliesFrom}`
      if (!items.length) return ok(p.thanglish ? `Mail edhum kidaikkala (${what}).` : `I found no mail ${what}.`, { data: { count: 0 } })
      const lines = items.slice(0, 8).map((m) => `${cut(m.from.replace(/<.*>/, '').trim() || m.from, 28)} — ${cut(redact(m.subject), 60)}${m.at ? ` (${when(m.at)})` : ''}`)
      return ok(`${p.thanglish ? `${items.length} mail irukku (${what}):` : `${items.length} mail ${what}:`}\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`, { data: { count: items.length } })
    } catch (e) {
      if (e instanceof ZohoError) return signedOut(e, 'searchMail', p)
      return fail('I couldn’t search your mail right now.')
    }
  },
})
export const PLUGIN_ACTIONS = [checkNewMail, readMailFrom, searchMail]
