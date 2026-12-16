/** The visual editor: drag nodes, pull a connection from the dot under one node to the dot above another. */
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Maximize2, Minus, Pencil, Plus, Unlink, Wand2 } from 'lucide-react'
import type { Workflow } from '@/db/types'
import { cx } from '@/components/ui'
import { stepLabel } from '../capabilities'
import { TRIGGER_NODE, connect, disconnect, edgesOf, removeStep, type Point } from '../graph'
import { describeTrigger } from '../schedule'
import { TRIGGER_KIND, conditionText, nodeKind } from './nodes'
import { BLOCK_TYPE, NODE_H, NODE_W, positions } from './positions'

const PAD = 24
const curve = (a: Point, b: Point) => { const bend = Math.max(28, Math.abs(b.y - a.y) / 2); return `M${a.x} ${a.y} C${a.x} ${a.y + bend} ${b.x} ${b.y - bend} ${b.x} ${b.y}` }
const out = (p: Point) => ({ x: p.x + NODE_W / 2, y: p.y + NODE_H })
const into = (p: Point) => ({ x: p.x + NODE_W / 2, y: p.y })

interface Props { w: Workflow; selected: string | null; onSelect: (id: string | null) => void; onChange: (patch: Partial<Workflow>) => void; onDropBlock: (blockId: string, at: Point) => void; onEdit?: () => void }

export function Canvas({ w, selected, onSelect, onChange, onDropBlock, onEdit }: Props) {
  const [zoom, setZoom] = useState(1)
  const [drag, setDrag] = useState<{ id: string; at: Point } | null>(null)
  const [linking, setLinking] = useState<{ from: string; to: Point } | null>(null)
  const [edge, setEdge] = useState<{ from: string; to: string } | null>(null)
  const [note, setNote] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  const pos = positions(w)
  if (drag) pos.set(drag.id, drag.at)
  const width = Math.max(...[...pos.values()].map((p) => p.x)) + NODE_W + PAD * 2
  const height = Math.max(...[...pos.values()].map((p) => p.y)) + NODE_H + PAD * 2 + 40
  const local = (x: number, y: number): Point => { const r = surface.current!.getBoundingClientRect(); return { x: (x - r.left) / zoom - PAD, y: (y - r.top) / zoom - PAD } }

  const link = (from: string, to: string) => {
    const steps = connect(w.steps, from, to)
    if (!steps) { setNote('Those two can’t be connected: it would make the workflow go round in a circle.'); return }
    setNote(''); onChange({ steps })
  }
  const track = (move: (e: PointerEvent) => void, up: (e: PointerEvent) => void) => {
    stop.current?.()
    const end = (e: PointerEvent) => { stop.current?.(); up(e) }
    stop.current = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); stop.current = null }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end)
  }
  const place = (id: string, at: Point) => {
    const p = { x: Math.max(0, Math.round(at.x)), y: Math.max(0, Math.round(at.y)) }
    if (id === TRIGGER_NODE) onChange({ triggerPos: p })
    else onChange({ steps: w.steps.map((s) => (s.id === id ? { ...s, pos: p } : s)) })
  }
  const startDrag = (id: string) => (e: ReactPointerEvent) => {
    if (e.button) return
    // under a finger, a node that is not selected yet is just part of the page being scrolled; a tap selects it, then it can be dragged
    if (e.pointerType === 'touch' && selected !== id) return
    const origin = pos.get(id)!; const start = { x: e.clientX, y: e.clientY }; let at: Point | null = null
    onSelect(id); setEdge(null)
    track((m) => {
      if (!at && Math.hypot(m.clientX - start.x, m.clientY - start.y) < 4) return
      at = { x: origin.x + (m.clientX - start.x) / zoom, y: origin.y + (m.clientY - start.y) / zoom }; setDrag({ id, at })
    }, (u) => { setDrag(null); if (at && u.type !== 'pointercancel') place(id, at) })
  }
  const startLink = (from: string) => (e: ReactPointerEvent) => {
    e.stopPropagation(); if (e.button) return
    const start = { x: e.clientX, y: e.clientY }; let moved = false
    track((m) => { if (Math.hypot(m.clientX - start.x, m.clientY - start.y) < 4) return; moved = true; setLinking({ from, to: local(m.clientX, m.clientY) }) }, (u) => {
      if (!moved) return
      // a touch keeps reporting the dot it started on, so ask what is actually under the finger
      const under = (document.elementFromPoint?.(u.clientX, u.clientY) ?? u.target) as Element | null
      const to = under?.closest?.('[data-in]')?.getAttribute('data-in')
      setLinking(null); if (to) link(from, to)
    })
  }
  const keys = (id: string) => (e: KeyboardEvent) => {
    const move = { ArrowUp: [0, -16], ArrowDown: [0, 16], ArrowLeft: [-16, 0], ArrowRight: [16, 0] }[e.key]
    if (move) { e.preventDefault(); const p = pos.get(id)!; place(id, { x: p.x + move[0], y: p.y + move[1] }) }
    if ((e.key === 'Delete' || e.key === 'Backspace') && id !== TRIGGER_NODE) { e.preventDefault(); onSelect(null); onChange({ steps: removeStep(w.steps, id) }) }
    if (e.key === 'Escape') { setLinking(null); onSelect(null) }
  }
  const drop = (e: DragEvent) => {
    const id = e.dataTransfer.getData(BLOCK_TYPE); if (!id) return
    e.preventDefault(); const p = local(e.clientX, e.clientY); onDropBlock(id, { x: p.x - NODE_W / 2, y: p.y - NODE_H / 2 })
  }
  const fit = () => { const room = box.current?.clientWidth ?? 0; if (room) setZoom(Math.min(1, Math.max(0.4, (room - 8) / width))) }

  // on a phone, a workflow with branches is wider than the screen: open it whole
  useEffect(() => { const room = box.current?.clientWidth ?? 0; if (room && room < 640 && width > room) fit() }, [w.id])   // eslint-disable-line react-hooks/exhaustive-deps

  const tool = 'grid h-8 min-w-8 place-items-center rounded-lg px-1.5 text-muted hover:bg-surface-2 hover:text-ink'
  return (
    <div className="relative min-w-0 overflow-hidden rounded-2xl border border-line bg-bg">
      <div className="glass glass-strong z-20 mx-auto my-2 flex w-fit items-center gap-0.5 rounded-xl p-0.5 text-[12px] sm:absolute sm:right-2 sm:top-2 sm:m-0">
        <button type="button" aria-label="Zoom out" className={tool} onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))}><Minus size={14} /></button>
        <span className="w-10 text-center tabular-nums text-muted">{Math.round(zoom * 100)}%</span>
        <button type="button" aria-label="Zoom in" className={tool} onClick={() => setZoom((z) => Math.min(1.5, +(z + 0.1).toFixed(2)))}><Plus size={14} /></button>
        <button type="button" aria-label="Fit to view" title="Fit to view" className={tool} onClick={fit}><Maximize2 size={13} /></button>
        <button type="button" aria-label="Tidy up" title="Tidy up" className={tool} onClick={() => onChange({ triggerPos: undefined, steps: w.steps.map((s) => ({ ...s, pos: undefined })) })}><Wand2 size={14} /></button>
      </div>
      <div ref={box} className="wf-grid h-[min(66dvh,620px)] min-h-[380px] overflow-auto" onDragOver={(e) => { if (e.dataTransfer.types.includes(BLOCK_TYPE)) e.preventDefault() }} onDrop={drop}>
        <div className="mx-auto" style={{ width: width * zoom, height: height * zoom }}>
          <div ref={surface} data-testid="canvas" className="relative origin-top-left" style={{ width, height, transform: `scale(${zoom})` }}
            onPointerDown={(e) => { if (e.target === e.currentTarget) { onSelect(null); setEdge(null); setLinking(null) } }}>
            <svg width={width} height={height} className="absolute inset-0 overflow-visible" style={{ pointerEvents: 'none' }}>
              <defs><marker id="wf-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8 z" className="fill-muted" /></marker></defs>
              <g transform={`translate(${PAD} ${PAD})`} fill="none">
                {edgesOf(w.steps).map((e) => {
                  const a = pos.get(e.from), b = pos.get(e.to); if (!a || !b) return null
                  const d = curve(out(a), into(b)); const child = w.steps.find((s) => s.id === e.to)!; const on = edge?.from === e.from && edge.to === e.to
                  const lit = selected === e.from || selected === e.to
                  return (
                    <g key={`${e.from}>${e.to}`} data-testid="edge" data-edge={`${e.from}>${e.to}`}>
                      <path d={d} pathLength={1} markerEnd="url(#wf-arrow)" strokeWidth={on || lit ? 2 : 1.4} className={cx('wf-draw', on ? 'stroke-bad' : lit ? 'stroke-accent' : child.when ? 'stroke-warn' : 'stroke-muted')} opacity={on || lit ? 1 : 0.6} />
                      {lit && <path d={d} pathLength={1} className="wf-flow wf-on stroke-accent" strokeWidth={3} strokeLinecap="round" />}
                      {e.from !== TRIGGER_NODE && <path data-hit d={d} stroke="transparent" strokeWidth={16} style={{ pointerEvents: 'stroke', cursor: 'pointer' }} onClick={() => { setEdge(e); onSelect(null) }} />}
                    </g>
                  )
                })}
                {linking && pos.get(linking.from) && <path d={curve(out(pos.get(linking.from)!), linking.to)} strokeWidth={2} strokeDasharray="5 5" className="stroke-accent" />}
              </g>
            </svg>
            {[TRIGGER_NODE, ...w.steps.map((s) => s.id)].map((id) => {
              const s = w.steps.find((x) => x.id === id); const p = pos.get(id)!; const k = s ? nodeKind(s.action) : TRIGGER_KIND
              const title = s ? stepLabel(s) : 'Trigger'
              const sub = s ? [s.delayMin ? `after ${s.delayMin} min` : '', s.join === 'any' ? 'after either path' : '', k.name].filter(Boolean).join(' · ') : describeTrigger(w.trigger)
              return (
                <div key={id} className={cx('wf-pop absolute', k.tint, drag?.id === id && 'z-10')} style={{ left: p.x + PAD, top: p.y + PAD, width: NODE_W, height: NODE_H }}>
                  <button type="button" data-testid="node" data-node={id} aria-pressed={selected === id} aria-label={`${s ? 'Step' : 'Trigger'}: ${s ? title : sub}${s?.when ? `, only if ${conditionText(s)}` : ''}`}
                    onPointerDown={startDrag(id)} onClick={() => onSelect(id)} onKeyDown={keys(id)}
                    className={cx('wf-nodebox flex h-full w-full cursor-grab items-center gap-2.5 rounded-2xl border bg-bg px-3 text-left active:cursor-grabbing', selected === id && 'wf-selected touch-none')}>
                    <span className="tint grid h-8 w-8 shrink-0 place-items-center rounded-lg"><k.Icon size={16} strokeWidth={1.8} /></span>
                    <span className="min-w-0"><span className="block truncate text-[13px] font-semibold leading-tight">{title}</span><span className="block truncate text-[11px] text-muted">{sub}</span></span>
                  </button>
                  {s?.when && <span className="absolute -top-[11px] left-3 max-w-[180px] truncate rounded-full border border-warn/40 bg-bg px-2 text-[10.5px] leading-[18px] text-warn">If {conditionText(s)}</span>}
                  {s && <button type="button" data-in={id} aria-label={`Connect into ${title}`} onClick={() => { if (linking) { link(linking.from, id); setLinking(null) } }} className={cx('wf-port absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2', linking && linking.from !== id && 'wf-target')} />}
                  <button type="button" aria-label={`Connect from ${title}`} aria-pressed={linking?.from === id} onPointerDown={startLink(id)} onClick={() => setLinking(linking?.from === id ? null : { from: id, to: into({ x: p.x, y: p.y + NODE_H + 30 }) })} className="wf-port absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2" />
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <div className="flex min-h-9 flex-wrap items-center gap-2 border-t border-line px-3 py-1.5 text-[12px] text-muted">
        {edge ? <button type="button" className="flex items-center gap-1.5 font-medium text-bad" onClick={() => { onChange({ steps: disconnect(w.steps, edge.from, edge.to) }); setEdge(null) }}><Unlink size={13} />Remove this connection</button>
          : linking ? 'Now choose the dot above the step that should follow.'
          : selected && onEdit ? <button type="button" onClick={onEdit} className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-ink px-4 text-[13px] font-medium text-bg xl:hidden"><Pencil size={14} />Edit this step</button>
          : 'Tap a node to select it, then drag to move it. Pull from the dot below one to the dot above another to connect them.'}
        {note && <span role="alert" className="text-bad">{note}</span>}
      </div>
    </div>
  )
}
