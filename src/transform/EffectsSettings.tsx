import { RotateCcw, Sparkles } from 'lucide-react'
import { Button, Segmented } from '@/components/ui'
import { DEFAULT_SETTINGS } from '@/db/types'
import { Row, Section, Toggle } from '@/settings/kit'
import { saveSettings } from '@/settings/save'
import { useApp } from '@/store/app'

/** Shown on both the Assistant and Chromium Control pages: one set of choices for the orb. */
export function EffectsSettings() {
  const s = useApp((x) => x.settings)
  const off = !s.fxEnabled
  const restore = async () => {
    const { fxEnabled, fxIntensity, fxReduceMotion } = DEFAULT_SETTINGS
    await saveSettings({ fxEnabled, fxIntensity, fxReduceMotion })
  }
  return (
    <Section title="Transformation effects" icon={Sparkles} description="Bobo turns into living energy in your chosen frame colour while it works, and back to its warm self when it is done.">
      <Toggle label="Enable transformation effects" checked={s.fxEnabled} onChange={(fxEnabled) => void saveSettings({ fxEnabled })} />
      <Row label="Animation intensity"><Segmented label="Animation intensity" value={s.fxIntensity} onChange={(fxIntensity) => void saveSettings({ fxIntensity })} options={[{ value: 'subtle', label: 'Subtle' }, { value: 'normal', label: 'Normal' }, { value: 'cinematic', label: 'Cinematic' }]} /></Row>
      <Toggle label="Reduce motion in these effects" desc="Bobo holds still and only brightens and dims. If your device or Hobbay already reduces motion, Bobo keeps flowing, without the sparks and pulses." disabled={off} checked={s.fxReduceMotion} onChange={(fxReduceMotion) => void saveSettings({ fxReduceMotion })} />
      <Row label="Default appearance"><Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} onClick={() => void restore()}>Restore default</Button></Row>
    </Section>
  )
}
