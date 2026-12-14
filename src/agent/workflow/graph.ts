/** The workflow as a graph: layout for drawing, and the edits the canvas makes. Pure. */
import type { WorkflowStep } from '@/db/types'

export const TRIGGER_NODE = '__trigger'
export interface Edge { from: string; to: string }
export interface Point { x: number; y: number }

/** Steps with nothing before them hang off the trigger. */
export const edgesOf = (steps: WorkflowStep[]): Edge[] => steps.flatMap((s) => (s.dependsOn.length ? s.dependsOn.map((from) => ({ from, to: s.id })) : [{ from: TRIGGER_NODE, to: s.id }]))

/** Longest path from the trigger (which is 0). Tolerates a cycle so a bad draft can still be drawn and fixed. */
export function depths(steps: WorkflowStep[]): Map<string, number> {
  const byId = new Map(steps.map((s) => [s.id, s])); const out = new Map<string, number>([[TRIGGER_NODE, 0]]); const open = new Set<string>()
  const depth = (id: string): number => {
    const known = out.get(id); if (known !== undefined) return known
    if (open.has(id)) return 1
    open.add(id)
    const d = 1 + Math.max(0, ...(byId.get(id)?.dependsOn ?? []).filter((p) => byId.has(p)).map(depth))
    open.delete(id); out.set(id, d); return d
  }
  steps.forEach((s) => depth(s.id)); return out
}

/** Rows by depth, each row centred. `gap` is the distance between node origins. */
export function layout(steps: WorkflowStep[], gap: { x: number; y: number }): { pos: Map<string, Point>; width: number; height: number } {
  const d = depths(steps); const rows: string[][] = []
  for (const id of [TRIGGER_NODE, ...steps.map((s) => s.id)]) (rows[d.get(id)!] ??= []).push(id)
  const wide = Math.max(...rows.map((r) => r?.length ?? 0)); const pos = new Map<string, Point>()
  rows.forEach((row, y) => row.forEach((id, i) => pos.set(id, { x: (i + (wide - row.length) / 2) * gap.x, y: y * gap.y })))
  return { pos, width: wide * gap.x, height: rows.length * gap.y }
}

/** True when `target` can already be reached from `start`, so linking target → start would loop. */
function reaches(steps: WorkflowStep[], start: string, target: string): boolean {
  if (start === target) return true
  return steps.filter((s) => s.dependsOn.includes(start)).some((s) => reaches(steps, s.id, target))
}

/** Make `to` run after `from`. From the trigger means: after nothing else. Returns null when not allowed. */
export function connect(steps: WorkflowStep[], from: string, to: string): WorkflowStep[] | null {
  if (to === TRIGGER_NODE || from === to) return null
  if (from !== TRIGGER_NODE && reaches(steps, to, from)) return null
  return steps.map((s) => (s.id !== to ? s : { ...s, dependsOn: from === TRIGGER_NODE ? [] : [...new Set([...s.dependsOn, from])] }))
}
export const disconnect = (steps: WorkflowStep[], from: string, to: string): WorkflowStep[] =>
  steps.map((s) => (s.id !== to ? s : { ...s, dependsOn: s.dependsOn.filter((p) => p !== from), join: s.dependsOn.length > 2 ? s.join : undefined }))

/** Removing a step hands its parents to its children; a condition that read its result goes with it. */
export function removeStep(steps: WorkflowStep[], id: string): WorkflowStep[] {
  const gone = steps.find((s) => s.id === id); if (!gone) return steps
  return steps.filter((s) => s.id !== id).map((s) => ({
    ...s,
    dependsOn: s.dependsOn.includes(id) ? [...new Set([...s.dependsOn.filter((p) => p !== id), ...gone.dependsOn])] : s.dependsOn,
    when: s.when?.source === 'step' && s.when.ref === id ? undefined : s.when,
  }))
}

/** One after another, so the simple list editor may reorder it. */
export const isLinear = (steps: WorkflowStep[]) => steps.every((s, i) => !s.dependsOn.length || (i > 0 && s.dependsOn.length === 1 && s.dependsOn[0] === steps[i - 1].id))
