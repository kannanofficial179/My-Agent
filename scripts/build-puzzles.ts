/** Curates scripts/raw/*.json into src/data/puzzles.json (balanced across themes). */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import type { RawPuzzle } from './gen-puzzles'

const raw: RawPuzzle[] = []
for (const f of readdirSync('scripts/raw').filter((f) => f.endsWith('.json'))) raw.push(...JSON.parse(readFileSync(`scripts/raw/${f}`, 'utf8')))

const key = (p: RawPuzzle) => p.fen.split(' ').slice(0, 2).join(' ')
const seen = new Set<string>()
const uniq = raw.filter((p) => (seen.has(key(p)) ? false : (seen.add(key(p)), true)))

// Primary category (first match) → cap. Order matters.
const CATS: [string, number][] = [
  ['mateIn1', 24], ['mateIn2', 30], ['mateIn3', 26], ['mateIn4', 12],
  ['discoveredAttack', 20], ['doubleCheck', 10], ['fork', 28], ['pin', 22], ['skewer', 14],
  ['sacrifice', 18], ['defensive', 16], ['endgame', 40], ['promotion', 16], ['winMaterial', 30],
]
const primary = (p: RawPuzzle) => CATS.find(([t]) => p.themes.includes(t))?.[0] ?? 'winMaterial'
const buckets = new Map<string, RawPuzzle[]>()
for (const p of uniq) { const k = primary(p); (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(p) }

const chosen: RawPuzzle[] = []
for (const [cat, cap] of CATS) {
  const items = (buckets.get(cat) ?? []).sort((a, b) => a.rating - b.rating)
  // spread across the rating range instead of taking only the easiest
  const step = Math.max(1, items.length / cap)
  for (let i = 0; i < Math.min(cap, items.length); i++) chosen.push(items[Math.floor(i * step)])
}
/** Estimated difficulty: engine depth signal + solution length + how "quiet" the first move is. */
function estimate(p: RawPuzzle): number {
  const c = new Chess(p.fen)
  const m = c.move({ from: p.solution[0].slice(0, 2), to: p.solution[0].slice(2, 4), promotion: p.solution[0][4] })
  const quiet = !m.captured && !c.isCheck() && !m.promotion
  const solverMoves = Math.ceil(p.solution.length / 2)
  let r = 700 + 0.5 * Math.max(0, p.rating - 745) + 110 * (solverMoves - 1)
  if (quiet) r += 130
  if (p.themes.includes('sacrifice')) r += 180
  if (p.goal === 'defense') r += 120
  if (p.themes.includes('discoveredAttack') || p.themes.includes('doubleCheck')) r += 100
  return Math.round(Math.min(2300, r) / 10) * 10
}
for (const p of chosen) p.rating = estimate(p)
chosen.sort((a, b) => a.rating - b.rating)
const q = (f: number) => chosen[Math.floor(f * (chosen.length - 1))].rating
const cut1 = q(0.4), cut2 = q(0.75)
const out = chosen.map((p, i) => ({ ...p, id: `p${String(i + 1).padStart(3, '0')}`, tier: p.rating < cut1 ? 'beginner' : p.rating < cut2 ? 'intermediate' : 'advanced' }))
writeFileSync('src/data/puzzles.json', JSON.stringify(out))
const t: Record<string, number> = {}
for (const p of out) t[p.tier] = (t[p.tier] ?? 0) + 1
console.log(`raw ${raw.length} → unique ${uniq.length} → selected ${out.length}`, t)
const per: Record<string, number> = {}
for (const p of out) for (const th of p.themes) per[th] = (per[th] ?? 0) + 1
console.log(per)
