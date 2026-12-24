import { useEffect, useRef } from 'react'
import { onSpeech } from '../voice'
import { Energy, useFx } from '@/transform/Energy'
import { orbStateFor, useAnimation, type OrbState } from '@/transform/manager'

export { orbStateFor, type OrbState }


/** “Claude Icon Loading” by GadMotions (IconScout), cut from its white background into 45 transparent frames in one strip. Credited in About. */
const FRAMES = `${import.meta.env.BASE_URL}bobo/thinking.png`

/**
 * Bobo's thinking animation: a frame strip stepped by CSS (see .orb in index.css). It moves according to `state`.
 * `level` is read once per frame while listening and must come from a real microphone; while speaking, the orb
 * pulses on the speech engine's own word events. While Bobo works, the AnimationStateManager turns it into fluid energy. Animations stop when the tab is hidden.
 */
export function BoboOrb({ state, size = 48, level, paused = false }: { state: OrbState; size?: number; level?: () => number; paused?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const phase = useAnimation((s) => s.phase)
  // hearing and answering keep the warm Bobo, which moves with the voice
  const fx = useFx() && !/^(?:listening|speaking|muted|error)$/.test(state)
  useEffect(() => {
    const el = ref.current; if (!el) return
    // Only a hidden tab pauses it. An on-screen check is not safe here: the row mounts below the fold and is scrolled into view.
    const sync = () => el.toggleAttribute('data-paused', document.hidden || paused)
    document.addEventListener('visibilitychange', sync); sync()
    return () => document.removeEventListener('visibilitychange', sync)
  }, [paused])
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
    <span ref={ref} aria-hidden className="orb" data-state={state} data-phase={fx ? phase : undefined} data-testid="bobo-orb" style={{ width: size, height: size }}>
      <span className="orb-body">
        <img className="orb-frames" src={FRAMES} alt="" draggable={false} />
      </span>
      {fx && <Energy host={ref} />}
    </span>
  )
}
