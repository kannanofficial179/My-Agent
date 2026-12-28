/** The water glass: a tumbler seen a little from above. The level is the real amount; markings stand for real millilitres. */
import { useEffect, useId } from 'react'
import { motion, useSpring, useTransform } from 'framer-motion'
import { useCalm } from './parts'

const CX = 70, TOP = 16, BOTTOM = 170, FULL = 34, half = (y: number) => 57 - (y - TOP) * (15 / (BOTTOM - TOP)), yOf = (part: number) => BOTTOM - (BOTTOM - FULL) * part
/** `drops` goes up by one with each glass added, and lets one drop fall. */
export function Tumbler({ ml, goal, drops, label }: { ml: number; goal: number; drops: number; label: string }) {
  const calm = useCalm(), id = useId().replace(/:/g, ''), part = Math.max(0, Math.min(1, ml / Math.max(1, goal))), level = useSpring(part, { stiffness: 46, damping: 11, mass: 1.1 })
  useEffect(() => { if (calm) level.jump(part); else level.set(part) }, [part, calm, level])
  const y = useTransform(level, (v) => yOf(Math.max(0, Math.min(1.03, v)))), rx = useTransform(y, half), ry = useTransform(rx, (r) => r * 0.15), height = useTransform(y, (v) => 200 - v), low = useTransform(y, (v) => v + 1.2), inner = useTransform(rx, (r) => r * 0.72), innerY = useTransform(ry, (r) => r * 0.62)
  const step = goal > 3200 ? 1000 : 500, marks = Array.from({ length: Math.floor(goal / step) }, (_, i) => (i + 1) * step).filter((m) => m < goal * 0.97), at = yOf(part), u = (n: string) => `url(#${id}${n})`
  return <svg viewBox="0 0 140 196" className="h-[212px] w-[152px] shrink-0 overflow-visible" role="img" aria-label={label}>
    <defs>
      <linearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8ec5ee" stopOpacity=".88" /><stop offset=".45" stopColor="#4c94d6" stopOpacity=".92" /><stop offset="1" stopColor="#1f5fa8" /></linearGradient>
      <linearGradient id={`${id}d`} x1="0" x2="1"><stop offset="0" stopColor="#0d3c73" stopOpacity=".42" /><stop offset=".2" stopColor="#0d3c73" stopOpacity="0" /><stop offset=".78" stopColor="#0d3c73" stopOpacity="0" /><stop offset="1" stopColor="#0d3c73" stopOpacity=".36" /></linearGradient>
      <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#e4f4ff" /><stop offset=".55" stopColor="#a5d3f4" /><stop offset="1" stopColor="#74b3e6" /></linearGradient>
      <linearGradient id={`${id}g`} x1="0" x2="1"><stop offset="0" stopColor="#fff" stopOpacity=".62" /><stop offset=".16" stopColor="#fff" stopOpacity=".1" /><stop offset=".84" stopColor="#fff" stopOpacity=".05" /><stop offset="1" stopColor="#fff" stopOpacity=".42" /></linearGradient>
      <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c9dcec" stopOpacity=".75" /><stop offset=".5" stopColor="#fff" stopOpacity=".85" /><stop offset="1" stopColor="#9db8cd" stopOpacity=".7" /></linearGradient>
      <radialGradient id={`${id}c`}><stop offset="0" stopColor="#4c94d6" stopOpacity=".34" /><stop offset="1" stopColor="#4c94d6" stopOpacity="0" /></radialGradient>
      <radialGradient id={`${id}l`}><stop offset="0" stopColor="#fff" stopOpacity=".5" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
      <clipPath id={`${id}i`}><path d={`M${CX - 57} ${TOP}L${CX - 42} ${BOTTOM}A42 6.5 0 0 0 ${CX + 42} ${BOTTOM}L${CX + 57} ${TOP}Z`} /></clipPath>
    </defs>
    {/* light through the water, lying on the table */}
    <ellipse cx={CX + 5} cy="188" rx="62" ry="8" fill={part > 0 ? u('c') : 'none'} /><ellipse cx={CX} cy="187" rx="44" ry="4" fill="#000" opacity=".1" />
    {/* the far side of the rim and the glass */}
    <path d={`M${CX - 60} ${TOP}L${CX - 45} 180A45 7 0 0 0 ${CX + 45} 180L${CX + 60} ${TOP}Z`} fill="#dcebf6" opacity=".22" />
    <g clipPath={u('i')}>
      <motion.rect x="0" width="140" fill={u('w')} style={{ y, height }} /><motion.rect x="8" width="124" fill={u('d')} style={{ y, height }} />
      {!calm && part > 0 && <motion.ellipse className="water-wave" cx={CX} rx="30" ry="22" fill={u('l')} initial={false} animate={{ cx: [52, 88, 52], cy: [at + 42, at + 30, at + 42], opacity: [0.35, 0.6, 0.35] }} transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }} />}
    </g>
    {part > 0 && <>
      <motion.ellipse cx={CX} fill={u('s')} style={{ cy: y, rx, ry }} /><motion.ellipse cx={CX} fill="none" stroke="#fff" strokeWidth="1" opacity=".8" style={{ cy: y, rx, ry }} /><motion.ellipse cx={CX - 5} fill="#fff" opacity=".2" style={{ cy: low, rx: inner, ry: innerY }} />
      {!calm && drops > 0 && <g key={drops}>
        <motion.path d="M0 -8C3 -3 5 0 5 3A5 5 0 0 1 -5 3C-5 0 -3 -3 0 -8Z" fill="#6cb0e6" initial={{ x: CX, y: -22, opacity: 0 }} animate={{ y: [-22, at], opacity: [0, 1, 1, 0] }} transition={{ duration: 0.42, ease: 'easeIn' }} />
        {[0, 0.16].map((d) => <motion.ellipse key={d} cx={CX} cy={at} fill="none" stroke="#fff" strokeWidth="1.4" initial={{ rx: 3, ry: 0.5, opacity: 0 }} animate={{ rx: [3, half(at) * 0.94], ry: [0.5, half(at) * 0.14], opacity: [0.95, 0] }} transition={{ duration: 1, delay: 0.4 + d, ease: 'easeOut' }} />)}
      </g>}
    </>}
    {/* markings cut into the glass */}
    {marks.map((m) => { const my = yOf(m / goal), x = CX + half(my), under = m <= ml; return <g key={m}><path d={`M${x - 3} ${my}h-9`} stroke={under ? '#fff' : 'var(--muted)'} strokeWidth="1.2" strokeLinecap="round" opacity={under ? 0.9 : 0.7} /><text x={x - 15} y={my + 3} textAnchor="end" fontSize="8.5" fontWeight="500" fill={under ? '#fff' : 'var(--muted)'}>{m >= 1000 ? `${m / 1000} L` : m}</text></g> })}
    {part >= 1 && <motion.ellipse cx={CX} cy={TOP} fill="none" stroke="#d9ab62" strokeWidth="2.6" initial={calm ? false : { rx: 60, ry: 9, opacity: 0 }} animate={calm ? { rx: 61, ry: 9.6, opacity: 1 } : { rx: [60, 82, 61], ry: [9, 15, 9.6], opacity: [0, 0.9, 1] }} transition={{ duration: calm ? 0 : 1.1, delay: calm ? 0 : 0.7, ease: 'easeOut' }} />}
    {/* the near side: wall, thick base, rim, reflections */}
    <path d={`M${CX - 44.5} 171A42 6.5 0 0 0 ${CX + 44.5} 171L${CX + 45} 180A45 7 0 0 1 ${CX - 45} 180Z`} fill={u('b')} />
    <path d={`M${CX - 60} ${TOP}L${CX - 45} 180A45 7 0 0 0 ${CX + 45} 180L${CX + 60} ${TOP}Z`} fill={u('g')} stroke="#8fabc0" strokeOpacity=".6" strokeWidth="1.1" />
    <path d={`M${CX - 49} 30L${CX - 37} 160`} stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity=".5" /><path d={`M${CX - 41} 34L${CX - 36} 92`} stroke="#fff" strokeWidth="1.8" strokeLinecap="round" opacity=".5" />
    <ellipse cx={CX} cy={TOP} rx="60" ry="9" fill="#fff" fillOpacity=".14" stroke="#8fabc0" strokeOpacity=".75" strokeWidth="1.3" /><path d={`M${CX - 57} ${TOP + 2.2}A60 9 0 0 0 ${CX + 34} ${TOP + 7.2}`} fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" opacity=".95" />
  </svg>
}
/** A small vessel for a quick amount; a bigger amount is a bigger vessel. */
export function Vessel({ ml }: { ml: number }) {
  const h = 13 + Math.sqrt(ml) * 0.47, w = 9 + Math.sqrt(ml) * 0.27, b = w * 0.72, x = 13, y = 27
  return <svg width="26" height="28" viewBox="0 0 26 28" aria-hidden><path d={`M${x - w / 2 + 0.8} ${y - h * 0.68}L${x - b / 2} ${y - 1.5}Q${x} ${y + 0.6} ${x + b / 2} ${y - 1.5}L${x + w / 2 - 0.8} ${y - h * 0.68}Z`} fill="#4c94d6" opacity=".85" /><path d={`M${x - w / 2} ${y - h}L${x - b / 2} ${y - 1.5}Q${x} ${y + 0.6} ${x + b / 2} ${y - 1.5}L${x + w / 2} ${y - h}Z`} fill="none" stroke="currentColor" strokeOpacity=".45" strokeWidth="1.1" strokeLinejoin="round" /></svg>
}
