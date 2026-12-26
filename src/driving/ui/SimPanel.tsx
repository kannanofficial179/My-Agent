import { useEffect, useState } from 'react'
import { createSim, SIM_CASES } from '../sim'
import { simulate } from '../store'

/** Development only (see Dashboard): drives the cockpit with made-up fixes. */
export default function SimPanel() {
  const [id, setId] = useState('')
  useEffect(() => { if (!id) return; const c = SIM_CASES.find((x) => x.id === id)!; holder.c = c; if (!holder.on) { holder.on = true; const s = createSim(); simulate(() => s.next(holder.c)) } }, [id])
  useEffect(() => () => { if (holder.on) { holder.on = false; simulate(null) } }, [])
  return <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Test drive">{SIM_CASES.map((c) => <button key={c.id} onClick={() => setId(c.id)} aria-pressed={id === c.id} className="h-9 shrink-0 rounded-full bg-[var(--d-card)] px-3 text-[12px] aria-pressed:bg-white/25">{c.label}</button>)}</div>
}
const holder = { on: false, c: SIM_CASES[0] }
