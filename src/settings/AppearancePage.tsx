import { Crown, Palette } from 'lucide-react'
import { Segmented } from '@/components/ui'
import { DisplayModeSetting } from '@/components/DisplayMode'
import { useApp } from '@/store/app'
import type { Settings } from '@/db/types'
import { PersonalizePanel } from '@/theme/PersonalizePanel'
import { Row, Section, Toggle } from './kit'
import { saveSettings } from './save'

const BOARDS: { value: Settings['boardTheme']; label: string }[] = [{ value: 'walnut', label: 'Walnut' }, { value: 'classic', label: 'Maple' }, { value: 'emerald', label: 'Sage' }, { value: 'midnight', label: 'Slate' }]

export function AppearancePage() {
  const s = useApp((x) => x.settings)
  const set = (p: Partial<Settings>) => void saveSettings(p)
  return (
    <>
      <Section title="Theme & display" icon={Palette}>
        <Row label="Theme"><Segmented value={s.theme} onChange={(theme) => set({ theme })} label="Theme" options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} /></Row>
        <DisplayModeSetting />
        <Toggle label="Reduce motion" desc="Minimise animations across the app." checked={s.reducedMotion} onChange={(reducedMotion) => set({ reducedMotion })} />
      </Section>
      <PersonalizePanel />
      <Section title="Chess board" icon={Crown}>
        <Row label="Board colours"><Segmented value={s.boardTheme} onChange={(boardTheme) => set({ boardTheme })} label="Board theme" options={BOARDS.map((b) => ({ value: b.value, label: <span className="inline-flex items-center gap-1.5"><Swatch theme={b.value} />{b.label}</span> }))} /></Row>
        <Toggle label="Show coordinates" checked={s.showCoordinates} onChange={(showCoordinates) => set({ showCoordinates })} />
        <Toggle label="Show legal-move dots" checked={s.showLegalMoves} onChange={(showLegalMoves) => set({ showLegalMoves })} />
        <Toggle label="Highlight last move" checked={s.highlightLastMove} onChange={(highlightLastMove) => set({ highlightLastMove })} />
        <Toggle label="Piece animations" desc={s.reducedMotion ? 'Off while Reduce motion is on.' : undefined} disabled={s.reducedMotion} checked={s.animations && !s.reducedMotion} onChange={(animations) => set({ animations })} />
      </Section>
    </>
  )
}

// the same square colours the board uses
const SQUARES: Record<string, [string, string]> = { walnut: ['#ecdfc6', '#b08f6e'], classic: ['#f0e6d0', '#c4a478'], emerald: ['#e9eddc', '#86a583'], midnight: ['#cfd2d9', '#7d8497'] }
function Swatch({ theme }: { theme: string }) {
  const [light, dark] = SQUARES[theme]
  return <span aria-hidden className="size-3 shrink-0 rounded-[3px]" style={{ background: `linear-gradient(135deg, ${light} 50%, ${dark} 50%)` }} />
}
