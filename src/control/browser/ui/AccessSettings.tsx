import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Globe, Link2, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui'
import { ConfirmModal } from '@/games/shared/ui'
import { Row, Section, Select, Toggle, fieldClass } from '@/settings/kit'
import { isRunning, setPaused, stopNow } from '../../engine'
import { useControl } from '../../store'
import { askToEnable, connect, disableAccess, disconnect, loadAccess, pairDevice, revoke, setBrowser, useAccess, type AccessStatus } from '../access'
import { cleanCode } from '../bridge'
import { runBrowser } from '../flow'
import { AccessDialog } from './AccessDialog'
import { EmergencyButton } from './EmergencyButton'

const LABEL: Record<AccessStatus, string> = { DISABLED: 'Off', WARNING_REQUIRED: 'Waiting for you to read the warning', WAITING_FOR_CONSENT: 'Waiting for you to confirm', ENABLING: 'Connecting', ENABLED: 'Connected', PAUSED: 'Connected, paused', STOPPING: 'Stopping', EMERGENCY_STOPPED: 'Stopped for safety', DISCONNECTED: 'Not connected', ERROR: 'Needs attention' }
const BROWSERS: Record<string, string> = { 'com.android.chrome': 'Google Chrome', 'com.chrome.beta': 'Chrome Beta', 'com.chrome.dev': 'Chrome Dev', 'com.chrome.canary': 'Chrome Canary' }
const Pill = ({ tone, children }: { tone: 'ok' | 'bad' | 'off'; children: string }) => <span className={'inline-flex items-center gap-2 rounded-full bg-surface-2 px-3 py-1 text-[13px] font-medium'}><span aria-hidden className={'h-2 w-2 rounded-full ' + (tone === 'ok' ? 'bg-emerald-500' : tone === 'bad' ? 'bg-red-500' : 'bg-muted/50')} />{children}</span>

/** Settings for real Chrome. Every status here comes from the authenticated companion, never from a saved setting. */
export function AccessSettings() {
  const a = useAccess(), running = useControl((s) => s.session === 'running' || s.session === 'paused'), activity = useControl((s) => s.activity), plan = useControl((s) => s.plan)
  const [code, setCode] = useState(''), [note, setNote] = useState<{ ok: boolean; message: string } | null>(null), [busy, setBusy] = useState(false), [ask, setAsk] = useState<'disable' | 'revoke' | 'close' | null>(null)
  useEffect(() => { void loadAccess() }, [])
  const on = a.status === 'ENABLED' || a.status === 'PAUSED', paired = !!a.pairedAt, web = running && !!plan?.steps.some((s) => s.kind === 'browser.task')
  const android = /android/i.test(navigator.userAgent)
  const pair = async () => { setBusy(true); setNote(null); const r = await pairDevice(code); setNote(r); setBusy(false); if (r.ok) { setCode(''); if (useAccess.getState().consentAt) void connect() } }
  return (
    <>
      <Section title="Google Chrome on this phone" icon={Globe}
        description="Let Bobo use real websites in Chrome: open, search, read, press, type and scroll, one checked step at a time."
        footer="A web app cannot control Chrome by itself. This works through Hobbay Companion, a small separate Android app that uses Android’s Accessibility permission. Everything else in Hobbay works without it.">
        <Toggle label="Enable Chromium Access" desc={on ? 'On. Bobo can use Chrome when you ask, and only then.' : a.consentAt ? 'Allowed, but Chrome is not connected right now, so nothing can run.' : 'Off. Turning this on shows what to expect first.'} checked={on || a.status === 'ENABLING' || !!a.consentAt} disabled={!a.loaded || a.status === 'ENABLING' || a.status === 'STOPPING'} onChange={(v) => (v ? askToEnable() : setAsk('disable'))} />
        <Row label="Connection" desc={a.problem?.text ?? (a.status === 'EMERGENCY_STOPPED' ? 'Browser control stopped for safety. To use it again, allow connections in Hobbay Companion, then turn Chromium Access back on here.' : undefined)}>
          <span className="flex flex-wrap items-center gap-2"><span data-testid="access-status" role="status"><Pill tone={on ? 'ok' : a.status === 'ERROR' || a.status === 'EMERGENCY_STOPPED' ? 'bad' : 'off'}>{LABEL[a.status]}</Pill></span>
            {a.consentAt && paired && (a.status === 'DISCONNECTED' || a.status === 'ERROR') && <Button size="sm" variant="soft" onClick={() => void connect()}>Connect</Button>}
            {on && <Button size="sm" variant="ghost" onClick={() => void disconnect()}>Disconnect</Button>}</span>
        </Row>
        {on && <Row label="Accessibility permission" desc="Reported by the companion when it connected."><Pill tone={a.companion?.accessibility ? 'ok' : 'bad'}>{a.companion?.accessibility ? 'On' : 'Off'}</Pill></Row>}
        {on && a.companion && <Select label="Authorised browser" desc="Bobo can use this browser and no other app." value={a.browser && a.companion.browsers.includes(a.browser) ? a.browser : a.companion.browsers[0]} onChange={setBrowser} options={a.companion.browsers.map((b) => ({ value: b, label: BROWSERS[b] ?? b }))} />}
        {on && <Row label="Current activity" desc={web ? `${activity}` : 'Nothing is running. Ask Bobo in chat, for example “search for React tutorials”.'}>
          {web && <span className="flex gap-2"><Button size="sm" variant="soft" onClick={() => setPaused(a.status !== 'PAUSED')}>{a.status === 'PAUSED' ? 'Resume' : 'Pause'}</Button><Button size="sm" variant="danger" onClick={() => stopNow()}>Stop task</Button></span>}
        </Row>}
        <div className="py-4"><EmergencyButton /><p className="mt-2 text-[12.5px] leading-snug text-muted">Stops everything at once, cancels what is queued, ends the session and tells the phone to stop. The same button stays on screen over Chrome.</p></div>
      </Section>

      <Section title="Hobbay Companion" icon={Link2} description={paired ? 'Paired with the companion on this phone.' : 'Install the companion, turn on its Accessibility permission, then type the code it shows.'}>
        {!paired && !android && <p className="py-4 text-[13px] text-muted">The companion runs on Android. Open Hobbay in Chrome on that phone to pair.</p>}
        <form className="flex flex-wrap items-end gap-3 py-4" onSubmit={(e) => { e.preventDefault(); void pair() }}>
          <label className="min-w-[12rem] flex-1 text-[13px] font-medium">{paired ? 'Pair again with a new code' : 'Pairing code'}
            <input value={code} onChange={(e) => setCode(cleanCode(e.target.value))} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={9} placeholder="8 letters and numbers" className={`${fieldClass} mt-1.5 tracking-widest`} />
          </label>
          <Button type="submit" variant={paired ? 'soft' : 'primary'} disabled={busy || code.length !== 8}>{busy ? 'Pairing…' : 'Pair device'}</Button>
          {note && <p role={note.ok ? 'status' : 'alert'} className={'w-full text-[13px] ' + (note.ok ? 'text-muted' : 'text-red-600')}>{note.ok && !a.consentAt ? 'Paired. Turn on Chromium Access above to connect.' : note.message}</p>}
        </form>
        {on && <Row label="Close managed Chrome session" desc="Closes the tab Bobo opened, if it is showing, after you confirm on the phone. Your own tabs and Chrome itself are never closed."><Button size="sm" variant="ghost" disabled={running} onClick={() => setAsk('close')}>Close tab</Button></Row>}
        {a.consentAt && <Row label="Disable Chromium Access" desc="Ends the session and turns browser control off."><Button size="sm" variant="ghost" onClick={() => setAsk('disable')}>Disable and disconnect</Button></Row>}
        {paired && <Row label="Revoke access" desc="Deletes the pairing on both sides. You would need a new code to connect again."><Button size="sm" variant="ghost" onClick={() => setAsk('revoke')}>Revoke</Button></Row>}
      </Section>

      <Section title="What works where" icon={ShieldAlert}>
        <div className="space-y-3 py-4 text-[13px] leading-relaxed text-muted">
          <p><b className="text-ink">Without the companion.</b> Everything in Hobbay, plus the <Link to="/browser" className="font-medium text-accent underline">in-app browser</Link>: open, search and read public pages as text.</p>
          <p><b className="text-ink">With the companion connected.</b> Real Chrome, with your own sign-ins: open, search, read, press, type, scroll, back, forward, reload, and tabs you can see in Chrome’s tab screen.</p>
          <p><b className="text-ink">Always asks you first, on the phone.</b> Sending, submitting, publishing, buying, deleting, signing in, saving account changes, and any button without a name.</p>
          <p><b className="text-ink">Not possible.</b> Passwords, codes and card fields, CAPTCHAs, background tabs, incognito tabs you have not opened, other apps, choosing files to upload, and drag and drop.</p>
        </div>
      </Section>

      {a.events.length > 0 && <Section title="Recent safety events"><ul className="space-y-1.5 py-3 text-[13px] text-muted" data-testid="safety-events">{a.events.slice(0, 12).map((e, i) => <li key={`${e.at}-${i}`} className="flex justify-between gap-3"><span>{e.text}</span><time className="shrink-0 tabular-nums">{new Date(e.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</time></li>)}</ul></Section>}

      <AccessDialog />
      <ConfirmModal open={ask === 'disable'} title="Disable Chromium Access?" body="Browser automation will be turned off. Anything Bobo is doing in Chrome stops now and the phone is disconnected. Your tabs stay open, and the rest of Hobbay keeps working." confirm="Disable" danger onClose={() => setAsk(null)} onConfirm={() => void disableAccess()} />
      <ConfirmModal open={ask === 'revoke'} title="Remove the pairing?" body="Hobbay and the companion forget each other. To connect again you will need a new code from the companion." confirm="Remove pairing" danger onClose={() => setAsk(null)} onConfirm={() => void revoke()} />
      <ConfirmModal open={ask === 'close'} title="Close the tab Bobo opened?" body="Anything not saved in that tab is lost. Your phone will show the exact tab and ask once more. Other tabs are left alone." confirm="Continue" danger onClose={() => setAsk(null)} onConfirm={() => { if (!isRunning()) void runBrowser('Close the tab Bobo opened', { steps: [{ do: 'closeTab' }], via: 'chrome' }) }} />
    </>
  )
}
