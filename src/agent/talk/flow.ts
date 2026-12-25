/** Answers messages that lean on the conversation. A configured AI provider words them, given the same state; without one Bobo uses what it said and what it knows. */
import { plainText } from '@/lib/markdown'
import type { ChatMessage } from '@/db/types'
import type { AgentContext } from '../context'
import type { Reply } from '../dialogue'
import { detectLang } from '../nlp/thanglish'
import { factsOf, featureById, type Feature, type Good } from './features'
import { setActivity } from '../activity'
import { short } from '../narrator'
import { read, RETRY, type Ask, type Aspect } from './resolve'
import { keyOf, type Talk, type TalkList, type Topic } from './state'

export interface Deps {
  /** Asks the provider. Null when none may be used. */ llm: (text: string, hint: string) => Promise<Reply | null>
  search: (query: string) => Promise<Reply>
  /** Handles an earlier message once more. */ again: (text: string, files?: string[]) => Promise<Reply>
  messages: () => Promise<ChatMessage[]>
  /** Some rule of the app claims this message. */ command: (text: string) => boolean
}
/** Going through a list point by point. */
const BACK = /\b(?:previous|before that|munnadi)\b|முந்தைய/i, STEP = /\b(?:previous|next) (?:one|point|item)?\b|\b(?:continue|go on|carry on|keep going|thodar)\b|தொடர|முந்தைய|அடுத்த/i
/** Every word of an answer like "music" belongs to that choice. */
const means = (text: string, t: Topic) => { const w = text.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu) ?? []; return w.length > 0 && w.every((x) => t.title.toLowerCase().includes(x)) }
const first = (t: string, n = 1) => plainText(t).replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).slice(0, n).join(' ')
const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const say = (text: string, topic: Topic | undefined, x: Partial<Reply> = {}): Reply => ({ text, source: topic ? 'knowledge' : 'local', ok: true, topic, ...x })
const WHOLE: Aspect[] = ['good', 'bad', 'free', 'offline', 'private', 'compare']
const WORD: Partial<Record<Aspect, string>> = { good: 'its advantages', bad: 'its disadvantages', example: 'an example', free: 'what it costs', offline: 'using it offline', private: 'its privacy', how: 'how it works', why: 'why it matters', more: 'anything further' }
const QUERY: Partial<Record<Aspect, string>> = { good: ' advantages', bad: ' disadvantages', example: ' examples', free: ' price', offline: ' offline', private: ' privacy' }
const LEAD: Partial<Record<Aspect, string>> = { good: 'Idhoda advantages:', bad: 'Idhula konjam limits irukku:', example: 'Oru example:', free: 'Free-a nu kettinga:', offline: 'Offline pathi:', simple: 'Simple-a sonna:', short: 'Short-a sonna:', what: 'Idhu dhaan:', why: 'Yen na:', how: 'Eppadi na:', more: 'Innum konjam:' }
const numbered = (l: string[]) => l.map((x, i) => `${i + 1}. ${x}`).join('\n')

function aboutPoint(g: Good, n: number, a: Aspect | undefined): string {
  switch (a) {
    case 'example': return `An example of **${low(g.name)}**: ${g.example}`
    case 'why': return `“${g.name}” matters because ${g.why}.`
    case 'simple': return `Simply put: ${first(g.text)} For instance: ${g.example}`
    case 'short': return `**${g.name}**: ${first(g.text)}`
    default: return `Number ${n} is **${g.name}**. ${g.text}\n\nIt matters because ${g.why}. For example: ${g.example}`
  }
}
function aboutFeature(f: Feature, a: Aspect, ask: Ask, talk?: Talk): string {
  const was = talk?.topic?.id === f.id ? talk.aspect : undefined; const said = talk?.answer ?? ''
  switch (a) {
    case 'good': { const n = ask.count ?? f.good.length; return `${n > f.good.length ? `I know ${f.good.length} advantages of ${f.title}` : `The ${ask.count ? `${ask.count} ` : ''}main advantages of ${f.title}`}:\n\n${numbered(f.good.slice(0, n).map((g) => `**${g.name}**: ${g.text}`))}` }
    case 'bad': return `${f.title} has these limits:\n\n${numbered(f.limits)}`
    case 'example': return `Here is an example of ${f.title}: ${f.example}`
    case 'free': return f.free
    case 'offline': return f.offline
    case 'private': return f.private
    case 'how': return f.how
    case 'why': { if ((was === 'free' || was === 'offline' || was === 'private') && first(said) !== said) return plainText(said).split(/(?<=[.!?])\s+/).slice(1).join(' '); return `${f.title} matters because ${f.good[0].why}, and because ${f.good[1].why}.` }
    case 'simple': return was === 'good' ? `In simple words, ${f.title} is good because:\n\n${numbered(f.good.map((g) => g.name))}` : was && ['free', 'offline', 'private', 'bad'].includes(was) ? `In simple words: ${first(was === 'bad' ? f.limits[0] : f[was as 'free'], 2)}` : `In simple words: ${f.simple}`
    case 'short': return was === 'good' ? `In short: ${f.good.map((g) => low(g.name)).join('; ')}.` : was && ['free', 'offline', 'private'].includes(was) ? first(f[was as 'free']) : first(f.what)
    case 'more': { const done = new Set(talk?.covered[f.id] ?? []); const next = (['how', 'example', 'good', 'bad', 'offline', 'private'] as Aspect[]).find((x) => !done.has(x)); return next ? `${next === 'how' ? 'How you use it: ' : ''}${aboutFeature(f, next, ask, talk)}` : `That is everything I know about ${f.title}. Ask me about any part of it again.` }
    default: return f.what
  }
}
function inTamil(f: Feature, a: Aspect): string | undefined {
  const t = f.ta; if (!t) return undefined
  return a === 'good' || a === 'why' ? `${f.title}-இன் நன்மைகள்:\n\n${numbered(t.good)}` : a === 'bad' ? t.limits : a === 'example' ? t.example : a === 'free' ? t.free : a === 'offline' ? t.offline : t.what
}
const chips = (a: Aspect) => (['good', 'example', 'offline', 'free'] as Aspect[]).filter((x) => x !== a).slice(0, 3).map((x) => ({ good: 'What are its advantages?', example: 'Give me an example', offline: 'Does it work offline?', free: 'Is it free?' })[x as 'good'])

/** The list a number points into: the last one, unless the message names a subject, or says "advantage" when the last list was of limits. */
function listFor(ask: Ask, talk: Talk, f?: Feature): TalkList | undefined {
  const kind = /\b(?:dis-?advantage|drawback|limit|limitation|con|downside)s?\b|குறை/i.test(ask.text) ? 'disadvantages' : /\b(?:advantage|benefit|pro|strength)s?\b|நன்மை/i.test(ask.text) ? 'advantages' : ''; const about = ask.topic?.title ?? talk.topic?.title ?? ''
  if (!kind && !ask.topic) return talk.lists[talk.lists.length - 1]
  const hit = [...talk.lists].reverse().find((l) => (!ask.topic || l.about.startsWith(about)) && (!kind || l.about.endsWith(`: ${kind}`))); if (hit) return hit
  return f && kind ? { about: `${f.title}: ${kind}`, items: kind === 'advantages' ? f.good.map((g) => `${g.name}: ${g.text}`) : f.limits } : talk.lists[talk.lists.length - 1]
}
function onDevice(ask: Ask, topic: Topic | undefined, talk: Talk): Reply | null {
  const f = featureById(topic?.id); const a = ask.aspect; const list = listFor(ask, talk, f); const th = !ask.tamil && detectLang(ask.text) !== 'en'; const lead = (t: string) => (th && a && LEAD[a] ? `${LEAD[a]}\n\n${t}` : t)
  // ---- one point of a list that was given
  let item = talk.item; let step = false
  if (ask.n !== undefined) {
    if (!list) return null
    const i = ask.n < 0 ? list.items.length - 1 : ask.n - 1; if (!list.items[i]) return say(`My last list (${list.about}) has ${list.items.length} points. Which one do you mean?`, undefined, { chips: list.items.slice(0, 4).map((_, k) => `Number ${k + 1}`) })
    item = { n: i + 1, text: list.items[i], about: list.about }
  } else if (item && list && STEP.test(ask.text)) {
    const n = item.n + (BACK.test(ask.text) ? -1 : 1); if (!list.items[n - 1]) return say(n < 1 ? 'That was the first point of the list.' : `That was the last of the ${list.items.length} points (${list.about}).`, topic, { item, aspect: talk.aspect })
    item = { n, text: list.items[n - 1], about: list.about }; step = true
  }
  if (item && (ask.n !== undefined || step || !a || !WHOLE.includes(a)) && (ask.n !== undefined || !ask.topic)) {
    const g = f?.good.find((x) => item.text.startsWith(x.name))
    if (f && g) { const i = f.good.indexOf(g); const ta = ask.tamil && f.ta?.good[i]; return say(ta ? `${item.n}. ${ta}.\n\n${aboutPoint(g, item.n, a)}` : lead(aboutPoint(g, item.n, a)), topic, { item, aspect: a }) }
    if (a === 'example' || a === 'why') return { ...say(`Point ${item.n} was “${item.text}”. I gave no ${a === 'why' ? 'reason' : 'example'} for it, and I won’t make one up.`, topic, { item, aspect: a }) }
    return say(a === 'short' || a === 'simple' ? first(item.text) : `Number ${item.n} was: ${item.text}`, topic, { item, aspect: a })
  }
  if (!topic) return null
  if (f && a) { const ta = ask.tamil ? inTamil(f, a) : undefined; return say(ta ?? (ask.tamil && !f.ta ? `இதை என்னால் ஆங்கிலத்தில் மட்டுமே சொல்ல முடியும்:\n\n${aboutFeature(f, a, ask, talk)}` : lead(aboutFeature(f, a, ask, talk))), topic, { aspect: a, chips: chips(a) }) }
  // ---- something I explained without having a full sheet on it
  if ((a === 'simple' || a === 'short') && talk.answer) { const all = plainText(talk.answer.replace(/\n+Source: [\s\S]*$/, '')).trim(); const one = first(all); return say(one.length < all.length - 5 ? `The main point: ${one}` : `That is already the shortest I have on ${topic.title}: ${all}`, topic, { aspect: a }) }
  return null
}

export function compared(ts: Topic[]): string {
  const f = ts.map((t) => featureById(t.id)); const row = (n: string, v: (x: Feature) => string) => `| ${n} | ${f.map((x) => (x ? v(x) : 'I have no notes on this')).join(' | ')} |`
  return `| | ${ts.map((t) => t.title).join(' | ')} |\n|---|${ts.map(() => '---').join('|')}|\n${[row('What it does', (x) => first(x.what)), row('Best thing', (x) => x.good[0].name), row('Offline', (x) => first(x.offline, 1)), row('Main limit', (x) => x.limits[0])].join('\n')}`
}

const stem = (w: string) => w.toLowerCase().replace(/(?:ing|ed|es|s)$/, ''); const stems = (t: string) => new Set(plainText(t).toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2).map(stem))
const ASK_PAST = /\b(?:what|which|when|who|where|how (?:much|many)|do you remember|remind me what|tell me what)\b.*\b(?:i|we|you)\b.*\b(?:say|said|told|tell|mention\w*|decid\w*|chos\w*|choose|agree\w*|discuss\w*|remember)\b|\b(?:earlier|at the (?:start|beginning))\b.*\?|\bnaan (?:enna )?sonn?en\b|நான் (?:என்ன )?சொன்னேன்/i
const RECAP = /\bwhat (?:were|are|was) (?:we|i) (?:talking|discussing|chatting|asking)\b|\b(?:summari[sz]e|recap|sum up) (?:this |our |the )?(?:whole |entire )?(?:chat|conversation|discussion)\b|\bwhat have we (?:discussed|covered|talked)\b|^recap\b|\benna pesin(?:om|ittu)\b|என்ன பேசினோம்/i
/** "What is my …" is answered from what Bobo was asked to remember, and can be made to forget. */
const MINE = /^(?:so |and |then )?(?:what|which|when|who|where|how much)(?:['’]?s| is| are| was| were)? our\b/i

/** Looks for the words in this conversation, and quotes them. */
async function recall(text: string, talk: Talk, d: Deps, sure: boolean): Promise<Reply | null> {
  const skip = stems('what which when who where how much many did say said told tell mention mentioned decide decided earlier before remember remind about the that this our was were have you and for beginning start')
  const want = [...stems(text)].filter((w) => !skip.has(w)); if (!want.length) return null
  const score = (t: string) => { const h = stems(t); return want.filter((w) => h.has(w)).length / want.length }
  const facts = talk.facts.map((t) => ({ t, s: score(t) })).filter((x) => x.s >= (sure ? 0.34 : 0.6)).sort((a, b) => b.s - a.s); if (facts.length) return say(`You said: “${facts[0].t}”`, talk.topic, { aspect: talk.aspect })
  if (!sure) return null
  const ms = (await d.messages()).filter((m) => m.id !== 'welcome' && !m.failed && !(m.role === 'user' && m.text.trim() === text)); const hit = ms.map((m, i) => ({ m, i, s: score(m.text) })).filter((x) => x.s >= 0.5).sort((a, b) => b.s - a.s || b.i - a.i)[0]
  if (!hit) return null
  const line = plainText(hit.m.text).split(/(?<=[.!?])\s+|\n/).filter(Boolean).sort((a, b) => score(b) - score(a))[0]; return say(`${hit.m.role === 'user' ? 'You' : 'I'} said earlier: “${line.slice(0, 300)}”`, talk.topic, { aspect: talk.aspect })
}
function recap(t: Talk): Reply | null {
  if (!t.entities.length && !t.facts.length) return null
  const name: Record<string, string> = { what: 'what it is', good: 'advantages', bad: 'limits', example: 'an example', free: 'cost', offline: 'offline use', private: 'privacy', simple: 'a simpler explanation', short: 'a short version', why: 'why it matters', how: 'how it works', more: 'more detail', compare: 'a comparison' }
  return say([t.entities.length && `So far we talked about:\n\n${t.entities.map((e) => `- **${e.title}**${t.covered[keyOf(e)]?.length ? `: ${t.covered[keyOf(e)].map((x) => name[x] ?? x).join(', ')}` : ''}`).join('\n')}`, t.facts.length && `You told me:\n\n${t.facts.slice(-6).map((x) => `- “${x}”`).join('\n')}`].filter(Boolean).join('\n\n'), t.topic, { aspect: t.aspect })
}

export async function talkFlow(text: string, ctx: AgentContext, d: Deps): Promise<Reply | null> {
  const talk = ctx.talk; const ask0 = read(text, talk)
  // "retry" repeats the last question itself. An action is never repeated this way: that is decided where actions are kept.
  if (RETRY.test(text) && talk?.question && !ctx.pending && !talk.acted && !talk.aside) return d.again(talk.question, talk.sent)
  if (talk?.choose) { const o = talk.choose.options; const pick = o.find((x) => text.toLowerCase().includes(x.title.toLowerCase())) ?? o.find((x) => means(text, x)) ?? (ask0.topic && o.find((x) => keyOf(x) === keyOf(ask0.topic!))) ?? (ask0.n ? o[ask0.n - 1] : undefined); if (pick) { const again = read(talk.choose.text, talk); return answer({ ...again, topic: pick }, pick, { ...talk, topic: pick }, d) } }
  if (talk && RECAP.test(text) && talk.topic?.by !== 'files') { const r = recap(talk); if (r) return (await d.llm(text, '')) ?? r }
  if (talk && !ask0.order && (ASK_PAST.test(text) || MINE.test(text))) { const r = await recall(text, talk, d, ASK_PAST.test(text)); if (r) return r }
  if (ask0.order) return null
  const ask = { ...ask0 }; const named = ask.topic
  // "what about music?", "do the same for chess": the last question, asked of something else
  if (named && talk?.aspect && (ask.aspect === 'same' || (/\b(?:what|how) about\b|\bpathi\b|பற்றி/i.test(text) && (ask.aspect === 'what' || !ask.aspect)))) ask.aspect = talk.aspect === 'compare' ? 'what' : talk.aspect
  if (named && !ask.aspect && /\b(?:back to|return(?:ing)? to|about|continue with|again)\b/i.test(text) && ask.rest.every((w) => /^(?:go|come|back|return|returning|talk|talking|continue|discuss|switch|coming)$/.test(w))) { const seen = talk?.covered[keyOf(named)]; const f = featureById(named.id); return say(seen ? `Back to ${named.title}. ${f ? first(f.what) : ''} What would you like to know next?` : f?.what ?? `Okay, ${named.title}. What would you like to know?`, named, { aspect: 'what', chips: f && chips('what') }) }
  // two subjects side by side
  if (ask.aspect === 'compare' && !ask.rest.length && (ask.topics.length > 1 || (ask.points && talk?.topic?.by !== 'files' && talk?.entities.length))) {
    const others = (talk?.entities ?? []).filter((e) => e.by !== 'files' && !ask.topics.some((x) => keyOf(x) === keyOf(e))); const two = ask.topics.length > 1 ? ask.topics.slice(0, 2) : ask.topics.length === 1 && others.length ? [others[others.length - 1], ask.topics[0]] : others.length === 2 ? others : []
    if (two.length < 2) return say(others.length > 2 ? `Which two should I compare: ${others.map((x) => x.title).join(', ')}?` : `What should I compare ${others[0]?.title ?? 'it'} with?`, talk?.topic, { aspect: talk?.aspect })
    const r = await d.llm(text, two.map((t) => { const f = featureById(t.id); return f ? factsOf(f) : t.title }).join('\n')); return { ...(r?.ok ? r : say(compared(two), two[1])), topic: two[1], aspect: 'compare', both: two }
  }
  // a feature named in full. "My automations" are the person's own, not the feature.
  if (named?.id && ask.aspect && !ask.rest.length && (ask.follow || !/\b(?:my|our)\b/i.test(text) || named.id === 'files')) return answer(ask, named, talk, d)
  if (!talk) return null
  const topic = named ?? talk.topic; const lean = ask.follow || (!!named && !ask.rest.length)
  if (topic?.by === 'files') return null
  // right after something was done or said in passing, "why?" and "more" are about that; "what are its advantages?" still means the subject
  if ((talk.aside || talk.acted) && ask.n === undefined && (ask.aspect === 'more' || ask.aspect === 'why' || !ask.aspect)) return null
  if (ask.aspect === 'same' && !named) return null                 // "do the same" repeats an action, which is decided elsewhere
  if (lean && (ask.aspect || ask.n !== undefined || (talk.item && STEP.test(text)))) {
    // "it", right after two things were compared
    if (talk.both && !named && ask.n === undefined && ask.aspect && ask.points && !/\b(?:both|they|them|their|those|these)\b/i.test(text)) return say(`Do you mean ${talk.both.map((x) => x.title).join(' or ')}?`, undefined, { chips: talk.both.map((x) => x.title), choose: { text, options: talk.both } })
    return answer(ask, topic, talk, d)
  }
  // a new question about the same thing: "can it read scanned pages?"
  if (ask.points && topic && /\?\s*$|^(?:who|what|when|where|why|how|which|is|are|does|do|did|can|could|will|would)\b/i.test(text) && !d.command(text)) {
    const f = featureById(topic.id); const r = await d.llm(text, f ? factsOf(f) : ''); if (r?.ok) return { ...r, topic }
    if (f) { const all = [f.what, f.how, f.offline, f.private, f.free, ...f.limits, ...f.good.map((g) => g.text)].flatMap((x) => x.split(/(?<=[.!?])\s+/)); const want = ask.rest.map(stem).filter((w) => w.length > 2); const best = all.map((s) => ({ s, n: want.filter((w) => [...stems(s)].some((h) => h.startsWith(w) || w.startsWith(h))).length })).sort((a, b) => b.n - a.n)[0]; return best.n && best.n >= want.length / 2 ? say(best.s, topic) : say(`I don’t have that in my notes about ${f.title}, so I won’t guess. I can tell you what it does, its advantages and limits, and how it works offline.`, topic, { chips: chips('what') }) }
    return r
  }
  return null
}
const ABOUT: Partial<Record<Aspect, string>> = { good: 'the advantages of', bad: 'the limits of', example: 'an example of', free: 'the cost of', offline: 'the offline use of', private: 'the privacy of', compare: 'the comparison with', why: 'why it matters:', how: 'how to use', simple: 'a simpler way to explain', short: 'a shorter way to explain', more: 'what else there is about' }
async function answer(ask: Ask, topic: Topic | undefined, talk: Talk | undefined, d: Deps): Promise<Reply | null> {
  if (topic) setActivity(`Looking at ${ask.n !== undefined ? `${ask.n < 0 ? 'the last point' : `point ${ask.n}`} of what I said about` : ABOUT[ask.aspect ?? 'what'] ?? 'what I know about'} ${short(topic.title)}…`, { type: 'conversation', stage: 'ANALYSING', done: `Used what we said about ${short(topic.title)}` })
  const t = talk ?? { entities: [], lists: [], facts: [], covered: {}, turns: 0 }; const f = featureById(topic?.id); const own = onDevice(ask, topic, t)
  const r = await d.llm(ask.text, [f && `Facts about it, the only ones you have:\n${factsOf(f)}`, own?.item && `The user means point ${own.item.n}: ${own.item.text}`, topic && `The user is asking about: ${topic.title}`].filter(Boolean).join('\n'))
  if (r?.ok) return { ...r, topic: topic ?? r.topic, aspect: ask.aspect, item: own?.item }
  if (own) return r ? { ...own, text: `${own.text}\n\n> I couldn’t get a fuller answer just now, so this is from my own notes.` } : own
  if (r || !topic || !ask.aspect) return r
  // nothing of my own to say: offer to look it up, by its real name
  if (ask.aspect === 'what') return d.search(topic.title)
  const s = await d.search(`${topic.title}${QUERY[ask.aspect] ?? ''}`); return { ...s, topic: s.topic ?? topic, text: s.source === 'online' ? s.text : `My own notes on ${topic.title} don’t cover ${WORD[ask.aspect] ?? 'that'}. ${s.text}` }
}
