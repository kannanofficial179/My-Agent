import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { savedTrip, useDrive, useDrivePrefs } from '@/driving/store'
import { Dashboard, StartScreen } from '@/driving/ui/Dashboard'
import { Button } from '@/components/ui'

/** A journey that is on, or was cut off by a refresh, goes straight on. A new one is asked about first, unless that is switched off. */
export default function DrivePage() {
  const p = useDrivePrefs(), nav = useNavigate(), [go, setGo] = useState(() => useDrive.getState().active || !!savedTrip()?.open || !p.ask)
  if (!p.enabled) return <div className="grid min-h-[50vh] place-content-center justify-items-center gap-4 text-center"><p className="text-[17px] font-medium">Driving Mode is switched off</p><Button variant="primary" onClick={() => nav('/settings?s=driving&p=general')}>Open its settings</Button></div>
  return go ? <Dashboard /> : <StartScreen go={() => setGo(true)} leave={() => nav('/', { replace: true })} />
}
