/** One AI step for automations. Uses only the provider the person configured; without one it says so and fails. */
import { z } from 'zod'
import { useApp } from '@/store/app'
import { chat, llmEnabled } from '../llm'
import { isOnline } from '../online'
import { defineAction, fail, ok } from './types'

const PROMPTS = {
  analyse: 'Analyse what you are given and report what matters, in at most five short lines.',
  decide: 'Answer the question with exactly one word, "yes" or "no", then a short reason on the next line.',
  generate: 'Write what is asked for. Keep it short and usable as is.',
  summarise: 'Summarise what you are given, briefly and without adding facts.',
} as const

export const aiAssist = defineAction({
  name: 'aiAssist', group: 'application', risk: 'low', description: 'Ask the configured AI provider to analyse, decide, write or summarise.',
  schema: z.object({
    task: z.enum(['analyse', 'decide', 'generate', 'summarise']), instruction: z.string().min(1).max(600),
    input: z.union([z.string(), z.array(z.string())]).optional().transform((v) => (Array.isArray(v) ? v.join('\n') : v)),
  }),
  async run(p) {
    if (!llmEnabled()) return fail('No AI provider is set up. Add one in Settings → Assistant.')
    if (!isOnline()) return fail('You are offline, so the AI provider can’t be reached.')
    const input = p.input?.trim()
    // results of earlier steps are app data: they only leave the device with that permission on
    if (input && !useApp.getState().settings.agentShareData) return fail('This step would send your app data to the AI provider. Allow that in Settings → Assistant first.')
    const res = await chat(`You are one step inside a personal automation. ${PROMPTS[p.task]} Never claim to have done anything.`, input ? `${p.instruction}\n\n${input}` : p.instruction, fetch.bind(globalThis))
    if ('error' in res) return fail(res.error)
    const text = res.text.slice(0, 1500)
    if (p.task !== 'decide') return ok(text, { data: { text } })
    const answer = /^\W*(yes|no)\b/i.exec(text)?.[1].toLowerCase()
    return answer ? ok(text, { data: { text, answer } }) : fail('The AI did not answer yes or no, so no branch was taken.')
  },
})
export const AI_ACTIONS = [aiAssist]
