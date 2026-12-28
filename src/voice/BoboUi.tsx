import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { Mic, MicOff, X } from 'lucide-react'
import { cx } from '@/components/ui'
import { ErrorState, Section, Select, Status, Toggle } from '@/settings/kit'
import { sttSupported } from '@/agent/voice'
import { micLevel, setPrefs, startBobo, stopBobo, useBobo, type Phase } from './bobo'
import { useActivity } from '@/agent/activity'
import { SongRing } from '@/components/Loader'
import { BoboOrb, orbStateFor, type OrbState } from '@/agent/ui/BoboOrb'

const LABEL: Record<Phase, string> = { off: 'Off', loading: 'Getting Bobo ready…', waiting: 'Say “Bobo”', listening: 'Listening…', working: 'On it…', speaking: 'Replying — say “Bobo” to interrupt', hidden: 'Paused', error: 'Bobo stopped' }

const orbFor = (phase: Phase, status: string | null): OrbState => (phase === 'listening' || phase === 'speaking' ? phase : phase === 'working' ? (status ? orbStateFor(status) : 'executing') : phase === 'error' ? 'error' : 'idle')

/** While only waiting for the wake word this is a tiny dot; the panel appears once Bobo is spoken to (or something is wrong). */
export function BoboIndicator() {
  const { phase, heard, reply, error, prefs } = useBobo(), { pathname } = useLocation()
  const status = useActivity((s) => s.text)
  useEffect(() => { if (useBobo.getState().prefs.enabled) void startBobo() }, [])
  if (!prefs.enabled || phase === 'off' || phase === 'hidden') return null
  const driving = pathname === '/drive'                                        // on the road: a plain sign, nothing playful to look at
  const active = phase === 'listening' || phase === 'working' || phase === 'speaking'
  if (!active && !error) return (
    <div role="status" aria-label="Bobo voice" className="pointer-events-none fixed left-1/2 top-[max(4px,env(safe-area-inset-top))] z-[70] -translate-x-1/2">
      <span className={cx('block h-1.5 w-6 rounded-full bg-accent/60', phase === 'loading' && 'animate-pulse')} />
      <span className="sr-only">{LABEL[phase]}</span>
    </div>
  )
  return (
    <div role="status" aria-label="Bobo voice" className="glass bobo-in fixed bottom-[calc(88px+env(safe-area-inset-bottom))] inset-x-0 z-[70] mx-auto w-[min(360px,calc(100vw-24px))] rounded-[28px] p-4 text-center">
      <button onClick={() => (error ? setPrefs({ enabled: false }) : (stopBobo(), void startBobo()))} aria-label={error ? 'Turn Bobo off' : 'Cancel'} className="absolute right-3 top-3 rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-ink"><X size={16} /></button>
      <div className="flex flex-col items-center gap-2">
        {driving && !error ? phase === 'working' ? <SongRing size={40} /> : <Mic size={36} className="text-accent" /> : error ? <span className="flex items-center gap-3">{!driving && <BoboOrb state="error" size={44} />}<MicOff size={20} className="text-muted" /></span> : <BoboOrb state={orbFor(phase, status)} size={56} level={micLevel} />}
        <p className="text-[13px] font-semibold tracking-wide text-accent">{phase === 'working' && status ? status : LABEL[phase]}</p>
        {error && <p className="text-[12.5px] text-muted">{error}</p>}
        {active && heard && <p className="text-[15px] font-medium">“{heard}”</p>}
        {active && reply && <p className="line-clamp-3 text-[12.5px] text-muted">{reply}</p>}
      </div>
    </div>
  )
}

export function BoboSettings() {
  const { prefs, phase, error } = useBobo()
  return (
    <Section title="Bobo — hands-free voice" icon={Mic}
      footer="The wake word is detected on this device; speech not addressed to Bobo is thrown away. It works only while Hobbay is open on screen, not with the screen locked or in another app, and it uses extra battery. Loud music can drown out your voice.">
      <Toggle label="Listen for “Bobo”" desc="Off by default. The first time, a 36 MB speech model is downloaded. Your browser will ask for the microphone." checked={prefs.enabled} onChange={(enabled) => setPrefs({ enabled })} />
      {prefs.enabled && (error || phase === 'error'
        ? <ErrorState message={error || LABEL[phase]} onRetry={() => void startBobo()} />
        : <div role="status" className="py-3"><Status tone={phase === 'loading' ? 'warn' : phase === 'hidden' ? 'muted' : 'good'}>{LABEL[phase]}</Status></div>)}
      <Select label="Understand commands with" value={prefs.engine} onChange={(engine) => setPrefs({ engine })}
        desc={prefs.engine === 'device' ? 'Private, English only.' : 'Say “Bobo”, wait for the sound, then speak. That command goes to your browser’s speech service in your voice language.'}
        options={[{ value: 'device', label: 'This device' }, ...(sttSupported() ? [{ value: 'browser' as const, label: 'Browser (Tamil, Thanglish)' }] : [])]} />
      <Toggle label="Speak the answer" checked={prefs.speak} onChange={(speak) => setPrefs({ speak })} />
      <Toggle label="Continuous conversation" desc="Keep listening for a follow-up without saying “Bobo” again." checked={prefs.conversation} onChange={(conversation) => setPrefs({ conversation })} />
      <Select label="Listening timeout" value={prefs.timeoutSec} onChange={(timeoutSec) => setPrefs({ timeoutSec })} options={[5, 8, 15, 30].map((n) => ({ value: n, label: `${n} seconds` }))} />
    </Section>
  )
}
