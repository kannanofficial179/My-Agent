import type { z } from 'zod'
import { APP_ACTIONS } from './app'
import { CHESS_ACTIONS } from './chess'
import { GAME_ACTIONS } from './games'
import { PERSONAL_ACTIONS } from './personal'
import { WORKFLOW_ACTIONS } from './workflows'
import { MUSIC_ACTIONS } from './music'
import { MUSIC_DJ_ACTIONS } from './musicDj'
import { PLUGIN_ACTIONS } from './plugins'
import { PLUGIN_ACTIONS_2 } from './plugins2'
import { PLANNING_ACTIONS } from './planning'
import { AUTOMATION_ACTIONS } from './automation'
import { MEMORY_ACTIONS } from './memory'
import { INTEGRATION_ACTIONS } from './integrations'
import { IMAGE_ACTIONS } from './images'
import { NEUROQUEST_ACTIONS } from './neuroquest'
import { CLOUD_ACTIONS } from './cloud'
import { DRIVING_ACTIONS } from './driving'
import { STREAMING_ACTIONS } from './streaming'
import { STREAMING_FILE_ACTIONS } from './streamingFiles'
import { MUSIC_PLAYLIST_ACTIONS } from './musicPlaylists'
import { PAGE_ACTIONS } from './page'
import { LIFE_ACTIONS } from './life'
import { PEOPLE_ACTIONS } from './people'
import { STUDIO_ACTIONS } from './studio'
import { RESEARCH_ACTIONS } from './research'
import { GUIDANCE_ACTIONS } from './guidance'
import { BRAIN_ACTIONS } from './brain'
import { AI_ACTIONS } from './ai'
import { BUDGET_ACTIONS } from './budgets'
import { BROWSER_ACTIONS } from './browser'
import { FILE_ACTIONS } from './files'
import { NUTRITION_ACTIONS, NUTRITION_ALIASES } from './nutrition'
import type { ActionDef } from './types'

/** The Agent Action Registry: every capability the assistant (and workflows) may use. Nothing else is reachable. */
export const ALL_ACTIONS: ActionDef<z.ZodType>[] = [...PERSONAL_ACTIONS, ...STREAMING_FILE_ACTIONS, ...CLOUD_ACTIONS, ...DRIVING_ACTIONS, ...NUTRITION_ACTIONS, ...GAME_ACTIONS, ...CHESS_ACTIONS, ...APP_ACTIONS, ...WORKFLOW_ACTIONS, ...MUSIC_ACTIONS, ...MUSIC_DJ_ACTIONS, ...PLUGIN_ACTIONS, ...PLUGIN_ACTIONS_2, ...PLANNING_ACTIONS, ...AUTOMATION_ACTIONS, ...MEMORY_ACTIONS, ...INTEGRATION_ACTIONS, ...STREAMING_ACTIONS, ...MUSIC_PLAYLIST_ACTIONS, ...PAGE_ACTIONS, ...LIFE_ACTIONS, ...PEOPLE_ACTIONS, ...STUDIO_ACTIONS, ...RESEARCH_ACTIONS, ...GUIDANCE_ACTIONS, ...BRAIN_ACTIONS, ...AI_ACTIONS, ...IMAGE_ACTIONS, ...NEUROQUEST_ACTIONS, ...BUDGET_ACTIONS, ...BROWSER_ACTIONS, ...FILE_ACTIONS] as ActionDef<z.ZodType>[]
export const ACTIONS: Record<string, ActionDef<z.ZodType>> = Object.fromEntries(ALL_ACTIONS.map((a) => [a.name, a]))
for (const [also, name] of Object.entries(NUTRITION_ALIASES)) ACTIONS[also] = ACTIONS[name]

export function describeActions() {
  return ALL_ACTIONS.map((a) => ({ name: a.name, group: a.group, risk: a.risk, description: a.description }))
}
