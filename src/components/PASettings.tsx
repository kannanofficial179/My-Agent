import { AlarmClock, Bell } from 'lucide-react'
import { Segmented } from '@/components/ui'
import { useApp } from '@/store/app'
import { NavRow, Row, Section } from '@/settings/kit'
import { saveSettings } from '@/settings/save'

/** Settings for the personal assistant: focus sessions. Alarm sound lives with the other notification controls. */
export function PASettings() {
  const focusMinutes = useApp((x) => x.settings.focusMinutes)
  return (
    <Section title="Personal assistant" icon={AlarmClock}
      footer="Notes, tasks, reminders, alarms, events and focus history are kept on this device (and in your account backup if you sign in). Alarms and reminders ring only while the app is open; a missed one appears the next time you open it.">
      <Row label="Default focus session">
        <Segmented value={focusMinutes} onChange={(v) => void saveSettings({ focusMinutes: v })} label="Focus minutes" options={[15, 25, 45, 60].map((m) => ({ value: m, label: `${m} min` }))} />
      </Row>
      <NavRow to="/settings?s=notifications" icon={Bell} label="Alarm sound and notifications" />
    </Section>
  )
}
