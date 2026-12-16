import { useEffect, useRef } from 'react'
import { onSpeech } from '../voice'

export type OrbState = 'idle' | 'listening' | 'analysing' | 'searching' | 'retrieving' | 'planning' | 'executing' | 'connecting' | 'verifying' | 'responding' | 'speaking' | 'muted' | 'error'

/** “Claude Icon Loading” by GadMotions (IconScout), cut from its white background into 45 transparent frames in one strip. Credited in About. */
const FRAMES = `${import.meta.env.BASE_URL}bobo/thinking.png`

/** Which motion goes with a status line from the ActivityStatusManager. */
export function orbStateFor(status: string | null): OrbState {
  if (!status) return 'idle'
  if (/connection/i.test(status)) return 'connecting'
  if (/^(?:Verifying|Checking whether)/.test(status)) return 'verifying'
  if (/^(?:Searching|Looking|Discovering|Exploring|Finding)/.test(status)) return 'searching'
  if (/^(?:Retrieving|Reading)/.test(status)) return 'retrieving'
  if (/^(?:Designing|Building|Breaking|Organising|Coordinating|Configuring|Understanding your workflow)/.test(status)) return 'planning'
  if (/^(?:Understanding|Analysing|Checking|Resolving|Comparing|Evaluating|Reviewing)/.test(status)) return 'analysing'
  if (/^(?:Preparing a response|Preparing suggestions|Finalising)/.test(status)) return 'responding'
  return 'executing'
}

/**
 * Bobo's thinking animation: a frame strip stepped by CSS (see .orb in index.css). It moves according to `state`.
 * `level` is read once per frame while listening and must come from a real microphone; while speaking, the orb
 * pulses on the speech engine's own word events. Animations stop when it is off screen or the tab is hidden.
 */
export function BoboOrb({ state, size = 48, level }: { state: OrbState; size?: number; level?: () => number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = ref.current; if (!el) return
    let onScreen = true
    const sync = () => el.toggleAttribute('data-paused', document.hidden || !onScreen)
    const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync() })
    io?.observe(el); document.addEventListener('visibilitychange', sync); sync()
    return () => { io?.disconnect(); document.removeEventListener('visibilitychange', sync) }
  }, [])
  useEffect(() => {
    const el = ref.current; if (!el) return
    if (state === 'listening' && level) {
      let raf = 0, smooth = 0
      const tick = () => {
        if (!document.hidden) { smooth += (level() - smooth) * 0.25; el.style.setProperty('--orb-level', smooth.toFixed(3)) }
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
      return () => { cancelAnimationFrame(raf); el.style.removeProperty('--orb-level') }
    }
    if (state === 'speaking') {
      let t: ReturnType<typeof setTimeout> | undefined
      const off = onSpeech((e) => {
        clearTimeout(t)
        el.style.setProperty('--orb-level', e === 'end' ? '0' : '0.75')
        if (e !== 'end') t = setTimeout(() => el.style.setProperty('--orb-level', '0.15'), 160)
      })
      return () => { off(); clearTimeout(t); el.style.removeProperty('--orb-level') }
    }
  }, [state, level])
  return (
    <span ref={ref} aria-hidden className="orb" data-state={state} data-testid="bobo-orb" style={{ width: size, height: size }}>
      <span className="orb-glow" />
      <span className="orb-wave" /><span className="orb-wave orb-wave-2" />
      <span className="orb-body">
        <img className="orb-frames" src={FRAMES} alt="" draggable={false} />
      </span>
    </span>
  )
}
