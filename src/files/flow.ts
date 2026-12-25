/** Decides whether a message is about the files in this chat, and hands it to the matching action. Everything else is left to Bobo's other skills. */
import type { Reply } from '@/agent/dialogue'
import type { AgentContext } from '@/agent/context'
import { recognize } from '@/agent/nlp/intents'
import { parseApp } from '@/agent/appControl'
import * as A from './analyse'
import * as S from './sheet'
import { words } from './facts'
import { colourAsk } from './create/colour'
import { bareAsk, isThing, ordinalIn, pointsBack, readAsk, wantsPast, type Kind } from './request'
import { doc, named, patchDocs, usable, type DocState } from './work'
import { isSheet } from './types'
export type { DocState }

type Exec = (action: string, params: unknown) => Promise<Reply>
const HOUR = 3600_000
const QUESTION = /^(?:who|what|when|where|why|how|which|is|are|was|does|do|did|can|tell me|show|find|list)\b|\?\s*$/i
/** Words that name another part of Hobbay. "Create a note", "open my tasks" and "play a song" are never about a file. */
const ELSEWHERE = /^(?:please )?(?:open|play|pause|resume|stop|start|go to|remind|set|turn|switch|call|navigate|take me)\b|^(?:please )?(?:create|make|add|write|show|delete|save|new)\s+(?:an? |the |my |this |it |new |me )*(?:to )?(?:my )?(?:notes?|tasks?|to-?dos?|reminders?|alarms?|events?|playlists?|songs?|budgets?|workflows?|automations?|images?|pictures?|photos?|assistants?|routines?|rules?)\b|\b(?:to|in) (?:my )?(?:notes|tasks|calendar)\b/i

export async function docFlow(text: string, ctx: AgentContext, exec: Exec, sent: string[] = []): Promise<Reply | null> {
  const state: DocState = ctx.docs ?? {}
  if (sent.length) { const a = readAsk(text); if (a.kind === 'create' && text.trim()) { const r = await exec('askFiles', { request: '', files: sent }); return r.ok ? exec('createDocument', { request: text }) : r } return exec('askFiles', { request: text, files: sent }) }
  if (ELSEWHERE.test(text)) return null
  const ask = readAsk(text); const strong: Kind[] = ['create', 'revise', 'recap', 'list', 'cross']; const lower = text.toLowerCase().trim()

  // "Which one do you mean?"
  if (state.choose && Date.now() - state.choose.at < HOUR) {
    const o = state.choose.options; const low: string = lower; const n = ordinalIn(text) ?? (/^\d$/.test(low) ? +low : undefined)
    if (/^(?:cancel|no|never ?mind|none)\b/i.test(low)) { await patchDocs({ choose: undefined }); return { text: 'Okay.', source: 'local', ok: true } }
    const tell = (x: string): string[] => words(x.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')); const said = new Set<string>(words(low.replace(/[_-]+/g, ' ')))
    const hit = o.filter((x) => low.includes(x.name.toLowerCase()) || low.includes(x.name.toLowerCase().replace(/\.[^.]+$/, ''))); const near: typeof o = hit.length ? hit : words(low).length <= 6 ? o.filter((x) => { const w = tell(x.name).filter((y) => !o.every((z) => tell(z.name).includes(y))); return w.length > 0 && w.every((y) => said.has(y)) }) : []
    const pick = /^(?:both|all)\b/i.test(low) ? o : near.length ? near : n && o[n - 1] && words(low).length <= 5 ? [o[n - 1]] : []
    if (pick.length) return exec('askFiles', { request: state.choose.request, use: pick.map((x) => x.id) })
    await patchDocs({ choose: undefined })
  }
  // "What should the title be?"
  if (state.need && Date.now() - state.need.at < HOUR) {
    if (/^(?:cancel|no|never ?mind|leave it|skip)\b[.!]?$/i.test(text.trim())) { await patchDocs({ need: undefined }); return { text: 'Okay, I left the document as it is.', source: 'local', ok: true } }
    const rec = recognize(text, new Date(), {}); const command = !!parseApp(text) || (rec.intent !== 'unknown' && rec.confidence >= 0.8) || (strong.includes(ask.kind) && ask.strong) || /\?\s*$/.test(text)
    if (!command) return exec('reviseDocument', { answer: text })
    await patchDocs({ need: undefined })
  }

  const files = await usable(state); const made = files.some((f) => f.origin === 'generated')
  if (made && (state.last === 'artifact' || (isThing(text) && ask.kind !== 'create')) && !(ask.kind === 'create' && ask.format) && colourAsk(text)) return exec('reviseDocument', { request: text })
  if (ask.kind === 'create') return exec('createDocument', { request: text })
  if (ask.kind === 'revise') return made || (files.length > 0 && isThing(text)) ? exec('reviseDocument', { request: text }) : null
  const go = () => exec('askFiles', { request: text })
  if (files.length && bareAsk(text) && !state.lastText) return go()
  if (!files.length) {
    if (ask.kind === 'list' && isThing(ask.text)) return exec('listChatFiles', {})
    if (wantsPast(ask.text) && (isThing(ask.text) || /\b(?:discuss|talked|spoke|chat|conversation|analy[sz]ed)/i.test(ask.text))) return go()
    return ['summary', 'compare', 'cross', 'deadline', 'dates', 'who', 'explain'].includes(ask.kind) && /\b(?:this|the|that|these|my) (?:\w+ )?(?:documents?|files?|pdfs?|spread ?sheets?|attachments?|reports?)\b/i.test(ask.text) ? go() : null
  }
  if (made && state.last === 'artifact' && ask.kind === 'shorter') return exec('reviseDocument', { request: 'Make it shorter' })
  const hot = !!state.at && Date.now() - state.at < 12 * HOUR; const said = named(ask.text, files).length > 0; const mine = /\bmy\b/i.test(ask.text) && !ask.about
  switch (ask.kind) {
    case 'recap': case 'cross': return go()
    case 'list': return exec('listChatFiles', {})
    case 'shorter': return state.lastText && hot ? go() : null
    case 'compare': return said || ask.about || (files.length > 1 && (ask.strong || words(ask.text).length <= 4)) || wantsPast(ask.text) ? go() : null
    case 'which': return go()
    case 'summary': return said || ask.strong || words(ask.text).length <= 3 ? go() : null
    case 'deadline': case 'dates': return mine ? null : go()
    case 'explain': return said || ask.about || ((state.focus || state.diffs) && (pointsBack(ask.text) || ask.n || /deadline|difference|point/i.test(ask.text))) ? go() : null
    case 'who': return said || ask.about || (hot && pointsBack(ask.text)) || files.some((f) => A.search([doc(f)], ask.text).some((h) => h.score > 0.6)) ? go() : null
    case 'sheet': if (files.some(isSheet) && (said || ask.about || (hot && files.filter(isSheet).some((f) => S.askSheet(doc(f), ask.text).found)))) return go(); break
  }
  if (said || (ask.about && (QUESTION.test(ask.text) || pointsBack(ask.text)))) return go()
  if (mine || !QUESTION.test(ask.text)) return null
  const rec = recognize(text, new Date(), {}); if (rec.intent !== 'unknown' && rec.intent !== 'explain') return null
  const top = A.search(files.map(doc), ask.text)[0]
  return top && top.score >= (hot ? 0.55 : 0.75) ? go() : null
}
