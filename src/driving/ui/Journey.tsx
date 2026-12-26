import type { Motion } from '../motion'
import { lasted, UNIT, wayIn, type DrivePrefs } from '../prefs'

/** Under the car in the wide cockpit: this journey, over a bar of the speed. Only measured values: a web page can't know the range, the tank or the battery. */
export function Journey({ motion: m, p, time, speed, full }: { motion: Motion; p: DrivePrefs; time: number | null; /** in the chosen unit */ speed: number | null; /** the end of the bar */ full: number }) {
  const part = speed === null ? 0 : Math.min(1, speed / full)
  return (
    <section className="dash-journey" aria-label="Journey" data-testid="wide-journey">
      <p className="wide-trip">{p.showTrip && <span data-testid="dash-trip"><small>TRIP </small>{wayIn(m.distance, p.unit)}{m.gaps > 0 && '+'}</span>}{time !== null && <span data-testid="wide-time"><small>TIME </small>{lasted(time)}</span>}</p>
      <div className="wide-bar" aria-hidden><span>0</span><i><b data-testid="wide-bar" style={{ width: `${part * 100}%` }} /></i><span>{full} <small>{UNIT[p.unit]}</small></span></div>
    </section>
  )
}
