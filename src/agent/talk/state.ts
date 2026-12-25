/**
 * What a conversation is about, kept for each conversation with the rest of its context and brought up to date after every exchange.
 * It is worked out only from what was really said, so it can always be rebuilt from the stored messages: after an edit, a stopped
 * answer or on another device, nothing has to be guessed.
 */
import type { ChatMessage } from '@/db/types'
import { plainText } from '@/lib/markdown'
import { FEATURES, featureById } from './features'
import { read, RETRY, type Aspect } from './resolve'

export interface Topic { title: string; /** One of Hobbay's own features. */ id?: string; by: 'feature' | 'knowledge' | 'web' | 'provider' | 'files' | 'action' | 'said' }
export interface TalkList { about: string; items: string[] }
export interface Talk {
  topic?: Topic; /** The aspect last talked about. */ aspect?: Aspect
  /** Subjects so far, newest last. */ entities: Topic[]
  /** Lists Bobo gave, newest last, in the order they were shown. */ lists: TalkList[]
  /** The point of a list being talked about. */ item?: { n: number; text: string; about: string }
  question?: string; answer?: string; /** Files sent with the last question. */ sent?: string[]; failed?: boolean
  /** Two things were just compared, so "it" could be either. */ both?: Topic[]
  /** "Which one do you mean?" */ choose?: { text: string; options: Topic[] }
  /** The person's own words about facts and decisions, never rephrased. */ facts: string[]
  /** What was covered for each subject. */ covered: Record<string, string[]>
  /** The last exchange did something in the app, or was small talk. */ acted?: boolean; aside?: boolean
  turns: number
}
export const emptyTalk = (): Talk => ({ entities: [], lists: [], facts: [], covered: {}, turns: 0 })
export const keyOf = (t: Topic) => t.id ?? t.title.toLowerCase()

/** The items of the last list in a text (numbered or bulleted), in order. */
export function listIn(text: string): string[] {
  let best: string[] = [], cur: string[] = []; const end = () => { if (cur.length >= 2) best = cur; cur = [] }
  for (const l of text.split('\n')) { const m = /^(?:\s{0,3})(?:\d{1,2}[.)]|[-*•])\s+(.+)$/.exec(l); if (m) cur.push(plainText(m[1]).trim()); else if (l.trim() && !/^\s{2,}/.test(l)) end() }
  end(); return best.slice(0, 20)
}
/** Sentences worth keeping word for word when a long conversation has to be shortened. */
const FACT = /\b(?:my|our) .{1,40}\b(?:is|are|was|will be)\b|\b(?:i|we)(?:['’]m| am| are|['’]re)? (?:decided?|chose|choose|prefer|need|want|will|live|work|have to|going with|agreed)\b|\blet['’]?s (?:go with|use|choose|decide)\b|\b(?:deadline|budget|remember|important)\b|\ben(?:n?oda|) (?:peru?|budget)\b|என் |எங்கள் |முடிவு/i
/** Facts and decisions in a message, in the person's own words. */
export const factsIn = (t: string) => t.split(/(?<=[.!?])\s+|\n/).map((s) => s.trim()).filter((s) => s.length > 8 && s.length < 240 && !s.endsWith('?') && FACT.test(s))

export interface Said { text: string; ok?: boolean; failed?: boolean; source?: string; topic?: Topic; aspect?: Aspect; item?: Talk['item']; both?: Topic[]; sent?: string[]; fileName?: string; /** Not about the subject: small talk, arithmetic. */ aside?: boolean; acted?: boolean; choose?: Talk['choose'] }
/** The state after one more exchange. Never changes the state it is given. */
export function after(was: Talk | undefined, question: string, r: Said): Talk {
  const t: Talk = { ...emptyTalk(), ...was, turns: (was?.turns ?? 0) + 1, choose: r.choose, both: undefined, acted: r.acted || undefined, aside: r.aside || undefined, sent: r.sent?.length ? r.sent : undefined, failed: r.ok === false || r.failed ? true : undefined }
  if (!RETRY.test(question)) t.question = question.slice(0, 600); else t.sent = was?.sent
  const facts = factsIn(question); if (facts.length) t.facts = [...t.facts.filter((f) => !facts.includes(f)), ...facts].slice(-16)
  // a failure answers nothing: what was being talked about stays as it was
  if (t.failed) { if (r.topic?.by === 'action') { t.topic = r.topic; t.entities = [...t.entities.filter((e) => keyOf(e) !== keyOf(r.topic!)), r.topic].slice(-12) } return t }
  t.answer = r.text.slice(0, 4000); if (r.aside) return t
  const ask = read(question, was); const topic = r.topic ?? (r.fileName ? { title: r.fileName, by: 'files' as const } : ask.topic ?? (ask.follow ? was?.topic : ask.subject && r.source === 'online' ? { title: ask.subject, by: 'provider' as const } : undefined))
  if (topic) {
    const same = !!was?.topic && keyOf(was.topic) === keyOf(topic); t.topic = topic; t.entities = [...t.entities.filter((e) => keyOf(e) !== keyOf(topic)), topic].slice(-12); if (!same) { t.item = undefined; t.aspect = undefined }
    const aspect = r.aspect ?? ask.aspect; if (aspect && ['good', 'bad', 'free', 'offline', 'private', 'compare'].includes(aspect)) t.item = undefined
    if (aspect) { t.aspect = aspect; const k = keyOf(topic); t.covered = { ...t.covered, [k]: [...new Set([...(t.covered[k] ?? []), aspect])] } }
  }
  if (r.both) { t.both = r.both; for (const b of r.both) if (!t.entities.some((e) => keyOf(e) === keyOf(b))) t.entities = [...t.entities, b].slice(-12) }
  const items = listIn(r.text); const about = `${t.topic?.title ?? question.slice(0, 80)}${t.aspect === 'good' || t.aspect === 'bad' ? (t.aspect === 'good' ? ': advantages' : ': disadvantages') : ''}`
  if (items.length) { t.lists = [...t.lists, { about, items }].slice(-5); t.item = undefined }
  if (r.item) t.item = r.item
  else if (!items.length && ask.n !== undefined && was?.lists.length) { const l = was.lists[was.lists.length - 1]; const i = ask.n < 0 ? l.items.length - 1 : ask.n - 1; if (l.items[i]) t.item = { n: i + 1, text: l.items[i], about: l.about } }
  return t
}
/** The same state again, from the messages themselves. */
export function rebuild(messages: ChatMessage[], fileName: (id: string) => string | undefined = () => undefined): Talk | undefined {
  let t: Talk | undefined; let q: ChatMessage | undefined
  for (const m of messages) {
    if (m.id === 'welcome') continue
    if (m.role === 'user') { q = m; continue }
    if (!q) continue
    const f = m.sources?.[0]?.name ?? (m.files?.[0] && fileName(m.files[0]))
    t = after(t, q.text, { text: m.text, failed: m.failed || (m.partial && m.source === 'local'), acted: m.acted, source: m.source, topic: m.topic as Topic | undefined, aspect: m.aspect as Aspect | undefined, sent: q.files, fileName: m.topic ? undefined : f || undefined, aside: m.source === 'local' && !m.topic && !f }); q = undefined
  }
  return t
}
/** For the AI provider, in plain sentences. Only what is needed to know what "it" and "the second one" are. */
export function describe(t: Talk | undefined): string {
  if (!t) return ''
  const l = t.lists[t.lists.length - 1]; const f = featureById(t.topic?.id)
  return [t.topic && `Being talked about now: ${t.topic.title}.`, t.item && `The point being discussed is number ${t.item.n} of “${t.item.about}”: ${t.item.text}`, l && `Your last list (${l.about}): ${l.items.map((x, i) => `${i + 1}. ${x.slice(0, 140)}`).join(' ')}`, t.entities.length > 1 && `Subjects so far: ${t.entities.map((e) => e.title).join(', ')}.`, t.facts.length > 0 && `The user said: ${t.facts.slice(-8).map((x) => `“${x}”`).join(' ')}`, f && `“${f.title}” is part of this app.`].filter(Boolean).join('\n')
}
export { FEATURES }
