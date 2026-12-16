import { useEffect, useRef, useState, type RefObject } from 'react'
import { Share2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui'
import { stage } from '../manager'
import { useShareSettings } from '../settings'
import type { Prepared } from '../serialize'

/** Stages content and opens the Share page. `build` runs on press so nothing is read until the person asks. */
export function useShareAction() {
  const nav = useNavigate(); const on = useShareSettings((s) => s.enabled)
  return { enabled: on, share: async (build: () => Prepared | Promise<Prepared>) => { stage(await build()); nav('/share?go=send') } }
}

export const HOLD_MS = 500
/**
 * Share buttons stay out of sight until the item they belong to (the nearest `data-share-host`) is pressed and held,
 * or right-clicked. A touch anywhere outside that item puts the button away again.
 */
function useRevealOnHold(anchor: RefObject<HTMLElement | null>, enabled: boolean) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const host = anchor.current?.closest<HTMLElement>('[data-share-host]')
    if (!enabled || !host) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let from: { x: number; y: number } | null = null
    let held = false
    const cancel = () => { clearTimeout(timer); from = null }
    // buttons and links keep their own press; a field being typed in keeps its text selection
    const ignored = (t: EventTarget | null) => !(t instanceof Element) || !!t.closest('button, a, select') || (t.matches('input, textarea') && t === document.activeElement)
    const reveal = () => { cancel(); setShown(true) }
    const down = (e: PointerEvent) => {
      held = false; cancel()
      if (e.button !== 0 || ignored(e.target)) return
      from = { x: e.clientX, y: e.clientY }
      timer = setTimeout(() => { held = true; reveal(); try { navigator.vibrate?.(15) } catch { /* no haptics */ } }, HOLD_MS)
    }
    const move = (e: PointerEvent) => { if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) cancel() }
    const menu = (e: MouseEvent) => { if (ignored(e.target) || (e.target as Element).matches('input, textarea')) return; e.preventDefault(); reveal() }
    // letting go after a hold is not also a tap on the item
    const click = (e: MouseEvent) => { if (!held) return; held = false; e.preventDefault(); e.stopPropagation() }
    const outside = (e: PointerEvent) => { if (!host.contains(e.target as Node)) setShown(false) }
    host.addEventListener('pointerdown', down); host.addEventListener('pointermove', move)
    host.addEventListener('pointerup', cancel); host.addEventListener('pointercancel', cancel)
    host.addEventListener('contextmenu', menu); host.addEventListener('click', click, true)
    document.addEventListener('pointerdown', outside)
    return () => {
      cancel()
      host.removeEventListener('pointerdown', down); host.removeEventListener('pointermove', move)
      host.removeEventListener('pointerup', cancel); host.removeEventListener('pointercancel', cancel)
      host.removeEventListener('contextmenu', menu); host.removeEventListener('click', click, true)
      document.removeEventListener('pointerdown', outside)
    }
  }, [anchor, enabled])
  return shown
}

export function ShareButton({ build, label = 'Share', size = 'sm' }: { build: () => Prepared | Promise<Prepared>; label?: string; size?: 'sm' | 'md' }) {
  const { enabled, share } = useShareAction()
  const anchor = useRef<HTMLSpanElement>(null); const shown = useRevealOnHold(anchor, enabled)
  if (!enabled) return null
  return <><span ref={anchor} hidden />{shown && <Button size={size} onClick={() => void share(build)} icon={<Share2 size={14} />}>{label}</Button>}</>
}

/** The small icon-only version, for rows and toolbars. */
export function ShareIcon({ build, label, className }: { build: () => Prepared | Promise<Prepared>; label: string; className?: string }) {
  const { enabled, share } = useShareAction()
  const anchor = useRef<HTMLSpanElement>(null); const shown = useRevealOnHold(anchor, enabled)
  if (!enabled) return null
  return <><span ref={anchor} hidden />{shown && <button aria-label={label} title={label} onClick={() => void share(build)} className={className ?? 'grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink'}><Share2 size={15} /></button>}</>
}
