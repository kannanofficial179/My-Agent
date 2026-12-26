/** Draws a checked diagram as SVG in Hobbay's own colours. Labels are real text: sharp at any size, readable aloud, and in any script. */
import { useId, useMemo } from 'react'
import { layout, plot, type Box } from '../diagram'
import type { Diagram } from '../types'

const LINE = ['var(--accent)', '#3f7f8c', '#a8574a', '#5b8667']
function Shape({ b }: { b: Box }) {
  const { x, y, w, h } = b, s = b.node.shape, p = { fill: s === 'decision' ? 'color-mix(in srgb, var(--gold) 20%, #fffdf7)' : '#fffdf7', stroke: 'var(--accent)', strokeWidth: 1.4 }
  if (s === 'decision') return <path d={`M${x + w / 2} ${y}L${x + w} ${y + h / 2}L${x + w / 2} ${y + h}L${x} ${y + h / 2}Z`} {...p} />
  if (s === 'store') return <g {...p}><path d={`M${x} ${y + 7}V${y + h - 7}C${x} ${y + h + 2} ${x + w} ${y + h + 2} ${x + w} ${y + h - 7}V${y + 7}`} /><ellipse cx={x + w / 2} cy={y + 7} rx={w / 2} ry={7} /></g>
  return <rect x={x} y={y} width={w} height={h} rx={s === 'round' || s === 'cloud' || s === 'person' ? h / 2 : 12} {...p} strokeDasharray={s === 'cloud' ? '5 4' : undefined} />
}
export function DiagramView({ d, title, zoom = 1 }: { d: Diagram; title: string; zoom?: number }) {
  const id = useId().replace(/\W/g, ''), l = useMemo(() => { if (d.type === 'plot') return null; const a = layout(d); return a.w > 560 && d.direction === 'right' ? layout({ ...d, direction: 'down' }) : a }, [d]), p = useMemo(() => (d.type === 'plot' ? plot(d) : null), [d])
  if (p) return (
    <figure className="min-w-0"><div className="overflow-x-auto"><svg viewBox={`0 0 ${p.w} ${p.h}`} role="img" aria-label={`Graph of ${p.lines.map((x) => x.label).join(' and ')}`} style={{ width: `${100 * zoom}%`, minWidth: 300 }}>
      {p.xs.map((t) => <g key={`x${t.t}`}><line x1={t.at} x2={t.at} y1={10} y2={p.h - 26} stroke="var(--line)" /><text x={t.at} y={p.h - 9} textAnchor="middle" fontSize="12" fill="var(--muted)">{t.t}</text></g>)}{p.ys.map((t) => <g key={`y${t.t}`}><line y1={t.at} y2={t.at} x1={44} x2={p.w - 10} stroke="var(--line)" /><text x={38} y={t.at + 4} textAnchor="end" fontSize="12" fill="var(--muted)">{t.t}</text></g>)}
      {p.zero.x !== null && <line x1={p.zero.x} x2={p.zero.x} y1={10} y2={p.h - 26} stroke="var(--muted)" />}{p.zero.y !== null && <line y1={p.zero.y} y2={p.zero.y} x1={44} x2={p.w - 10} stroke="var(--muted)" />}
      <clipPath id={`c${id}`}><rect x={44} y={10} width={p.w - 54} height={p.h - 36} /></clipPath><g clipPath={`url(#c${id})`}>{p.lines.map((x, i) => <path key={i} d={x.d} fill="none" stroke={LINE[i]} strokeWidth={2.4} strokeLinejoin="round" />)}</g></svg></div>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">{p.lines.map((x, i) => <span key={i} className="flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-5 rounded" style={{ background: LINE[i] }} />{x.label}</span>)}</figcaption></figure>)
  if (!l) return null
  const says = d.edges.map((e) => `${d.nodes.find((n) => n.id === e.from)!.label} to ${d.nodes.find((n) => n.id === e.to)!.label}${e.label ? ` (${e.label})` : ''}`).join('; ')
  return (
    <div className="overflow-auto" tabIndex={0}><svg data-testid="diagram" viewBox={`0 0 ${l.w} ${l.h}`} role="img" aria-label={`${title}. ${says}`} className="mx-auto block" style={{ width: l.w * zoom, maxWidth: zoom === 1 && l.w < 760 ? '100%' : 'none' }}>
      <defs><marker id={`a${id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--accent-2)" /></marker></defs>
      {l.lifelines?.map((s, i) => <line key={i} x1={s.x} x2={s.x} y1={s.y1} y2={s.y2} stroke="var(--muted)" strokeDasharray="4 5" opacity={.6} />)}
      {l.paths.map((e, i) => <path key={i} d={e.d} fill="none" stroke="var(--accent-2)" strokeWidth={1.5} markerEnd={d.type === 'er' ? undefined : `url(#a${id})`} />)}
      {l.boxes.map((b) => { const top = b.node.fields?.length ? b.y + 10 : b.y + b.h / 2 - (b.lines.length * 18) / 2; return <g key={b.node.id}><Shape b={b} />{b.lines.map((t, i) => <text key={i} x={b.x + b.w / 2} y={top + i * 18 + 13} textAnchor="middle" fontSize="13.5" fontWeight={b.node.fields?.length ? 650 : 520} fill="var(--ink)">{t}</text>)}{b.node.fields?.length ? <><line x1={b.x} x2={b.x + b.w} y1={b.y + b.lines.length * 18 + 16} y2={b.y + b.lines.length * 18 + 16} stroke="var(--accent)" opacity={.45} />{b.node.fields.map((f, i) => <text key={i} x={b.x + 12} y={b.y + b.lines.length * 18 + 34 + i * 18} fontSize="12.5" fill="var(--ink)">{f}</text>)}</> : null}</g> })}
      {l.paths.map((e, i) => e.label ? <text key={i} x={e.lx} y={e.ly + 4} textAnchor="middle" fontSize="12.5" fill="var(--ink)" stroke="#fffdf7" strokeWidth={5} paintOrder="stroke">{e.label}</text> : null)}
    </svg></div>)
}
