/** Where the canvas draws each node: the place it was dragged to, otherwise the automatic layout. */
import type { Workflow } from '@/db/types'
import { TRIGGER_NODE, layout, type Point } from '../graph'

export const NODE_W = 208, NODE_H = 58
export const GAP = { x: 232, y: 112 }
export const BLOCK_TYPE = 'application/x-hobbay-block'

export function positions(w: Pick<Workflow, 'steps' | 'triggerPos'>): Map<string, Point> {
  const auto = layout(w.steps, GAP).pos
  if (w.triggerPos) auto.set(TRIGGER_NODE, w.triggerPos)
  for (const s of w.steps) if (s.pos) auto.set(s.id, s.pos)
  return auto
}
