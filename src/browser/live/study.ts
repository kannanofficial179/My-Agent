/** Works through a list of records (a table, or cards that link to entries) and says what is in it. Counting is done here, never guessed. */
import { terms } from '@/research/engine'
import type { El, Look } from './types'

export interface Entry { title: string; /** Column name → value, or the labels printed on a card. */ facts: Record<string, string>; labels: string[]; url?: string }
const EMPTY = /^(?:[-–—]+|n\/?a|none|nil|not (?:set|measured|available)|)$/i, CODE = /\b[A-Z]{2,6}-\d{2,}\b/
const STATE = /\b(?:SUBMITTED|DRAFT|APPROVED|IN PROGRESS|UNDERWAY|COMPLETED|REJECTED|PENDING|OPEN|CLOSED|ACTIVE|DONE|NEW|CANCELLED|ON HOLD)$/
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
/** The records on the page now. */
export function entriesOf(p: Look, /** A last page may be short. */ least = 4): Entry[] {
  const table = [...p.tables].sort((a, b) => b.rows.length - a.rows.length)[0], rows = table && table.rows.length >= (least > 1 ? 4 : 2) ? table.rows : null
  const cards = p.elements.filter((e) => e.href && CODE.test(e.name)), groups = new Map<string, El[]>()
  for (const e of cards) { const k = e.href!.replace(/[^/]*\/?$/, ''); groups.set(k, [...(groups.get(k) ?? []), e]) }
  const best = [...groups.values()].sort((a, b) => b.length - a.length)[0] ?? []
  if (best.length >= least && (!rows || best.length >= rows.length - 1)) return [...new Map(best.map((e) => [e.href, e])).values()].map((e) => { const at = CODE.exec(e.name)!, lead = e.name.slice(0, at.index), rest = e.name.slice(at.index + at[0].length).replace(/^\s*(?:Duplicate\s*\([^)]*\)?\s*)?/i, '').trim(), labels = (lead.match(/[A-Z][A-Z&/-]*(?: (?:[-&] )?[A-Z][A-Z&/-]*)*/g) ?? []).map((x) => x.trim()).filter((x) => x.length > 1), state = labels.map((x) => STATE.exec(x)?.[0]).find(Boolean); return { title: rest, facts: { Code: at[0], ...(state ? { Status: state } : {}) }, labels: labels.map((x) => x.replace(STATE, '').trim()).filter(Boolean), url: e.href } })
  if (!rows) return []
  const [head, ...body] = rows; return body.filter((r) => r.length > 1 && r[0]).map((r) => ({ title: r[0], facts: Object.fromEntries(r.slice(1).map((v, i) => [head[i + 1] || `Column ${i + 2}`, v])), labels: [] }))
}
export const keyOf = (l: Entry[]) => l.map((e) => e.url ?? `${e.title}|${Object.values(e.facts).join('|')}`).join('\n')
/** How many the page says there are, and how many pages. */
export function sizeOf(p: Look): { total?: number; pages?: number } { const t = p.blocks.map((b) => /\b(?:showing|results?|items?|rows?|entries)?\s*[\d,]+\s*(?:–|-|to)\s*[\d,]+\s+of\s+([\d,]+)/i.exec(b.text)?.[1]).find(Boolean), n = p.elements.map((e) => /^(?:page |go to page )?(\d{1,4})$/i.exec(e.name)?.[1]).filter(Boolean).map(Number); return { ...(t ? { total: Number(t.replace(/,/g, '')) } : {}), ...(n.length ? { pages: Math.max(...n) } : {}) } }
export const nextOf = (p: Look) => p.elements.find((e) => /^(?:link|button)$/.test(e.role) && !e.disabled && /^(?:go to )?(?:next(?: page)?|older)\s*[›»→>]*$|^[›»→]$/i.test(e.name))

const tally = (l: string[]) => [...l.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
const share = (l: [string, number][], n = 8) => l.slice(0, n).map(([k, c]) => `${k} ${c}`).join(', ') + (l.length > n ? ` and ${l.length - n} more` : '')
export interface Study { count: number; groups: { name: string; of: [string, number][] }[]; numbers: { name: string; n: number; sum: number; min: number; max: number }[]; empty: { name: string; n: number }[]; themes: { word: string; n: number; like: string[] }[]; repeats: [string, string][]; thin: string[] }
export function study(l: Entry[]): Study {
  const cols = [...new Set(l.flatMap((e) => Object.keys(e.facts)))].filter((c) => c !== 'Code'), groups: Study['groups'] = [], numbers: Study['numbers'] = [], empty: Study['empty'] = []
  for (const c of cols) {
    const v = l.map((e) => (e.facts[c] ?? '').trim()), full = v.filter((x) => !EMPTY.test(x)), none = v.length - full.length; if (none) empty.push({ name: c, n: none }); if (full.length < 2) continue
    const num = full.map((x) => (/^[₹$€£]?\s*-?[\d,]+(?:\.\d+)?\s*%?$/.test(x) ? Number(x.replace(/[^\d.-]/g, '')) : NaN)).filter(Number.isFinite), t = tally(full)
    if (num.length >= full.length * .9) numbers.push({ name: c, n: num.length, sum: num.reduce((a, b) => a + b, 0), min: num.reduce((a, b) => Math.min(a, b)), max: num.reduce((a, b) => Math.max(a, b)) }); else if (t.length <= Math.max(1, Math.min(15, full.length / 2))) groups.push({ name: c, of: t })
  }
  // on cards, a printed label counts as a group once several entries carry it
  const labels = tally(l.flatMap((e) => [...new Set(e.labels)])).filter(([, n]) => n > 1); if (labels.length) groups.push({ name: 'Labels', of: labels })
  const set = l.map((e) => new Set(terms(e.title))), where = new Map<string, number[]>(); set.forEach((s, i) => { for (const w of s) if (!/^\d+$/.test(w)) where.set(w, [...(where.get(w) ?? []), i]) })
  // the way most people wrote it, not the shortened form used for counting
  const shown = (w: string) => tally(l.flatMap((e) => (e.title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((x) => terms(x)[0] === w)))[0]?.[0] ?? w
  const themes = [...where].filter(([, i]) => i.length >= Math.max(2, l.length * .01)).sort((a, b) => b[1].length - a[1].length).slice(0, 10).map(([w, i]) => ({ word: shown(w), n: i.length, like: i.slice(0, 2).map((k) => cut(l[k].title, 60)) }))
  const repeats: Study['repeats'] = [], once = new Set<string>()
  for (let i = 0; i < l.length; i++) { if (set[i].size < 2) continue; const near = new Set([...set[i]].filter((w) => (where.get(w)?.length ?? 99) < 60).flatMap((w) => where.get(w)!)); for (const j of near) if (j > i && set[j].size > 1) { const both = [...set[i]].filter((w) => set[j].has(w)).length, k = `${i}-${j}`; if (both / (set[i].size + set[j].size - both) >= .7 && !once.has(k)) { once.add(k); repeats.push([l[i].title, l[j].title]) } } }
  return { count: l.length, groups, numbers, empty, themes, repeats, thin: l.filter((_, i) => set[i].size <= 1).map((e) => e.title) }
}
const n0 = (x: number) => x.toLocaleString('en-IN', { maximumFractionDigits: 2 })
export function report(s: Study, what: string, o: { total?: number; pages: number; stopped?: boolean }): string {
  const pct = (n: number) => `${Math.round((n / s.count) * 100)}%`, all = !o.total || s.count >= o.total
  return [
    `I read ${all ? `all ${n0(s.count)}` : `${n0(s.count)} of ${n0(o.total!)}`} ${what} on ${o.pages} page${o.pages === 1 ? '' : 's'}.`,
    ...s.groups.map((g) => `**${g.name}:** ${g.of.length === 1 ? `${g.of[0][0]} for ${g.of[0][1] === s.count ? 'every one' : `${n0(g.of[0][1])} (${pct(g.of[0][1])})`}` : share(g.of)}`),
    ...s.numbers.map((x) => `**${x.name}:** from ${n0(x.min)} to ${n0(x.max)}, average ${n0(x.sum / x.n)}, total ${n0(x.sum)}`),
    s.themes.length ? `**What they are about most:**\n${s.themes.map((t) => `- ${t.word}: ${t.n}, such as “${t.like[0]}”`).join('\n')}` : '',
    s.repeats.length ? `**Look alike (${s.repeats.length} pair${s.repeats.length === 1 ? '' : 's'}):**\n${s.repeats.slice(0, 6).map(([a, b]) => `- “${cut(a, 70)}” and “${cut(b, 70)}”`).join('\n')}` : '',
    s.empty.length ? `**Left empty:** ${s.empty.map((e) => `${e.name} in ${n0(e.n)} (${pct(e.n)})`).join(', ')}` : '',
    s.thin.length ? `**Say very little:** ${n0(s.thin.length)}, such as ${s.thin.slice(0, 5).map((t) => `“${cut(t, 40)}”`).join(', ')}` : '',
  ].filter(Boolean).join('\n\n')
}
