import { useEffect } from 'react'
import { Mic, MicOff, X } from 'lucide-react'
import { Button, Card, cx } from '@/components/ui'
import { sttSupported } from '@/agent/voice'
import { setPrefs, startBobo, stopBobo, useBobo, type Phase } from './bobo'

const LABEL: Record<Phase, string> = { off: 'Off', loading: 'Getting Bobo ready…', waiting: 'Say “Bobo”', listening: 'Listening…', working: 'On it…', speaking: 'Replying — say “Bobo” to interrupt', hidden: 'Paused', error: 'Bobo stopped' }

/** The listening orb: soft rings and voice bars, moving only while there is something to show. */
function Orb({ phase }: { phase: Phase }) {
  const live = phase === 'listening' || phase === 'speaking'
  return (
    <span aria-hidden className="relative grid h-20 w-20 place-items-center">
      {live && [0, 0.6, 1.2].map((d) => <span key={d} className="bobo-ring absolute inset-0 rounded-full border border-accent/50" style={{ animationDelay: `${d}s` }} />)}
      <span className={cx('bobo-orb grid h-16 w-16 place-items-center rounded-full text-white shadow-lg', phase === 'working' && 'bobo-spin')}>
        {live ? <span className="flex h-6 items-center gap-[3px]">{[0, 0.15, 0.3, 0.45, 0.2].map((d, i) => <span key={i} className="bobo-bar h-full w-[3px] rounded-full bg-white" style={{ animationDelay: `${d}s` }} />)}</span> : <Mic size={22} />}
      </span>
    </span>
  )
}

/** While only waiting for the wake word this is a tiny dot; the panel appears once Bobo is spoken to (or something is wrong). */
export function BoboIndicator() {
  const { phase, heard, reply, error, prefs } = useBobo()
  useEffect(() => { if (useBobo.getState().prefs.enabled) void startBobo() }, [])
  if (!prefs.enabled || phase === 'off' || phase === 'hidden') return null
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
        {error ? <span className="grid h-14 w-14 place-items-center rounded-full bg-surface-2 text-muted"><MicOff size={20} /></span> : <Orb phase={phase} />}
        <p className="text-[13px] font-semibold tracking-wide text-accent">{LABEL[phase]}</p>
        {error && <p className="text-[12.5px] text-muted">{error}</p>}
        {active && heard && <p className="text-[15px] font-medium">“{heard}”</p>}
        {active && reply && <p className="line-clamp-3 text-[12.5px] text-muted">{reply}</p>}
      </div>
    </div>
  )
}

function Check({ label, desc, checked, onChange }: { label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-2.5">
      <span><span className="text-sm">{label}</span>{desc && <span className="block text-xs text-muted">{desc}</span>}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 shrink-0 accent-[var(--accent)]" />
    </label>
  )
}

export function BoboSettings() {
  const { prefs, phase, error } = useBobo()
  const select = 'rounded-xl border border-line bg-bg px-3 py-2 text-sm'
  return (
    <Card className="divide-y divide-line">
      <h2 className="pb-3 text-xl font-semibold">Bobo — hands-free voice</h2>
      <Check label="Listen for “Bobo”" desc="Off by default. The first time, a 36 MB speech model is downloaded. Your browser will ask for the microphone." checked={prefs.enabled} onChange={(enabled) => setPrefs({ enabled })} />
      <p className="py-2.5 text-xs text-muted">The wake word is detected on this device; speech not addressed to Bobo is thrown away. It works only while Hobbay is open on screen, not with the screen locked or in another app, and it uses extra battery. Loud music can drown out your voice.</p>
      {prefs.enabled && <p role="status" className="py-2.5 text-sm">{error || `Status: ${LABEL[phase]}`}{phase === 'error' && <Button className="ml-3" onClick={() => void startBobo()}>Try again</Button>}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 py-2.5"><span className="text-sm">Understand commands with<span className="block text-xs text-muted">{prefs.engine === 'device' ? 'Private, English only.' : 'Say “Bobo”, wait for the sound, then speak. That command goes to your browser’s speech service in your voice language.'}</span></span>
        <select aria-label="Understand commands with" value={prefs.engine} onChange={(e) => setPrefs({ engine: e.target.value as 'device' | 'browser' })} className={select}><option value="device">This device</option>{sttSupported() && <option value="browser">Browser (Tamil, Thanglish)</option>}</select></div>
      <Check label="Speak the answer" checked={prefs.speak} onChange={(v) => setPrefs({ speak: v })} />
      <Check label="Continuous conversation" desc="Keep listening for a follow-up without saying “Bobo” again." checked={prefs.conversation} onChange={(v) => setPrefs({ conversation: v })} />
      <div className="flex items-center justify-between gap-3 py-2.5"><span className="text-sm">Listening timeout</span><select aria-label="Listening timeout" value={prefs.timeoutSec} onChange={(e) => setPrefs({ timeoutSec: Number(e.target.value) })} className={select}>{[5, 8, 15, 30].map((n) => <option key={n} value={n}>{n} seconds</option>)}</select></div>
    </Card>
  )
}
