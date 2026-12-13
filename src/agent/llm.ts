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

function catalog(): string {
  return ALL_ACTIONS.filter((a) => (a.group !== 'application' || a.name !== 'postAssistantMessage') && !NEVER_FROM_MODEL.has(a.name)).map((a) => {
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

export function systemPrompt(now: Date, page: string): string {
  return [
    'You are the assistant inside a personal productivity and chess app. Be friendly, accurate and concise. Never invent facts; say when you are unsure.',
    `Current local date/time: ${now.toString()}. The user is on the page: ${page || '/'}.`,
    'You can answer in words and/or use the app tools below. Reply with ONLY a JSON object: {"answer": string, "actions": [{"name": string, "params": object}]}.',
    'Use "actions" only when the user clearly asks the app to DO something. If they only ask a question, use an empty actions array. If a needed detail (like a time) is missing, ask for it in "answer" with no actions.',
    'Never claim an action is done — the app reports results itself. Use ISO dates (YYYY-MM-DD) and 24h times (HH:MM) in params. Tools:',
    catalog(),
  ].join('\n') + personaPrompt()
}

/** Turns a provider's refusal into something the user can act on. */
function explainFailure(status: number, code: string, detail: string, model: string): string {
  if (status === 401) return 'The AI provider rejected your API key. Paste it again in Settings → Assistant.'
  if (code === 'insufficient_quota' || /exceeded your current quota/i.test(detail)) return 'Your AI account has no credit left. Add billing or credit in your provider’s dashboard (a ChatGPT subscription does not include API credit).'
  if (status === 429) return `The AI provider is limiting this key (429). Its own explanation: ${detail ? `“${detail.slice(0, 300)}”` : 'none given.'} If this happens on your very first request, check Billing and Limits in the provider’s dashboard.`
  if (status === 404 || code === 'model_not_found') return `The provider doesn’t offer the model “${model}” to your key. Check the model and URL in Settings → Assistant.`
  return `The AI provider refused the request (${status})${detail ? `: ${detail.slice(0, 160)}` : '.'}`
}

async function chat(system: string, user: string, f: typeof fetch): Promise<{ text: string } | { error: string; unreachable?: boolean }> {
  const s = useApp.getState().settings; const key = getApiKey(); const model = s.agentOnlineModel.trim() || 'default'
  const base = s.agentOnlineUrl.trim().replace(/\/+$/, ''); const openai = /\/\/api\.openai\.com/i.test(base)
  if (openai && !key) return { error: 'No API key is saved on this device. Paste it in Settings → Assistant.' }
  // A browser refuses to send a header containing such characters, which would otherwise look like a connection problem.
  if (/[^!-~]|\*{3}|\.{3}/.test(key)) return { error: 'The saved key contains characters a real key never has (such as “…” or “*”), so it looks like a shortened or masked copy. Create a new key and use its Copy button.' }
  let res: Response
  try {
    res = await f(`${base}/chat/completions`, {
      method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      // OpenAI's newer models reject `max_tokens` and a custom temperature; other compatible servers expect the older fields.
      body: JSON.stringify({ model, ...(openai ? { max_completion_tokens: 2000 } : { temperature: 0.3, max_tokens: 700 }), messages: [{ role: 'system', content: system }, { role: 'user', content: user.slice(0, 1500) }] }),
    })
  } catch (e) {
    // OpenAI's refusal of a bad key often arrives without permission for the page to read it, which looks like no connection
    const likely = openai && (typeof navigator === 'undefined' || navigator.onLine !== false) ? ' This usually means the API key was rejected: paste a new one in Settings → Assistant.' : ''
    return { error: `The AI provider could not be reached (${e instanceof Error ? e.message : 'no response'}).${likely} Otherwise check the connection, the provider URL, and any ad blocker or VPN.`, unreachable: true }
  }
  type Body = { choices?: { message?: { content?: string } }[]; error?: { code?: string; type?: string; message?: string } }
  const j = (await res.json().catch(() => ({}))) as Body
  if (!res.ok) return { error: explainFailure(res.status, j.error?.code ?? j.error?.type ?? '', j.error?.message ?? '', model) }
  const text = j.choices?.[0]?.message?.content?.trim()
  return text ? { text } : { error: 'The AI provider returned no answer.' }
}

/** One tiny real request, so Settings can say whether the saved key works. */
export async function testProvider(f: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  const r = await chat('Reply with the single word OK.', 'ping', f)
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

export type LlmResult =
  | { kind: 'unavailable'; message: string; failed?: boolean }
  | { kind: 'reply'; text: string; steps: { name: string; outcome: Outcome }[]; confirm?: { action: string; params: unknown; text: string } }

/** Ask the provider; run the tools it requested through the validated pipeline; return what really happened. */
export async function llmAssist(text: string, now: Date, page: string, f: typeof fetch = fetch): Promise<LlmResult> {
  if (!llmEnabled()) return { kind: 'unavailable', message: 'No AI provider is configured.' }
  if (!isOnline()) return { kind: 'unavailable', message: 'You appear to be offline, so the AI provider can’t be reached.' }
  // Saved memories are personal: they go to the provider only when you allow it to see your data.
  const known = useApp.getState().settings.agentShareData ? (await listMemories()).slice(0, 20).map((m) => `${m.key}: ${m.value}`).join('; ') : ''
  const res = await chat(`${systemPrompt(now, page)}${known ? `\nKnown about the user (use only when relevant): ${known}` : ''}`, text, f)
  if ('error' in res) return { kind: 'unavailable', message: res.error, failed: !res.unreachable }
  const plan = parsePlan(res.text)
  const steps: { name: string; outcome: Outcome }[] = []; let confirm: { action: string; params: unknown; text: string } | undefined
  for (const a of plan.actions) {
    const outcome: Outcome = NEVER_FROM_MODEL.has(a.name) ? { status: 'unknown_action', message: `I don't have an action called “${a.name}”.` } : await runAction(a.name, a.params, { source: 'chat' })
    steps.push({ name: a.name, outcome })
    if (outcome.status === 'needs_confirmation') { confirm = { action: a.name, params: outcome.params, text: outcome.message }; break }
    if (outcome.status !== 'ok') break                               // stop at the first failure; completed steps are kept
  }
  const lines = steps.map((s) => (s.outcome.status === 'ok' ? `✓ ${s.outcome.result.message}` : s.outcome.status === 'needs_confirmation' ? `⚠ ${s.outcome.message}` : `✗ ${s.outcome.message}`))
  const text2 = [plan.answer.trim(), ...lines].filter(Boolean).join('\n\n') || 'I’m not sure how to help with that.'
  return { kind: 'reply', text: text2, steps, confirm }
}
