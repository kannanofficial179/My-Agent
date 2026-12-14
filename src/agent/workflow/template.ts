import type { WorkflowStep } from '@/db/types'

export interface Scope {
  payload?: unknown
  steps: Record<string, { ok: boolean; message?: string; data?: unknown }>
  clock: { iso: string; hour: number; weekday: number; today: string; tomorrow: string }
  /** Real app numbers (open tasks, routines left…), read when a step asks for them. */
  state?: Record<string, number>
}

export function getPath(obj: unknown, path?: string): unknown {
  if (!path) return obj
  let cur: unknown = obj
  for (const k of path.split('.')) { if (cur === null || cur === undefined || typeof cur !== 'object') return undefined; cur = (cur as Record<string, unknown>)[k] }
  return cur
}

/** `"{{payload.result}}"` keeps the raw value's type; text containing `{{...}}` is interpolated. */
export function resolveValue(v: unknown, scope: Scope): unknown {
  if (typeof v === 'string') {
    const whole = /^\{\{\s*([\w.]+)\s*\}\}$/.exec(v)
    if (whole) return getPath(scope, whole[1])
    return v.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, p) => { const x = getPath(scope, p); return x === undefined || x === null ? '' : String(x) })
  }
  if (Array.isArray(v)) return v.map((x) => resolveValue(x, scope))
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, resolveValue(x, scope)]))
  return v
}

export function evalCondition(c: NonNullable<WorkflowStep['when']>, scope: Scope): boolean {
  const left = c.source === 'state' ? scope.state?.[c.ref] : c.source === 'step' ? getPath(scope.steps[c.ref], c.path ?? 'ok') : c.ref === 'payload' ? getPath(scope.payload, c.path) : getPath(scope.clock, c.path ?? c.ref)
  const right = c.value
  switch (c.op) {
    case 'eq': return left === right
    case 'neq': return left !== right
    case 'gt': return Number(left) > Number(right)
    case 'lt': return Number(left) < Number(right)
    case 'in': return Array.isArray(right) && right.includes(left)
  }
}
