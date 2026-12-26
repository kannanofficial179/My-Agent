/** Diagrams as data: checked, laid out and measured here, drawn by ui/DiagramView. No drawing library and no markup from a model ever reaches the page. */
import { z } from 'zod'
import type { Diagram, Node } from './types'

const s = (n: number) => z.string().trim().min(1).max(n)
export const DIAGRAM = z.object({
  type: z.enum(['flow', 'network', 'er', 'sequence', 'tree', 'plot']), direction: z.enum(['down', 'right']).optional().catch(undefined),
  nodes: z.array(z.object({ id: s(60), label: s(120), shape: z.enum(['box', 'round', 'decision', 'store', 'cloud', 'person']).optional().catch(undefined), fields: z.array(s(60)).max(14).optional() })).max(30).default([]),
  edges: z.array(z.object({ from: s(60), to: s(60), label: z.string().max(80).optional() })).max(60).default([]), curves: z.array(z.object({ expr: s(80), label: z.string().max(60).optional() })).max(4).optional(), range: z.tuple([z.number(), z.number()]).optional().catch(undefined),
})
/** Null when it could not be drawn truthfully: a line to something that does not exist, an empty picture, a formula that does not work. */
export function checkDiagram(raw: unknown): Diagram | null {
  const r = DIAGRAM.safeParse(raw); if (!r.success) return null; const d = r.data
  if (d.type === 'plot') { const c = (d.curves ?? []).filter((x) => { const f = formula(x.expr); return f && [-2, -1, .5, 1, 2, 3].some((v) => Number.isFinite(f(v))) }); return c.length ? { ...d, curves: c } : null }
  const ids = new Set(d.nodes.map((n) => n.id)); if (d.nodes.length < 2 || ids.size !== d.nodes.length) return null
  const edges = d.edges.filter((e) => ids.has(e.from) && ids.has(e.to)); return edges.length === d.edges.length && edges.length ? { ...d, edges } : null
}

export interface Box { node: Node; lines: string[]; x: number; y: number; w: number; h: number }
export interface Path { d: string; label?: string; lx: number; ly: number }
export interface Layout { w: number; h: number; boxes: Box[]; paths: Path[]; /** Sequence diagrams: the line under each name. */ lifelines?: { x: number; y1: number; y2: number }[] }
const CH = 7.4, LINE = 18
/** Wide scripts need more room than Latin letters. */
const width = (t: string) => [...t].reduce((n, c) => n + (c > '\u2e7f' ? 2 : c > '\u0900' ? 1.25 : 1), 0)
export function wrap(t: string, max = 20): string[] { const out: string[] = []; let l = ''; for (const w of t.split(/\s+/)) { if (l && width(l) + width(w) + 1 > max) { out.push(l); l = w } else l = l ? `${l} ${w}` : w } if (l) out.push(l); return out.slice(0, 5) }
function size(n: Node): Omit<Box, 'x' | 'y'> { const lines = wrap(n.label, n.shape === 'decision' ? 16 : 20), w = Math.max(76, Math.max(...lines.map(width), ...(n.fields ?? []).map(width)) * CH + (n.shape === 'decision' ? 64 : 30)), h = lines.length * LINE + (n.shape === 'decision' ? 38 : 20) + (n.fields?.length ? n.fields.length * LINE + 10 : 0); return { node: n, lines, w, h } }

export function layout(d: Diagram): Layout {
  if (d.type === 'sequence') return sequence(d)
  const right = d.direction === 'right', out = new Map<string, string[]>(d.nodes.map((n) => [n.id, []])), back = new Set<number>()
  // lines that would close a circle are drawn, but do not decide the order
  { const state = new Map<string, 1 | 2>(), list = new Map<string, [string, number][]>(d.nodes.map((n) => [n.id, []])); d.edges.forEach((e, i) => { if (e.from === e.to) back.add(i); else list.get(e.from)!.push([e.to, i]) }); const go = (id: string) => { state.set(id, 1); for (const [to, i] of list.get(id)!) if (state.get(to) === 1) back.add(i); else if (!state.has(to)) go(to); state.set(id, 2) }; for (const n of d.nodes) if (!state.has(n.id)) go(n.id) }
  d.edges.forEach((e, i) => { if (!back.has(i)) out.get(e.from)!.push(e.to) })
  const rank = new Map(d.nodes.map((n) => [n.id, 0])); for (let k = 0; k < d.nodes.length; k++) { let moved = false; for (const [from, tos] of out) for (const to of tos) if (rank.get(to)! < rank.get(from)! + 1) { rank.set(to, rank.get(from)! + 1); moved = true } if (!moved) break }
  const rows: Omit<Box, 'x' | 'y'>[][] = []; for (const n of d.nodes) (rows[rank.get(n.id)!] ??= []).push(size(n))
  const into = new Map<string, string[]>(d.nodes.map((n) => [n.id, []])); for (const [from, tos] of out) for (const to of tos) into.get(to)!.push(from)
  // each row in the order of what leads to it, so lines cross less
  const at = new Map<string, number>(); rows.forEach((r) => { r.forEach((b, i) => at.set(b.node.id, i)); r.sort((a, b) => mean(into.get(a.node.id)!, at) - mean(into.get(b.node.id)!, at)); r.forEach((b, i) => at.set(b.node.id, r.length > 1 ? i / (r.length - 1) : .5)) })
  const gap = 34, step = d.edges.some((e) => e.label) ? 74 : 52, along = (b: { w: number; h: number }) => (right ? b.h : b.w), deep = (b: { w: number; h: number }) => (right ? b.w : b.h), span = Math.max(...rows.map((r) => r.reduce((n, b) => n + along(b) + gap, -gap)))
  const boxes: Box[] = [], edge: [number, number][] = []; let pos = 34; for (const r of rows) { const thick = Math.max(...r.map(deep)); edge.push([pos, pos + thick]); let p = 14 + (span - r.reduce((n, b) => n + along(b) + gap, -gap)) / 2; for (const b of r) { const q = pos + (thick - deep(b)) / 2; boxes.push({ ...b, x: right ? q : p, y: right ? p : q }); p += along(b) + gap } pos += thick + (right ? step + 40 : step) }
  const by = new Map(boxes.map((b) => [b.node.id, b])); let side = 0
  const paths = d.edges.map((e, i): Path => {
    const a = by.get(e.from)!, b = by.get(e.to)!, far = Math.abs(rank.get(e.to)! - rank.get(e.from)!) > 1
    if (back.has(i) || far && blocked(a, b, boxes)) {                    // around the outside
      // out through the space between rows, along the edge, and back in, so it never runs behind a box that has no part in it
      side += 1; const off = 14 + span + 22 * side, ra = rank.get(e.from)!, rb = rank.get(e.to)!, lead = (b: Box) => (right ? b.y : b.x), depth = (b: Box) => (right ? b.x : b.y), last = (b: Box, r: number) => boxes.every((c) => rank.get(c.node.id) !== r || lead(c) <= lead(b)), nudge = a === b ? deep(a) / 4 : 0
      const pts: [number, number][] = [], ma = depth(a) + deep(a) / 2 + nudge, mb = depth(b) + deep(b) / 2 - nudge
      if (last(a, ra)) pts.push([lead(a) + along(a), ma], [off, ma]); else { const g = edge[ra][1] + 12 + (side % 3) * 4, p = lead(a) + along(a) * .75; pts.push([p, depth(a) + deep(a) * (a.node.shape === 'decision' ? .75 : 1)], [p, g], [off, g]) }
      if (last(b, rb)) pts.push([off, mb], [lead(b) + along(b), mb]); else { const g = edge[rb][0] - 12 - (side % 3) * 4, p = lead(b) + along(b) * .75; pts.push([off, g], [p, g], [p, depth(b) + deep(b) * (b.node.shape === 'decision' ? .25 : 0)]) }
      const mid = (ma + mb) / 2, xy = pts.map(([p, q]): [number, number] => (right ? [q, p] : [p, q])); return { d: bent(xy), label: e.label, lx: right ? mid : off, ly: right ? off : mid }
    }
    const [x1, y1, x2, y2] = right ? [a.x + a.w, a.y + a.h / 2, b.x, b.y + b.h / 2] : [a.x + a.w / 2, a.y + a.h, b.x + b.w / 2, b.y], mx = (x1 + x2) / 2, my = (y1 + y2) / 2
    return { d: right ? `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}` : `M${x1} ${y1} C${x1} ${my} ${x2} ${my} ${x2} ${y2}`, label: e.label, lx: mx, ly: my }
  })
  const extra = side ? 22 * side + 14 : 0, tail = side ? 34 : 14, labels = Math.max(0, ...paths.map((p) => (p.label ? p.lx + width(p.label) * 3.6 : 0)))
  return { boxes, paths, w: Math.max(labels + 8, Math.max(...boxes.map((b) => b.x + b.w)) + (right ? tail : 14 + extra)), h: Math.max(...boxes.map((b) => b.y + b.h)) + (right ? 14 + extra : tail) }
}
/** Straight pieces with soft corners. */
const bent = (p: [number, number][]) => p.map(([x, y], i) => { if (!i) return `M${x} ${y}`; const n = p[i + 1]; if (!n) return `L${x} ${y}`; const [a, b] = p[i - 1], cut = (u: number, v: number) => { const l = Math.hypot(u - x, v - y) || 1, r = Math.min(9, l / 2) / l; return `${x + (u - x) * r} ${y + (v - y) * r}` }; return `L${cut(a, b)} Q${x} ${y} ${cut(n[0], n[1])}` }).join(' ')
const mean = (l: string[], at: Map<string, number>) => (l.length ? l.reduce((n, x) => n + (at.get(x) ?? 0), 0) / l.length : .5)
/** Whether a straight line between two boxes would run through a third. */
function blocked(a: Box, b: Box, all: Box[]) { const x1 = a.x + a.w / 2, y1 = a.y + a.h / 2, x2 = b.x + b.w / 2, y2 = b.y + b.h / 2; return all.some((c) => c !== a && c !== b && Array.from({ length: 19 }, (_, i) => (i + 1) / 20).some((k) => { const x = x1 + (x2 - x1) * k, y = y1 + (y2 - y1) * k; return x > c.x - 4 && x < c.x + c.w + 4 && y > c.y - 4 && y < c.y + c.h + 4 })) }
function sequence(d: Diagram): Layout {
  const tops = d.nodes.map(size), at = new Map<string, number>(), head = Math.max(...tops.map((b) => b.h)), need = Math.max(120, ...d.edges.map((e) => (width(e.label ?? '') * 6.6) / Math.max(1, Math.abs(d.nodes.findIndex((n) => n.id === e.to) - d.nodes.findIndex((n) => n.id === e.from))) + 24)); let x = 14
  const boxes = tops.map((b, i): Box => { const px = i ? Math.max(x, at.get(d.nodes[i - 1].id)! + need - b.w / 2) : x; at.set(b.node.id, px + b.w / 2); x = px + b.w + 24; return { ...b, x: px, y: 14 + head - b.h } })
  let y = 14 + head + 40; const paths = d.edges.map((e): Path => { const a = at.get(e.from)!, b = at.get(e.to)!, self = a === b, p: Path = { d: self ? `M${a} ${y} C${a + 60} ${y} ${a + 60} ${y + 26} ${a} ${y + 26}` : `M${a} ${y} L${b} ${y}`, label: e.label, lx: self ? a + 50 + width(e.label ?? '') * 3.3 : (a + b) / 2, ly: self ? y + 13 : y - 11 }; y += self ? 60 : 46; return p })
  return { boxes, paths, w: Math.max(x - 10, ...paths.map((p) => p.lx + width(p.label ?? '') * 3.5 + 10)), h: y, lifelines: boxes.map((b) => ({ x: b.x + b.w / 2, y1: b.y + b.h, y2: y - 12 })) }
}

// ---------- formulas: a small reader of its own, so text is never run as code
const FN: Record<string, (x: number) => number> = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10, asin: Math.asin, acos: Math.acos, atan: Math.atan }
export function formula(raw: string): ((x: number) => number) | null {
  const t = raw.toLowerCase().replace(/^\s*(?:y|f\(x\))\s*=\s*/, '').replace(/\*\*/g, '^').replace(/×/g, '*').replace(/−/g, '-').replace(/²/g, '^2').replace(/³/g, '^3').match(/\d+(?:\.\d+)?|[a-z]+|[-+*/^()]|\S/g) ?? []; let i = 0; type F = (x: number) => number
  const sum = (): F => { let l = prod(); while (t[i] === '+' || t[i] === '-') { const op = t[i++], a = l, b = prod(); l = op === '+' ? (x) => a(x) + b(x) : (x) => a(x) - b(x) } return l }
  const prod = (): F => { let l = sign(); for (;;) { const a = l; if (t[i] === '*' || t[i] === '/') { const op = t[i++], b = sign(); l = op === '*' ? (x) => a(x) * b(x) : (x) => a(x) / b(x) } else if (t[i] && /^[a-z(\d]/.test(t[i])) { const b = pow(); l = (x) => a(x) * b(x) } else return l } }
  const sign = (): F => { if (t[i] === '-') { i++; const a = sign(); return (x) => -a(x) } if (t[i] === '+') i++; return pow() }
  const pow = (): F => { const a = atom(); if (t[i] === '^') { i++; const b = sign(); return (x) => a(x) ** b(x) } return a }
  const atom = (): F => { const k = t[i++]; if (!k) throw new Error('end'); if (/^\d/.test(k)) { const v = Number(k); return () => v } if (k === 'x') return (x) => x; if (k === 'pi') return () => Math.PI; if (k === 'e') return () => Math.E; if (k === '(') { const a = sum(); if (t[i++] !== ')') throw new Error('('); return a } if (FN[k]) { const f = FN[k], a = t[i] === '(' ? atom() : pow(); return (x) => f(a(x)) } throw new Error(k) }
  try { const f = sum(); return i === t.length ? f : null } catch { return null }
}
export interface Plot { w: number; h: number; lines: { d: string; label: string }[]; xs: { at: number; t: string }[]; ys: { at: number; t: string }[]; zero: { x: number | null; y: number | null } }
const nice = (span: number) => { const p = 10 ** Math.floor(Math.log10(span / 6)), k = span / 6 / p; return p * (k > 5 ? 10 : k > 2 ? 5 : k > 1 ? 2 : 1) }
export function plot(d: Diagram): Plot {
  const W = 560, H = 340, L = 44, B = 26, [a, z] = d.range && d.range[1] > d.range[0] ? d.range : /sin|cos|tan/.test(d.curves!.map((c) => c.expr).join()) ? [-6.3, 6.3] : [-5, 5], N = 400
  const all = d.curves!.map((c) => { const f = formula(c.expr)!; return Array.from({ length: N + 1 }, (_, i) => { const x = a + ((z - a) * i) / N; return [x, f(x)] as const }) }), v = all.flat().map((p) => p[1]).filter(Number.isFinite).sort((p, q) => p - q)
  // a curve that shoots to infinity must not flatten the rest
  let lo = v[Math.floor(v.length * .02)] ?? -1, hi = v[Math.ceil(v.length * .98) - 1] ?? 1; if (hi - lo < 1e-9) { lo -= 1; hi += 1 } if (lo > 0 && lo < (hi - lo) / 2) lo = 0; const pad = (hi - lo) * .08; lo -= pad; hi += pad
  const X = (x: number) => L + ((x - a) / (z - a)) * (W - L - 10), Y = (y: number) => 10 + ((hi - y) / (hi - lo)) * (H - B - 10), ticks = (p: number, q: number, f: (n: number) => number) => { const s = nice(q - p), o = []; for (let n = Math.ceil(p / s) * s; n <= q + 1e-9; n += s) o.push({ at: f(n), t: String(Number(n.toPrecision(6))) }); return o }
  return { w: W, h: H, xs: ticks(a, z, X), ys: ticks(lo, hi, Y), zero: { x: a <= 0 && z >= 0 ? X(0) : null, y: lo <= 0 && hi >= 0 ? Y(0) : null }, lines: all.map((pts, k) => { let o = '', pen = false; for (const [x, y] of pts) { if (!Number.isFinite(y) || y > hi + (hi - lo) || y < lo - (hi - lo)) { pen = false; continue } o += `${pen ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`; pen = true } return { d: o, label: d.curves![k].label || d.curves![k].expr } }) }
}

/** Reads the common part of Mermaid, which AI providers like to write. Null for anything it does not fully understand: then the text is shown as it is. */
export function fromMermaid(text: string): Diagram | null {
  const lines = text.split('\n').map((l) => l.replace(/%%.*$/, '').trim().replace(/;$/, '')).filter(Boolean), first = lines.shift() ?? '', nodes = new Map<string, Node>(), edges: Diagram['edges'] = []
  if (/^sequenceDiagram$/.test(first)) { for (const l of lines) { let m = /^(?:participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/.exec(l); if (m) { nodes.set(m[1], { id: m[1], label: m[2] ?? m[1] }); continue } m = /^(\S+?)\s*(?:-->>|->>|-->|->|-x|--x|-\)|--\))[+-]?\s*(\S+?)\s*:\s*(.+)$/.exec(l); if (!m) { if (/^(?:autonumber|activate|deactivate)\b/.test(l)) continue; return null } for (const id of [m[1], m[2]]) if (!nodes.has(id)) nodes.set(id, { id, label: id }); edges.push({ from: m[1], to: m[2], label: m[3] }) } return checkDiagram({ type: 'sequence', nodes: [...nodes.values()], edges }) }
  const head = /^(?:graph|flowchart)\s+(TD|TB|BT|LR|RL)$/.exec(first); if (!head) return null
  const SHAPES: [RegExp, Node['shape']][] = [[/^\{(.*)\}$/, 'decision'], [/^\[\((.*)\)\]$/, 'store'], [/^\(\((.*)\)\)$/, 'round'], [/^\(\[(.*)\]\)$/, 'round'], [/^\((.*)\)$/, 'round'], [/^\[(.*)\]$/, 'box']]
  const node = (raw: string) => { const m = /^([\w-]+)(.*)$/.exec(raw.trim()); if (!m) return null; const rest = m[2].trim(); if (rest) { const hit = SHAPES.find(([re]) => re.test(rest)); if (!hit) return null; nodes.set(m[1], { id: m[1], label: hit[0].exec(rest)![1].replace(/^"|"$/g, '').replace(/<br\s*\/?>/g, ' '), shape: hit[1] }) } else if (!nodes.has(m[1])) nodes.set(m[1], { id: m[1], label: m[1] }); return m[1] }
  for (const l of lines) { if (/^(?:style|classDef|class|linkStyle)\b/.test(l)) continue; const parts = l.split(/\s*(?:--\s*([^->|]+?)\s*-->|(?:-->|---|-\.->|==>)(?:\|([^|]*)\|)?)\s*/); if (parts.length % 3 !== 1) return null; let from = node(parts[0]); if (!from) return null; for (let i = 1; i < parts.length; i += 3) { const to = node(parts[i + 2]); if (!to) return null; edges.push({ from, to, label: (parts[i] ?? parts[i + 1])?.trim().replace(/^"|"$/g, '') || undefined }); from = to } }
  return checkDiagram({ type: 'flow', direction: /LR|RL/.test(head[1]) ? 'right' : 'down', nodes: [...nodes.values()], edges })
}
