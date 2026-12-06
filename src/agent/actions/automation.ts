import { z } from 'zod'
import type { Workflow } from '@/db/types'
import { newId } from '@/lib/game'
import { useApp } from '@/store/app'
import { engine } from '../workflow/engine'
import { describeTrigger } from '../workflow/schedule'
import { defineAction, fail, ok } from './types'

export const themeSource = (t: 'dark' | 'light') => `theme:${t}`
const NAMES = { dark: 'Dark mode at night', light: 'Light mode in the morning' } as const
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

const findTheme = async (t: 'dark' | 'light') => (await engine.list()).find((w) => w.source === themeSource(t))

/** Daily automation that switches the theme. One per theme: asking again updates it instead of duplicating it. */
export const setThemeAutomation = defineAction({
  name: 'setThemeAutomation', group: 'application', risk: 'normal', description: 'Switch to dark or light mode automatically every day at a time (default times are in Settings).',
  schema: z.object({ theme: z.enum(['dark', 'light']), time: z.string().regex(HHMM).optional() }),
  async run(p) {
    const s = useApp.getState().settings
    const time = p.time ?? (p.theme === 'dark' ? s.nightModeTime : s.morningModeTime)
    if (!HHMM.test(time)) return fail('That time is not valid.')
    const trigger = { type: 'schedule' as const, time, days: [] as number[], tz: s.timezone }
    const step = { id: 'theme', action: 'changeTheme', params: { theme: p.theme }, dependsOn: [] as string[], label: `Switch to ${p.theme} mode` }
    const cur = await findTheme(p.theme)
    if (cur) {
      const same = cur.trigger.type === 'schedule' && cur.trigger.time === time && cur.trigger.tz === s.timezone
      if (same && cur.enabled) return ok('already', { data: { id: cur.id, theme: p.theme, time, state: 'exists' }, duplicate: true })
      const r = await engine.save({ ...cur, trigger, enabled: true }); if (!r.ok) return fail(r.errors.join(' '))
      return ok('changed', { data: { id: cur.id, theme: p.theme, time, state: 'changed' } })
    }
    const now = Date.now()
    const w: Workflow = { id: newId(), name: NAMES[p.theme], description: `Automatically switches to ${p.theme} mode every day.`, enabled: true, trigger, steps: [step], createdAt: now, updatedAt: now, source: themeSource(p.theme) }
    const r = await engine.save(w); if (!r.ok) return fail(r.errors.join(' '))
    return ok('created', { data: { id: w.id, theme: p.theme, time, state: 'created' }, card: { kind: 'workflow', title: NAMES[p.theme], lines: [describeTrigger(r.workflow.trigger), 'Runs while the app is open'], link: '/workflows' } })
  },
  verify: async (p, r) => {
    const w = await engine.get((r.data as { id: string }).id); const t = (r.data as { time: string }).time
    return !!w && w.enabled && w.source === themeSource(p.theme) && w.trigger.type === 'schedule' && w.trigger.time === t && !!w.nextRunAt
  },
})

/** After the default times or the time zone change in Settings, move the existing theme automations to match. */
export async function syncThemeAutomations() {
  const s = useApp.getState().settings
  for (const t of ['dark', 'light'] as const) {
    const w = await findTheme(t); if (!w || w.trigger.type !== 'schedule') continue
    const time = t === 'dark' ? s.nightModeTime : s.morningModeTime
    if (w.trigger.time !== time || w.trigger.tz !== s.timezone) await engine.save({ ...w, trigger: { ...w.trigger, time, tz: s.timezone } })
  }
}
export const AUTOMATION_ACTIONS = [setThemeAutomation]
