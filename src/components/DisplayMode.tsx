import { useEffect, useRef } from 'react'
import { Maximize2, Minimize2, Smartphone, AppWindow } from 'lucide-react'
import { Badge, Button, Segmented } from '@/components/ui'
import { useApp } from '@/store/app'
import { useFullscreen, useInstall } from '@/lib/display'

/** Settings → Appearance → Display Mode. Full screen is requested only from the user's tap. */
export function DisplayModeSetting() {
  const mode = useApp((s) => s.settings.displayMode)
  const patchSettings = useApp((s) => s.patchSettings)
  const fs = useFullscreen()
  const inst = useInstall()
  const was = useRef(fs.active)

  // Leaving full screen by Esc / browser gesture → the setting follows reality.
  useEffect(() => { if (was.current && !fs.active && mode === 'fullscreen') void patchSettings({ displayMode: 'standard' }); was.current = fs.active }, [fs.active, mode, patchSettings])

  const choose = async (m: 'standard' | 'fullscreen') => {
    if (m === 'fullscreen') { const r = await fs.enter(); if (r.ok) void patchSettings({ displayMode: 'fullscreen' }) }
    else { if (fs.active) await fs.exit(); void patchSettings({ displayMode: 'standard' }) }
  }
  const guide = inst.platform === 'ios'
    ? 'On iPhone/iPad: tap Share, then “Add to Home Screen”. The installed app opens without the Safari address bar.'
    : inst.platform === 'android'
      ? 'On Android (Chrome): open the ⋮ menu and choose “Install app” (or “Add to Home screen”). The installed app opens without the address bar.'
      : 'On desktop Chrome or Edge: use the install icon at the right of the address bar, or the ⋮ menu → “Install”. The installed app opens in its own window.'

  return (
    <div className="space-y-3 py-3" data-testid="display-mode">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm">Display mode<span className="block max-w-md text-xs text-muted">Full screen uses the whole screen and hides browser controls where your browser allows it.</span></span>
        <Segmented value={fs.active ? 'fullscreen' : 'standard'} onChange={(m) => void choose(m)} label="Display mode" options={[{ value: 'standard', label: 'Standard' }, { value: 'fullscreen', label: 'Full Screen' }]} />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm" role="status" aria-live="polite">
        <Badge tone={fs.active ? 'good' : 'muted'}>{fs.active ? <Maximize2 size={12} /> : <Minimize2 size={12} />}{fs.active ? 'Full screen is on' : 'Full screen is off'}</Badge>
        {inst.standalone && <Badge tone="good"><AppWindow size={12} />Running as installed app</Badge>}
        {fs.active && <Button size="sm" onClick={() => void fs.exit()} icon={<Minimize2 size={14} />}>Exit full screen</Button>}
        {!fs.active && fs.supported && <span className="text-xs text-muted">You can also press Esc at any time to leave full screen.</span>}
      </div>
      {!fs.supported && <p className="rounded-xl bg-warn/10 px-3 py-2 text-xs text-warn">This browser does not support full screen for web pages (common on iPhone). Install the app below for an address-bar-free view.</p>}
      {fs.error && <p className="rounded-xl bg-bad/10 px-3 py-2 text-xs text-bad" role="alert">{fs.error}</p>}
      <div className="rounded-2xl bg-surface-2/70 p-3 text-xs leading-relaxed text-muted">
        <div className="mb-1 flex items-center gap-1.5 font-medium text-ink"><Smartphone size={14} />Install for a true app view</div>
        Websites cannot hide the browser address bar by themselves — installing is the reliable way. {inst.standalone ? 'You are already using the installed app.' : guide}
        {inst.canPrompt && !inst.standalone && <div className="mt-2"><Button size="sm" variant="primary" onClick={() => void inst.install()}>Install GRANDMASTER AI</Button></div>}
      </div>
    </div>
  )
}

/** Gentle one-tap prompt after a reload, since browsers never allow full screen without a tap. */
export function FullscreenReminder() {
  const mode = useApp((s) => s.settings.displayMode)
  const fs = useFullscreen()
  if (mode !== 'fullscreen' || fs.active || !fs.supported) return null
  return <button onClick={() => void fs.enter()} className="tint t-cal flex w-full items-center justify-between rounded-2xl px-4 py-2.5 text-[13px] font-medium"><span className="flex items-center gap-2"><Maximize2 size={15} />Full screen was turned off by the browser.</span><span className="underline">Re-enter</span></button>
}
