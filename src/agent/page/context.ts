/**
 * What is on screen right now: the module and page from the address, plus whatever the screen itself says is open or selected
 * (always with its stored id). It is live state only. A screen that closes takes its entry with it, so nothing here can be stale;
 * what was *talked about* stays in the conversation context (agent/context.ts).
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import { useVideo } from '@/streaming/player'
import { currentLocation } from '../nav'

export type EntityType = 'playlist' | 'song' | 'note' | 'task' | 'video' | 'collection' | 'rule' | 'routine' | 'person' | 'assistant' | 'budget'
export interface Entity { type: EntityType; id: string; name: string }
export interface Published {
  /** The thing this page is about (an open playlist or note). */
  entity?: Entity
  /** Something picked on it (a song, a task). */
  selected?: Entity
  workflow?: string
  /** A sheet or full-screen view over the page; what it shows wins over the page underneath. */
  modal?: string
}
export interface PageContext {
  module: string; page: string; route: string; pageTitle: string
  entityType?: EntityType; entityId?: string; entityName?: string
  entity?: Entity
  selectedEntity?: Entity
  availableActions: string[]
  currentWorkflow?: string
  modal?: string
  timestamp: number
  contextVersion: number
}

const useLayers = create<{ layers: Record<string, Published>; version: number }>(() => ({ layers: {}, version: 0 }))
export const publishPage = (key: string, entry: Published) => useLayers.setState((s) => ({ layers: { ...s.layers, [key]: entry }, version: s.version + 1 }))
export const withdrawPage = (key: string) => useLayers.setState((s) => { if (!(key in s.layers)) return s; const layers = { ...s.layers }; delete layers[key]; return { layers, version: s.version + 1 } })
/** For tests. */
export const clearPage = () => useLayers.setState({ layers: {}, version: 0 })

/** A screen's one line: say what is open while it is open. Pass null when there is nothing. */
export function usePagePublish(key: string, entry: Published | null) {
  const json = entry ? JSON.stringify(entry) : ''
  useEffect(() => {
    if (!json) return
    publishPage(key, JSON.parse(json) as Published)
    return () => withdrawPage(key)
  }, [key, json])
}

// ---------------------------------------------------------------- the address
const ROUTES: [RegExp, string, string, string][] = [
  [/^\/$/, 'home', 'home', 'Home'], [/^\/notes$/, 'notes', 'notes', 'Notes'], [/^\/tasks$/, 'tasks', 'tasks', 'Tasks'], [/^\/calendar$/, 'calendar', 'calendar', 'Calendar'],
  [/^\/progress$/, 'progress', 'progress', 'Progress'], [/^\/music\/add$/, 'music', 'music-add', 'Add music'], [/^\/music$/, 'music', 'music', 'Music'],
  [/^\/streaming\/playlist\//, 'streaming', 'video-playlist', 'Video playlist'], [/^\/streaming$/, 'streaming', 'streaming', 'Streaming'],
  [/^\/cloud$/, 'cloud', 'cloud', 'Cloud'], [/^\/nutrition$/, 'nutrition', 'nutrition', 'Nutrition'], [/^\/drive$/, 'driving', 'driving', 'Driving Mode'], [/^\/settings$/, 'settings', 'settings', 'Settings'], [/^\/workflows$/, 'automations', 'workflows', 'Automations'],
  [/^\/(play|versus|puzzles|openings|learn|coach|games|analysis|brain|training|g|leaderboard|achievements)(\/|$)/, 'games', 'games', 'Games'],
]
const ACTIONS_FOR: Record<EntityType, string[]> = {
  playlist: ['add-song', 'add-soundtrack', 'remove-song', 'play', 'shuffle', 'create-similar'],
  song: ['add-to-playlist', 'play', 'remove-from-playlist'],
  note: ['append', 'rename', 'delete'],
  task: ['complete', 'rename', 'delete'],
  video: ['add-to-collection', 'remove-from-collection'],
  collection: ['add-video', 'remove-video', 'play'],
  rule: ['complete', 'pause', 'update', 'delete'],
  person: ['guidance', 'update', 'add-note', 'delete'],
  budget: ['record-payment', 'add-expense', 'add-person'],
  assistant: ['update', 'activate', 'set-default', 'delete'],
  routine: ['complete', 'skip', 'reschedule', 'update', 'delete'],
}

export function pageContext(): PageContext {
  const [path, query = ''] = currentLocation().split('?')
  const hit = ROUTES.find(([re]) => re.test(path))
  const [module, page, title] = hit ? [hit[1], hit[2], hit[3]] : [path.split('/')[1] || 'home', path.split('/')[1] || 'home', path]     // a new screen still gets a module
  const { layers, version } = useLayers.getState()
  const all = Object.values(layers).sort((a, b) => Number(!!a.modal) - Number(!!b.modal))
  const top = <K extends keyof Published>(k: K) => [...all].reverse().find((l) => l[k])?.[k] as Published[K]
  const entity = top('entity')
  const open = module === 'streaming' ? useVideo.getState().video : null
  const selected = top('selected') ?? (open ? { type: 'video' as const, id: open.id, name: open.title } : undefined)
  const focus = entity ?? selected
  const detail = entity ? `${entity.type}-detail` : page
  const tab = new URLSearchParams(query).get('tab')
  return {
    module, page: entity ? detail : tab ? `${page}-${tab}` : page,
    route: entity ? `${path.replace(/\/[^/]*$/, '') || path}/:id` : path, pageTitle: entity?.name ?? title,
    entityType: focus?.type, entityId: focus?.id, entityName: focus?.name, entity, selectedEntity: selected,
    availableActions: [...new Set([entity, selected].flatMap((e) => (e ? ACTIONS_FOR[e.type] : [])))],
    currentWorkflow: top('workflow'), modal: top('modal'), timestamp: Date.now(), contextVersion: version,
  }
}

/** The one-line "Working with: …" under the assistant's title; re-reads when anything on screen changes. */
export function useWorkingWith(): string {
  useLayers((s) => s.version); useVideo((s) => s.video?.id)
  const p = pageContext()
  const what = p.modal ? p.selectedEntity ?? p.entity : p.entity ?? p.selectedEntity
  return what ? `${what.name || 'Untitled'} ${what.type === 'collection' ? 'video playlist' : what.type}` : ''
}

// ---------------------------------------------------------------- after a refresh
const OPEN = 'gm-open:'
const given = new Set<string>()
export function rememberOpen(key: string, id: string | null) {
  try { if (id) sessionStorage.setItem(OPEN + key, id); else sessionStorage.removeItem(OPEN + key) } catch { /* private mode */ }
}
/** What was open before the page was reloaded; handed out once per load. */
export function reopen(key: string): string | null {
  if (given.has(key)) return null
  given.add(key)
  try { return sessionStorage.getItem(OPEN + key) } catch { return null }
}
