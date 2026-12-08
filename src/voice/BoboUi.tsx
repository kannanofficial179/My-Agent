import { useEffect } from 'react'
import { Mic, MicOff, X } from 'lucide-react'
import { Button, Card, cx } from '@/components/ui'
import { sttSupported } from '@/agent/voice'
import { setPrefs, startBobo, stopBobo, useBobo, type Phase } from './bobo'

const LABEL: Record<Phase, string> = { off: 'Off', loading: 'Getting Bobo ready…', waiting: 'Say “Bobo”', listening: 'Listening…', working: 'On it…', speaking: 'Replying — say “Bobo” to interrupt', hidden: 'Paused', error: 'Bobo stopped' }

/** Always visible while the microphone is in use, with a one-tap stop. */
export function BoboIndicator() {
  const { phase, heard, reply, error, prefs } = useBobo()
  useEffect(() => { if (useBobo.getState().prefs.enabled) void startBobo() }, [])
  if (!prefs.enabled || phase === 'off' || phase === 'hidden') return null
  const active = phase === 'listening' || phase === 'working' || phase === 'speaking'
  return (
    <div role="status" aria-label="Bobo voice" className={cx('glass glass-strong fixed left-1/2 top-[max(8px,env(safe-area-inset-top))] z-[70] -translate-x-1/2 shadow-xl', active || error ? 'w-[min(380px,calc(100vw-24px))] rounded-3xl p-3' : 'rounded-full py-1 pl-2 pr-1')}>
      <div className="flex items-center gap-2">
        <span className="relative grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent text-white">
          {phase === 'listening' && <span className="absolute inset-0 animate-ping rounded-full bg-accent/50" />}
          {error ? <MicOff size={14} /> : <Mic size={14} className="relative" />}
        </span>
        <span className="min-w-0 flex-1 whitespace-nowrap text-[12.5px] font-medium">{LABEL[phase]}</span>
        <button onClick={() => (active ? (stopBobo(), void startBobo()) : setPrefs({ enabled: false }))} aria-label={active ? 'Cancel' : 'Stop listening and turn Bobo off'} className="rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-ink"><X size={15} /></button>
      </div>
      {error && <p className="mt-2 text-[12.5px] text-muted">{error}</p>}
      {active && heard && <p className="mt-2 text-[14px]">“{heard}”</p>}
      {active && reply && <p className="mt-1 line-clamp-3 text-[12.5px] text-muted">{reply}</p>}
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
