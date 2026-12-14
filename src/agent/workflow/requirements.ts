/** What stands between a draft and running it. Pure: facts that need looking up are passed in. */
import type { Workflow, WorkflowStep } from '@/db/types'
import { missingFields, needsApproval } from './capabilities'

export interface Need { stepId?: string; level: 'blocker' | 'warning' | 'info'; text: string }
export interface Facts { aiReady: boolean; /** Songs in the library per language; undefined while it is being read. */ songs?: { total: number; byLanguage: Record<string, number> } }

function forStep(s: WorkflowStep, f: Facts): Omit<Need, 'stepId'>[] {
  if (s.unresolved) return [{ level: 'blocker', text: `Not supported yet: “${s.unresolved}”. Pick an action for it, or remove it.` }]
  const out: Omit<Need, 'stepId'>[] = missingFields(s).map((text) => ({ level: 'blocker', text }))
  if (s.action === 'aiAssist' && !f.aiReady) out.push({ level: 'blocker', text: 'Needs an AI provider. Set one up in Settings → Assistant.' })
  if (s.action === 'getApiUsageReport') out.push({ level: 'info', text: 'Reports the calls counted on this device. A provider’s own account limits can’t be read from here.' })
  if (s.action === 'generateMusicQueue' || s.action === 'playMusic') {
    const lang = typeof s.params.language === 'string' ? s.params.language : ''
    if (f.songs && !f.songs.total) out.push({ level: 'warning', text: 'Your music library has no songs yet.' })
    else if (f.songs && lang && !f.songs.byLanguage[lang]) out.push({ level: 'warning', text: `No ${lang[0].toUpperCase() + lang.slice(1)} songs are saved in your library yet.` })
    out.push({ level: 'info', text: 'Your browser may not start sound until you have tapped the app.' })
  }
  if (s.action === 'startChessMatch') out.push({ level: 'info', text: 'Opens a new chess game; you make the moves.' })
  if (s.action === 'readPlugin' || s.action === 'writePlugin') out.push({ level: 'warning', text: 'Waits for you to connect the plugin if it isn’t connected.' })
  if (needsApproval(s.action)) out.push({ level: 'info', text: 'Asks for your approval every time.' })
  return out
}

export function requirements(w: Pick<Workflow, 'trigger' | 'steps'>, f: Facts): Need[] {
  const out: Need[] = w.steps.flatMap((s) => forStep(s, f).map((n) => ({ ...n, stepId: s.id })))
  if (w.trigger.type === 'schedule' || w.trigger.type === 'monthly' || w.trigger.type === 'once') out.push({ level: 'info', text: `Times follow this device’s clock (${Intl.DateTimeFormat().resolvedOptions().timeZone}), and it runs only while Hobbay is open.` })
  if (w.steps.length > 1) out.push({ level: 'info', text: 'Steps run in order. If one fails, the ones after it are skipped.' })
  return out
}
