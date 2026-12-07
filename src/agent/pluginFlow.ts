import type { Reply } from './dialogue'

type Exec = (action: string, params: unknown, opts?: { confirmed?: boolean; source?: 'chat' | 'voice' }) => Promise<Reply>

/** "any new mails?", "check my email", "mail vandhucha?" — English, Tamil-in-English-letters. Read-only; never sends or deletes. */
export function parseMail(text: string): { limit: number } | null {
  const t = text.toLowerCase().replace(/[!?.,]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!/\b(e-?mails?|mails?|inbox|gmail|zoho)\b/.test(t)) return null
  if (/\b(send|compose|write|draft|reply|forward|delete|remove|archive|remind|reminder|alarm|note|task)\b/.test(t)) return null
  if (!/\b(new|unread|latest|recent|any|check|show|read|fetch|paaru|paarunga|pakkanum|vandhucha|vanthucha|vandhuchaa|irukka|irukkaa|irukku|vanthirukka|enna|what)\b/.test(t)) return null
  const n = t.match(/\b(\d{1,2})\b/)?.[1]
  return { limit: n ? Math.min(10, Math.max(1, Number(n))) : 5 }
}

export async function pluginFlow(text: string, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const m = parseMail(text); if (!m) return null
  return exec('checkNewMail', { limit: m.limit }, { source })
}
