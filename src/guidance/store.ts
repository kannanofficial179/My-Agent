import { create } from 'zustand'
import { getDb } from '@/db/db'
import { newId } from '@/lib/game'
import { dateKey } from '@/pa/logic'
import { useLife } from '@/life/store'
import { buildPlan } from './logic'
import type { LifeArea, LifePlan } from './types'

export class PlanError extends Error {}
function need(c: unknown, m: string): asserts c { if (!c) throw new PlanError(m) }
interface S {
  loaded: boolean; plans: LifePlan[]
  load: () => Promise<void>
  create: (area: LifeArea, goal: string, minutes: number) => Promise<LifePlan>
  update: (id: string, patch: Partial<Pick<LifePlan, 'goal' | 'minutesPerDay' | 'status'>> & { milestones?: LifePlan['milestones'] }) => Promise<LifePlan>
  approve: (id: string) => Promise<LifePlan>
  /** Creates the plan's rules and routines as real records. Only called after the person agrees. */
  apply: (id: string, o?: { week?: number }) => Promise<{ rules: number; routines: number; skipped: number }>
  remove: (id: string) => Promise<void>
  current: () => LifePlan | undefined
}
const upsert = (l: LifePlan[], r: LifePlan) => (l.some((x) => x.id === r.id) ? l.map((x) => (x.id === r.id ? r : x)) : [r, ...l])
const save = async (p: LifePlan) => { const db = await getDb(); await db.put('lifePlans', p); need(await db.get('lifePlans', p.id), 'The plan could not be saved.') }

export const usePlans = create<S>((set, get) => ({
  loaded: false, plans: [],
  async load() { set({ plans: (await (await getDb()).getAll('lifePlans')).sort((a, b) => b.createdAt - a.createdAt), loaded: true }) },
  async create(area, goal, minutes) { const p = buildPlan(area, goal, minutes, newId()); await save(p); set({ plans: upsert(get().plans, p) }); return p },
  async update(id, patch) {
    const cur = get().plans.find((p) => p.id === id); need(cur, 'That plan no longer exists.')
    const next: LifePlan = { ...cur, ...patch, goal: patch.goal ?? cur.goal, updatedAt: Date.now() }
    if (patch.minutesPerDay && patch.minutesPerDay !== cur.minutesPerDay && cur.status === 'draft') { const r = buildPlan(cur.area, next.goal, patch.minutesPerDay, id, cur.createdAt); Object.assign(next, { routines: r.routines, rules: r.rules, milestones: r.milestones, summary: r.summary, shortTerm: r.shortTerm, minutesPerDay: r.minutesPerDay }) }
    await save(next); set({ plans: upsert(get().plans, next) }); return next
  },
  async approve(id) { const p = await get().update(id, { status: get().plans.find((x) => x.id === id)?.status === 'applied' ? 'applied' : 'approved' }); return p },
  async apply(id, o = {}) {
    const p = get().plans.find((x) => x.id === id); need(p, 'That plan no longer exists.'); need(p.status !== 'draft', 'Approve the plan first. I only create things you have agreed to.')
    const L = useLife.getState(); if (!L.loaded) await L.load()
    let rules = 0, routines = 0, skipped = 0; const ids = { rules: [...p.applied.rules], routines: [...p.applied.routines] }
    const maxWeek = o.week ?? 1
    for (const r of p.rules.slice(0, maxWeek === 1 ? 1 : 2)) {
      const same = useLife.getState().rules.find((x) => x.status !== 'archived' && x.title.toLowerCase() === r.title.toLowerCase())
      if (same) { skipped++; if (!ids.rules.includes(same.id)) ids.rules.push(same.id); continue }
      const row = await L.addRule({ title: r.title, category: r.category, description: `From my ${p.area} plan.` }); ids.rules.push(row.id); rules++
    }
    for (const r of p.routines.filter((x) => x.week <= maxWeek)) {
      const same = useLife.getState().routines.find((x) => x.name.toLowerCase() === r.name.toLowerCase() && x.start === r.start)
      if (same) { skipped++; if (!ids.routines.includes(same.id)) ids.routines.push(same.id); continue }
      const row = await L.addRoutine({ name: r.name, category: r.category, start: r.start, durationMin: r.minutes, repeat: r.repeat, days: r.days, description: `From my ${p.area} plan, week ${r.week}.` }); ids.routines.push(row.id); routines++
    }
    await get().update(id, { status: 'applied' }); const cur = get().plans.find((x) => x.id === id)!
    const next = { ...cur, applied: ids, startedOn: cur.startedOn ?? dateKey(new Date()) }; await save(next); set({ plans: upsert(get().plans, next) })
    return { rules, routines, skipped }
  },
  async remove(id) { await (await getDb()).delete('lifePlans', id); set({ plans: get().plans.filter((p) => p.id !== id) }) },
  current: () => get().plans.find((p) => p.status !== 'draft') ?? get().plans[0],
}))
