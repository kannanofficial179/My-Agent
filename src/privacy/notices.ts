/** A notification about a locked page must not repeat what is on it. */
import { MODULES, moduleLabel, noticeModules, type ModuleId } from './modules'
import { lockedOf, useLock } from './store'

/** Bobo's own messages can quote any of these. */
const PERSONAL: ModuleId[] = MODULES.map((m) => m.id).filter((id) => !['music', 'streaming', 'games', 'profile'].includes(id))

export function veil<T extends { title: string; body?: string; to?: string; focus?: string; assistant?: boolean }>(n: T, s = useLock.getState()): T {
  const locked = lockedOf(n.assistant ? PERSONAL : noticeModules(n), s)
  return locked.length ? { ...n, title: 'Hidden notification', body: `Unlock ${moduleLabel(locked[0])} to read it` } : n
}
/** True when Bobo's earlier messages should stay out of sight. */
export const historyHidden = (s = useLock.getState()) => lockedOf(PERSONAL, s).length > 0
