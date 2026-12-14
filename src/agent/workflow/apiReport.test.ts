import { beforeEach, describe, expect, it } from 'vitest'
import { record, usageOver } from '@/lib/apiUsage'
import { ACTIONS } from '../actions/registry'
import { validateWorkflow } from './engine'
import { parseWorkflow } from './nl'
import { emptyWorkflow } from './templates'

beforeEach(() => localStorage.clear())

describe('weekly API report, then music, then chess', () => {
  it('is understood by the app itself, with no AI provider', () => {
    const r = parseWorkflow('every sunday 6AM  need a weekly report of API limits then play tamil songs then play chess', new Date(2026, 11, 14, 9, 0))
    expect(r.status).toBe('ready'); if (r.status !== 'ready') return
    expect(r.draft.trigger).toEqual({ type: 'schedule', time: '06:00', days: [0] })
    expect(r.draft.steps.map((s) => s.action)).toEqual(['getApiUsageReport', 'postAssistantMessage', 'generateMusicQueue', 'startChessMatch'])
    expect(r.draft.steps[1].params.text).toBe(`{{steps.${r.draft.steps[0].id}.message}}`)
    expect(r.draft.steps[2].params).toEqual({ mode: 'surprise', language: 'tamil' })
    expect(validateWorkflow({ ...emptyWorkflow(r.draft.name, r.draft.trigger), steps: r.draft.steps })).toEqual([])
  })
  it('reports only calls that were counted', async () => {
    expect((await ACTIONS.getApiUsageReport.run({ days: 7 })).message).toMatch(/no calls have been counted/)
    await record('https://api.openai.com/v1/chat/completions', new Response('{"usage":{"total_tokens":42}}', { headers: { 'content-type': 'application/json' } }))
    await record('https://api.openai.com/v1/chat/completions')
    expect(usageOver(7).rows.find((x) => x.service.id === 'ai')!.total).toEqual({ calls: 2, failed: 1, tokens: 42 })
    expect((await ACTIONS.getApiUsageReport.run({ days: 7 })).message).toMatch(/Online AI model: 2 calls, 1 failed, 42 tokens/)
  })
})
