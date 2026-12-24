/** Which chess games Bobo played on the person's board, so it never learns "their" style from its own moves. */
const KEY = 'gm-bobo-games'
export function boboGames(): { since: number; ids: string[] } {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { since: number; ids: string[] } | null; if (v && Array.isArray(v.ids)) return v; const f = { since: Date.now(), ids: [] }; localStorage.setItem(KEY, JSON.stringify(f)); return f } catch { return { since: Date.now(), ids: [] } }
}
export function markBoboGame(id: string) { const v = boboGames(); if (!v.ids.includes(id)) try { localStorage.setItem(KEY, JSON.stringify({ ...v, ids: [...v.ids, id].slice(-400) })) } catch { /* private mode */ } }
