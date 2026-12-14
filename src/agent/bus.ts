/** Typed in-app event bus. Application services emit; the workflow engine (and anything else) listens. */
export interface AppEvents {
  'task.completed': { id: string; title: string }
  'reminder.dismissed': { id: string; title: string }
  'focus.completed': { minutes: number; label?: string }
  'game.completed': { gameId: string; level: string; won: boolean }
  'chess.finished': { gameId: string; result: 'win' | 'loss' | 'draw'; reason: string; moves: number; opponent: string }
  'note.created': { id: string; title: string }
  'task.created': { id: string; title: string; priority: string }
  'task.overdue': { id: string; title: string }
  'task.due_soon': { id: string; title: string }
  'reminder.fired': { id: string; title: string }
  'routine.completed': { id: string; title: string }
  'routine.all_completed': { date: string; count: number }
  'routine.missed': { id: string; title: string }
  'rule.missed': { id: string; title: string }
}
export type EventName = keyof AppEvents
type Handler<K extends EventName> = (payload: AppEvents[K]) => void

const handlers = new Map<string, Set<(p: unknown) => void>>()
export const bus = {
  on<K extends EventName>(event: K, cb: Handler<K>): () => void {
    const set = handlers.get(event) ?? handlers.set(event, new Set()).get(event)!
    set.add(cb as (p: unknown) => void)
    return () => set.delete(cb as (p: unknown) => void)
  },
  emit<K extends EventName>(event: K, payload: AppEvents[K]) {
    for (const cb of [...(handlers.get(event) ?? [])]) { try { cb(payload) } catch (e) { console.error('event handler failed', event, e) } }
  },
  /** For tests. */
  clear() { handlers.clear() },
}
export const EVENT_LABELS: Record<EventName, string> = {
  'task.completed': 'a task is completed', 'reminder.dismissed': 'a reminder is dismissed', 'focus.completed': 'a focus session ends',
  'game.completed': 'a game is completed', 'chess.finished': 'a chess game ends', 'note.created': 'a note is created',
  'task.created': 'a task is added', 'task.overdue': 'a task becomes overdue', 'task.due_soon': 'a task deadline is near', 'reminder.fired': 'a reminder goes off',
  'routine.completed': 'a routine is completed', 'routine.all_completed': 'all of today’s routines are done', 'routine.missed': 'a routine is missed', 'rule.missed': 'you report missing a rule',
}
