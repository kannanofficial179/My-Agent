/**
 * Does what a message asks of the files in a chat. Dates, people, differences and sums are always worked out here, from the files;
 * a configured AI provider may only word summaries, explanations and open questions. Every answer says where it came from.
 */
import type { ActionResult } from '@/agent/actions/types'
import { setActivity, setPart } from '@/agent/activity'
import type { Stage } from '@/agent/narrator'
import { loadContext, patchContext } from '@/agent/context'
import { getConversation, listConversations, listMessages } from '@/agent/storage'
import { detectLang } from '@/agent/nlp/thanglish'
import { mdTable, plainText } from '@/lib/markdown'
import { newId } from '@/lib/game'
import { useApp } from '@/store/app'
import * as A from './analyse'
import { word, type Worded } from './ai'
import { asSheets, FORMAT_NAME, fileName, render, TABLES } from './create'
import { COLOURS, colourAsk, colourOf, nextColour } from './create/colour'
import { buildReport, hasGaps, latest, outline, reportTitle, revise, sampleExpenses, setSection, type Known } from './create/report'
import { readText } from './extract/text'
import { sheetContent } from './extract/office'
import { cap, keywords, listed, longDate, shorten, words } from './facts'
import { bareAsk, formatIn, isThing, ordinalIn, readAsk, wantsPast, type Ask } from './request'
import * as S from './sheet'
import { allFiles, blobOf, filesOf, getFile, hashOf, ownerNow } from './storage'
import { save, useFiles } from './store'
import type { ChatFile, Finding, Format, Recall, Source, Spec } from './types'
import { isSheet } from './types'

export interface DocState {
  /** Being talked about, newest last. They can belong to an earlier chat. */ files?: string[]
  focus?: A.Focus; points?: A.Focus[]
  diffs?: { a: string; b: string; list: A.Diff[] }
  artifact?: string
  last?: 'answer' | 'compare' | 'artifact'
  lastText?: string
  /** "Which one?" */ choose?: { request: string; options: { id: string; name: string }[]; at: number }
  /** One detail is missing from a change to a document. */ need?: { artifact: string; want: 'title' | 'text'; about?: string; at: number }
  findings?: (Finding & { at: number })[]
  at?: number
}
/** What an answer carries besides its words. */
export interface Extra { files?: string[]; sources?: Source[]; recalled?: Recall[]; chips?: string[]; engine?: 'device' | 'provider'; usage?: Worded['usage']; model?: string }
type Out = ActionResult & { reply?: Extra }
const good = (message: string, reply: Extra = {}, data?: unknown): Out => ({ ok: true, message, reply, data })
const sorry = (message: string, reply: Extra = {}): Out => ({ ok: false, message, reply })

export const stateNow = async (): Promise<DocState> => (await loadContext()).docs ?? {}
export const patchDocs = async (p: Partial<DocState>) => { const cur = await stateNow(); const docs = { ...cur, ...p, at: Date.now() }; for (const k of Object.keys(docs) as (keyof DocState)[]) if (docs[k] === undefined) delete docs[k]; await patchContext({ docs }) }
export const doc = (f: ChatFile): A.Doc => ({ id: f.id, name: f.name, content: f.content! })
const conv = () => useFiles.getState().conversationId

/** Files this chat may use now: read, sent, and not taken out of the context by the person. */
export async function usable(state: DocState): Promise<ChatFile[]> {
  const id = conv(); const out = new Set((id && !id.startsWith('temp-') ? (await getConversation(id))?.excluded : undefined) ?? [])
  const own = (id ? (id.startsWith('temp-') ? useFiles.getState().files : await filesOf(id)) : []).filter((f) => f.messageId || f.origin === 'generated')
  const from = (await Promise.all((state.files ?? []).filter((x) => !own.some((f) => f.id === x)).map(getFile))).filter((f): f is ChatFile => !!f && f.conversationId !== id)
  return [...from, ...own].filter((f) => f.status === 'ready' && f.content && !out.has(`file:${f.id}`) && !out.has(`conv:${f.conversationId}`))
}
const nameWords = (f: ChatFile): string[] => words(f.name.replace(/\.[^.]+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' '))
const COMMON = new Set(['report', 'document', 'data', 'file', 'the', 'final', 'copy', 'new', 'pdf', 'project', 'expense', 'sheet', 'scan', 'image', 'a'])
/** Files a message names: "Library_Plan.docx", "the library plan", "report B". */
export function named(text: string, files: ChatFile[]): ChatFile[] {
  const low = text.toLowerCase(); const full = files.filter((f) => low.includes(f.name.toLowerCase()) || low.includes(f.name.toLowerCase().replace(/\.[^.]+$/, ''))); if (full.length) return full
  const has = new Set<string>(words(low.replace(/[_-]+/g, ' ')))
  // the part of a name that tells it from the others: "B" in "Project Report B"
  return files.filter((f) => { const w = nameWords(f); const tell = w.filter((x) => (x.length > 2 || /^[b-z0-9]$/.test(x)) && !COMMON.has(x) && !files.every((g) => nameWords(g).includes(x))); if (tell.length && tell.every((x) => has.has(x)) && tell.some((x) => x.length > 2 || new RegExp(`\\b(?:report|document|file|version|part|plan|sheet)[ _]${x}\\b`, 'i').test(low))) return true; return w[w.length - 1] === 'a' && /\b(?:report|document|file|version|part) a\b(?! \w)/i.test(low) })
}
const KIND: [RegExp, (f: ChatFile) => boolean][] = [
  [/\b(?:spread ?sheets?|excel|xlsx|csv|expens\w* (?:data|information|file|sheet))\b/i, isSheet], [/\b(?:images?|photos?|pictures?|screenshots?|receipt)\b/i, (f) => f.kind === 'image'], [/\b(?:presentations?|slides?|power ?point)\b/i, (f) => f.kind === 'pptx'],
  [/\bpdfs?\b/i, (f) => f.kind === 'pdf'], [/\bword (?:document|file)\b/i, (f) => f.kind === 'docx'], [/\b(?:documents?|reports?)\b/i, (f) => !isSheet(f) && f.kind !== 'image'],
]
const byKind = (text: string, files: ChatFile[]) => { const m = KIND.find(([re]) => re.test(text)); const hit = m ? files.filter(m[1]) : []; return hit.length ? hit : m ? null : files }
interface Target { files: ChatFile[]; /** More than one fits and nothing says which. */ unsure?: boolean }
/** The file (or files) a message is about: named ones, then what was just sent, then what is being talked about. */
export function target(text: string, all: ChatFile[], state: DocState, sent: string[]): Target {
  const by = named(text, all); if (by.length) return { files: by }
  const fresh = all.filter((f) => sent.includes(f.id)); if (fresh.length) return { files: fresh }
  const up = all.filter((f) => f.origin === 'upload'); const pool = byKind(text, /\b(?:you|we) (?:made|created|wrote)\b/i.test(text) ? all.filter((f) => f.origin === 'generated') : up.length ? up : all) ?? []
  if (!pool.length) return { files: [] }
  if (/\b(?:both|all|each|every|these|those|them)\b/i.test(text) && pool.length > 1) return { files: pool }
  const now = (state.files ?? []).map((id) => pool.find((f) => f.id === id)).filter((f): f is ChatFile => !!f); const cur = now[now.length - 1]
  if (/\bprevious|\bearlier|\bother\b/i.test(text)) { const at = cur ? pool.indexOf(cur) : pool.length; const p = pool[at - 1] ?? pool.filter((f) => f !== cur)[0]; if (p) return { files: [p] } }
  const n = new RegExp(`(?:first|second|third|fourth|fifth|\\d(?:st|nd|rd|th)) (?:document|file|report|pdf|image|spreadsheet)`, 'i').test(text) ? ordinalIn(text) : undefined; if (n && pool[n - 1]) return { files: [pool[n - 1]] }
  if (/\b(?:last|latest|newest|recent)\b/i.test(text)) return { files: [pool[pool.length - 1]] }
  if (cur) return { files: [cur] }
  return pool.length === 1 ? { files: pool } : { files: pool, unsure: true }
}

const LEAD: Record<string, { ta: string; thanglish: string }> = {
  summary: { ta: 'இதோ சுருக்கம்:', thanglish: 'Itho summary:' }, dates: { ta: 'இதோ முக்கியமான தேதிகள்:', thanglish: 'Itho important dates:' }, deadline: { ta: 'கடைசி தேதி இதோ:', thanglish: 'Itho deadline:' }, compare: { ta: 'இரண்டையும் ஒப்பிட்டேன்:', thanglish: 'Rendaiyum compare panniten:' },
  explain: { ta: 'விளக்கம் இதோ:', thanglish: 'Itho explanation:' }, create: { ta: 'உருவாக்கிவிட்டேன்.', thanglish: 'Ready panniten.' }, any: { ta: 'கோப்பில் உள்ளது இதோ:', thanglish: 'File-la irukkaradhu itho:' },
}
function lead(kind: string, original: string): string {
  const set = useApp.getState().settings.replyLang; const l = set === 'auto' ? detectLang(original) : set; if (l !== 'ta' && l !== 'thanglish') return ''
  return `${(LEAD[kind] ?? LEAD.any)[l]}\n\n`
}

async function note(f: Omit<Finding, 'files'> & { files: string[] }, patch: Partial<DocState>) {
  const cur = await stateNow(); const findings = [...(cur.findings ?? []), { ...f, at: Date.now() }].slice(-40)
  const files = [...(cur.files ?? []).filter((x) => !f.files.includes(x)), ...f.files].slice(-12)
  await patchDocs({ last: 'answer', choose: undefined, need: undefined, lastText: f.markdown.slice(0, 6000), ...patch, findings, files })
}
const which = async (request: string, files: ChatFile[], intro = 'Which one do you mean?'): Promise<Out> => {
  const names = new Map<string, number>(); files.forEach((f) => names.set(f.name, (names.get(f.name) ?? 0) + 1))
  const label = (f: ChatFile) => (names.get(f.name)! > 1 ? `${f.name} (${new Date(f.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })})` : f.name); const options = files.slice(0, 6).map((f) => ({ id: f.id, name: label(f) }))
  await patchDocs({ choose: { request, options, at: Date.now() } })
  return good(`${intro}\n\n${options.map((o, i) => `${i + 1}. ${o.name}`).join('\n')}`, { chips: options.map((o) => o.name) })
}

/** Where a file from another chat came from, in words. */
const origin = async (files: ChatFile[], why: string): Promise<Recall[]> => { const here = conv(); return Promise.all(files.filter((f) => f.conversationId !== here).map(async (f) => ({ conversationId: f.conversationId, messageId: f.messageId, fileId: f.id, title: (await getConversation(f.conversationId))?.title ?? 'An earlier chat', why }))) }

/** Answers one question about these files. */
async function reply(ask: Ask, files: ChatFile[], all: ChatFile[], state: DocState, original: string): Promise<Out> {
  const docs = files.map(doc); const d = docs[docs.length - 1]; const kind = ask.kind; const it = files.length > 2 ? `${files.length} files` : listed(files.map((f) => f.name))
  const doing: Partial<Record<typeof kind, [string, string, Stage]>> = { summary: ['Picking out the main points of', 'Picked out the main points of', 'ANALYSING'], compare: ['Comparing', 'Compared', 'COMPARING'], cross: ['Checking the table against', 'Checked the table against', 'COMPARING'], which: ['Comparing the deadlines in', 'Compared the deadlines in', 'COMPARING'], deadline: ['Looking for the deadline in', 'Looked for the deadline in', 'SEARCHING'], dates: ['Looking for dates in', 'Looked for dates in', 'SEARCHING'], who: ['Looking for who is responsible in', 'Looked for who is responsible in', 'SEARCHING'], sheet: ['Working through the numbers in', 'Worked through the numbers in', 'CALCULATING'], explain: ['Working out an explanation from', 'Worked out an explanation from', 'ANALYSING'] }
  const [now, then, stage] = doing[kind] ?? ['Looking for the answer in', 'Looked for the answer in', 'SEARCHING']; if (files.length) setActivity(`${now} ${it}…`, { type: `files:${kind}`, stage, done: `${then} ${it}` })
  const recalled = await origin(files, `Asked about ${listed(files.map((f) => f.name))}`)
  const out = async (a: A.Answer, f: { kind: Finding['kind']; title: string }, o: { patch?: Partial<DocState>; ids?: string[]; chips?: string[]; worded?: Worded; as?: string } = {}): Promise<Out> => {
    const ids = o.ids ?? files.map((x) => x.id); const body = o.worded?.text ?? a.markdown
    if (a.found || o.worded) await note({ ...f, markdown: body, files: ids }, { focus: a.focus ?? undefined, points: a.points ?? undefined, ...o.patch }); else await patchDocs({ files: [...(state.files ?? []).filter((x) => !ids.includes(x)), ...ids] })
    return good(`${lead(o.as ?? kind, original)}${body}`, { sources: a.sources, recalled, chips: o.chips, engine: o.worded ? 'provider' : 'device', usage: o.worded?.usage, model: o.worded?.model }, { found: a.found })
  }
  /** The provider's wording when it is allowed and works; otherwise what was worked out here, saying why. */
  const best = async (a: A.Answer, task: string, extra = ''): Promise<{ a: A.Answer; worded?: Worded }> => { const w = await word(task, docs, original, extra); if (!w) return { a }; if ('error' in w) return { a: { ...a, markdown: `${a.markdown}\n\n> Answered on this device: ${w.error}` } }; return { a: { ...a, found: true }, worded: w } }
  const short = (f: ChatFile) => f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')

  if (kind === 'compare' || kind === 'which') {
    if (files.length < 2) return sorry('I need two files to compare. Add another one with +, or tell me which one you mean.')
    const ids = files.map((f) => f.id)
    if (kind === 'which') return out(A.whichDeadline(docs, ask.want ?? 'later'), { kind: 'answer', title: `Which has the ${ask.want ?? 'later'} deadline?` }, { patch: { last: 'compare', diffs: state.diffs } })
    if (files.every(isSheet)) return out(S.compareSheets(docs[0], docs[1]), { kind: 'comparison', title: `${short(files[0])} and ${short(files[1])}` }, { patch: { last: 'compare' } })
    if (files.length > 2) {
      const parts: string[] = []; const src: Source[] = []; let last: ReturnType<typeof A.comparison> | null = null
      for (let i = 1; i < docs.length; i++) { const c = A.comparison(docs[i - 1], docs[i]); parts.push(`### ${files[i - 1].name} and ${files[i].name}\n\n${c.markdown}`); src.push(...c.sources); last = c; setPart(i / (docs.length - 1)) }
      return out({ found: true, sources: src, markdown: parts.join('\n\n') }, { kind: 'comparison', title: listed(files.map(short)) }, { patch: { last: 'compare', diffs: { a: ids[ids.length - 2], b: ids[ids.length - 1], list: last!.diffs } } })
    }
    const c = A.comparison(docs[0], docs[1])
    return out(c, { kind: 'comparison', title: `${short(files[0])} and ${short(files[1])}` }, { patch: { last: 'compare', diffs: { a: ids[0], b: ids[1], list: c.diffs } } })
  }
  if (kind === 'cross') {
    const sheet = files.find(isSheet), rest = files.filter((f) => !isSheet(f)); if (!sheet || !rest.length) return sorry('I need a spreadsheet and a document for that. Add the missing one with +.')
    return out(S.crossCheck(doc(sheet), rest.map(doc)), { kind: 'cross', title: `${short(sheet)} against ${listed(rest.map(short))}` })
  }
  if (kind === 'explain') {
    const dl = /\bdeadline|due date\b/i.test(ask.text)
    if (ask.n && !dl && (state.last === 'compare' || /\bdifferen/i.test(ask.text)) && state.diffs) {
      const x = state.diffs.list[ask.n - 1]; if (!x) return good(`I listed ${state.diffs.list.length} difference${state.diffs.list.length === 1 ? '' : 's'}, so there is no number ${ask.n}. Which one should I explain?`)
      return out({ found: true, markdown: A.explainDiff(x), sources: [x.a, x.b].filter((s): s is A.Side => !!s).map((s) => ({ fileId: s.fileId, name: s.name, ref: s.ref, quote: s.text })) }, { kind: 'answer', title: `Difference ${x.n}: ${x.what}` }, { ids: [state.diffs.a, state.diffs.b], patch: { last: 'compare', diffs: state.diffs } })
    }
    const p = ask.n && !dl ? state.points?.[ask.n - 1] : dl ? A.answerDeadline(d).focus : state.focus
    if (ask.n && !dl && !p) return good(state.points?.length ? `My last answer has ${state.points.length} points. Which one should I explain?` : 'Which point do you mean? Tell me a few words from it.')
    const f = p && all.find((x) => x.id === p.fileId)
    if (p && f) { const a = A.explain(doc(f), p); const b = await best(a, 'Explain the marked statement in simple, everyday words, in at most five short sentences.', `STATEMENT\n${p.text}\n\n`); return out(b.a, { kind: 'answer', title: dl ? 'What the deadline means' : cap(shorten(p.text, 60)) }, { worded: b.worded, ids: [f.id], patch: { focus: p, points: state.points } }) }
    ask = { ...ask, kind: 'ask' }
  }
  if (kind === 'summary') {
    const list = files.map((f) => (isSheet(f) ? S.analyseSheet(doc(f), ask.text) : A.summarise(doc(f))))
    const a: A.Answer = files.length === 1 ? list[0] : { found: list.some((x) => x.found), sources: list.flatMap((x) => x.sources), points: list.flatMap((x) => x.points ?? []), focus: list[list.length - 1].focus, markdown: list.map((x, i) => `### ${files[i].name}\n\n${x.markdown}`).join('\n\n') }
    const b = a.found && !files.some(isSheet) ? await best(a, 'Summarise the important points as a short numbered list, with deadlines, amounts and responsible people where the files give them.') : { a }
    // each file keeps its own finding, so a report can give each its own section
    for (const [i, x] of list.entries()) if (files.length > 1 && x.found) await note({ kind: isSheet(files[i]) ? 'sheet' : 'summary', title: short(files[i]), markdown: x.markdown, files: [files[i].id] }, {})
    if (files.length > 1) { await patchDocs({ points: a.points, focus: a.focus, lastText: a.markdown.slice(0, 6000) }); return good(`${lead(kind, original)}${b.worded?.text ?? b.a.markdown}`, { sources: a.sources, recalled, engine: b.worded ? 'provider' : 'device', usage: b.worded?.usage, model: b.worded?.model }) }
    return out(b.a, { kind: isSheet(files[0]) ? 'sheet' : 'summary', title: `${isSheet(files[0]) ? 'Analysis' : 'Summary'} of ${short(files[0])}` }, { worded: b.worded })
  }
  if (kind === 'deadline' || kind === 'dates') {
    if (files.length > 1) return out(A.whichDeadline(docs, 'later'), { kind: 'answer', title: 'Deadlines' })
    if (kind === 'dates') return out(A.allDates(d), { kind: 'answer', title: `Dates in ${short(files[0])}` })
    return out(A.answerDeadline(d), { kind: 'answer', title: `Deadline in ${short(files[0])}` })
  }
  if (kind === 'who') { const f = state.focus && files.some((x) => x.id === state.focus!.fileId) ? state.focus : undefined; const a = A.answerWho(d, f); if (a) return out(a, { kind: 'answer', title: 'Who is responsible' }, { patch: { focus: a.focus ?? f, points: state.points } }) }
  if (files.length === 1 && isSheet(files[0])) {
    const whole = /\banaly[sz]e|breakdown|\btotal\b.*\bhighest\b|\bhighest\b.*\btotal\b/i.test(ask.text); const a = whole ? S.analyseSheet(d, ask.text) : S.askSheet(d, ask.text)
    return out(a, whole ? { kind: 'sheet', title: `Analysis of ${short(files[0])}` } : { kind: 'answer', title: cap(shorten(original, 80)) }, { as: 'any' })
  }
  if (kind === 'sheet' && files.some(isSheet)) { const f = files.find(isSheet)!; return out(S.askSheet(doc(f), ask.text), { kind: 'answer', title: cap(shorten(original, 80)) }, { ids: [f.id], as: 'any' }) }
  const a = A.answer(docs, ask.text); const b = await best(a, 'Answer the question.')
  return out(b.a, { kind: 'answer', title: cap(shorten(original, 80)) }, { worded: b.worded, as: 'any' })
}

/** Everything found so far, from what was really found: one part per file, then what was compared and made. */
async function recap(state: DocState, all: ChatFile[], original: string): Promise<Out> {
  const found = (state.findings ?? []).filter((f) => f.files.some((id) => all.some((x) => x.id === id)))
  const ups = all.filter((f) => f.origin === 'upload' && found.some((x) => x.files.includes(f.id))); const made = all.filter((f) => f.origin === 'generated')
  if (!ups.length && !made.length) return good('We haven’t analysed any files in this chat yet. Add one with + and ask me about it.')
  const lines: string[] = ['**Here is what we have so far.**', '']; const src: Source[] = []
  for (const f of ups) {
    const d = doc(f)
    if (isSheet(f)) { const a = S.analyseSheet(d, 'total expenses'); const [t, h] = [/^(\*\*Total[^\n]+)/m, /^(Highest [^\n]+)/m].map((re) => re.exec(a.markdown)?.[1]); lines.push(`- **${f.name}**: ${[t, h].filter(Boolean).join(' ') || shorten(a.markdown, 200)}`); src.push(...a.sources.slice(0, 1)); continue }
    const dl = A.deadlines(d.content)[0]; const who = dl && A.answerWho(d, A.answerDeadline(d).focus); const top = A.keySentences(d.content, 1)[0]; const p = who && /^\*\*(.+?)\*\*/.exec(who.markdown)?.[1]
    lines.push(`- **${f.name}**: ${top ? plainText(top.text) : 'no readable text'}${dl ? ` Main deadline: **${longDate(dl.date)}** *(${dl.s.ref})*${p ? `, ${p} is responsible` : ''}.` : ''}`)
    if (dl) src.push({ fileId: f.id, name: f.name, ref: dl.s.ref, quote: dl.s.text })
  }
  const df = state.diffs; const [fa, fb] = [df?.a, df?.b].map((id) => all.find((x) => x.id === id))
  if (df && fa && fb) lines.push(`- **Compared** ${fa.name} with ${fb.name}: ${df.list.length} differences. ${df.list.filter((x) => x.values?.length).map((x) => x.values!.map((v) => `${v.from} → ${v.to}`).join(', ')).join('; ')}${df.list.some((x) => x.values?.length) ? '.' : ''}`)
  const cross = [...found].reverse().find((x) => x.kind === 'cross'); if (cross) { const gaps = [...cross.markdown.matchAll(/^\d+\. \*\*(.+?)\*\*:/gm)].map((m) => m[1].toLowerCase()); lines.push(`- **Checked the spreadsheet against the documents**: ${gaps.length ? `figures compared for ${listed([...new Set(gaps)])}.` : 'no figures could be matched.'}`) }
  for (const f of made) lines.push(`- **Created** ${f.name} (${FORMAT_NAME[f.format ?? 'txt']}, version ${f.version ?? 1})${f.spec?.markdown ? `, with ${listed([...f.spec.markdown.matchAll(/^## (.+)$/gm)].map((m) => m[1]).slice(0, 9))}` : ''}.`)
  const markdown = lines.join('\n'); await note({ kind: 'recap', title: 'Everything so far', markdown, files: ups.map((f) => f.id) }, { focus: state.focus, points: state.points })
  return good(`${lead('summary', original)}${markdown}`, { sources: src, engine: 'device' })
}

/** Looks in earlier chats. Never picks one silently when several fit. */
async function recall(ask: Ask, original: string, state: DocState): Promise<Out> {
  if (!useApp.getState().settings.chatRecall) return good('Looking in earlier chats is switched off. You can turn it on in Settings → Assistant, or add the file here with +.')
  const here = conv(); const out = new Set((here && !here.startsWith('temp-') ? (await getConversation(here))?.excluded : undefined) ?? [])
  setActivity('Looking in your earlier chats…')
  const chats = (await listConversations()).filter((c) => c.id !== here && !out.has(`conv:${c.id}`)); const ids = new Set(chats.map((c) => c.id))
  const all = (await allFiles()).filter((f) => f.conversationId !== here && ids.has(f.conversationId) && f.status === 'ready' && f.content && !out.has(`file:${f.id}`) && (f.messageId || f.origin === 'generated'))
  const uniq = [...new Map(all.map((f) => [f.hash, f])).values()]
  let hits = named(ask.text, uniq)
  if (!hits.length && isThing(ask.text)) {
    const pool = byKind(ask.text, uniq.some((f) => f.origin === 'upload') && !/\b(?:you|we) (?:made|created|wrote)\b/i.test(ask.text) ? uniq.filter((f) => f.origin === 'upload') : uniq) ?? []
    const said = /\breports?\b/i.test(ask.text) ? pool.filter((f) => /report/i.test(f.name) || /report/i.test(A.titleOf(f.content!) ?? '')) : pool; hits = said.length ? said : pool
    // words about the subject narrow it down: "the previous warehouse report"
    const topic = keywords(ask.text.replace(/\b(?:previous|earlier|last|past|other|old|reports?|documents?|files?|pdfs?|deadlines?|dates?|summar\w*|compare|responsib\w*|chats?|conversations?)\b/gi, ' ')); if (topic.length) { const near = hits.filter((f) => { const k = new Set(keywords(`${f.name} ${f.content!.blocks.map((b) => b.text).join(' ')}`)); return topic.every((w) => k.has(w)) }); if (near.length) hits = near }
  }
  const at = (f: ChatFile) => `${f.name}, from “${chats.find((c) => c.id === f.conversationId)?.title}”`
  if (hits.length > 1 && !(ask.kind === 'compare' && hits.length === 2)) return which(original, hits, `I found ${hits.length} files in your earlier chats that this could be about. Which one do you mean?`)
  if (hits.length) {
    const wanted = { ...ask, kind: ask.kind === 'ask' && /deadline/i.test(ask.text) ? 'deadline' as const : ask.kind }; const files = [...hits].reverse(); const r = await reply(wanted, files, files, state, original)
    return { ...r, message: `From an earlier chat (${files.map(at).join('; ')}):\n\n${r.message}` }
  }
  // no file: what was said
  const q = keywords(ask.text.replace(/\b(?:previous|earlier|last|past|discuss\w*|talk\w*|chats?|conversations?|said|say|about|yesterday)\b/gi, ' ')); const found: { c: (typeof chats)[number]; text: string; id: string; n: number }[] = []
  if (q.length) for (const [i, c] of chats.slice(0, 200).entries()) { if (i % 10 === 0) setPart(i / Math.min(200, chats.length)); for (const m of await listMessages(c.id)) { const k = new Set(keywords(m.text)); const n = q.filter((w) => k.has(w)).length / q.length; if (n >= 0.6) found.push({ c, text: m.text, id: m.id, n: n + (m.role === 'assistant' ? 0.1 : 0) }) } }
  setPart(null)
  const top = found.sort((a, b) => b.n - a.n || b.c.updatedAt - a.c.updatedAt).filter((x, i, l) => l.findIndex((y) => y.c.id === x.c.id) === i).slice(0, 3)
  if (!top.length) return good(uniq.length ? `I couldn’t tell which earlier file or chat you mean. Your earlier chats have ${listed(uniq.slice(0, 5).map((f) => f.name))}.` : 'I couldn’t find anything about that in your earlier chats on this device. If it’s in a file, add it here with +.')
  return good(`From your earlier chats:\n\n${top.map((x) => `**${x.c.title}** (${new Date(x.c.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })})\n\n> ${shorten(plainText(x.text).replace(/\s+/g, ' '), 300)}`).join('\n\n')}`, { recalled: top.map((x) => ({ conversationId: x.c.id, messageId: x.id, title: x.c.title, why: `It mentions ${listed(q.slice(0, 4))}` })), engine: 'device' })
}

export async function answerAsk(request: string, sent: string[] = [], chosen?: string[]): Promise<Out> {
  const state = await stateNow(); const all = await usable(state); let ask = readAsk(request)
  const problems = useFiles.getState().files.filter((f) => sent.includes(f.id) && f.status === 'failed'); const bad = problems.map((f) => `**${f.name}** wasn’t read: ${f.error}`).join('\n\n')
  if (sent.length && problems.length === sent.length) return sorry(bad)
  const withBad = (o: Out): Out => (bad ? { ...o, message: `${o.message}\n\n> ${bad.replace(/\n+/g, '\n> ')}` } : o)
  if (chosen) { const files = (await Promise.all(chosen.map(getFile))).filter((f): f is ChatFile => !!f?.content); if (!files.length) return sorry('That file isn’t on this device any more.'); if (ask.kind === 'compare' && files.length < 2) { const rest = all.filter((f) => f.id !== files[0].id && f.origin === 'upload'); if (rest.length) files.unshift(rest[rest.length - 1]) } return reply(ask, files, [...all, ...files], state, request) }
  if (ask.kind === 'recap') return recap(state, all, request)
  if (ask.kind === 'shorter') return shorter(state)
  // sent without a question, or with one that only makes sense as "read this"
  if (sent.length && (!request.trim() || bareAsk(request) || (ask.kind === 'ask' && !/\?|^(?:who|what|when|where|why|how|which|is|are|does|do)\b/i.test(ask.text) && words(ask.text).length <= 6))) ask = { ...ask, kind: 'summary' }
  const mine = all.filter((f) => f.origin === 'upload')
  if (!sent.length && !named(ask.text, all).length && wantsPast(ask.text) && mine.filter((f) => f.conversationId === conv()).length < (ask.kind === 'compare' ? 2 : 1)) { const r = await recall(ask, request, state); return ask.kind === 'compare' && !r.reply?.chips && mine.length && !r.reply?.recalled?.length ? sorry('There’s only one file here, and I found no earlier one to compare it with. Add the other file with +.') : r }
  if (!all.length) return recallOrAsk(ask, request, state)

  if (ask.kind === 'compare' || ask.kind === 'which') {
    const by = named(ask.text, all); let pair = by.length >= 2 ? by : []
    if (!pair.length) {
      const docs = mine.filter((f) => !isSheet(f) || mine.every(isSheet)); const fresh = all.filter((f) => sent.includes(f.id)); const cur = by[0] ?? fresh[fresh.length - 1] ?? all.find((f) => f.id === state.files?.[state.files.length - 1] && docs.includes(f)) ?? docs[docs.length - 1]
      if (ask.kind === 'which' && state.diffs) pair = [state.diffs.a, state.diffs.b].map((id) => all.find((f) => f.id === id)).filter((f): f is ChatFile => !!f)
      if (pair.length < 2) { if (fresh.length >= 2) pair = fresh; else if (/\b(?:all|every)\b/i.test(ask.text) || (ask.kind === 'which' && docs.length > 2)) pair = docs; else { const same = docs.filter((f) => f !== cur); const before = same.filter((f) => f.at < (cur?.at ?? 0)); const other = before[before.length - 1] ?? same[same.length - 1]; pair = cur && other ? [cur, other].sort((x, y) => x.at - y.at) : cur ? [cur] : [] } }
    }
    return withBad(await reply(ask, pair, all, state, request))
  }
  if (ask.kind === 'cross') {
    const sheets = mine.filter(isSheet), rest = mine.filter((f) => !isSheet(f) && f.kind !== 'image'); if (!sheets.length || !rest.length) return withBad(await reply({ ...ask, kind: 'compare' }, mine, all, state, request))
    const by = named(ask.text, rest); const cur = [...(state.files ?? [])].reverse().map((id) => sheets.find((f) => f.id === id)).find(Boolean) ?? sheets[sheets.length - 1]
    return withBad(await reply(ask, [cur, ...(by.length ? by : rest)], all, state, request))
  }
  // "could you explain?" with nothing in particular being talked about yet means the whole file
  if (ask.kind === 'explain' && bareAsk(request) && !state.focus && !state.diffs) ask = { ...ask, kind: 'summary' }
  if (ask.kind === 'explain' && !sent.length && (state.diffs || state.focus) && !named(ask.text, all).length) { const f = all.find((x) => x.id === state.focus?.fileId) ?? all.find((x) => x.id === state.files?.[state.files.length - 1]) ?? all[all.length - 1]; return reply(ask, [f], all, state, request) }
  if (ask.kind === 'sheet' && !sent.length) { const s = mine.filter(isSheet); if (s.length) { const t = target(ask.text, s, state, []); return t.unsure ? which(request, t.files) : reply(ask, t.files, all, state, request) } }
  if (ask.kind === 'ask' && !sent.length && !isThing(ask.text) && !named(ask.text, all).length) {
    // an open question is put to every file here, the current one first
    const docs = mine.length ? mine : all; const top = A.search(docs.map(doc), ask.text)[0]; const cur = docs.find((f) => f.id === state.files?.[state.files.length - 1]); const f = cur && A.answer([doc(cur)], ask.text).found ? cur : docs.find((x) => x.id === top?.d.id) ?? cur ?? docs[docs.length - 1]; return reply(ask, [f], all, state, request)
  }
  const t = target(ask.text, all, state, sent); if (!t.files.length) return recallOrAsk(ask, request, state)
  if (t.unsure) return which(request, t.files)
  return withBad(await reply(ask, t.files, all, state, request))
}
const recallOrAsk = async (ask: Ask, request: string, state: DocState): Promise<Out> => (wantsPast(ask.text) ? recall(ask, request, state) : good('There’s no file in this chat that fits. Add it with + (PDF, Word, Excel, CSV, PowerPoint, text or a picture) and I’ll read it.'))

async function shorter(state: DocState): Promise<Out> {
  const t = state.lastText; if (!t) return good('There’s nothing to shorten yet.')
  const parts = t.split('\n').filter((l) => l.trim() && !/^(?:>|\||#)/.test(l)); const items = parts.filter((l) => /^(?:\d+\.|-) /.test(l)); const intro = parts.filter((l) => !/^(?:\d+\.|-) /.test(l))
  const body = items.length > 3 ? `${items.slice(0, 3).map((l) => l.replace(/^\d+\./, '-')).join('\n')}${intro.find((l) => /^\*\*Main deadline/.test(l)) ? `\n\n${intro.find((l) => /^\*\*Main deadline/.test(l))}` : ''}` : (intro[0] ?? items[0] ?? shorten(t, 160))
  await patchDocs({ lastText: body }); return good(body, { engine: 'device' })
}

// ---------------------------------------------------------------- making files
const known = (state: DocState, all: ChatFile[]): Known => { const ids = new Set(all.map((f) => f.id)); const [a, b] = [state.diffs?.a, state.diffs?.b].map((id) => all.find((f) => f.id === id)); return { files: all.filter((f) => f.origin === 'upload').map((f) => ({ id: f.id, name: f.name })), findings: (state.findings ?? []).filter((f) => f.files.length > 0 && f.files.every((id) => ids.has(id))), diffs: a && b && state.diffs ? { a: a.name, b: b.name, list: state.diffs.list } : undefined } }

export async function store(spec: Spec, format: Format, old?: ChatFile, noteText = 'Created', final = false): Promise<ChatFile> {
  setActivity(`${old ? 'Writing the new version of' : 'Creating'} your ${FORMAT_NAME[format]} “${shorten(spec.title, 38)}”…`, { type: 'make_file', stage: 'CREATING', done: `Made ${fileName(spec.title, format)}` })
  const blob = await render(spec, format, (p) => setPart(p)); setPart(null); const hash = await hashOf(await blob.arrayBuffer()); const now = Date.now(); const version = (old?.version ?? 0) + 1
  const content = spec.markdown ? readText(spec.markdown, true) : sheetContent(asSheets(spec))
  const f: ChatFile = { id: old?.id ?? newId(), conversationId: old?.conversationId ?? conv() ?? '', messageId: old?.messageId, ...(ownerNow() ? { owner: ownerNow() } : {}), origin: 'generated', name: fileName(spec.title, format), mime: blob.type, size: blob.size, kind: format, hash, status: 'ready', content, at: old?.at ?? now, updatedAt: now, format, spec, version, final, versions: [...(old?.versions ?? []), { v: version, at: now, note: noteText, spec }].slice(-20) }
  await save(f, blob); await patchDocs({ artifact: f.id, last: 'artifact', need: undefined, choose: undefined }); return f
}
/** The file is really there and opens: checked before anyone is told it was made. */
export const exists = async (id: string) => { const f = await getFile(id); const b = f && (await blobOf(f)); return !!b && b.size === f!.size && b.size > 0 }
const madeText = (f: ChatFile, extra = '') => `I created **${f.name}** (${FORMAT_NAME[f.format!]}, version ${f.version}).${extra}`
const latestMade = (state: DocState, all: ChatFile[]) => all.find((f) => f.id === state.artifact) ?? [...all].reverse().find((f) => f.origin === 'generated')

export async function create(request: string, given: { title?: string; content?: string; format?: Format } = {}): Promise<Out> {
  const state = await stateNow(); const all = await usable(state); const ask = readAsk(request); const t = ask.text; const k = known(state, all); const old = latestMade(state, all)
  let format = given.format ?? ask.format; const done = async (f: ChatFile, extra = ''): Promise<Out> => good(`${lead('create', request)}${madeText(f, extra)}`, { files: [f.id], chips: f.spec?.markdown ? ['Add an introduction', 'Change the title', 'Make it shorter'] : ['Change the title'] }, { id: f.id })
  const text = given.content ?? /(?:\bwith (?:the )?(?:text|content)|\bsaying|\bthat says|\bcontaining the text)\s*:?\s*[“"]?([\s\S]{2,}?)[”"]?$/i.exec(request)?.[1] ?? /^[^:\n]{4,80}:\s*([\s\S]{8,})$/.exec(request)?.[1]
  const name = given.title ?? /\b(?:called|titled|named)\s+[“"']?([^”"'\n:]{2,80}?)[”"']?(?:\s+(?:with|containing|that|saying)\b|[.:]|$)/i.exec(request)?.[1]; const topic = /\babout\s+(?:my |the |our )?(.{2,60}?)[.!?]*$/i.exec(t)?.[1]
  const title = (d: string) => cap((name ?? topic ?? d).trim())
  if (text) { const md = /^#\s/m.test(text) ? text : `# ${title('Document')}\n\n${text.trim()}`; return done(await store({ title: title('Document'), markdown: md }, format ?? 'docx')) }
  if (/\b(?:sample|example|dummy|demo|test) (?:\w+ ){0,2}(?:data|expenses?|spreadsheet|table|rows)\b/i.test(t)) { const s = sampleExpenses(); return done(await store(s, format && TABLES.includes(format) ? format : format ?? 'xlsx'), ' The rows are made-up sample data, as you asked, not real expenses.') }
  const same = /\bsame (?:data|content|information|thing|table)\b|\b(?:this|that|it|the (?:document|report|file|spreadsheet))\b.{0,12}\b(?:as|to|into|in)\b|^(?:export|convert|save|turn|download)\b/i.test(t)
  if (same && old?.spec) {
    const f = format ?? old.format!; if (TABLES.includes(f) && !asSheets(old.spec).length) return sorry(`${old.name} has no table, so there is nothing to put in ${f === 'csv' ? 'a CSV file' : 'a spreadsheet'}.`)
    const n = await store(old.spec, f, undefined, `Made from ${old.name}`); return done(n, ` It has the same content as ${old.name}.`)
  }
  const about = topic ? k.findings.filter((x) => keywords(topic).every((w) => keywords(`${x.title} ${x.markdown}`).includes(w))) : k.findings
  if (/\b(?:this|that|it|above)\b/i.test(t) && !/\b(?:findings|analysis|report)\b/i.test(t)) {
    if (old?.spec && state.last === 'artifact') return done(await store(old.spec, format ?? old.format!, undefined, `Made from ${old.name}`), ` It has the same content as ${old.name}.`)
    const last = k.findings[k.findings.length - 1]; if (last) { const s = buildReport(title(last.title), { ...k, findings: [last], diffs: last.kind === 'comparison' ? k.diffs : undefined }); return done(await store(s, format ?? 'pdf')) }
    const said = (await loadContext()).lastReply; if (said) return done(await store({ title: title('Answer from Bobo'), markdown: `# ${title('Answer from Bobo')}\n\n${said}` }, format ?? 'pdf'))
  }
  const report = /\breport|findings|analysis|summary\b/i.test(t)
  if (about.length && (report || topic || /\b(?:our|we)\b/i.test(t))) {
    if (format && TABLES.includes(format)) { const f = about.find((x) => x.kind === 'sheet'); const src = f && all.find((x) => x.id === f.files[0]); if (src?.content?.sheets) return done(await store({ title: title(`${src.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ')} copy`), sheets: src.content.sheets }, format)) }
    const kk = { ...k, findings: about }; setActivity(`Organising ${about.length} finding${about.length === 1 ? '' : 's'} from this chat into your ${report ? 'report' : 'document'}…`, { type: 'organise', stage: 'WRITING', done: `Organised ${about.length} finding${about.length === 1 ? '' : 's'} from this chat` }); const s = buildReport(name || topic ? title('') : reportTitle(kk), kk); return done(await store(s, format ?? 'pdf'), ` It covers ${listed([...s.markdown!.matchAll(/^## (.+)$/gm)].map((m) => m[1]))}.`)
  }
  if (format && TABLES.includes(format)) { if (old?.spec && asSheets(old.spec).length) return done(await store(old.spec, format, undefined, `Made from ${old.name}`), ` It has the same table as ${old.name}.`); return good(`What should the ${format === 'csv' ? 'CSV file' : 'spreadsheet'} hold? Tell me the columns and rows, or say “sample expense data” for an example.`, { chips: ['Create a spreadsheet with sample expense data'] }) }
  format ??= report ? 'pdf' : 'docx'; const f = await store(outline(title(format === 'pptx' ? 'Presentation' : report ? 'Report' : 'Document')), format)
  return done(f, ' You haven’t told me what it should say, so it is an outline: headings, with a note in square brackets where your text goes. Tell me the details, for example “Add an introduction: …”, and I’ll fill it in.')
}

export async function change(request: string): Promise<Out> {
  const state = await stateNow(); const all = await usable(state); const f = named(request, all).find((x) => x.origin === 'generated') ?? latestMade(state, all)
  if (!f?.spec) return good('There’s no document here that I made. Ask me to create one first, for example “Create a report from our analysis”. I don’t change the files you upload.')
  // "need another colour", "make it blue"
  const colour = colourAsk(request)
  if (colour) {
    if (['csv', 'md', 'txt'].includes(f.format!)) return good(`${f.name} is a ${FORMAT_NAME[f.format!]}, and that kind of file can’t hold colours. I can make it as an Excel, Word, PowerPoint or PDF file instead.`)
    if (!colour.to && !/\b(?:another|other|different|change|new|next|some|better|good|vera|maathu|maatru)\b|வேறு|மாற்று/i.test(request)) return good(`Which colour would you like for ${f.name}? I can use ${listed(COLOURS.map((c) => c.name))}.`, { chips: ['Blue colour', 'Green colour', 'Another colour'] })
    const c = colour.to ? COLOURS.find((x) => x.id === colour.to)! : nextColour(f.spec, (f.versions ?? []).map((v) => v.spec.colour)); if (c === colourOf(f.spec)) return good(`${f.name} is already ${c.name}. I can use ${listed(COLOURS.filter((x) => x !== c).map((x) => x.name))}.`, { chips: ['Another colour'] })
    const n = await store({ ...f.spec, colour: c.id }, f.format!, f, `Changed the colour to ${c.name}`)
    return good(`Updated **${n.name}** to version ${n.version}: it is ${c.name} now instead of ${colourOf(f.spec).name}. ${f.spec.sheets ? 'The header row changed colour; the data is the same.' : 'Headings and table headers changed colour; the text is the same.'}`, { files: [n.id], chips: ['Another colour', ...COLOURS.filter((x) => x !== c && ['blue', 'green', 'purple'].includes(x.id)).slice(0, 2).map((x) => `Make it ${x.name}`)] }, { id: n.id })
  }
  const ask = readAsk(request); const final = /\bfinal(?:i[sz]e)?\b/i.test(ask.text)
  if (final && f.spec.markdown && hasGaps(f.spec.markdown)) { const gaps = [...f.spec.markdown.matchAll(/^## (.+)\n+\[/gm)].map((m) => m[1]); return good(`${f.name} still has empty parts: ${listed(gaps)}. Tell me what they should say, or ask me to remove them, and I’ll make the final version.`, { chips: gaps.map((g) => `Remove the ${g} section`).slice(0, 3) }) }
  const r = revise(f.spec, /[\u0b80-\u0bff]/.test(request) || ask.text !== request.trim() ? ask.text : request, known(state, all)); const to = ask.format && /\b(?:as|to|into|in)\b/i.test(ask.text) ? ask.format : undefined
  if (r && 'ask' in r) { await patchDocs({ need: { artifact: f.id, want: r.want, about: r.about, at: Date.now() }, artifact: f.id }); return good(r.ask) }
  if (!r && !to) return good(`I’m not sure what to change in ${f.name}. You can say “add a conclusion”, “change the title to …”, “remove the second section” or “change the introduction: …”.`)
  const did = r ? r.did : [`saved it as ${FORMAT_NAME[to!]}`]; const n = await store(r ? r.spec : f.spec, to ?? f.format!, f, cap(did.join(', ')), final)
  return good(`Updated **${n.name}** to version ${n.version}${final ? ', the final version' : ''}: I ${listed(did)}.`, { files: [n.id], chips: final ? undefined : ['Generate the final version'] }, { id: n.id })
}
/** The answer to "What should the title be?" */
export async function fill(value: string): Promise<Out> {
  const { need } = await stateNow(); const f = need && (await getFile(need.artifact)); if (!need || !f?.spec) return sorry('That document isn’t here any more.')
  const v = value.trim().replace(/^[“"']|[”"']$/g, ''); if (need.want === 'text' && !need.about) return change(`Correct section ${v}`)
  const spec = need.want === 'title' ? { ...f.spec, title: cap(v.replace(/[.]$/, '')), markdown: f.spec.markdown?.replace(/^# .*$/m, `# ${cap(v.replace(/[.]$/, ''))}`) } : setSection(f.spec, need.about!, v)
  const did = need.want === 'title' ? `changed the title to “${spec.title}”` : `wrote “${need.about}”`; const n = await store(spec, f.format!, f, cap(did)); return good(`Updated **${n.name}** to version ${n.version}: I ${did}.`, { files: [n.id], chips: ['Generate the final version'] }, { id: n.id })
}
export async function restore(id: string, v: number): Promise<ChatFile | null> { const f = await getFile(id); const old = f?.versions?.find((x) => x.v === v); return f && old ? store(old.spec, f.format!, f, `Went back to version ${v}`) : null }

export async function listing(): Promise<Out> {
  const id = conv(); const files = id ? await filesOf(id).then((l) => (l.length ? l : useFiles.getState().files)) : []; const ex = new Set((id && (await getConversation(id))?.excluded) || [])
  if (!files.length) return good('There are no files in this chat yet. Add one with +.')
  return good(`This chat has ${files.length} file${files.length === 1 ? '' : 's'}:\n\n${mdTable(['File', 'From', 'Status'], files.map((f) => [f.name, f.origin === 'upload' ? 'You' : `Made here, version ${f.version}`, f.status === 'ready' ? (ex.has(`file:${f.id}`) ? 'Read, but taken out of the context' : 'Read') : f.status === 'reading' ? 'Still reading' : `Not read: ${f.error}`]))}`, { files: files.filter((f) => f.origin === 'generated').map((f) => f.id) })
}
export { latest, formatIn }
