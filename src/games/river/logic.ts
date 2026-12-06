export type ScenarioId = 'wolf-goat-cabbage' | 'missionaries' | 'jealous-husbands' | 'bridge-torch'
export interface Entity { id: string; label: string; kind: 'farmer' | 'wolf' | 'goat' | 'cabbage' | 'missionary' | 'cannibal' | 'husband' | 'wife' | 'person'; pair?: number; time?: number }
export interface Scenario { id: ScenarioId; name: string; story: string; entities: Entity[]; capacity: number; boat: string; limit?: number; rules: string[] }
export interface State { side: number[]; boat: number; elapsed: number; crossings: number }

const E = (id: string, label: string, kind: Entity['kind'], extra: Partial<Entity> = {}): Entity => ({ id, label, kind, ...extra })

export const SCENARIOS: Scenario[] = [
  { id: 'wolf-goat-cabbage', name: 'Wolf, Goat & Cabbage', capacity: 2, boat: 'boat', story: 'A farmer must take a wolf, a goat and a cabbage across the river. The boat holds the farmer and one item.',
    entities: [E('farmer', 'Farmer', 'farmer'), E('wolf', 'Wolf', 'wolf'), E('goat', 'Goat', 'goat'), E('cabbage', 'Cabbage', 'cabbage')],
    rules: ['Only the farmer can row.', 'The wolf eats the goat if left alone with it.', 'The goat eats the cabbage if left alone with it.'] },
  { id: 'missionaries', name: 'Missionaries & Cannibals', capacity: 2, boat: 'boat', story: 'Three missionaries and three cannibals must cross. The boat carries up to two.',
    entities: [...[1, 2, 3].map((i) => E(`m${i}`, `Missionary ${i}`, 'missionary')), ...[1, 2, 3].map((i) => E(`c${i}`, `Cannibal ${i}`, 'cannibal'))],
    rules: ['Anyone can row.', 'If cannibals outnumber missionaries on a bank (and a missionary is there), the missionaries are eaten.'] },
  { id: 'jealous-husbands', name: 'Jealous Husbands', capacity: 2, boat: 'boat', story: 'Three couples must cross. The boat carries up to two.',
    entities: [1, 2, 3].flatMap((i) => [E(`h${i}`, `Husband ${i}`, 'husband', { pair: i }), E(`w${i}`, `Wife ${i}`, 'wife', { pair: i })]),
    rules: ['Anyone can row.', 'A wife may not be on a bank with another husband unless her own husband is also there.'] },
  { id: 'bridge-torch', name: 'Bridge & Torch', capacity: 2, boat: 'torch', limit: 17, story: 'Four people must cross a bridge at night with one torch. At most two cross together, at the slower walker’s pace.',
    entities: [E('p1', 'Ada · 1 min', 'person', { time: 1 }), E('p2', 'Ben · 2 min', 'person', { time: 2 }), E('p5', 'Cy · 5 min', 'person', { time: 5 }), E('p10', 'Dee · 10 min', 'person', { time: 10 })],
    rules: ['The torch must go with every crossing, in either direction.', 'A pair walks at the slower person’s speed.', 'Everyone must be across within 17 minutes.'] },
]
export const scenarioOf = (id: string) => SCENARIOS.find((s) => s.id === id)!
export const initialState = (sc: Scenario): State => ({ side: sc.entities.map(() => 0), boat: 0, elapsed: 0, crossings: 0 })
export const isWon = (st: State) => st.side.every((s) => s === 1)
const bankName = (b: number) => (b === 0 ? 'starting' : 'far')

/** Rule violation for the positions of everyone on the banks (boat passengers count as arrived). */
export function bankViolation(sc: Scenario, side: number[]): string | null {
  const at = (b: number) => sc.entities.filter((_, i) => side[i] === b)
  for (const b of [0, 1]) {
    const here = at(b), kinds = (k: Entity['kind']) => here.filter((e) => e.kind === k)
    if (sc.id === 'wolf-goat-cabbage') {
      const farmerHere = kinds('farmer').length > 0
      if (!farmerHere && kinds('wolf').length && kinds('goat').length) return 'The wolf would eat the goat.'
      if (!farmerHere && kinds('goat').length && kinds('cabbage').length) return 'The goat would eat the cabbage.'
    } else if (sc.id === 'missionaries') {
      if (kinds('missionary').length > 0 && kinds('cannibal').length > kinds('missionary').length) return `Cannibals would outnumber missionaries on the ${bankName(b)} bank.`
    } else if (sc.id === 'jealous-husbands') {
      const hs = kinds('husband')
      for (const w of kinds('wife')) if (hs.length && !hs.some((h) => h.pair === w.pair)) return `Wife ${w.pair} would be with another husband without hers, on the ${bankName(b)} bank.`
    }
  }
  return null
}

export const crossCost = (sc: Scenario, group: number[]) => (sc.id === 'bridge-torch' ? Math.max(...group.map((i) => sc.entities[i].time ?? 1)) : 1)

export type CrossResult = { ok: true; state: State } | { ok: false; reason: string }
export function tryCross(sc: Scenario, st: State, group: number[]): CrossResult {
  if (isWon(st)) return { ok: false, reason: 'Everyone is already across.' }
  if (!group.length) return { ok: false, reason: `Load at least one passenger onto the ${sc.boat}.` }
  if (group.length > sc.capacity) return { ok: false, reason: `The ${sc.boat} holds at most ${sc.capacity}.` }
  if (group.some((i) => st.side[i] !== st.boat)) return { ok: false, reason: `Everyone must start on the ${sc.boat}’s side of the river.` }
  if (sc.id === 'wolf-goat-cabbage' && !group.some((i) => sc.entities[i].kind === 'farmer')) return { ok: false, reason: 'Only the farmer can row — he must be in the boat.' }
  const cost = crossCost(sc, group)
  if (sc.limit && st.elapsed + cost > sc.limit) return { ok: false, reason: `That would take ${st.elapsed + cost} minutes — the torch only lasts ${sc.limit}.` }
  const side = st.side.slice(); for (const i of group) side[i] = 1 - st.boat
  const v = bankViolation(sc, side)
  if (v) return { ok: false, reason: v }
  return { ok: true, state: { side, boat: 1 - st.boat, elapsed: st.elapsed + cost, crossings: st.crossings + 1 } }
}

function* groups(idx: number[], cap: number): Generator<number[]> {
  for (let mask = 1; mask < 1 << idx.length; mask++) {
    const g = idx.filter((_, k) => mask & (1 << k)); if (g.length <= cap) yield g
  }
}
const key = (st: State) => st.side.join('') + st.boat

/** Exact least-cost solution (Dijkstra). Cost = crossings, or minutes for the bridge scenario. null = no solution. */
export function solve(sc: Scenario, from: State): { groups: number[][]; cost: number } | null {
  type Node = { st: State; cost: number }
  const dist = new Map<string, number>([[key(from), 0]])
  const prev = new Map<string, { k: string; g: number[] }>()
  const open: Node[] = [{ st: from, cost: 0 }]
  let goalKey: string | null = null
  while (open.length) {
    open.sort((a, b) => a.cost - b.cost)
    const { st, cost } = open.shift()!
    if (cost > (dist.get(key(st)) ?? Infinity)) continue
    if (isWon(st)) { goalKey = key(st); break }
    const here = st.side.map((s, i) => (s === st.boat ? i : -1)).filter((i) => i >= 0)
    for (const g of groups(here, sc.capacity)) {
      const r = tryCross({ ...sc, limit: undefined }, { ...st, elapsed: 0 }, g)
      if (!r.ok) continue
      const c = cost + crossCost(sc, g), nk = key(r.state)
      if (c < (dist.get(nk) ?? Infinity)) { dist.set(nk, c); prev.set(nk, { k: key(st), g }); open.push({ st: { ...r.state, elapsed: 0 }, cost: c }) }
    }
  }
  if (!goalKey) return null
  const out: number[][] = []; let k = goalKey
  while (prev.has(k)) { const p = prev.get(k)!; out.push(p.g); k = p.k }
  const total = dist.get(goalKey)!
  if (sc.limit && from.elapsed + total > sc.limit) return null
  return { groups: out.reverse(), cost: total }
}

export function hintText(sc: Scenario, st: State): string {
  const sol = solve(sc, st)
  if (!sol) return 'This position can no longer be completed within the rules. Undo a few moves.'
  const g = sol.groups[0]; const names = g.map((i) => sc.entities[i].label.split(' · ')[0]).join(' and ')
  const dir = st.boat === 0 ? 'across the river' : 'back to the starting side'
  return `Take ${names} ${dir}. From here the fastest finish takes ${sol.cost} ${sc.id === 'bridge-torch' ? 'minutes' : 'crossings'}.`
}
export const optimalFromStart = (sc: Scenario) => solve(sc, initialState(sc))
