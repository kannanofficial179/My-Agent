import { during, setActivity, topicOf, turnSignal } from './activity'
import { stream } from './stream'
import { personaPrompt } from '@/studio/store'
import { listMemories } from './memory'
import { z } from 'zod'
import { useApp } from '@/store/app'
import { ALL_ACTIONS } from './actions/registry'
import { getApiKey, isOnline } from './online'
import { runAction } from './pipeline'
import type { Outcome } from './actions/types'

/**
 * Optional "universal" brain: when the user has switched on an OpenAI-compatible provider, requests the built-in rules can't
 * understand are sent to it together with the list of authorised tools. The model may only answer in words and/or ask for tools
 * by name — every tool call still goes through the normal pipeline (schema validation → risk/confirmation → execution →
 * verification), and a tool is reported as done only when the app itself confirms it. Without a provider none of this runs.
 */
export const llmEnabled = () => { const s = useApp.getState().settings; return !!s.agentOnlineEnabled && !!s.agentOnlineUrl }

/** The tools whose name or description shares words with the request, when the model has no room for all of them. */
function fitting(text: string): Set<string> {
  const stem = (w: string) => w.toLowerCase().replace(/(?:ing|ed|es|s)$/, ''); const want = [...new Set((text.match(/\p{L}{3,}/gu) ?? []).map(stem))].filter((w) => !['the', 'and', 'for', 'you', 'can', 'with', 'thi', 'that', 'this'].includes(w))
  return new Set(ALL_ACTIONS.map((a) => ({ n: a.name, s: want.reduce((n, w) => { const has = (s: string) => s.split(/[^A-Za-z]+/).some((x) => { const y = stem(x); return y === w || (w.length > 3 && y.startsWith(w)) }); return n + (has(a.name.replace(/([A-Z])/g, ' $1')) ? 3 : 0) + (has(a.description) ? 1 : 0) }, 0) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 18).map((x) => x.n))
}
function catalog(only?: Set<string>): string {
  return ALL_ACTIONS.filter((a) => (!only || only.has(a.name)) && (a.group !== 'application' || a.name !== 'postAssistantMessage') && !NEVER_FROM_MODEL.has(a.name)).map((a) => {
    let params = ''
    try {
      const js = z.toJSONSchema(a.schema) as { properties?: Record<string, { type?: string; enum?: unknown[] }>; required?: string[] }
      params = Object.entries(js.properties ?? {}).map(([k, v]) => `${k}${js.required?.includes(k) ? '' : '?'}:${v.enum ? v.enum.join('|') : v.type ?? 'any'}`).join(', ')
    } catch { /* no schema detail */ }
    return `- ${a.name}(${params}) [${a.risk}] ${a.description}`
  }).join('\n')
}

/** Assistant management is only ever started by the person's own words, never by what a model (or a persona's instructions) asks for. */
export const NEVER_FROM_MODEL = new Set(['createAssistant', 'updateAssistant', 'deleteAssistant', 'activateAssistant', 'setDefaultAssistant'])

/** For going on with a conversation: words only, so the room goes to what was said instead of to tools. */
export function talkPrompt(now: Date): string {
  return [
    'You are Bobo, the assistant inside Hobbay, a personal app. You are in the middle of a conversation. Be friendly, accurate and concise.',
    `Current local date/time: ${now.toString()}.`,
    'Read the earlier messages. Words like “it”, “that”, “the second one”, “simpler” or “continue” refer to them: work out what is meant and answer that directly. If two readings are equally likely, ask one short question.',
    'Never claim something was said that is not in the messages, and never invent facts; say when you are unsure. You can’t do anything in the app from here, so don’t say you did.',
    'Answer in the language of the latest message (English, Tamil, or Tamil in English letters), in plain text or simple Markdown.',
  ].join('\n') + personaPrompt()
}
/** Providers differ in what they accept: some refuse two messages in a row from one side, or a conversation that opens with a reply. */
export function asMessages(system: string, history: NonNullable<ChatOptions['history']>, user: string): { role: 'system' | 'user' | 'assistant'; content: string }[] {
  const out: { role: 'user' | 'assistant'; content: string }[] = []
  for (const h of [...history, { role: 'user' as const, content: user }]) { const last = out[out.length - 1]; if (!last && h.role === 'assistant') continue; if (last?.role === h.role) last.content += `\n\n${h.content}`; else out.push({ ...h }) }
  return [{ role: 'system', content: system }, ...out]
}

type Sent = ReturnType<typeof asMessages>[number]
/** The usual shape for pictures in an OpenAI-compatible request: the last message becomes a list of parts. */
const withImages = (m: Sent[], images?: string[]) => (images?.length ? m.map((x, i) => (i === m.length - 1 ? { ...x, content: [{ type: 'text', text: x.content }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))] } : x)) : m)

export function systemPrompt(now: Date, page: string, /** Only tools that fit this request, for a model with little room. */ fit?: string): string {
  return [
    'You are the assistant inside a personal productivity and chess app. Be friendly, accurate and concise. Never invent facts; say when you are unsure.',
    `Current local date/time: ${now.toString()}. The user is on the page: ${page || '/'}.`,
    'You can answer in words and/or use the app tools below. Reply with ONLY a JSON object: {"answer": string, "actions": [{"name": string, "params": object}]}.',
    'Use "actions" only when the user clearly asks the app to DO something. If they only ask a question, use an empty actions array. If a needed detail (like a time) is missing, ask for it in "answer" with no actions.',
    'Never claim an action is done — the app reports results itself. Use ISO dates (YYYY-MM-DD) and 24h times (HH:MM) in params. Tools:',
    catalog(fit === undefined ? undefined : fitting(fit)),
  ].join('\n') + personaPrompt()
}

export type ProviderErrorKind =
  | 'INVALID_API_KEY' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'INVALID_PROVIDER_URL' | 'INVALID_MODEL' | 'CORS_ERROR' | 'NETWORK_ERROR'
  | 'TIMEOUT' | 'RATE_LIMITED' | 'PROVIDER_UNAVAILABLE' | 'INVALID_RESPONSE' | 'TOO_LONG' | 'CANCELLED' | 'UNKNOWN_ERROR'
export interface ChatFailure { error: string; kind: ProviderErrorKind; /** No reply ever arrived. */ unreachable?: boolean }
export interface ChatOptions { signal?: AbortSignal; timeoutMs?: number; /** Extra tries, for passing faults only. */ retries?: number; backoffMs?: number; /** Longer limits for the browser agent, which sends a page at a time. */ maxInput?: number; maxTokens?: number
  /** Earlier messages of the conversation, oldest first. */ history?: { role: 'user' | 'assistant'; content: string }[]
  /** Pictures to go with the message, as data URLs. Only ever passed after the person agreed to send them. */ images?: string[]
  /** Called with the whole text so far as the provider really sends it. Servers that don't stream answer in one piece and never call it. */ onText?: (soFar: string) => void }
export interface Tokens { input?: number; output?: number; total?: number }
export interface ChatAnswer { text: string; model: string; usage?: Tokens }

/** What the last real request found. Kept in memory only. */
let health: { at: number; ok: boolean; kind?: ProviderErrorKind } | null = null
export const providerHealth = () => health

/** Only these are worth asking again: a bad key, a bad address or a spent quota will not fix itself. */
const PASSING: ProviderErrorKind[] = ['NETWORK_ERROR', 'PROVIDER_UNAVAILABLE']

/** Turns a provider's refusal into something the user can act on. */
function refusal(status: number, code: string, detail: string, model: string, hasKey: boolean): ChatFailure {
  const is = (kind: ProviderErrorKind, error: string): ChatFailure => ({ kind, error })
  if (status === 401) return hasKey ? is('INVALID_API_KEY', 'The AI provider rejected your API key. Paste it again in Settings → Assistant.') : is('UNAUTHORIZED', 'The AI provider needs an API key and none is saved. Paste one in Settings → Assistant.')
  if (status === 403) return is('FORBIDDEN', `The AI provider does not allow this key to do that (403)${detail ? `: ${detail.slice(0, 160)}` : '.'} Check the key’s permissions and project in the provider’s dashboard.`)
  if (code === 'context_length_exceeded' || ((status === 400 || status === 413 || status === 422) && /context.{0,20}(?:length|window|size)|maximum.{0,30}tokens|too (?:long|many tokens)|reduce the length/i.test(detail))) return is('TOO_LONG', `This conversation is longer than “${model}” can read at once, even after it was shortened. Start a new chat or choose a model with more room.`)
  if (code === 'insufficient_quota' || /exceeded your current quota/i.test(detail)) return is('RATE_LIMITED', 'Your AI account has no credit left. Add billing or credit in your provider’s dashboard (a ChatGPT subscription does not include API credit).')
  if (status === 429) return is('RATE_LIMITED', `The AI provider is limiting this key (429). Its own explanation: ${detail ? `“${detail.slice(0, 300)}”` : 'none given.'} Wait a minute and try again; if it happens on your very first request, check Billing and Limits in the provider’s dashboard.`)
  if (code === 'model_not_found' || (status === 404 && /model/i.test(detail))) return is('INVALID_MODEL', `The provider doesn’t offer the model “${model}” to your key. Check the model in Settings → Assistant.`)
  if (status === 404) return is('INVALID_PROVIDER_URL', 'Nothing was found at the provider address (404). Check the URL in Settings → Assistant; it usually ends in /v1.')
  if (status === 408) return is('TIMEOUT', 'The AI provider took too long to answer. Try again.')
  if (status >= 500) return is('PROVIDER_UNAVAILABLE', `The AI provider is having trouble (${status}). Try again in a little while.`)
  return is('UNKNOWN_ERROR', `The AI provider refused the request (${status})${detail ? `: ${detail.slice(0, 160)}` : '.'}`)
}

function badAddress(base: string): string {
  let u: URL
  try { u = new URL(base) } catch { return 'The provider URL isn’t a web address. Check it in Settings → Assistant, for example https://api.openai.com/v1.' }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'The provider URL must start with https://. Check it in Settings → Assistant.'
  if (u.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname) && typeof location !== 'undefined' && location.protocol === 'https:') return 'This app is served over https, so the browser blocks an http provider address. Use an https URL.'
  return ''
}

/**
 * A browser gives the same "Failed to fetch" for a dead network and for a reply the page may not read. An opaque request
 * that carries nothing (no key, no body) tells them apart: if it gets through, the server is there.
 */
async function whyNoReply(base: string, f: typeof fetch): Promise<ChatFailure> {
  if (!isOnline()) return { kind: 'NETWORK_ERROR', unreachable: true, error: 'You appear to be offline, so the AI provider could not be reached. Reconnect and try again.' }
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 5000)
  try {
    await f(`${new URL(base).origin}/`, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: ctl.signal })
    return { kind: 'CORS_ERROR', unreachable: true, error: 'The AI provider could not be reached from this page: its server is there, but the browser did not let the app send the request or read the reply. An ad blocker or privacy extension can cause this; so can a provider that doesn’t accept calls from web pages. On a computer, turn on the live browser in Browser: then I can ask the provider from there.' }
  } catch {
    return { kind: 'NETWORK_ERROR', unreachable: true, error: 'The AI provider could not be reached: the request got no response at all. Check the provider URL, your connection, and any VPN, firewall or ad blocker.' }
  } finally { clearTimeout(timer) }
}

/** A provider that takes no calls from web pages is asked through the live browser's program on this computer, when that is on. */
let viaHere = ''
const here = async (url: string, init: RequestInit) => { const r = await (await import('@/browser/live/client')).relay(url, init); if (!r) throw new Error('no relay'); return r }

export async function chat(system: string, user: string, f: typeof fetch, o: ChatOptions = {}): Promise<ChatAnswer | ChatFailure> {
  const s = useApp.getState().settings; const key = getApiKey(); const model = s.agentOnlineModel.trim() || 'default'
  const base = s.agentOnlineUrl.trim().replace(/\/+$/, ''); const openai = /\/\/api\.openai\.com/i.test(base)
  const done = (r: ChatAnswer | ChatFailure) => {
    health = 'error' in r ? (r.kind === 'CANCELLED' ? health : { at: Date.now(), ok: false, kind: r.kind }) : { at: Date.now(), ok: true }
    if ('error' in r && r.kind !== 'CANCELLED') console.warn(`[ai] request failed: ${r.kind}`)      // the kind only: never the key, address or message text
    return r
  }
  const address = badAddress(base)
  if (address) return done({ kind: 'INVALID_PROVIDER_URL', error: address })
  if (openai && !key) return done({ kind: 'UNAUTHORIZED', error: 'No API key is saved on this device. Paste it in Settings → Assistant.' })
  // A browser refuses to send a header containing such characters, which would otherwise look like a connection problem.
  if (/[^!-~]|\*{3}|\.{3}/.test(key)) return done({ kind: 'INVALID_API_KEY', error: 'The saved key contains characters a real key never has (such as “…” or “*”), so it looks like a shortened or masked copy. Create a new key and use its Copy button.' })

  // some models have no system role: the same instructions then open the first message
  let noSystem = false; const fold = (m: ReturnType<typeof asMessages>) => (noSystem ? [{ role: 'user' as const, content: `${m[0].content}\n\n${m[1].content}` }, ...m.slice(2)] : m)
  const cancelled: ChatFailure = { kind: 'CANCELLED', error: 'The request was cancelled.' }
  const attempt = async (local = viaHere === base): Promise<ChatAnswer | ChatFailure | null> => {
    const ctl = new AbortController(); let late = false
    const over = () => { late = true; ctl.abort() }; let timer = setTimeout(over, o.timeoutMs ?? 30_000)
    const cancel = () => ctl.abort(); o.signal?.addEventListener('abort', cancel)
    try {
      const res = await (local ? here : f)(`${base}/chat/completions`, {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        // OpenAI's newer models reject `max_tokens` and a custom temperature; other compatible servers expect the older fields.
        body: JSON.stringify({ model, ...(o.onText ? { stream: true, stream_options: { include_usage: true } } : {}), ...(openai ? { max_completion_tokens: Math.max(2000, o.maxTokens ?? 0) } : { temperature: 0.3, max_tokens: o.maxTokens ?? 700 }), messages: withImages(fold(asMessages(system, o.history ?? [], user.slice(0, o.maxInput ?? 1500))), o.images) }),
      })
      type Usage = { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
      const tokens = (u?: Usage | null): Tokens | undefined => (u ? { input: u.prompt_tokens, output: u.completion_tokens, total: u.total_tokens } : undefined)
      if (o.onText && res.ok && res.body && /event-stream/.test(res.headers.get('content-type') ?? '')) {
        const reader = res.body.getReader(); const dec = new TextDecoder(); let rest = '', text = '', usage: Usage | undefined
        for (;;) {
          const { done: end, value } = await reader.read(); if (end) break
          // the limit is on silence: a long answer that keeps arriving is not late
          clearTimeout(timer); timer = setTimeout(over, o.timeoutMs ?? 30_000)
          rest += dec.decode(value, { stream: true }); const lines = rest.split('\n'); rest = lines.pop() ?? ''
          for (const l of lines) {
            const d = /^data:\s*(.+?)\s*$/.exec(l)?.[1]; if (!d || d === '[DONE]') continue
            const j = JSON.parse(d) as { choices?: { delta?: { content?: string } }[]; usage?: Usage; error?: { message?: string } }
            if (j.error) return text ? { kind: 'PROVIDER_UNAVAILABLE', error: `The AI provider stopped part-way: ${(j.error.message ?? '').slice(0, 160)}` } : refusal(500, '', j.error.message ?? '', model, !!key)
            if (j.usage) usage = j.usage
            const more = j.choices?.[0]?.delta?.content; if (more) { text += more; o.onText(text) }
          }
        }
        if (ctl.signal.aborted) throw new Error('aborted')
        return text.trim() ? { text: text.trim(), model, usage: tokens(usage) } : { kind: 'INVALID_RESPONSE', error: 'The AI provider returned an empty answer.' }
      }
      type Body = { choices?: { message?: { content?: string } }[]; usage?: Usage; error?: { code?: string; type?: string; message?: string } }
      const j = (await res.json().catch(() => null)) as Body | null
      if (ctl.signal.aborted) throw new Error('aborted')
      if (res.status === 400 && !noSystem && /system.{0,30}(?:role|message|instruction|prompt)|role.{0,30}system|developer instruction/i.test(j?.error?.message ?? '')) { noSystem = true; return attempt(local) }
      if (!res.ok) return refusal(res.status, j?.error?.code ?? j?.error?.type ?? '', j?.error?.message ?? '', model, !!key)
      const text = j?.choices?.[0]?.message?.content?.trim()
      return text ? { text, model, usage: tokens(j?.usage) } : { kind: 'INVALID_RESPONSE', error: 'The AI provider returned no answer this app can read. Check that the URL points to an OpenAI-compatible service.' }
    } catch {
      if (o.signal?.aborted) return cancelled
      if (late) return { kind: 'TIMEOUT', unreachable: true, error: 'The AI provider could not be reached in time: no answer before the time limit. Try again.' }
      return null                                        // no reply at all
    } finally { clearTimeout(timer); o.signal?.removeEventListener('abort', cancel) }
  }

  const retries = o.retries ?? 2
  for (let i = 0; ; i++) {
    if (o.signal?.aborted) return done(cancelled)
    let r = await attempt()
    if (r === null && !o.signal?.aborted && isOnline()) { const other = viaHere !== base; r = await attempt(other); if (r) viaHere = other ? base : '' }
    const passing = r === null ? isOnline() : 'error' in r && PASSING.includes(r.kind)
    if (!passing || i >= retries) return done(r ?? (await whyNoReply(base, f)))
    await new Promise((next) => setTimeout(next, (o.backoffMs ?? 600) * 2 ** i))
  }
}

/** One tiny real request, so Settings can say whether the saved key works. */
export async function testProvider(f: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  const r = await chat('Reply with the single word OK.', 'ping', f, { retries: 0 })
  return 'error' in r ? { ok: false, message: r.error } : { ok: true, message: `Connected. ${useApp.getState().settings.agentOnlineModel} answered.` }
}

export interface LlmPlan { answer: string; actions: { name: string; params: unknown }[] }
export function parsePlan(raw: string): LlmPlan {
  const body = raw.replace(/^```(?:json)?\s*|\s*```$/g, '').trim()
  try {
    const j = JSON.parse(body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1)) as { answer?: unknown; actions?: unknown }
    const actions = Array.isArray(j.actions) ? (j.actions as { name?: unknown; params?: unknown }[]).filter((a) => typeof a?.name === 'string').slice(0, 5).map((a) => ({ name: a.name as string, params: a.params ?? {} })) : []
    return { answer: typeof j.answer === 'string' ? j.answer : '', actions }
  } catch { return { answer: raw, actions: [] } }       // plain text answer
}

/** The part of the "answer" that has arrived while the JSON around it is still being written. */
export function partialAnswer(raw: string): string {
  const t = raw.replace(/^\s*```(?:json)?\s*/, ''); if (!t.startsWith('{')) return t
  const m = /"answer"\s*:\s*"((?:[^"\\]|\\.)*)/s.exec(t); if (!m) return ''
  try { return JSON.parse(`"${m[1].replace(/\n/g, '\\n')}"`) as string } catch { return '' }
}
export type LlmResult =
  | { kind: 'unavailable'; message: string; failed?: boolean }
  | { kind: 'reply'; text: string; usage?: Tokens; model?: string; steps: { name: string; outcome: Outcome }[]; confirm?: { action: string; params: unknown; text: string } }

/** Ask the provider; run the tools it requested through the validated pipeline; return what really happened. */
export async function llmAssist(text: string, now: Date, page: string, f: typeof fetch = fetch, o: { history?: ChatOptions['history']; about?: string; /** Going on with the conversation: no app tools. */ plain?: boolean; small?: boolean } = {}): Promise<LlmResult> {
  if (!llmEnabled()) return { kind: 'unavailable', message: 'No AI provider is configured.' }
  if (!isOnline()) return { kind: 'unavailable', message: 'You appear to be offline, so the AI provider can’t be reached.' }
  // Saved memories are personal: they go to the provider only when you allow it to see your data.
  const known = o.about === undefined && useApp.getState().settings.agentShareData ? (await listMemories()).slice(0, 20).map((m) => `${m.key}: ${m.value}`).join('; ') : ''
  const ask = (history = o.history, about = o.about ?? '') => chat(`${o.plain ? talkPrompt(now) : systemPrompt(now, page, o.small ? text : undefined)}${known ? `\nKnown about the user (use only when relevant): ${known}` : ''}${about ? `\n${about}` : ''}`, text, f, { history, signal: turnSignal(), onText: (t) => { const words = partialAnswer(t); if (words) setActivity(topicOf(text) ? `Writing the answer about “${topicOf(text)}”…` : 'Writing the answer…', { type: 'write_answer', stage: 'WRITING', via: 'provider', done: 'Wrote the answer' }); stream(words) }, timeoutMs: 60_000, maxInput: o.small ? 4000 : 12_000 })
  const res = await during(topicOf(text) ? `Thinking about “${topicOf(text)}”…` : 'Thinking about your question…', async () => {
    const r = await ask()
    // the provider says it was too much: the newest half goes again
    if (!('error' in r) || r.kind !== 'TOO_LONG' || !(o.history?.length || o.about)) return r
    return ask(o.history?.slice(-Math.max(2, Math.floor(o.history.length / 2))), (o.about ?? '').slice(-3000))
  }, { type: 'ask_provider', stage: 'ANALYSING', via: 'provider', judge: (r) => ('error' in r ? { error: r.error } : { text: 'Thought it through' }) })
  stream(null)
  if ('error' in res) return { kind: 'unavailable', message: res.error, failed: !res.unreachable }
  const parsed = parsePlan(res.text); const plan: LlmPlan = o.plain ? { answer: /^\s*(?:```(?:json)?\s*)?\{\s*"answer"/.test(res.text) ? parsed.answer : res.text, actions: [] } : parsed
  const steps: { name: string; outcome: Outcome }[] = []; let confirm: { action: string; params: unknown; text: string } | undefined
  for (const a of plan.actions) {
    const outcome: Outcome = NEVER_FROM_MODEL.has(a.name) ? { status: 'unknown_action', message: `I don't have an action called “${a.name}”.` } : await runAction(a.name, a.params, { source: 'chat' })
    steps.push({ name: a.name, outcome })
    if (outcome.status === 'needs_confirmation') { confirm = { action: a.name, params: outcome.params, text: outcome.message }; break }
    if (outcome.status !== 'ok') break                               // stop at the first failure; completed steps are kept
  }
  const lines = steps.map((s) => (s.outcome.status === 'ok' ? `✓ ${s.outcome.result.message}` : s.outcome.status === 'needs_confirmation' ? `⚠ ${s.outcome.message}` : `✗ ${s.outcome.message}`))
  const text2 = [plan.answer.trim(), ...lines].filter(Boolean).join('\n\n') || 'I’m not sure how to help with that.'
  return { kind: 'reply', text: text2, steps, confirm, usage: res.usage, model: res.model }
}
