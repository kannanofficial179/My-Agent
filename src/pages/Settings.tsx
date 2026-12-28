import { ActionCommandsPage } from '@/commands/ui/ActionCommandsPage'
import { BrowserSettings } from '@/browser/ui/BrowserSettings'
import { ControlSettings } from '@/control/ui/ControlSettings'
import { Guard } from '@/privacy/ui/Guard'
import { PrivacySettings } from '@/privacy/ui/PrivacySettings'
import { useLock } from '@/privacy/store'
import { useEffect, type ReactNode } from 'react'
import { useSearchParams, useNavigate, Link } from 'react-router-dom'
import { ChevronLeft, Moon, Sun } from 'lucide-react'
import { PageHeader } from '@/components/ui'
import { useApp } from '@/store/app'
import { resolveTheme } from '@/theme/engine'
import { GameSettings } from '@/components/GameSettings'
import { PASettings } from '@/components/PASettings'
import { ApiPanel as ImageApiPanel } from '@/imageStudio/ui/ApiPanel'
import { PluginCenter } from '@/components/PluginCenter'
import { AccountCard } from '@/components/AccountCard'
import { UpdateCard } from '@/components/UpdateCard'
import { AboutCard, DeveloperCredit } from '@/components/AboutCard'
import { ProfileCard } from '@/components/ProfileCard'
import { LearningPanel } from '@/adaptive/ui/LearningPanel'
import { MemorySettings } from '@/components/MemorySettings'
import { ApiUsage } from '@/components/ApiUsage'
import { EffectsSettings } from '@/transform/EffectsSettings'
import { AssistantSettings } from '@/agent/ui/AssistantSettings'
import { ResearchSettings } from '@/research/ui/ResearchSettings'
import { AssistantStudio } from '@/studio/ui/AssistantStudio'
import { BoboSettings } from '@/voice/BoboUi'
import { StreamingSettings } from '@/streaming/StreamingSettings'
import { AppearancePage } from '@/settings/AppearancePage'
import { NotificationsPage } from '@/settings/NotificationsPage'
import { PlayPage } from '@/settings/PlayPage'
import { DataPage } from '@/settings/DataPage'
import { DrivingSettings } from '@/driving/ui/DrivingSettings'
import { NutritionSettings } from '@/nutrition/ui/NutritionSettings'
import { SettingsHome } from '@/settings/SettingsHome'
import { SaveIndicator } from '@/settings/kit'
import { ShareSettings } from '@/share/ui/ShareSettings'
import { saveSettings } from '@/settings/save'
import { SECTIONS, type SectionId } from '@/settings/sections'

const PAGES: Record<SectionId, () => ReactNode> = {
  account: () => <><ProfileCard /><AccountCard /></>,
  privacy: () => <PrivacySettings />,
  appearance: () => <AppearancePage />,
  notifications: () => <NotificationsPage />,
  assistant: () => <><BoboSettings /><AssistantStudio /><ResearchSettings /><PASettings /><AssistantSettings /><EffectsSettings /></>,
  control: () => <ControlSettings />,
  browser: () => <BrowserSettings />,
  commands: () => <ActionCommandsPage />,
  memory: () => <><MemorySettings /><LearningPanel /></>,
  modules: () => <StreamingSettings />,
  share: () => <ShareSettings />,
  driving: () => <DrivingSettings />,
  nutrition: () => <NutritionSettings />,
  images: () => <ImageApiPanel />,
  plugins: () => <PluginCenter />,
  games: () => <GameSettings />,
  play: () => <PlayPage />,
  data: () => <DataPage />,
  usage: () => <ApiUsage />,
  about: () => <><DeveloperCredit /><UpdateCard /><AboutCard /></>,
}

/** These can show or export what a locked page holds. */
const EXPOSES: SectionId[] = ['data', 'memory']

export default function Settings() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const open = SECTIONS.find((x) => x.id === params.get('s'))
  const theme = resolveTheme(useApp((s) => s.settings.theme))
  const anyLocks = useLock((s) => s.config.modules.length > 0)
  const guarded = open && (open.id === 'privacy' || (anyLocks && EXPOSES.includes(open.id)))
  const part = params.get('p')
  useEffect(() => { window.scrollTo(0, 0) }, [open?.id, part])
  return (
    <div className="mx-auto max-w-2xl max-lg:pb-16">
      <PageHeader title={open?.label ?? 'Settings'} actions={!open && <button onClick={() => void saveSettings({ theme: theme === 'dark' ? 'light' : 'dark' })} aria-label="Toggle theme" className="grid h-10 w-10 place-items-center rounded-full bg-surface-2 text-muted transition hover:text-ink active:scale-95">{theme === 'dark' ? <Sun size={18} strokeWidth={1.75} /> : <Moon size={18} strokeWidth={1.75} />}</button>} />
      {!open ? <SettingsHome /> : (
        <div className="space-y-6">
          <Link to="/settings" replace onClick={(e) => { if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) { e.preventDefault(); navigate(-1) } }} className="inline-flex min-h-10 items-center gap-1 text-[14px] font-medium text-accent"><ChevronLeft size={17} />All settings</Link>
          <Guard key={open.id} module={guarded ? 'privacy' : undefined}><div className="space-y-6">{PAGES[open.id]()}</div></Guard>
        </div>
      )}
      <SaveIndicator />
    </div>
  )
}
