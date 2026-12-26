/** The live browser's page, as it is drawn there right now, with the person's own mouse and keyboard passed on to it. */
import { useEffect, useRef, useState } from 'react'
import type { SurfaceProps } from '../types'
import { call, onFrame, useLive } from './client'

const KEYS = /^(?:Enter|Escape|Tab|Backspace|Delete|Home|End|PageUp|PageDown|Arrow(?:Up|Down|Left|Right)|F5)$/
export default function LiveSurface({ tab, hidden }: SurfaceProps) {
  const box = useRef<HTMLDivElement>(null), img = useRef<HTMLImageElement>(null), typing = useRef<HTMLTextAreaElement>(null), size = useRef({ w: 1, h: 1 }), [seen, setSeen] = useState(false), mark = useLive((s) => s.mark), on = useLive((s) => s.state === 'on')
  useEffect(() => { if (hidden) return; return onFrame((f) => { if (f.id !== tab.id || !img.current) return; size.current = { w: f.w, h: f.h }; img.current.src = `data:image/jpeg;base64,${f.data}`; setSeen(true) }) }, [tab.id, hidden])
  useEffect(() => { if (on && !hidden && tab.state === 'ready') void call({ cmd: 'show', tab: tab.id }).catch(() => undefined) }, [on, hidden, tab.id, tab.state])
  useEffect(() => {
    const el = box.current; if (!el || hidden || !on) return; let t: ReturnType<typeof setTimeout>
    const fit = () => { clearTimeout(t); t = setTimeout(() => { if (el.clientWidth > 50) void call({ cmd: 'resize', w: el.clientWidth, h: el.clientHeight, dpr: Math.min(2, devicePixelRatio || 1) }).catch(() => undefined) }, 120) }
    fit(); const o = new ResizeObserver(fit); o.observe(el); return () => { clearTimeout(t); o.disconnect() }
  }, [on, hidden])
  // in order, one after another: a key must not overtake the click before it
  const line = useRef<Promise<unknown>>(Promise.resolve()), moving = useRef(0)
  const send = (m: Record<string, unknown>) => { line.current = line.current.then(() => call({ cmd: 'input', tab: tab.id, ...m })).catch(() => undefined) }
  const at = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(); return { x: Math.round((e.clientX - r.left) * size.current.w / r.width), y: Math.round((e.clientY - r.top) * size.current.h / r.height) } }
  useEffect(() => { const el = box.current; if (!el) return; const f = (e: WheelEvent) => { e.preventDefault(); send({ kind: 'wheel', ...at(e), dx: e.deltaX, dy: e.deltaY }) }; el.addEventListener('wheel', f, { passive: false }); return () => el.removeEventListener('wheel', f) })
  const count = useRef({ n: 0, t: 0 }), button = (n: number) => (['left', 'middle', 'right'] as const)[n] ?? 'left', k = (v: number, of: 'w' | 'h') => `${(v / size.current[of]) * 100}%`
  return (
    <div ref={box} hidden={hidden} data-testid="live-surface" className="absolute inset-0 touch-none overflow-hidden bg-white"
      onPointerDown={(e) => { e.preventDefault(); const now = Date.now(); count.current = { n: now - count.current.t < 400 ? count.current.n + 1 : 1, t: now }; typing.current?.focus({ preventScroll: true }); send({ kind: 'down', ...at(e), button: button(e.button), count: count.current.n }) }}
      onPointerUp={(e) => send({ kind: 'up', ...at(e), button: button(e.button), count: count.current.n })}
      onPointerMove={(e) => { const now = Date.now(); if (now - moving.current < 60) return; moving.current = now; send({ kind: 'move', ...at(e) }) }} onContextMenu={(e) => e.preventDefault()}>
      <img ref={img} alt={`${tab.entries[tab.at].title}, shown live`} draggable={false} className={`pointer-events-none size-full select-none ${seen ? '' : 'opacity-0'}`} />
      {/* takes typing, pasting and other scripts' input methods, and hands over only finished text */}
      <textarea ref={typing} aria-label="Type into the website" autoCapitalize="none" autoCorrect="off" spellCheck={false} className="pointer-events-none absolute left-0 top-0 size-px resize-none opacity-0"
        onInput={(e) => { if ((e.nativeEvent as InputEvent).isComposing) return; const el = e.currentTarget; if (el.value) send({ kind: 'text', text: el.value }); el.value = '' }} onCompositionEnd={(e) => { const el = e.currentTarget; if (el.value) send({ kind: 'text', text: el.value }); el.value = '' }}
        onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; const mod = e.ctrlKey || e.metaKey; if (KEYS.test(e.key) || mod && /^[aczxy]$/i.test(e.key)) { e.preventDefault(); send({ kind: 'key', key: `${mod ? 'ControlOrMeta+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.key.length === 1 ? e.key.toUpperCase() : e.key}` }) } }} />
      {mark && <span aria-hidden data-testid="live-mark" className="pointer-events-none absolute rounded-lg border-2 border-accent bg-accent/10 shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_18%,transparent)]" style={{ left: k(mark.x - 4, 'w'), top: k(mark.y - 4, 'h'), width: k(mark.width + 8, 'w'), height: k(mark.height + 8, 'h') }} />}
    </div>
  )
}
