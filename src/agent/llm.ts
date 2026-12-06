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
  return ALL_ACTIONS.filter((a) => a.group !== 'application' || a.name !== 'postAssistantMessage').map((a) => {
    let params = ''
    try {
      const js = z.toJSONSchema(a.schema) as { properties?: Record<string, { type?: string; enum?: unknown[] }>; required?: string[] }
      params = Object.entries(js.properties ?? {}).map(([k, v]) => `${k}${js.required?.includes(k) ? '' : '?'}:${v.enum ? v.enum.join('|') : v.type ?? 'any'}`).join(', ')
    } catch { /* no schema detail */ }
    return `- ${a.name}(${params}) [${a.risk}] ${a.description}`
  }).join('\n')
}

export function systemPrompt(now: Date, page: string): string {
  return [
    'You are the assistant inside a personal productivity and chess app. Be friendly, accurate and concise. Never invent facts; say when you are unsure.',
    `Current local date/time: ${now.toString()}. The user is on the page: ${page || '/'}.`,
    'You can answer in words and/or use the app tools below. Reply with ONLY a JSON object: {"answer": string, "actions": [{"name": string, "params": object}]}.',
    'Use "actions" only when the user clearly asks the app to DO something. If they only ask a question, use an empty actions array. If a needed detail (like a time) is missing, ask for it in "answer" with no actions.',
    'Never claim an action is done — the app reports results itself. Use ISO dates (YYYY-MM-DD) and 24h times (HH:MM) in params. Tools:',
    catalog(),
  ].join('\n')
}

async function chat(system: string, user: string, f: typeof fetch): Promise<string | null> {
  const s = useApp.getState().settings; const key = getApiKey()
  const res = await f(`${s.agentOnlineUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({ model: s.agentOnlineModel || 'default', temperature: 0.3, max_tokens: 700, messages: [{ role: 'system', content: system }, { role: 'user', content: user.slice(0, 1500) }] }),
  })
  if (!res.ok) return null
  const j = (await res.json()) as { choices?: { message?: { content?: string } }[] }
  return j.choices?.[0]?.message?.content?.trim() ?? null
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
  | { kind: 'unavailable'; message: string }
  | { kind: 'reply'; text: string; steps: { name: string; outcome: Outcome }[]; confirm?: { action: string; params: unknown; text: string } }

/** Ask the provider; run the tools it requested through the validated pipeline; return what really happened. */
export async function llmAssist(text: string, now: Date, page: string, f: typeof fetch = fetch): Promise<LlmResult> {
  if (!llmEnabled()) return { kind: 'unavailable', message: 'No AI provider is configured.' }
  if (!isOnline()) return { kind: 'unavailable', message: 'You appear to be offline, so the AI provider can’t be reached.' }
  let raw: string | null
  try { raw = await chat(systemPrompt(now, page), text, f) } catch { return { kind: 'unavailable', message: 'The AI provider could not be reached.' } }
  if (!raw) return { kind: 'unavailable', message: 'The AI provider returned no answer.' }
  const plan = parsePlan(raw)
  const steps: { name: string; outcome: Outcome }[] = []; let confirm: { action: string; params: unknown; text: string } | undefined
  for (const a of plan.actions) {
    const outcome = await runAction(a.name, a.params, { source: 'chat' })
    steps.push({ name: a.name, outcome })
    if (outcome.status === 'needs_confirmation') { confirm = { action: a.name, params: outcome.params, text: outcome.message }; break }
    if (outcome.status !== 'ok') break                               // stop at the first failure; completed steps are kept
  }
  const lines = steps.map((s) => (s.outcome.status === 'ok' ? `✓ ${s.outcome.result.message}` : s.outcome.status === 'needs_confirmation' ? `⚠ ${s.outcome.message}` : `✗ ${s.outcome.message}`))
  const text2 = [plan.answer.trim(), ...lines].filter(Boolean).join('\n\n') || 'I’m not sure how to help with that.'
  return { kind: 'reply', text: text2, steps, confirm }
}
