import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { animate, useReducedMotion } from 'framer-motion'
import { Compass } from 'lucide-react'
import { compass, type Motion } from '../motion'
import { inUnit, lookOf, UNIT, wayIn, type DrivePrefs } from '../prefs'
import { createScene, wanted, type Scene } from '../scene'
import type { Gear } from '../store'
import { vehicle } from '../studio/catalogue'
import { Road, type Mood, type Wide } from './Road'
import { Vehicle, type Shown } from './Vehicle'
import { Wheel } from './Wheel'
import { Journey } from './Journey'
import './dash.css'
import './wide.css'

const SWEEP = 75                              // how much of a full circle the ring is, in percent
const FULL = { kmh: 180, mph: 120 } as const  // the end of the ring
const PACE = { gentle: 1.4, normal: 0.9, quick: 0.45 }

/** The figure runs to its new value instead of jumping. Written straight to the page, so nothing else redraws. */
function Speed({ value, secs }: { value: number | null; secs: number }) {
  const ref = useRef<HTMLSpanElement>(null), shown = useRef(0)
  useEffect(() => {
    const el = ref.current!; if (value === null) { el.textContent = '--'; shown.current = 0; return }
    const c = animate(shown.current, value, { duration: secs, ease: 'easeOut', onUpdate: (v) => { shown.current = v; el.textContent = String(Math.round(v)) } }); return () => c.stop()
  }, [value, secs])
  return <span ref={ref} aria-hidden className="dash-speed">--</span>
}

/** Marks round the dial, every 20, with a red end on the sport one. The ring's own turning is undone for the numbers. */
function Ticks({ full, sport }: { full: number; sport: boolean }) {
  return <g>{Array.from({ length: full / 10 + 1 }, (_, i) => { const v = i * 10, a = (v / full) * SWEEP * 3.6, long = v % 20 === 0, hot = sport && v >= full * 0.78, r = (a * Math.PI) / 180, x = 50 + 34.500 * Math.cos(r), y = 50 + 34.500 * Math.sin(r)
    return <g key={v}><path d={`M${long ? 40.500 : 42} 0H44.200`} transform={`translate(50 50) rotate(${a})`} stroke={hot ? '#ff4b3e' : long ? 'var(--d-ink)' : 'var(--d-dim)'} strokeWidth={long ? (sport ? 0.9 : 0.5) : 0.35} strokeLinecap="butt" opacity={long ? 0.9 : 0.6} />{long && v % 40 === 0 && <text x={x} y={y} transform={`rotate(-135 ${x} ${y})`} fill={hot ? '#ff7a70' : 'var(--d-dim)'} fontSize="4.200" fontWeight="600" textAnchor="middle" dominantBaseline="central">{v}</text>}</g> })}</g>
}
/** A strip of directions sliding under a mark. */
function Tape({ at }: { at: number | null }) {
  return <span aria-hidden className="relative mx-auto block h-6 w-[52px] overflow-hidden rounded-md bg-[var(--d-card)]" style={{ opacity: at === null ? 0.4 : 1 }}><span className="absolute left-1/2 top-0 h-1.5 w-px bg-[var(--d-lit)]" />{['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].map((n, i) => { const by = ((i * 45 - (at ?? 0) + 540) % 360) - 180; return Math.abs(by) < 80 && <span key={n} className="absolute left-1/2 top-1.5 text-[10px] font-semibold" style={{ transform: `translateX(calc(-50% + ${by * 0.55}px))` }}>{n}</span> })}</span>
}

const SIZE = { low: 0.82, normal: 1, high: 1.16 }, RICH = { low: 0.5, normal: 1, high: 1.35 }
const bare = (p: DrivePrefs) => p.simple || p.wideStyle === 'minimal', hasPanel = (p: DrivePrefs) => !bare(p) && p.widePanel
/** Either side of the speed: they light up with the direction of travel. They are not the car's indicators, so they are never green and never blink. */
const TurnArrows = ({ steer }: { steer: number }) => <>{([-1, 1] as const).map((d) => <svg key={d} viewBox="0 0 40 28" aria-hidden className="wide-arrow" data-side={d < 0 ? 'l' : 'r'} data-on={steer * d > 0.06 || undefined}><path d="M0 14 L18 0 V8 H40 V20 H18 V28Z" fill="currentColor" transform={d > 0 ? 'translate(40) scale(-1 1)' : undefined} /></svg>)}</>
/** The looks a dashboard wears, as attributes the stylesheet reads. */
export const dressed = (p: DrivePrefs, night: boolean, wide = false) => ({ ...(wide ? { 'data-wide': p.simple ? 'minimal' : p.wideStyle, 'data-dial': p.dialSize, 'data-helm': p.helmSize, 'data-lively': p.wideMotion } : {}), 'data-night': night || undefined, 'data-accent': p.accent, 'data-ring': p.ring, 'data-glow': p.glow, 'data-bg': p.background, 'data-type': p.type, 'data-cluster': p.cluster, 'data-wheel': p.steering && !(wide && bare(p)) ? undefined : 'off', style: { '--dim': 1 - p.brightness / 100 } as CSSProperties })

/**
 * The instruments, the steering wheel and the road, all fed by one motion. The dashboard and the preview in Settings are both this. Upright and wide are
 * the same parts in the same order, only placed and dressed differently, so turning the phone keeps the scene, the wheel and the painted car as they are.
 */
export function Cockpit({ motion: m, p, night, mood, gear, onGear, off, tell, wide = false, time = null }: { /** the wide cockpit for a phone on its side */ wide?: boolean; /** ms this journey has taken */ time?: number | null; motion: Motion; p: DrivePrefs; night: boolean; mood: Mood; gear: Gear | null; onGear?: (g: Gear | null) => void; /** no location at all */ off?: boolean; /** whether the chosen vehicle's own picture is on screen */ tell?: (s: Shown) => void }) {
  const reduced = !!useReducedMotion(), calm = reduced || p.still || (wide && p.wideMotion === 'low'), minimal = wide && bare(p), steering = p.steering && !minimal, now = useRef({ m, p, calm }); now.current = { m, p, calm }
  const [scene, setScene] = useState<Scene | null>(null)
  useEffect(() => { const s = createScene(() => now.current.m, () => now.current.p, () => now.current.calm); setScene(s); return () => s.stop() }, [])
  useEffect(() => scene?.wake(), [scene, m, p, calm])
  const kmh = m.speed, speed = kmh === null ? null : Math.round(inUnit(kmh, p.unit)), part = speed === null ? 0 : Math.min(1, speed / FULL[p.unit]), secs = p.ringMoves ? PACE[p.pace] : 0
  const w = wanted(m, p), heading = m.signal === 'none' ? null : m.heading, way = !w.live ? '' : kmh! < 5 ? 'Standing' : Math.abs(w.steer) < 0.06 ? 'Straight on' : `${Math.abs(w.steer) < 0.5 ? 'Bearing' : 'Turning'} ${w.steer < 0 ? 'left' : 'right'}`
  const look = useMemo(() => lookOf(p), [p]), dark = night || p.env === 'nightway', car = useMemo(() => <Vehicle night={dark} look={look} tell={tell} />, [dark, look, tell]), simple = p.simple || minimal
  const view = useMemo((): Wide | undefined => { if (!wide) return; const a = vehicle(p.vehicle).asset; return { size: SIZE[p.sceneSize], tall: a ? a.h / a.w : p.rack === 'box' ? 0.79 : 0.72, rich: RICH[p.wideMotion] } }, [wide, p])
  return <>
    <section className="dash-cluster" aria-label="Instruments">
      <div className="dash-side">{p.showGear && !simple && <div className="flex flex-col items-center" role="group" aria-label="Simulated gears. Hobbay can’t read the car’s gearbox.">
        {p.gearLook === 'one' ? <button className="dash-one" aria-label={`${gear ?? 'No gear'} chosen, simulated. Change`} onClick={() => { const l: Gear[] = ['P', 'R', 'N', 'D']; onGear?.(l[(gear ? l.indexOf(gear) + 1 : 0) % 4]) }}>{gear ?? '–'}</button> : (['P', 'R', 'N', 'D'] as Gear[]).map((g) => <button key={g} className="dash-gear" aria-pressed={gear === g} aria-label={`${g}, simulated`} onClick={() => onGear?.(gear === g ? null : g)}>{g}</button>)}
        <span className="mt-0.5 rounded border border-[var(--d-faint)] px-1.5 text-[10px] font-semibold tracking-wider text-[var(--d-dim)]">SIM</span>
      </div>}</div>
      <div className="dash-dial" role="img" data-testid="dash-speed" data-speed={speed ?? ''} aria-label={speed === null ? 'Speed not available' : `${speed} ${p.unit === 'mph' ? 'miles' : 'kilometres'} an hour, estimated from GPS`}>
        <svg viewBox="0 0 100 100" aria-hidden><g transform="rotate(135 50 50)" fill="none" strokeLinecap="round">
          <circle className="dash-track" cx="50" cy="50" r="47" pathLength="100" strokeDasharray={`${SWEEP} 100`} />
          <circle data-testid="dash-ring" className="dash-arc" style={{ transitionDuration: `${secs}s` }} cx="50" cy="50" r="47" pathLength="100" strokeDasharray={`${SWEEP} 100`} strokeDashoffset={SWEEP * (1 - part)} opacity={part > 0 ? 1 : 0} />
          {(p.cluster === 'sport' || p.cluster === 'luxury') && !wide && <Ticks full={FULL[p.unit]} sport={p.cluster === 'sport'} />}
          {p.ring === 'dashes' && <circle className="dash-cuts" cx="50" cy="50" r="47" pathLength="100" strokeDasharray=".7 1.8" />}
        </g></svg>
        {wide && <TurnArrows steer={w.live ? w.steer : 0} />}
        <div className="dash-figure relative flex flex-col items-center"><Speed value={speed} secs={reduced ? 0 : secs} /><span className="mt-1.5 text-[15px] text-[var(--d-dim)]" data-testid="dash-unit">{UNIT[p.unit]}</span>
          {p.showTrip && !simple && !wide && <span className="mt-2.5 whitespace-nowrap rounded-full border border-[var(--d-faint)] px-3 py-0.5 text-[11.5px] font-semibold tracking-wide" data-testid="dash-trip"><span className="font-normal text-[var(--d-dim)]">TRIP </span>{wayIn(m.distance, p.unit)}{m.gaps > 0 && '+'}</span>}</div>
      </div>
      <div className="dash-side gap-3.5 text-center text-[11px] text-[var(--d-dim)]">
        {p.showLimit && !simple && !wide && <div role="img" aria-label="Speed limit not available" data-testid="dash-limit"><span className="grid h-12 w-12 place-items-center rounded-full border-[3px] border-[var(--d-faint)] text-[17px] font-semibold">--</span><span className="mt-1 block">Limit</span></div>}
        {p.showCompass && !wide && <div role="img" aria-label={heading === null ? 'Direction not known yet' : `Travelling ${compass(heading)}`} data-testid="dash-compass">{p.compassLook === 'needle' ? <Compass size={25} strokeWidth={1.5} className="mx-auto text-[var(--d-lit)] transition-transform duration-700" style={{ transform: `rotate(${-(heading ?? 0)}deg)`, opacity: heading === null ? 0.4 : 1 }} /> : p.compassLook === 'tape' ? <Tape at={heading} /> : null}<span className="mt-0.5 block text-[14px] font-semibold text-[var(--d-ink)]">{heading === null ? '--' : compass(heading)}</span></div>}
      </div>
    </section>
    {steering && <section className="dash-helm" aria-label="Steering, simulated">
      <p className="dash-way" data-testid="dash-way" data-live={w.live || undefined}>{way || (off ? 'Location off' : 'No live direction')}</p>
      {scene ? <Wheel scene={scene} dress={look} label={w.live ? `Simulated steering wheel: ${way.toLowerCase()}. It follows your direction of travel, not the real wheel.` : 'Simulated steering wheel, centred. Live direction data is unavailable.'} /> : <div className="dash-wheel" />}
      <p className="dash-note">Simulated from <br />your direction</p>
    </section>}
    <section className="dash-scene" aria-label="Road">{scene && <Road scene={scene} night={night} mood={mood} p={p} wide={view}>{car}</Road>}</section>
    {wide && hasPanel(p) && <Journey motion={m} p={p} time={time} speed={speed} full={FULL[p.unit]} />}
  </>
}
