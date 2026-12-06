export interface State { rods: number[][] }       // each rod bottom→top, disk sizes 1 (small) … n
export const initial = (disks: number, rods = 3): State => ({ rods: Array.from({ length: rods }, (_, r) => (r === 0 ? Array.from({ length: disks }, (_, i) => disks - i) : [])) })
export const diskCount = (s: State) => s.rods.reduce((a, r) => a + r.length, 0)

/** Returns a human-readable reason a move is illegal, or null if legal. */
export function whyIllegal(s: State, from: number, to: number): string | null {
  if (from === to) return 'Choose a different rod.'
  const src = s.rods[from], dst = s.rods[to]
  if (!src?.length) return 'That rod has no disk to move.'
  const d = src[src.length - 1]
  if (dst.length && dst[dst.length - 1] < d) return `Disk ${d} cannot sit on the smaller disk ${dst[dst.length - 1]}.`
  return null
}
export function move(s: State, from: number, to: number): State | null {
  if (whyIllegal(s, from, to)) return null
  const rods = s.rods.map((r) => r.slice()); rods[to].push(rods[from].pop()!)
  return { rods }
}
export const isSolved = (s: State) => s.rods.slice(0, -1).every((r) => r.length === 0)

/** Optimal move count: 2^n−1 for 3 rods; Frame–Stewart (proved optimal for 4 rods). */
export function optimalMoves(n: number, rods: number): number {
  if (n === 0) return 0
  if (rods === 3) return 2 ** n - 1
  const memo = new Map<string, number>()
  const f = (k: number, r: number): number => {
    if (k === 0) return 0
    if (k === 1) return 1
    if (r === 3) return 2 ** k - 1
    const key = `${k}:${r}`; if (memo.has(key)) return memo.get(key)!
    let best = Infinity
    for (let j = 1; j < k; j++) best = Math.min(best, 2 * f(j, r) + f(k - j, r - 1))
    memo.set(key, best); return best
  }
  return f(n, rods)
}

/** Encode disk→rod positions as a compact key (disk i is entry i). */
const encode = (s: State, n: number) => { const pos = new Array(n).fill(0); s.rods.forEach((r, ri) => r.forEach((d) => { pos[d - 1] = ri })); return pos }
const decode = (pos: number[], rods: number): State => { const r: number[][] = Array.from({ length: rods }, () => []); for (let d = pos.length; d >= 1; d--) r[pos[d - 1]].push(d); return { rods: r } }

/** Exact shortest solution from any legal position (BFS). Returns the list of [from,to] moves. */
export function solve(s: State): [number, number][] {
  const n = diskCount(s), R = s.rods.length
  const start = encode(s, n), key = (p: number[]) => p.join('')
  const goal = key(new Array(n).fill(R - 1))
  const prev = new Map<string, { from: string; mv: [number, number] } | null>([[key(start), null]])
  let frontier = [start]
  while (frontier.length && !prev.has(goal)) {
    const next: number[][] = []
    for (const p of frontier) {
      const st = decode(p, R)
      for (let a = 0; a < R; a++) for (let b = 0; b < R; b++) {
        if (whyIllegal(st, a, b)) continue
        const d = st.rods[a][st.rods[a].length - 1]
        const q = p.slice(); q[d - 1] = b
        const k = key(q)
        if (!prev.has(k)) { prev.set(k, { from: key(p), mv: [a, b] }); next.push(q) }
      }
    }
    frontier = next
  }
  const out: [number, number][] = []
  let cur = goal
  while (prev.get(cur)) { const e = prev.get(cur)!; out.push(e.mv); cur = e.from }
  return out.reverse()
}
