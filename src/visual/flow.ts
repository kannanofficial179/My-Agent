/** Bobo ⇄ visuals: takes messages a picture would help with, and the short ones that follow ("the third step", "where do I click"). */
import { setActivity } from '@/agent/activity'
import type { AgentContext } from '@/agent/context'
import { ownHowTo } from '@/agent/chatFlow'
import { lookup } from '@/agent/knowledge'
import { patchContext } from '@/agent/context'
import type { Reply } from '@/agent/dialogue'
import { chat, llmEnabled } from '@/agent/llm'
import { turnSignal } from '@/agent/activity'
import { currentPath } from '@/agent/nav'
import { look } from '@/browser/live/provider'
import { call, isLive } from '@/browser/live/client'
import { activeTab, entryOf } from '@/browser/store'
import { hostOf } from '@/browser/url'
import { make } from './engine'
import { followOf, wantOf, type Want } from './intent'
import { appOf } from './screen'
import { findPictures, mayLook } from './sources'
import { webSearchAllowed } from '@/agent/online'
import type { Step, Visual } from './types'

/** The visual being talked about and the step the person is at. */
export interface Showing { v: Visual; at: number }
const FRESH = 60 * 60_000
type Guide = Extract<Visual, { kind: 'guide' }>
export const card = (v: Visual) => ({ kind: 'visual', title: v.title, visual: v })
const reply = (text: string, v?: Visual, o: Partial<Reply> = {}): Reply => ({ text, source: v ? (v.sources.length ? 'online' : 'app') : 'app', ok: true, ...(v ? { cards: [card(v)], topic: { title: v.title, by: v.sources.length ? 'web' as const : 'provider' as const } } : {}), ...o })
export const plainGuide = (v: Guide) => v.steps.map((s, i) => `${i + 1}. ${s.text}`).join('\n')
export const showStep = (v: Guide, at: number) => { void patchContext({ visual: { v: { ...v, at }, at: Date.now() } }) }
const CHIPS: Record<Visual['kind'], string[]> = { guide: ['Next step', 'Make it simpler'], diagram: ['Make it simpler'], compare: [], images: ['Show another example'] }

async function answer(want: Want, extra = ''): Promise<Reply | null> {
  const m = await make(want, extra); if (!m) return null
  if ('ask' in m) return reply(m.ask); if ('trouble' in m) return null
  if (!('visual' in m)) return reply(m.text, undefined, { source: 'online', engine: 'provider' })
  setActivity('Putting the visual together…', { type: 'visual', done: 'Put the visual together' }); await patchContext({ visual: { v: m.visual, at: Date.now() } })
  const v = m.visual, made = v.basis === 'ai', note = v.kind === 'guide' && made ? '\n\nI wrote these steps without an official page to check them against. Names may differ in your version.' : ''
  return reply(`${m.text}${note}`, v, { ...(made || llmEnabled() && v.kind === 'guide' ? { engine: 'provider' as const } : {}), source: v.sources.length || made ? 'online' : 'app', chips: CHIPS[v.kind] })
}
const words = async (q: string): Promise<string | null> => { if (!llmEnabled()) return null; const r = await chat('Explain in plain words, at most five short sentences, in the person’s language. Use only what is given and common knowledge; say so if you are not sure. No headings.', q, fetch.bind(globalThis), { signal: turnSignal(), maxTokens: 500 }); return 'error' in r ? null : r.text.trim() || null }

/** “Where do I click to send this?” on an open live page: a real picture of it, with the real place of the real control. */
async function pointOnPage(text: string): Promise<Reply | null> {
  const m = /^(?:show me |tell me )?(?:exactly )?where (?:to|do i|should i|can i) (?:click|press|tap|find|go)(?: (?:to|for|on|the))*\s*(.*)$|^(?:highlight|circle|mark|point (?:to|at)) (?:the |that )?(.+?)(?: (?:button|link|field|box|menu))?$/i.exec(text.trim().replace(/[?!.]+$/, '')), want = (m?.[1] || m?.[2] || '').trim()
  const t = activeTab(); if (!want || currentPath() !== '/browser' || !isLive() || entryOf(t).kind !== 'page' || t!.view !== 'page') return null
  const { terms } = await import('@/research/engine'), p = await look(t!.id, turnSignal()), w = terms(want), hit = p.elements.map((e) => ({ e, n: w.filter((x) => terms(e.name).includes(x)).length + (e.name.toLowerCase() === want.toLowerCase() ? 2 : 0) })).filter((x) => x.n >= Math.max(1, w.length * .6)).sort((a, b) => b.n - a.n)[0]?.e
  if (!hit) return reply(`I looked at the page and can’t find anything for “${want}”.`, undefined, { ok: false })
  setActivity(`Finding “${hit.name.slice(0, 40)}” on the page…`, { type: 'read_page', done: `Found “${hit.name.slice(0, 40)}”` });
  const { box } = await call<{ box: { x: number; y: number; width: number; height: number } | null }>({ cmd: 'point', tab: t!.id, ref: hit.ref, snap: p.snap }, turnSignal()), shot = await call<{ data: string; url: string; title: string; w: number; h: number }>({ cmd: 'shot', tab: t!.id }, turnSignal()); if (!box) return null
  const host = hostOf(shot.url), v: Visual = { kind: 'images', title: `Where to click on ${host}`, query: want, basis: 'official', sources: [{ url: shot.url, publisher: host, title: shot.title, at: Date.now() }], pictures: [{ url: `data:image/jpeg;base64,${shot.data}`, alt: `${shot.title}, with “${hit.name}” marked`, origin: 'screenshot', w: shot.w, h: shot.h, source: { url: shot.url, publisher: host, title: shot.title, at: Date.now() }, mark: { x: (box.x / shot.w) * 100, y: (box.y / shot.h) * 100, w: (box.width / shot.w) * 100, h: (box.height / shot.h) * 100, label: hit.name.slice(0, 60) } }] }
  return reply(`It is “${hit.name}”, marked in this picture of the page as it is now.`, v, { source: 'app' })
}

/** Steps for something that is not Hobbay: never to be taken for a command to Hobbay, such as “change the font size on Android”. */
export const aboutElsewhere = (text: string) => { const w = wantOf(text); return w?.kind === 'guide' && (!!w.platform || appOf(w.subject) !== 'App') }

export async function visualFlow(text: string, ctx: AgentContext): Promise<Reply | null> {
  const point = await pointOnPage(text).catch(() => null); if (point) return point
  const on = ctx.visual && Date.now() - ctx.visual.at < FRESH ? ctx.visual.v : null, f = on ? followOf(text) : null
  if (on && f) { const r = await follow(on, f, text); if (r) return r }
  const want = wantOf(text); if (!want) return null
  // “how do I add a song” is about Hobbay, which has its own help; “… in Excel” or “… on Android” is not
  if (want.kind === 'guide' && !want.platform && appOf(want.subject) === 'App' && (lookup(text) || ownHowTo(text))) return null
  const got = await answer(want); if (got) return got
  // nothing could be made. If the web was the missing part, say so and ask, as for any lookup.
  if (!webSearchAllowed()) { await patchContext({ offer: { action: 'enableWebSearch', params: { query: want.subject, visual: text }, text: 'Allow web search' } }); return reply(`${want.kind === 'guide' ? 'I can look for the official steps' : want.kind === 'compare' ? 'I can look both up, with pictures,' : 'I can look for a picture'} on the web. Only the words you are asking about would be sent, never your notes or tasks. Allow web search?`, undefined, { chips: ['Yes, allow', 'No thanks'] }) }
  return null
}
async function follow(v: Visual, f: NonNullable<ReturnType<typeof followOf>>, text: string): Promise<Reply | null> {
  if (f.do === 'more' && v.kind === 'images') { const seen = new Set(v.pictures.map((p) => p.url)), more = (await findPictures(v.query, 12)).filter((p) => !seen.has(p.url)).slice(0, 4); if (!more.length) return reply('I found no other picture that is clearly of the same thing.', undefined, { ok: false }); const n: Visual = { ...v, pictures: more, sources: more.flatMap((p) => (p.source ? [p.source] : [])) }; await patchContext({ visual: { v: n, at: Date.now() } }); return reply('Here are some others.', n) }
  if ((f.do === 'simpler' || f.do === 'more') && v.kind === 'diagram' && llmEnabled()) return answer({ kind: 'diagram', subject: v.query }, `${f.do === 'simpler' ? 'Make it simpler than this one, with fewer boxes' : 'Make a different example from this one'}:\n${JSON.stringify(v.diagram).slice(0, 3000)}`)
  if (v.kind !== 'guide') return null
  const last = v.steps.length - 1, show = async (at: number, say?: string, extra: Partial<Reply> = {}): Promise<Reply> => { const n: Guide = { ...v, at }; await patchContext({ visual: { v: n, at: Date.now() } }); const s: Step = v.steps[at]; return reply(say ?? `Step ${at + 1} of ${last + 1}: ${s.text}`, n, { chips: [...(at < last ? ['Next step'] : []), ...(at ? ['Previous step'] : [])], ...extra }) }
  const pick = (k: number) => (k === -1 ? last : k - 1), none = (k: number) => reply(`This guide has ${last + 1} steps, so there is no step ${k}.`, undefined, { ok: false })
  switch (f.do) {
    case 'move': { const at = v.at + f.by; return at > last ? reply('That was the last step. The guide is complete.') : at < 0 ? reply('This is the first step.') : show(at) }
    case 'go': return pick(f.step) >= 0 && pick(f.step) <= last ? show(pick(f.step)) : none(f.step)
    case 'where': { const s = v.steps[v.at], c = s.screen?.controls[s.screen.target]; return show(v.at, c ? `In step ${v.at + 1}, use “${c.label}”${s.screen!.path.length ? `, under ${s.screen!.path.join(' > ')}` : ''}. It is marked in the picture.` : s.picture ? `Step ${v.at + 1}: ${s.text}\nThe picture comes from ${s.picture.source?.publisher ?? 'the source'} and I can’t mark a place in it that I haven’t measured.` : `Step ${v.at + 1}: ${s.text}`) }
    case 'explain': { const at = f.step ? pick(f.step) : v.at; if (at < 0 || at > last) return none(f.step ?? 0); const s = v.steps[at], w = await words(`Guide: ${v.title}${v.platform ? ` (${v.platform})` : ''}\n${plainGuide(v)}\n\nExplain step ${at + 1} in more detail: what it does and why. The person said: ${text}`); return show(at, w ?? `Step ${at + 1}: ${s.text}${s.expect ? `\nAfter it: ${s.expect}` : ''}${s.warn ? `\nTake care: ${s.warn}` : ''}`, w ? { engine: 'provider', source: 'online' } : {}) }
    case 'after': { const s = v.steps[v.at]; const say = s.expect ?? await words(`Guide: ${v.title}\n${plainGuide(v)}\n\nWhat happens right after step ${v.at + 1} (“${s.text}”)?`); return show(v.at, say ? `After step ${v.at + 1}: ${say}` : v.at < last ? `The guide goes on with: ${v.steps[v.at + 1].text}` : 'That was the last step, so the job is done.') }
    case 'all': return show(0, `${v.title}, all ${last + 1} steps:\n${plainGuide(v)}`)
    case 'simpler': { if (llmEnabled()) { const r = await answer({ kind: 'guide', subject: v.query, platform: v.platform }, 'Write it for someone who has never done this: short words, one small action per step, no terms without a word of explanation.'); if (r) return r } const n: Guide = { ...v, at: 0, steps: v.steps.map((s) => ({ ...s, text: s.title })) }; await patchContext({ visual: { v: n, at: Date.now() } }); return reply(`In short:\n${plainGuide(n)}`, n) }
    case 'platform': { const r = await answer({ kind: 'guide', subject: v.query.replace(/\b(?:on |for |in )?(?:android|iphone|ios|mac|windows|linux|web)\b/gi, '').trim(), platform: f.platform }); return r ?? reply(`I couldn’t find instructions for ${f.platform}${mayLook() || llmEnabled() ? '' : ' without the web or an AI provider'}. The guide above is ${v.platform ? `for ${v.platform}` : 'still the one I have'}.`, undefined, { ok: false }) }
    default: return null
  }
}
