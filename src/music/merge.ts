/**
 * Three-way merge of one music record: what this device last synced (`base`), what it has now (`mine`) and what the
 * account has now (`theirs`). A change made on only one side is always kept; nothing is replaced wholesale.
 */
export type Rec = Record<string, unknown>

/** JSON with sorted keys, so equal records are equal strings. */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canon(x ?? null)).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v as Rec).sort().filter((k) => (v as Rec)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon((v as Rec)[k])}`).join(',')}}`
  return JSON.stringify(v) ?? 'null'
}
const same = (a: unknown, b: unknown) => (a === undefined || b === undefined ? a === b : canon(a) === canon(b))
const num = (v: unknown) => (typeof v === 'number' ? v : 0)

/** Lists of ids: additions from both sides are kept, removals from either side are honoured, order follows whoever reordered. */
function list(base: string[] | undefined, mine: string[], theirs: string[], preferMine: boolean): string[] {
  const was = base ?? []
  const gone = new Set(was.filter((x) => !mine.includes(x) || !theirs.includes(x)))
  const order = (side: string[]) => side.filter((x) => was.includes(x)).join('\n') !== was.filter((x) => side.includes(x)).join('\n')
  const first = base && order(mine) !== order(theirs) ? (order(mine) ? mine : theirs) : preferMine ? mine : theirs
  const second = first === mine ? theirs : mine
  return [...new Set([...first, ...second])].filter((x) => !gone.has(x))
}

type Entry = Rec & { title: string; page?: string }
const entryKey = (e: Entry) => `${e.page ?? ''}|${e.title.toLowerCase()}`
/** A soundtrack's known songs: the union, and a playable source found on either device is kept. */
function entries(mine: Entry[], theirs: Entry[]): Entry[] {
  const out = new Map(theirs.map((e) => [entryKey(e), e]))
  for (const e of mine) {
    const t = out.get(entryKey(e))
    if (!t) { out.set(entryKey(e), e); continue }
    const better = t.trackId ? t : e.trackId ? e : num(e.checkedAt) > num(t.checkedAt) ? e : t
    const next: Entry = { ...e, ...t, ...(better.trackId ? { trackId: better.trackId } : {}) }
    for (const k of ['status', 'reason', 'checkedAt']) if (better[k] === undefined) delete next[k]; else next[k] = better[k]
    out.set(entryKey(e), next)
  }
  return [...out.values()]
}

export function merge3(base: Rec | undefined, mine: Rec, theirs: Rec): Rec {
  // a genuine clash goes to the more recently edited record; a tie goes to the account's copy
  const preferMine = num(mine.updatedAt) > num(theirs.updatedAt)
  const out: Rec = {}
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const b = base?.[k]; const m = mine[k]; const t = theirs[k]
    let v: unknown
    if (same(m, t)) v = m
    else if (base && same(m, b)) v = t
    else if (base && same(t, b)) v = m
    else if (m === undefined && !base) v = t
    else if (t === undefined && !base) v = m
    else if (k === 'trackIds' || k === 'removed' || k === 'tags' || k === 'dismissed') v = list(b as string[] | undefined, (m ?? []) as string[], (t ?? []) as string[], preferMine)
    else if (k === 'expected') v = entries((m ?? []) as Entry[], (t ?? []) as Entry[])
    else if (k === 'art') v = (m as { provider?: string } | undefined)?.provider ? ((t as { provider?: string } | undefined)?.provider && !preferMine ? t : m) : (t ?? m)   // a found cover beats none
    else if (k === 'playCount') v = base ? num(b) + Math.max(0, num(m) - num(b)) + Math.max(0, num(t) - num(b)) : Math.max(num(m), num(t))
    else if (k === 'lastPlayedAt' || k === 'updatedAt' || k === 'discoveredAt' || k === 'artAt') v = Math.max(num(m), num(t))
    else if (k === 'createdAt' || k === 'addedAt') v = Math.min(num(m) || Infinity, num(t) || Infinity)
    else if (k === 'favourite' && !base) v = !!(m || t)
    else v = preferMine ? m : t
    if (v !== undefined) out[k] = v
  }
  return out
}

/**
 * What the account should hold after this device syncs. `undefined` means "no such record", `null` means "deleted".
 * An edit always survives a deletion made elsewhere, so nothing you changed is silently lost.
 */
export function resolve(base: string | null | undefined, mine: string | undefined, theirs: string | null | undefined, deletedAt = 0): string | null | undefined {
  if (theirs === undefined) return mine ?? (base === undefined ? undefined : null)
  if (mine === undefined) {
    if (base === undefined || base === null) return theirs
    return theirs === base || theirs === null ? null : theirs
  }
  if (theirs === null) {
    if (base === undefined) { const m = JSON.parse(mine) as Rec; return num(m.createdAt ?? m.addedAt) > deletedAt ? mine : null }
    return base === null || mine !== base ? mine : null
  }
  return canon(merge3(base ? (JSON.parse(base) as Rec) : undefined, JSON.parse(mine) as Rec, JSON.parse(theirs) as Rec))
}
