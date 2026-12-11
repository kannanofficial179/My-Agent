import { useCallback, useEffect, useRef, useState } from 'react'
import { AlarmClock, Bell } from 'lucide-react'
import { enableSysNotify, sysNotify, sysNotifyState } from '@/lib/sysNotify'
import { useApp } from '@/store/app'
import { Action, Actions, Row, Section, Status, Toggle } from './kit'
import { saveSettings } from './save'

const LABEL = { granted: ['good', 'Allowed'], denied: ['bad', 'Blocked'], default: ['warn', 'Not allowed yet'], unsupported: ['muted', 'Not supported'] } as const

export function NotificationsPage() {
  const alarmSound = useApp((s) => s.settings.alarmSound)
  const [state, setState] = useState(sysNotifyState)
  const [test, setTest] = useState(''); const [left, setLeft] = useState(0)
  const timer = useRef<ReturnType<typeof setInterval>>(undefined)
  const refresh = useCallback(() => setState(sysNotifyState()), [])
  // the permission can be changed in the browser's own settings while this page is open
  useEffect(() => {
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh)
    return () => { window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); clearInterval(timer.current) }
  }, [refresh])

  const startTest = () => {
    clearInterval(timer.current)
    let n = 4; setLeft(n); setTest('')
    timer.current = setInterval(() => {
      setLeft(--n)
      if (n > 0) return
      clearInterval(timer.current)
      const hidden = document.hidden
      void sysNotify('Hobbay', 'Phone notifications are working.').then((sent) => setTest(
        sent ? 'Sent. Look in your notifications.' : hidden ? 'Not sent: the app’s background service isn’t ready. Reload once while online.' : 'Not sent: Hobbay was still on screen. Switch to another app during the countdown.'))
    }, 1000)
  }

  const [tone, label] = LABEL[state]
  return (
    <>
      <Section title="Phone notifications" icon={Bell} footer="Alerts appear only while Hobbay is still running in the background. There is no server, so nothing can be delivered after the app is fully closed. While the app is on screen you see an in-app banner instead.">
        <Row label="Permission" desc={state === 'denied' ? 'Allow notifications for this site or app in your browser or phone settings.' : state === 'unsupported' ? 'This browser can’t show notifications for web apps.' : 'Used for alarms, reminders and app messages.'}>
          <span role="status"><Status tone={tone}>{label}</Status></span>
        </Row>
        {state === 'default' && <Actions><Action variant="primary" onRun={async () => setState(await enableSysNotify())}>Allow notifications</Action></Actions>}
        {state === 'granted' && <Actions>
          <Action disabled={left > 0} onRun={startTest}>{left > 0 ? `Switch apps now… ${left}` : 'Send a test'}</Action>
          {test && <span role="status" className="min-w-0 flex-1 text-[12.5px] text-muted">{test}</span>}
        </Actions>}
      </Section>
      <Section title="Alarms & reminders" icon={AlarmClock}>
        <Toggle label="Alarm and reminder sound" desc="A soft chime repeats until you stop or snooze." checked={alarmSound} onChange={(v) => void saveSettings({ alarmSound: v })} />
      </Section>
    </>
  )
}
