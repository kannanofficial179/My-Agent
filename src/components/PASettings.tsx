import { AlarmClock } from 'lucide-react'
import { Card, Segmented } from '@/components/ui'
import { useApp } from '@/store/app'

function Row({ label, desc, children }: { label: string; desc?: string; children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="text-sm">{label}{desc && <span className="block max-w-md text-xs text-muted">{desc}</span>}</span>{children}</div>
}
function Switch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="relative inline-flex cursor-pointer items-center">
      <input type="checkbox" role="switch" aria-label={label} checked={value} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="h-6 w-11 rounded-full bg-surface-3 transition peer-checked:bg-accent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-accent after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5" aria-hidden />
    </label>
  )
}

/** Settings for the personal assistant: alarms, reminders, notifications and focus sessions. */
export function PASettings() {
  const s = useApp((x) => x.settings); const patchSettings = useApp((x) => x.patchSettings); const notify = useApp((x) => x.notify)
  const supported = typeof Notification !== 'undefined'
  const toggleNotifications = async (on: boolean) => {
    if (!on) return void patchSettings({ systemNotifications: false })
    if (!supported) return notify({ title: 'Not supported', body: 'This browser does not support system notifications.', kind: 'warn' })
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (perm === 'granted') void patchSettings({ systemNotifications: true }); else notify({ title: 'Permission not granted', body: 'Allow notifications in your browser settings to use this.', kind: 'warn' })
  }
  return (
    <Card className="divide-y divide-line">
      <h2 className="flex items-center gap-2 pb-3 text-xl font-semibold"><AlarmClock size={20} className="text-accent" />Personal assistant</h2>
      <Row label="Alarm and reminder sound" desc="A soft chime repeats until you stop or snooze."><Switch label="Alarm sound" value={s.alarmSound} onChange={(alarmSound) => void patchSettings({ alarmSound })} /></Row>
      <Row label="System notifications" desc={supported ? 'Also show an operating-system notification when something rings. Only while GRANDMASTER AI is open.' : 'Not supported in this browser.'}><Switch label="System notifications" value={s.systemNotifications && supported} onChange={(v) => void toggleNotifications(v)} /></Row>
      <Row label="Default focus session"><Segmented value={s.focusMinutes} onChange={(focusMinutes) => void patchSettings({ focusMinutes })} label="Focus minutes" options={[15, 25, 45, 60].map((m) => ({ value: m, label: `${m} min` }))} /></Row>
      <p className="pt-3 text-xs leading-relaxed text-muted">Everything — notes, tasks, reminders, alarms, events and focus history — is stored only on this device. Because there is no server, alarms and reminders can only ring while the app is open (a tab or the installed window). If one was missed, it appears the next time you open the app.</p>
    </Card>
  )
}
