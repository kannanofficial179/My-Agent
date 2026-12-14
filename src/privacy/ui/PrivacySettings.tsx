import { useEffect, useState } from 'react'
import { Fingerprint, KeyRound, Lock, Timer } from 'lucide-react'
import { Button } from '@/components/ui'
import { Action, Actions, Confirm, Row, Section, Select, Status, Toggle, fieldClass } from '@/settings/kit'
import { deviceAvailable, deviceError, enrolDevice, verifyDevice } from '../device'
import { MODULES } from '../modules'
import { AUTO_LOCK, lockAll, pinProblem, removeLock, setAutoLock, setCredential, setModule, setPin, unlock, useLock } from '../store'

function PinForm({ label, onDone }: { label: string; onDone?: () => void }) {
  const [a, setA] = useState(''); const [b, setB] = useState(''); const [error, setError] = useState('')
  const submit = async () => {
    const problem = pinProblem(a) || (a !== b ? 'The two PINs don’t match.' : '')
    if (problem) { setError(problem); return }
    await setPin(a); unlock(['privacy']); setA(''); setB(''); setError(''); onDone?.()
  }
  const input = (value: string, set: (v: string) => void, name: string) => (
    <label className="block min-w-0 flex-1 text-[12.5px] font-medium text-muted">{name}<input type="password" inputMode="numeric" autoComplete="off" maxLength={12} value={value} onChange={(e) => set(e.target.value.replace(/\D/g, ''))} className={`${fieldClass} mt-1`} /></label>
  )
  return (
    <form className="space-y-2.5 py-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <div className="flex flex-wrap gap-2.5">{input(a, setA, 'New PIN')}{input(b, setB, 'Repeat PIN')}</div>
      {error && <p role="alert" className="text-[12.5px] text-bad">{error}</p>}
      <Button type="submit" variant="primary">{label}</Button>
    </form>
  )
}

export function PrivacySettings() {
  const config = useLock((s) => s.config)
  const [available, setAvailable] = useState<boolean | null>(null)
  const [changing, setChanging] = useState(false); const [note, setNote] = useState(''); const [removing, setRemoving] = useState(false)
  useEffect(() => { let on = true; void deviceAvailable().then((v) => { if (on) setAvailable(v) }); return () => { on = false } }, [])

  if (!config.pin) return (
    <Section title="Set up the privacy lock" icon={Lock} description="Choose a PIN first. It works everywhere, and is the way in if fingerprint or face unlock ever isn’t available."
      footer="Write it down somewhere safe: a forgotten PIN can’t be recovered.">
      <PinForm label="Set PIN" />
    </Section>
  )

  const addDevice = async () => {
    setNote('')
    // proving it once catches a key that was saved but can't be used
    try { const id = await enrolDevice(); await verifyDevice(id); setCredential(id) } catch (e) { setNote(deviceError(e)) }
  }
  return (
    <>
      <Section title="Locked pages" icon={Lock} description="Each page you switch on asks for authentication before showing anything."
        footer="This stops someone who is using your device from opening these pages. It does not encrypt the data, so it can’t stop someone who can inspect the browser’s storage. Music already playing stays controllable.">
        {MODULES.map((m) => <Toggle key={m.id} label={m.label} desc={m.hint} checked={config.modules.includes(m.id)} onChange={(on) => setModule(m.id, on)} />)}
      </Section>

      <Section title="Unlock with" icon={Fingerprint} description="Your device does the check. Hobbay never receives or stores fingerprints or face data.">
        <Row label="Fingerprint, face or screen lock" desc={config.credential ? 'Set up on this device.' : available === false ? 'Not available in this browser or on this device. Your PIN is used.' : 'Uses your device’s own unlock.'}>
          {config.credential ? <Button size="sm" onClick={() => setCredential(undefined)}>Remove</Button>
            : available ? <Action busyLabel="Waiting…" onRun={addDevice}>Set up</Action>
              : <Status tone="muted">{available === null ? 'Checking…' : 'Unavailable'}</Status>}
        </Row>
        {note && <p role="alert" className="py-2 text-[12.5px] text-bad">{note}</p>}
        <Row label="PIN" desc="Set on this device."><Button size="sm" icon={<KeyRound size={14} />} onClick={() => setChanging((v) => !v)}>{changing ? 'Cancel' : 'Change PIN'}</Button></Row>
        {changing && <PinForm label="Save new PIN" onDone={() => setChanging(false)} />}
      </Section>

      <Section title="Auto-lock" icon={Timer} description="How long an unlocked page stays open after you leave it or the app goes to the background. A refresh always locks.">
        <Select label="Lock again" value={config.autoLock} options={[...AUTO_LOCK]} onChange={setAutoLock} />
        <Actions>
          <Button icon={<Lock size={14} />} onClick={() => { lockAll() }}>Lock everything now</Button>
          <Button variant="danger" onClick={() => setRemoving(true)}>Turn off privacy lock…</Button>
        </Actions>
      </Section>
      <Confirm open={removing} title="Turn off the privacy lock?" confirmLabel="Turn off" onClose={() => setRemoving(false)} onConfirm={() => removeLock()}>
        The PIN and every page lock are removed. Your data is not affected.
      </Confirm>
    </>
  )
}
