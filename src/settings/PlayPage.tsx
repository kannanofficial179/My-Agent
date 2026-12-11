import { Crown, Volume2 } from 'lucide-react'
import { Segmented } from '@/components/ui'
import { LEVELS, PERSONALITIES } from '@/engine/difficulty'
import { sfx } from '@/lib/sound'
import { StreamingCard } from '@/music/ui/StreamStatus'
import { useApp } from '@/store/app'
import type { Settings } from '@/db/types'
import { Row, Section, Select, Toggle } from './kit'
import { saveSettings } from './save'

export function PlayPage() {
  const s = useApp((x) => x.settings)
  const set = (p: Partial<Settings>) => void saveSettings(p)
  const preview = () => sfx.move()
  return (
    <>
      <Section title="Sound" icon={Volume2}>
        <Toggle label="Sound effects" desc="Generated on this device; no audio files." checked={s.sound} onChange={(sound) => set({ sound })} />
        <Row label="Volume">
          <div className="flex min-w-[200px] flex-1 items-center gap-3 sm:max-w-xs">
            <input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => set({ volume: Number(e.target.value) })} onPointerUp={preview} onKeyUp={preview} aria-label="Volume" className="h-11 min-w-0 flex-1 accent-[var(--accent)]" />
            <span className="w-11 text-right text-sm tabular-nums">{Math.round(s.volume * 100)}%</span>
          </div>
        </Row>
      </Section>
      <Section title="Chess" icon={Crown}>
        <Toggle label="Autosave games after every move" checked={s.autoSave} onChange={(autoSave) => set({ autoSave })} />
        <Toggle label="Confirm before resigning" checked={s.confirmResign} onChange={(confirmResign) => set({ confirmResign })} />
        <Select label="Default AI level" value={s.defaultLevel} options={LEVELS.map((l) => ({ value: l.id, label: `${l.id}. ${l.name}` }))} onChange={(defaultLevel) => set({ defaultLevel })} />
        <Select label="Default personality" value={s.defaultPersonality} options={PERSONALITIES.map((p) => ({ value: p.id as string, label: p.name }))} onChange={(defaultPersonality) => set({ defaultPersonality })} />
        <Row label="Analysis depth" desc="Deeper is slower but gives more reliable labels."><Segmented value={s.analysisDepth} onChange={(analysisDepth) => set({ analysisDepth })} label="Analysis depth" options={[{ value: 10, label: 'Quick (10)' }, { value: 12, label: 'Standard (12)' }, { value: 16, label: 'Deep (16)' }]} /></Row>
      </Section>
      <StreamingCard />
    </>
  )
}
