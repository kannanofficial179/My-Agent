import { useEffect, useRef, useState } from 'react'
import { place, vehicle, type Asset } from '../studio/catalogue'
import type { Look } from '../studio/options'
import { paintCar } from '../studio/paint'
import { Car } from './Car'

export type Shown = 'loading' | 'photo' | 'drawing' | 'failed'
/**
 * The chosen vehicle, seen from behind. A real model is its own photograph, repainted if wanted; a model without a prepared picture, or whose picture
 * can't be loaded, is stood in for by a drawing of the same kind, and `tell` hears about it so the page can say so.
 */
export function Vehicle({ look, night, tell }: { look: Look; night: boolean; tell?: (s: Shown) => void }) {
  const v = vehicle(look.vehicle), [state, setState] = useState<Shown>(v.asset ? 'loading' : 'drawing')
  useEffect(() => { setState(v.asset ? 'loading' : 'drawing') }, [v])
  useEffect(() => { tell?.(state) }, [state, tell])
  return <div data-testid="vehicle" data-vehicle={v.id} data-shown={state} className="relative w-full">
    {state !== 'photo' && <div className={state === 'loading' ? 'opacity-25' : ''}><Car night={night} body={v.body} look={look} /></div>}
    {v.asset && state !== 'failed' && <Photo key={v.id} asset={v.asset} colour={look.colour} night={night} done={(ok) => setState(ok ? 'photo' : 'failed')} hidden={state !== 'photo'} />}
  </div>
}

function Photo({ asset: a, colour, night, done, hidden }: { asset: Asset; colour: string; night: boolean; done: (ok: boolean) => void; hidden: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), say = useRef(done); say.current = done
  useEffect(() => { let on = true; paintCar(ref.current!, place(a.file), a.mask && place(a.mask), a.mask ? colour : '').then(() => { if (on) say.current(true) }, () => { if (on) say.current(false) }); return () => { on = false } }, [a, colour])
  return <div className={hidden ? 'absolute inset-0 opacity-0' : 'relative'}>
    <div aria-hidden className="absolute inset-x-[-4%] bottom-[-3%] h-[13%] rounded-[50%]" style={{ background: 'radial-gradient(closest-side, rgb(0 0 0 / .92), rgb(0 0 0 / .6) 62%, transparent)' }} />
    <div aria-hidden className="absolute inset-x-[6%] bottom-[-6%] h-[10%] rounded-[50%]" style={{ background: 'radial-gradient(closest-side, rgb(255 43 32 / .5), transparent)', opacity: night ? 0.8 : 0.3 }} />
    <canvas ref={ref} width={a.w} height={a.h} role="img" aria-label="" className="relative block h-auto w-full" style={{ filter: night ? 'brightness(.74) contrast(1.05)' : 'brightness(.93)' }} />
    {a.lights.map(([x, y], i) => <span key={i} aria-hidden className="absolute h-[24%] w-[30%] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${x * 100}%`, top: `${y * 100}%`, background: 'radial-gradient(closest-side, rgb(255 60 44 / .8), rgb(255 40 30 / .25) 45%, transparent)', mixBlendMode: 'screen', opacity: night ? 1 : 0.4 }} />)}
  </div>
}
