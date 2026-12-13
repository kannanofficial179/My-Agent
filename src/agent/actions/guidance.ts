/** Life guidance: a small, realistic plan built with the person, saved only when they agree, and turned into real rules and routines only when they approve that too. */
import { z } from 'zod'
import { AREAS, AREA_IDS, areaLabel, review } from '@/guidance/logic'
import { usePlans } from '@/guidance/store'
import { useLife } from '@/life/store'
import type { LifeArea, LifePlan } from '@/guidance/types'
import { researchPrefs } from '@/research/prefs'
import { getSearchKey } from '@/streaming/search'
import { fmtClockTime } from '@/pa/logic'
import { patchContext } from '../context'
import { defineAction, fail, ok } from './types'
import { searchWeb, searchYouTubeVideos } from './research'

const area = z.enum(AREA_IDS as [LifeArea, ...LifeArea[]])
const P = () => usePlans.getState()
const ensure = async () => { if (!P().loaded) await P().load(); if (!useLife.getState().loaded) await useLife.getState().load() }
const msg = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.')
export const planText = (p: LifePlan) => [
  p.summary, '', 'Routines (one new one each week):', ...p.routines.map((r) => `  Week ${r.week}: ${r.name}, ${fmtClockTime(r.start)}, ${r.minutes} min${r.repeat === 'custom' ? ' (weekly)' : r.repeat === 'weekdays' ? ' (weekdays)' : ''}`),
  '', 'Personal rules to consider:', ...p.rules.map((r) => `  • ${r.title}`), '', 'Weekly check-ins:', ...p.milestones.map((m) => `  Week ${m.week}${m.done ? ' ✓' : ''}: ${m.text}`),
].join('\n')
const plain = (p: LifePlan) => ({ kind: 'plan', title: `Life plan: ${areaLabel(p.area)}`, lines: [...p.shortTerm], link: '/progress?tab=plan', tone: 'info' as const })

export const createLifePlan = defineAction({
  name: 'createLifePlan', group: 'guidance', risk: 'normal', description: 'Draft a gentle four-week life plan for an area (health, discipline, career, study, money, relationships, confidence, habits, productivity, growth). It is a draft until the person approves it.',
  schema: z.object({ area, goal: z.string().max(300).default(''), minutesPerDay: z.number().int().min(5).max(600).default(30) }),
  async run(p) {
    await ensure()
    try {
      const plan = await P().create(p.area, p.goal, p.minutesPerDay)
      await patchContext({ offer: { action: 'updateLifePlan', params: { id: plan.id, approve: true }, text: 'Save this plan?', otherwise: { action: 'updateLifePlan', params: { id: plan.id, discard: true } } } })
      return ok(`Here is a draft plan. Nothing has been created yet.\n\n${planText(plan)}\n\nThis is general guidance, not professional advice. Would you like to keep this plan?`, { data: { id: plan.id }, card: plain(plan) })
    } catch (e) { return fail(msg(e)) }
  },
  verify: (_p, r) => usePlans.getState().plans.some((x) => x.id === (r.data as { id: string }).id),
})
export const getLifePlan = defineAction({
  name: 'getLifePlan', group: 'guidance', risk: 'low', description: 'Show the current life plan and which weekly check-ins are done.',
  schema: z.object({ id: z.string().optional() }),
  async run(p) { await ensure(); const plan = p.id ? P().plans.find((x) => x.id === p.id) : P().current(); if (!plan) return ok('You don’t have a life plan yet. Tell me what you’d like to change and we can make a small one together.', { data: {} }); return ok(`Your ${areaLabel(plan.area).toLowerCase()} plan (${plan.status}):\n\n${planText(plan)}`, { data: { id: plan.id }, card: plain(plan) }) },
})
export const updateLifePlan = defineAction({
  name: 'updateLifePlan', group: 'guidance', risk: 'normal', description: 'Change a plan’s goal or daily time, approve it, tick off a weekly check-in, discard a draft, or (after approval) create its routines and rules for a week.',
  schema: z.object({ id: z.string().optional(), goal: z.string().max(300).optional(), minutesPerDay: z.number().int().min(5).max(600).optional(), approve: z.boolean().optional(), discard: z.boolean().optional(), apply: z.boolean().optional(), week: z.number().int().min(1).max(4).optional(), doneWeek: z.number().int().min(1).max(4).optional() }),
  async run(p) {
    await ensure(); const plan = p.id ? P().plans.find((x) => x.id === p.id) : P().current(); if (!plan) return fail('There is no plan to change yet.')
    try {
      if (p.discard) { if (plan.status !== 'draft') return fail('That plan was already kept. Delete it from the Plan tab if you want it gone.'); await P().remove(plan.id); return ok('Okay, I’ve dropped that draft. Nothing was saved.', { data: { id: plan.id, removed: true } }) }
      if (p.approve) {
        await P().approve(plan.id)
        await patchContext({ offer: { action: 'updateLifePlan', params: { id: plan.id, apply: true, week: 1 }, text: 'Create week 1 now?' } })
        return ok(`Saved your ${areaLabel(plan.area).toLowerCase()} plan. Would you like me to create the week 1 routine${plan.rules.length ? ' and first rule' : ''} now? ${plan.routines[0].name} at ${fmtClockTime(plan.routines[0].start)}${plan.rules[0] ? `, and the rule “${plan.rules[0].title}”` : ''}. You can change or remove them any time.`, { data: { id: plan.id, status: 'approved' }, card: plain(plan) })
      }
      if (p.apply) {
        const r = await P().apply(plan.id, { week: p.week ?? 1 })
        return ok(`Done: ${r.routines} routine${r.routines === 1 ? '' : 's'} and ${r.rules} rule${r.rules === 1 ? '' : 's'} created${r.skipped ? ` (${r.skipped} already existed)` : ''}. Find them in Home → Daily Routines and Progress → Rules.`, { data: { id: plan.id, status: 'applied', routines: r.routines, rules: r.rules }, card: { ...plain(plan), tone: 'ok', link: '/?tab=routines' } })
      }
      if (p.doneWeek) { await P().update(plan.id, { milestones: plan.milestones.map((m) => (m.week === p.doneWeek ? { ...m, done: true } : m)) }); return ok(`Ticked off week ${p.doneWeek}.`, { data: { id: plan.id, doneWeek: p.doneWeek } }) }
      if (p.goal !== undefined || p.minutesPerDay) { const n = await P().update(plan.id, { goal: p.goal, minutesPerDay: p.minutesPerDay }); return ok(`Updated the plan.${n.status === 'draft' ? ' It is still a draft.' : ' The routines you already created are unchanged.'}`, { data: { id: plan.id, minutes: n.minutesPerDay } }) }
      return fail('Tell me what to change.')
    } catch (e) { return fail(msg(e)) }
  },
  verify: (p, r) => { const d = r.data as { id: string; removed?: boolean; status?: string; doneWeek?: number }; const x = usePlans.getState().plans.find((y) => y.id === d.id); if (d.removed) return !x; if (!x) return false; if (d.status) return x.status === d.status; if (d.doneWeek) return !!x.milestones.find((m) => m.week === d.doneWeek)?.done; void p; return true },
})
export const reviewPersonalProgress = defineAction({
  name: 'reviewPersonalProgress', group: 'guidance', risk: 'low', description: 'Review the last days of routines and rules: what went well, what slipped, and one realistic next step. Uses only recorded data.',
  schema: z.object({ days: z.number().int().min(3).max(30).default(7) }),
  async run(p) {
    await ensure(); const L = useLife.getState(); const r = review(L.routines, L.completions, L.rules, L.ruleEntries, new Date(), p.days)
    return ok([`Your last ${p.days} days:`, ...r.summary.map((s) => `• ${s}`), '', ...(r.next.length ? ['A realistic next step:', ...r.next.map((s) => `• ${s}`)] : [])].join('\n'), { data: { pct: r.routinePct, done: r.routinesDone, planned: r.routinesPlanned }, card: { kind: 'progress', title: 'Progress review', lines: r.summary.slice(0, 4), link: '/progress?tab=plan', tone: 'info' } })
  },
})
export const generateLearningPath = defineAction({
  name: 'generateLearningPath', group: 'guidance', risk: 'low', description: 'Build a three-stage learning path (basics, practice, apply) for a topic, with real videos and web sources when those are switched on.',
  schema: z.object({ topic: z.string().min(2).max(120) }),
  async run(p) {
    const stages = [{ name: 'Basics', q: `${p.topic} for beginners` }, { name: 'Practice', q: `${p.topic} practice exercises` }, { name: 'Apply', q: `how to apply ${p.topic} in daily life` }]
    const out: string[] = [`A path for “${p.topic}”. Do one stage at a time, and stop when you feel ready to move on:`]; const missing: string[] = []
    for (const [i, s] of stages.entries()) {
      out.push('', `${i + 1}. ${s.name}: search “${s.q}”`)
      if (getSearchKey()) { const v = await searchYouTubeVideos.run({ topic: s.q }); if (v.ok) out.push(...String(v.message).split('\n').slice(1, 3).map((l) => `   ${l.trim()}`)); else if (i === 0) missing.push(v.message) }
      else if (i === 0) missing.push('Videos: add your video search key in Settings → Modules to see real videos here.')
    }
    if (researchPrefs().enabled) { const w = await searchWeb.run({ query: `${p.topic} for beginners`, depth: 'quick' }); out.push('', w.ok ? `Reading material:\n${w.message.split('\n').filter((l) => /^\[\d/.test(l)).slice(0, 3).join('\n')}` : w.message) } else missing.push('Articles: turn on Web research to add sources.')
    if (missing.length) out.push('', ...missing)
    return ok(out.join('\n'), { data: { topic: p.topic }, card: { kind: 'plan', title: `Learning path: ${p.topic}`, lines: stages.map((s, i) => `${i + 1}. ${s.name}`), link: '/research', tone: 'info' } })
  },
})
export const GUIDANCE_ACTIONS = [createLifePlan, getLifePlan, updateLifePlan, reviewPersonalProgress, generateLearningPath]
void AREAS
