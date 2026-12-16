import { useLocked } from '@/privacy/store'
import { useEffect } from 'react'
import { motion } from 'framer-motion'
import { AlarmClock, BellRing, Timer } from 'lucide-react'
import { Button } from '@/components/ui'
import { useApp } from '@/store/app'
import { usePA, type Ring } from './store'
import { startRinging } from './ring'

const ICON = { alarm: AlarmClock, reminder: BellRing, focus: Timer }

/** Full-attention card for ringing alarms, due reminders and finished focus sessions. */
export function RingOverlay() {
  const rings = usePA((s) => s.rings)
  const hideReminder = useLocked(['tasks'])
  const sound = useApp((s) => s.settings.alarmSound)
  const audible = rings.some((r) => r.kind !== 'focus')
  useEffect(() => { if (!audible || !sound) return; return startRinging() }, [audible, sound])
  const first: Ring | undefined = rings[0]
  // it still rings; only the words of a locked reminder are held back
  const r = first && hideReminder && first.kind === 'reminder' ? { ...first, title: 'Reminder', subtitle: 'Unlock Tasks to read it' } : first
  const Icon = r ? ICON[r.kind] : AlarmClock

  return (
    <>
      {r && (
        <motion.div className="fixed inset-0 z-[100] grid place-items-center bg-black/30 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <motion.div role="alertdialog" aria-label={r.title} aria-live="assertive" initial={{ y: 16, scale: 0.97 }} animate={{ y: 0, scale: 1 }} className="glass glass-strong w-full max-w-sm rounded-3xl p-7 text-center">
            <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-accent/12 text-accent"><Icon size={26} strokeWidth={1.6} /></div>
            <div className="text-[13px] text-muted">{r.subtitle}</div>
            <div className="mt-1 text-2xl font-semibold tracking-tight">{r.title}</div>
            {r.kind === 'alarm' && <div className="mt-6 flex gap-2"><Button className="flex-1" onClick={() => void usePA.getState().snoozeAlarm(r.id, 5)}>Snooze 5 min</Button><Button className="flex-1" variant="primary" onClick={() => void usePA.getState().stopAlarm(r.id)}>Stop</Button></div>}
            {r.kind === 'reminder' && <div className="mt-6 flex gap-2"><Button className="flex-1" onClick={() => void usePA.getState().snoozeReminder(r.id, 10)}>In 10 min</Button><Button className="flex-1" variant="primary" onClick={() => void usePA.getState().completeReminder(r.id)}>Done</Button></div>}
            {r.kind === 'focus' && <div className="mt-6"><Button className="w-full" variant="primary" onClick={() => usePA.getState().dismissRing(r.key)}>Nice work</Button></div>}
          </motion.div>
        </motion.div>
      )}
    </>
  )
}
