/**
 * The small picture of a workflow on a template card. Nodes appear one after another and lines draw themselves the
 * first time it scrolls into view; the moving dot runs only on the card being hovered, focused or selected.
 */
import { useEffect, useRef, useState } from 'react'
import { cx } from '@/components/ui'
import { TRIGGER_NODE, depths, edgesOf, layout } from '../graph'
import { templateSteps, type Template } from '../templates'
import { TRIGGER_KIND, nodeKind } from './nodes'

const NODE = 30, COL = 56, ROW = 40, BEAT = 160

/** True once the element has been on screen at least once, and tracks whether it is now. */
function useInView<T extends Element>() {
  const ref = useRef<T>(null)
  const [state, setState] = useState(() => { const none = typeof IntersectionObserver === 'undefined'; return { seen: none, now: none } })
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setState((s) => ({ seen: s.seen || e.isIntersecting, now: e.isIntersecting })), { threshold: 0.2 })
    io.observe(ref.current); return () => io.disconnect()
  }, [])
  return [ref, state] as const
}

export function MiniFlow({ template, active }: { template: Pick<Template, 'steps' | 'name'>; active: boolean }) {
  const [ref, view] = useInView<HTMLDivElement>()
  const steps = templateSteps(template.steps)
  const depth = depths(steps)
  // the layout runs downwards; turned on its side so it reads left to right
  const flat = layout(steps, { x: ROW, y: COL })
  const at = (id: string) => { const p = flat.pos.get(id)!; return { x: p.y, y: p.x } }
  const width = flat.height - COL + NODE + 4, height = flat.width - ROW + NODE + 4
  return (
    <div ref={ref} className={cx('wf-mini flex h-[84px] items-center justify-center overflow-hidden rounded-xl bg-surface-2/60 px-2', active && 'wf-active')} data-seen={view.seen || undefined} data-inview={view.now || undefined}>
      <svg viewBox={`-2 -2 ${width} ${height}`} width={width} height={height} style={{ maxWidth: '100%', maxHeight: '100%' }} role="img" aria-label={`${template.name}: ${steps.length} step${steps.length === 1 ? '' : 's'}`}>
        {edgesOf(steps).map((e) => {
          const a = at(e.from), b = at(e.to); const x1 = a.x + NODE, y1 = a.y + NODE / 2, x2 = b.x, y2 = b.y + NODE / 2, mid = (x1 + x2) / 2
          const d = `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`
          const branch = !!steps.find((s) => s.id === e.to)?.when
          return (
            <g key={`${e.from}-${e.to}`} fill="none">
              <path d={d} pathLength={1} className={cx('wf-edge', branch ? 'stroke-warn' : 'stroke-muted')} strokeWidth={1.25} opacity={0.55} style={{ animationDelay: `${depth.get(e.from)! * BEAT + 90}ms` }} />
              <path d={d} pathLength={1} className="wf-flow stroke-accent" strokeWidth={2.5} strokeLinecap="round" />
            </g>
          )
        })}
        {[TRIGGER_NODE, ...steps.map((s) => s.id)].map((id) => {
          const p = at(id); const s = steps.find((x) => x.id === id); const k = s ? nodeKind(s.action) : TRIGGER_KIND
          return (
            <g key={id} transform={`translate(${p.x} ${p.y})`}>
              <g className={cx('wf-node', k.tint)} style={{ animationDelay: `${depth.get(id)! * BEAT}ms` }}>
                <rect width={NODE} height={NODE} rx={9} className="fill-bg" />
                <rect width={NODE} height={NODE} rx={9} style={{ fill: 'color-mix(in srgb, var(--c) 18%, transparent)', stroke: 'color-mix(in srgb, var(--c) 55%, transparent)' }} />
                <k.Icon x={8} y={8} width={14} height={14} style={{ color: 'color-mix(in srgb, var(--c) 80%, var(--ink))' }} />
              </g>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
