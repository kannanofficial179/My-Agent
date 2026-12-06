import { getContextRow, putContextRow } from '../storage'

/** Idempotency: the same key never creates a second record. `exists` confirms the earlier record is still there. */
export async function once<T extends { id: string }>(key: string | undefined, exists: (id: string) => boolean, create: () => Promise<T>): Promise<{ row: T | null; created: boolean; id: string }> {
  if (key) {
    const prev = await getContextRow<string>(`idem:${key}`)
    if (prev && exists(prev)) return { row: null, created: false, id: prev }
  }
  const row = await create()
  if (key) await putContextRow(`idem:${key}`, row.id)
  return { row, created: true, id: row.id }
}

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
/** Fuzzy "contains all words" search score; 0 = no match. */
export function matchScore(text: string, query: string): number {
  const t = norm(text), q = norm(query)
  if (!q) return 1
  if (t === q) return 4
  if (t.includes(q)) return 3
  const words = q.split(' ').filter((w) => w.length > 1)
  const hit = words.filter((w) => t.includes(w)).length
  return words.length && hit === words.length ? 2 : hit > 0 && hit >= Math.ceil(words.length / 2) ? 1 : 0
}
export function pickBest<T>(items: T[], text: (t: T) => string, query: string): { best: T | null; ambiguous: T[] } {
  const scored = items.map((i) => ({ i, s: matchScore(text(i), query) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)
  if (!scored.length) return { best: null, ambiguous: [] }
  const top = scored.filter((x) => x.s === scored[0].s)
  return { best: top.length === 1 ? top[0].i : null, ambiguous: top.length > 1 ? top.map((x) => x.i) : [] }
}
export const cut = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
