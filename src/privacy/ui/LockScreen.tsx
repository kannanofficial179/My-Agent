import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Fingerprint, KeyRound } from 'lucide-react'
import { Button, Card } from '@/components/ui'
import { deviceError, verifyDevice } from '../device'
import { moduleLabel, type LockId } from '../modules'
import { checkPin, unlock, useLock } from '../store'

const list = (ids: LockId[]) => ids.map(moduleLabel).join(' and ')

export function LockScreen({ ids }: { ids: LockId[] }) {
  const credential = useLock((s) => s.config.credential)
  const [usePin, setUsePin] = useState(!credential)
  const [pin, setPinText] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)

  const device = useCallback(async (asked: boolean) => {
    if (!credential) return
    request.current?.abort(); const ctl = (request.current = new AbortController())
    setError(''); setBusy(true)
    try { await verifyDevice(credential, ctl.signal); unlock(ids) }
    // some browsers refuse a prompt nobody tapped for: stay quiet then, the button is right there
    catch (e) { if (!ctl.signal.aborted && asked) setError(deviceError(e)) }
    finally { if (request.current === ctl) setBusy(false) }
  }, [credential, ids])
  const auto = useRef(device); auto.current = device
  useEffect(() => {
    const t = setTimeout(() => void auto.current(false), 150)
    return () => { clearTimeout(t); request.current?.abort() }
  }, [])

  const submit = async () => {
    setBusy(true); setError('')
    const r = await checkPin(pin); setBusy(false); setPinText('')
    if (r.ok) unlock(ids); else setError(r.message)
  }

  return (
    <div className="grid min-h-[62dvh] place-items-center">
      <motion.div initial={{ opacity: 0, y: 12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }} className="w-full max-w-sm">
        <Card className="p-7 text-center" data-testid="lock-screen">
          <span className={`lock-ring mx-auto grid h-20 w-20 place-items-center rounded-full bg-accent/10 text-accent ${busy ? 'lock-busy' : ''}`}>{usePin ? <KeyRound size={34} strokeWidth={1.4} /> : <Fingerprint size={40} strokeWidth={1.3} />}</span>
          <h1 className="mt-4 text-[20px] font-semibold tracking-tight">{list(ids)} {ids.length > 1 || ids[0] === 'privacy' ? 'are' : 'is'} locked</h1>
          <p className="mt-1 text-[13px] text-muted">{usePin ? 'Enter your PIN to continue.' : 'Use your fingerprint, face or device screen lock.'}</p>
          {error && <motion.p role="alert" key={error} initial={{ x: -6 }} animate={{ x: [6, -4, 3, 0] }} transition={{ duration: 0.3 }} className="mt-3 text-[13px] text-bad">{error}</motion.p>}
          {usePin ? (
            <form className="mt-4 space-y-2" onSubmit={(e) => { e.preventDefault(); void submit() }}>
              <input type="password" inputMode="numeric" autoComplete="off" autoFocus aria-label="PIN" value={pin} maxLength={12} onChange={(e) => setPinText(e.target.value.replace(/\D/g, ''))}
                className="w-full rounded-xl border border-line bg-bg px-3 py-3 text-center text-[20px] tracking-[0.4em] outline-none focus:border-accent" />
              <Button type="submit" variant="primary" className="w-full" disabled={pin.length < 4 || busy}>Unlock</Button>
            </form>
          ) : <Button variant="primary" className="mt-4 w-full" icon={<Fingerprint size={17} />} disabled={busy} onClick={() => void device(true)}>{busy ? 'Waiting for your device…' : error ? 'Try again' : 'Unlock'}</Button>}
          {credential && <button type="button" className="mt-3 text-[13px] font-medium text-accent" onClick={() => { request.current?.abort(); setBusy(false); setError(''); setUsePin((v) => !v) }}>{usePin ? 'Use fingerprint or face' : 'Use PIN instead'}</button>}
          {usePin && <details className="mt-3 text-left text-[12px] text-muted"><summary className="cursor-pointer text-center">Forgot your PIN?</summary><p className="mt-1.5">{credential ? 'Unlock with your fingerprint or face, then set a new PIN in Settings → Privacy lock.' : 'There is no way to recover it. Clearing this site’s data in your browser removes the lock, and also everything stored only on this device.'}</p></details>}
          <Link to="/" className="mt-4 block text-[13px] text-muted hover:text-ink">Go to Home</Link>
        </Card>
      </motion.div>
    </div>
  )
}
