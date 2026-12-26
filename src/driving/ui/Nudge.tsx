import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Gauge } from 'lucide-react'
import { Button } from '@/components/ui'
import { pause } from '@/streaming/player'
import { inUnit, UNIT } from '../prefs'
import { dismissSuggestion, setParked, startDrive, startDriveWatch, useDrive, useDrivePrefs, videoAllowed } from '../store'

/** Outside the dashboard: the way back during a journey, or the suggestion to start one. It opens nothing by itself, unless the person switched on
 *  automatic opening in Settings; and then only from Home, after a countdown that can be stopped. */
export function DriveNudge() {
  const active = useDrive((s) => s.active), suggested = useDrive((s) => s.suggested), speed = useDrive((s) => (s.motion.speed === null ? null : Math.round(s.motion.speed))), { pathname } = useLocation(), nav = useNavigate(), p = useDrivePrefs(), [left, setLeft] = useState(10)
  const go = () => { startDrive(); nav('/drive') }, auto = suggested && !active && p.activation === 'auto' && pathname === '/'
  useEffect(() => startDriveWatch(), [])
  useEffect(() => { if (!auto) return; setLeft(10); const t = setInterval(() => setLeft((n) => n - 1), 1000); return () => clearInterval(t) }, [auto])
  useEffect(() => { if (auto && left <= 0) go() }, [auto, left])
  if (pathname === '/drive') return null
  if (active) return <button onClick={() => nav('/drive')} aria-label="Back to Driving Mode" className="glass glass-strong fixed left-1/2 top-[max(8px,env(safe-area-inset-top))] z-[56] flex h-11 -translate-x-1/2 items-center gap-2 rounded-full px-4 text-[14px] font-medium shadow-lg"><Gauge size={17} className="text-accent" /><span className="tabular-nums">{speed === null ? '--' : Math.round(inUnit(speed, p.unit))} {UNIT[p.unit]}</span><span className="text-muted">Driving</span></button>
  if (!suggested) return null
  return (
    <div role="alertdialog" aria-label="Driving Mode" className="glass glass-strong fixed inset-x-3 bottom-[calc(96px+var(--dock)+env(safe-area-inset-bottom))] z-[60] mx-auto max-w-sm rounded-3xl p-4 shadow-xl lg:bottom-6">
      <p className="flex items-center gap-2.5 text-[15px] font-medium"><Gauge size={20} className="text-accent" />{auto ? `Opening Driving Mode in ${Math.max(0, left)}…` : 'You’re on the move. Activate Driving Mode?'}</p>
      <div className="mt-3 flex justify-end gap-2"><Button variant="ghost" onClick={dismissSuggestion}>Not now</Button><Button variant="primary" onClick={go}>Activate</Button></div>
    </div>
  )
}

/** Stands where a video would be while videos are held back. It asks; a speed of 0 is never taken for "parked". */
export function ParkedGate({ className = '', sound }: { className?: string; /** the video’s sound goes on under it */ sound?: boolean }) {
  const moving = useDrive((s) => (s.motion.speed ?? 0) > 3), nav = useNavigate()
  return (
    <div data-testid="parked-gate" className={`grid place-items-center rounded-3xl bg-[#0f1526] p-6 text-center text-white ${className}`}>
      <div className="max-w-xs"><Gauge size={28} className="mx-auto text-[#7fb6ff]" /><p className="mt-3 text-[16px] font-medium">Videos are hidden while you’re on the road</p><p className="mt-1 text-[13.5px] text-white/65">{sound ? 'The sound goes on.' : 'Music can go on playing.'} This helps you look less at the screen; it can’t tell whether it is safe.</p>
        <div className="mt-4 flex flex-col gap-2"><button disabled={moving} onClick={() => setParked(true)} className="h-12 rounded-full bg-white/15 px-5 font-medium disabled:opacity-40">{moving ? 'Not while moving' : 'I’m safely parked'}</button><button onClick={() => nav('/music')} className="h-11 rounded-full px-5 text-[14px] text-white/80">Open music instead</button></div></div>
    </div>
  )
}
export const useVideoAllowed = () => useDrive(videoAllowed)

/** The streaming player, held back during a journey: it stops with its place kept, and comes back when the person says they are parked. */
export function RoadSafeVideo({ children }: { children: ReactNode }) {
  const allowed = useVideoAllowed(), { pathname } = useLocation()
  useEffect(() => { if (!allowed) pause() }, [allowed])
  return allowed ? children : pathname.startsWith('/streaming') ? <ParkedGate className="mb-6 min-h-[300px]" /> : null
}
