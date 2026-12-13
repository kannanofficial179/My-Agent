/**
 * Turns a goal into a small, realistic plan. These are general starting points, not professional advice: week 1 asks for one
 * short routine, and another is added each week only while the daily time the person gave still fits.
 */
import { addDays, dateKey } from '@/pa/logic'
import { adherence, dayRoutines, minutesOf, routineDayStreak } from '@/life/logic'
import type { PersonalRule, Routine, RoutineCompletion, RuleEntry } from '@/life/types'
import type { LifeArea, LifePlan, Milestone, PlanRoutine, PlanRule } from './types'

interface AreaDef { label: string; words: RegExp; routines: { name: string; start: string; minutes: number; category: string; repeat?: PlanRoutine['repeat']; days?: number[] }[]; rules: PlanRule[]; steps: string[]; topics: string[]; note?: string }
export const AREAS: Record<LifeArea, AreaDef> = {
  health: { label: 'Health', words: /\b(health\w*|fit\w*|weight|diet|eat\w*|sleep\w*|exercis\w*|workout|walk\w*|energy|body)\b/, note: 'This is general information, not medical advice. For medical concerns, talk to a doctor.',
    routines: [{ name: 'Morning walk', start: '07:00', minutes: 20, category: 'Fitness' }, { name: 'Stretching', start: '07:30', minutes: 10, category: 'Health' }, { name: 'Evening wind-down', start: '21:30', minutes: 15, category: 'Night Routine' }],
    rules: [{ title: 'Sleep before 11 PM', category: 'Health & Lifestyle' }, { title: 'Drink water through the day', category: 'Health & Lifestyle' }],
    steps: ['Walk on 4 of 7 days', 'Add stretching after the walk', 'Keep your sleep time on 5 nights', 'Look back: which habit felt easiest to keep?'], topics: ['beginner walking routine for health', 'how to build a healthy sleep routine', 'simple stretching routine for beginners'] },
  discipline: { label: 'Discipline', words: /\b(disciplin\w*|self[- ]control|procrastinat\w*|lazy|laziness|consisten\w*|willpower|wasting time)\b/,
    routines: [{ name: 'Plan tomorrow', start: '21:00', minutes: 10, category: 'Evening Routine' }, { name: 'First task before screens', start: '08:00', minutes: 25, category: 'Productivity' }, { name: 'Weekly review', start: '18:00', minutes: 20, category: 'Personal Growth', repeat: 'custom', days: [0] }],
    rules: [{ title: 'No phone for the first 30 minutes after waking', category: 'Digital Wellbeing' }, { title: 'No social media during work blocks', category: 'Digital Wellbeing' }],
    steps: ['Plan tomorrow on 4 evenings', 'Do the first task before screens on 3 mornings', 'Hold the phone rule on 5 mornings', 'Weekly review: what got in the way, and what helped?'], topics: ['how to build self discipline', 'stop procrastinating practical steps', 'how to build habits that last'] },
  career: { label: 'Career', words: /\b(career|job|work\w*|interview\w*|promotion|resume|cv|skills?|profession\w*)\b/,
    routines: [{ name: 'Skill practice', start: '19:00', minutes: 30, category: 'Study' }, { name: 'Update progress log', start: '21:00', minutes: 10, category: 'Work' }, { name: 'Reach out to one person', start: '12:30', minutes: 15, category: 'Work', repeat: 'custom', days: [3] }],
    rules: [{ title: 'Spend focused time on one skill daily', category: 'Learning' }, { title: 'Avoid unnecessary spending on courses before finishing one', category: 'Finance' }],
    steps: ['Practise a skill on 4 days', 'Keep a short log of what you learned', 'Message one person in your field', 'Look back: what is one thing you can show from this month?'], topics: ['how to plan a career change', 'how to prepare for a job interview', 'build a learning plan for a new skill'] },
  education: { label: 'Study', words: /\b(stud\w*|exam\w*|learn\w*|college|school|course|degree|revision|homework)\b/,
    routines: [{ name: 'Focused study block', start: '18:00', minutes: 45, category: 'Study' }, { name: 'Quick recap', start: '21:00', minutes: 10, category: 'Study' }, { name: 'Practice questions', start: '17:00', minutes: 30, category: 'Study', repeat: 'weekdays' }],
    rules: [{ title: 'Phone away during study blocks', category: 'Digital Wellbeing' }, { title: 'Sleep before 11 PM on exam weeks', category: 'Health & Lifestyle' }],
    steps: ['Do the study block on 4 days', 'Add a 10-minute recap at night', 'Try practice questions on weekdays', 'Look back: which topics need another pass?'], topics: ['how to study effectively', 'active recall and spaced repetition explained', 'how to make a study timetable'] },
  finance: { label: 'Money', words: /\b(money|financ\w*|sav\w*|budget\w*|debt|spend\w*|invest\w*|income|expenses?)\b/, note: 'This is general information, not financial advice.',
    routines: [{ name: 'Log today’s spending', start: '21:00', minutes: 5, category: 'Personal Growth' }, { name: 'Weekly money check', start: '18:00', minutes: 20, category: 'Personal Growth', repeat: 'custom', days: [0] }],
    rules: [{ title: 'Avoid unnecessary spending', category: 'Finance' }, { title: 'Save a fixed amount every month', category: 'Finance' }],
    steps: ['Log spending on 5 days', 'Do your first weekly money check', 'Set a small fixed amount to save', 'Look back: where did money go that you did not plan?'], topics: ['personal finance basics for beginners', 'how to make a simple monthly budget', 'how to start saving regularly'] },
  relationships: { label: 'Relationships', words: /\b(relationship\w*|friend\w*|family|communicat\w*|lonely|social|partner|people|talk\w*)\b/,
    routines: [{ name: 'Message someone you care about', start: '19:30', minutes: 10, category: 'Personal Growth' }, { name: 'Reflect on one conversation', start: '21:15', minutes: 10, category: 'Personal Growth' }],
    rules: [{ title: 'Put the phone away during meals with others', category: 'Personal Boundaries' }],
    steps: ['Message someone on 3 days', 'Note one conversation that went well', 'Plan one in-person meeting', 'Look back: which relationships gave you energy?'], topics: ['communication skills for beginners', 'how to listen better', 'how to build and keep friendships'] },
  confidence: { label: 'Confidence', words: /\b(confiden\w*|shy|anxi\w*|nervous|self[- ]esteem|public speaking|fear)\b/, note: 'If worry or low mood is affecting your daily life, consider talking to a professional. This is general information only.',
    routines: [{ name: 'Small brave step', start: '12:00', minutes: 10, category: 'Personal Growth' }, { name: 'Write one thing that went well', start: '21:15', minutes: 5, category: 'Evening Routine' }],
    rules: [{ title: 'Speak up once in every meeting or class', category: 'Personal Boundaries' }],
    steps: ['Take a small brave step on 3 days', 'Write what went well on 5 evenings', 'Raise the size of the step a little', 'Look back: what felt easier than it did a month ago?'], topics: ['how to build confidence step by step', 'public speaking tips for beginners', 'how to stop negative self talk'] },
  habits: { label: 'Daily habits', words: /\b(habit\w*|routine\w*|daily|morning|schedule|organi[sz]\w*)\b/,
    routines: [{ name: 'Morning start', start: '07:00', minutes: 15, category: 'Morning Routine' }, { name: 'Evening reset', start: '21:00', minutes: 15, category: 'Evening Routine' }, { name: 'Read', start: '21:30', minutes: 20, category: 'Personal Growth' }],
    rules: [{ title: 'Wake up at the same time every day', category: 'Discipline' }],
    steps: ['Do the morning start on 4 days', 'Add the evening reset', 'Read on 4 evenings', 'Look back: which routine would you miss if it stopped?'], topics: ['how to build a morning routine', 'how to build habits that last', 'a simple evening routine'] },
  productivity: { label: 'Productivity', words: /\b(productiv\w*|focus\w*|time management|prioriti\w*|distract\w*|deadline\w*)\b/,
    routines: [{ name: 'Top three tasks', start: '08:30', minutes: 10, category: 'Work' }, { name: 'Deep work block', start: '09:00', minutes: 50, category: 'Work', repeat: 'weekdays' }, { name: 'End-of-day shutdown', start: '17:30', minutes: 10, category: 'Work', repeat: 'weekdays' }],
    rules: [{ title: 'No social media during deep work', category: 'Digital Wellbeing' }],
    steps: ['Pick your top three tasks on 4 days', 'Do the deep work block on 3 days', 'Shut down at a fixed time', 'Look back: which block gave the most progress?'], topics: ['time management for beginners', 'how to focus better', 'deep work explained simply'] },
  growth: { label: 'Personal growth', words: /\b(grow\w*|new life|fresh start|better person|improve\w*|change my life|purpose|mindful\w*|reflect\w*)\b/,
    routines: [{ name: 'Morning intention', start: '07:00', minutes: 5, category: 'Morning Routine' }, { name: 'Learn something new', start: '20:00', minutes: 20, category: 'Personal Growth' }, { name: 'Evening reflection', start: '21:30', minutes: 10, category: 'Evening Routine' }],
    rules: [{ title: 'Spend less time on mindless scrolling', category: 'Digital Wellbeing' }, { title: 'Sleep before 11 PM', category: 'Health & Lifestyle' }],
    steps: ['Set an intention on 4 mornings', 'Learn something new on 3 evenings', 'Reflect on 4 evenings', 'Look back: what do you want more of?'], topics: ['how to start over and rebuild your life', 'small habits that change your life', 'how to build self awareness'] },
}
export const AREA_IDS = Object.keys(AREAS) as LifeArea[]
export const areaLabel = (a: LifeArea) => AREAS[a].label

/** The area a sentence is about, or null. Needs a clear match: "new life" alone is general growth. */
export function detectArea(text: string): LifeArea | null {
  const t = text.toLowerCase(); let best: LifeArea | null = null, bestN = 0
  for (const id of AREA_IDS) { const n = t.match(new RegExp(AREAS[id].words.source, 'g'))?.length ?? 0; if (n > bestN) { best = id; bestN = n } }
  return best
}
export function parseMinutes(text: string): number | null {
  const t = text.toLowerCase(); const m = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)?\b/.exec(t); if (!m) return null
  const v = Number(m[1]); const hour = !!m[2] && /^h/.test(m[2]); const mins = hour ? Math.round(v * 60) : Math.round(v)
  return mins >= 5 && mins <= 600 ? mins : null
}

export function buildPlan(area: LifeArea, goal: string, minutesPerDay: number, id: string, now = Date.now()): LifePlan {
  const def = AREAS[area]; const budget = Math.max(10, minutesPerDay)
  const routines: PlanRoutine[] = []; let used = 0
  for (const r of def.routines) {
    const minutes = Math.min(r.minutes, budget)
    if (routines.length && used + minutes > budget) continue
    routines.push({ name: r.name, start: r.start, category: r.category, repeat: r.repeat ?? 'daily', days: r.days ?? [], minutes, week: routines.length + 1 }); used += r.repeat === 'custom' ? 0 : minutes
  }
  const milestones: Milestone[] = def.steps.map((text, i) => ({ week: i + 1, text, done: false }))
  const g = goal.trim()
  return {
    id, schema: 1, area, goal: g, minutesPerDay: budget,
    summary: `A gentle four-week start for ${def.label.toLowerCase()}${g ? `: “${g}”` : ''}. Week 1 is one short routine; another is added each week only if the last one feels manageable. It uses at most about ${used} minutes a day.${def.note ? ` ${def.note}` : ''}`,
    shortTerm: [`This week: ${routines[0].name.toLowerCase()} for ${routines[0].minutes} minutes, at ${routines[0].start}.`, routines[1] ? `Next week: add “${routines[1].name}”.` : 'Next week: keep it going and notice how it feels.', 'In four weeks: look back at what stuck, then decide what to grow.'],
    routines, rules: def.rules.slice(0, 2), milestones, topics: def.topics, status: 'draft', applied: { rules: [], routines: [] }, createdAt: now, updatedAt: now,
  }
}

export interface Review { days: number; routinesDone: number; routinesPlanned: number; routinePct: number | null; prevPct: number | null; streak: number; rules: { title: string; followed: number; missed: number }[]; summary: string[]; next: string[] }
/** A look back over the last `days` days from the records that exist. It says "no data" instead of guessing. */
export function review(routines: Routine[], completions: RoutineCompletion[], rules: PersonalRule[], entries: RuleEntry[], now = new Date(), days = 7): Review {
  const today = dateKey(now); const nowMin = now.getHours() * 60 + now.getMinutes()
  const span = (from: number, to: number) => { let done = 0, planned = 0; for (let i = from; i >= to; i--) { const k = addDays(today, -i); for (const it of dayRoutines(routines, completions, k, nowMin, i === 0 ? 'today' : 'past')) { if (it.state === 'skipped') continue; if (i === 0 && it.state === 'pending') continue; planned++; if (it.state === 'done') done++ } } return { done, planned } }
  const cur = span(days - 1, 0), prev = span(2 * days - 1, days)
  const pct = (x: { done: number; planned: number }) => (x.planned ? Math.round(x.done / x.planned * 100) : null)
  const rs = rules.filter((r) => r.status === 'active').map((r) => { const a = adherence(r, entries, addDays(today, -(days - 1)), today, today); return { title: r.title, followed: a.followed, missed: a.missed } }).filter((r) => r.followed + r.missed > 0)
  const routinePct = pct(cur), prevPct = pct(prev), streak = routineDayStreak(routines, completions, today)
  const summary: string[] = []; const next: string[] = []
  if (routinePct === null && !rs.length) { summary.push('There is nothing recorded for this period yet, so I can’t say how it went.'); next.push('Pick one routine or rule and mark it for a few days. Then I can review something real.') }
  else {
    if (routinePct !== null) summary.push(`You completed ${cur.done} of ${cur.planned} planned routines (${routinePct}%).`)
    if (routinePct !== null && prevPct !== null) summary.push(routinePct > prevPct ? `That is up from ${prevPct}% the week before.` : routinePct < prevPct ? `That is down from ${prevPct}% the week before, which is normal after a busy stretch.` : `Same as the week before (${prevPct}%).`)
    if (streak > 1) summary.push(`${streak} days in a row with everything done or skipped.`)
    for (const r of rs.filter((x) => x.followed > 0).slice(0, 2)) summary.push(`“${r.title}”: followed ${r.followed} of ${r.followed + r.missed} marked days.`)
    if (routinePct !== null && routinePct >= 80) next.push('This is going well. If it still feels easy, add one small routine, not several.')
    else if (routinePct !== null && routinePct >= 50) next.push('Keep the same plan another week. Moving the hardest routine to a better time often helps.')
    else if (routinePct !== null) next.push('Try shrinking the plan: keep one routine and make it smaller, like 5 minutes. Consistency matters more than size.')
    const slip = rs.filter((x) => x.missed > x.followed)[0]; if (slip) next.push(`“${slip.title}” was missed more than followed. Is it too strict, or at the wrong time?`)
  }
  return { days, routinesDone: cur.done, routinesPlanned: cur.planned, routinePct, prevPct, streak, rules: rs, summary, next }
}
export { minutesOf }
