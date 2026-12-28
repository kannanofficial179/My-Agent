import { useDrivePrefs } from '@/driving/store'
import { useNutritionPrefs } from '@/nutrition/prefs'
import { Private } from '@/privacy/ui/Guard'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Gauge, Salad, Globe, Settings as Cog, StickyNote, Zap, Share2 } from 'lucide-react'
import { NotificationsButton } from '@/components/Notifications'
import { Modal, Segmented } from '@/components/ui'
import { RoutinesTab } from '@/life/ui/RoutinesTab'
import { ReminderBanner } from '@/components/game-hub/ReminderBanner'
import { AlarmsWidget, CalendarOverview, DeadlinesWidget, Greeting, ProductivityTiles, QuickNotes, TodayTasks, UpcomingReminders } from '@/pa/widgets'
import { QuickAddModal, type QuickKind } from '@/pa/forms'
import { FocusPanel } from '@/pa/FocusPanel'
import { GamesSection } from '@/pa/GamesSection'
import { CloudCard } from '@/cloud/ui/HomeCard'
import { OverviewSection } from '@/pa/OverviewSection'

/**
 * Home = the Personal Assistant workspace, in this fixed order:
 *   1. Personal assistant   2. Games & brain training   3. Daily overview
 */
export default function Home() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'routines' ? 'routines' : 'home'
  if (tab === 'routines') return <div className="space-y-5"><HomeTabs tab={tab} set={(t) => setParams(t === 'home' ? {} : { tab: t }, { replace: true })} /><RoutinesTab /></div>
  return <HomeMain tab={tab} setTab={(t) => setParams(t === 'home' ? {} : { tab: t }, { replace: true })} />
}

/** The two Home sections, and at the far right a bell for notifications, like the theme button in Settings. */
export function HomeTabs({ tab, set }: { tab: 'home' | 'routines'; set: (t: 'home' | 'routines') => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Segmented label="Home sections" value={tab} onChange={set} options={[{ value: 'home', label: 'Home' }, { value: 'routines', label: 'Daily Routines' }]} />
      <NotificationsButton />
    </div>
  )
}

function HomeMain({ tab, setTab }: { tab: 'home' | 'routines'; setTab: (t: 'home' | 'routines') => void }) {
  const nav = useNavigate(); const loc = useLocation(); const { enabled, home } = useDrivePrefs(), drive = enabled && home, food = useNutritionPrefs()
  const focusId = (loc.state as { focus?: string } | null)?.focus
  useEffect(() => { if (!focusId) return; const t = setTimeout(() => document.querySelector(`[data-testid="${focusId}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 350); return () => clearTimeout(t) }, [focusId, loc.key])
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const [quick, setQuick] = useState<QuickKind>(null)
  const [focusOpen, setFocusOpen] = useState(false)
  // Phones show one section at a time so Home stays short; wider screens show all three.
  const [view, setView] = useState<'today' | 'games' | 'overview'>(() => (sessionStorage.getItem('gm-home-view') as 'games' | null) ?? 'today')
  const pick = (v: 'today' | 'games' | 'overview') => { setView(v); sessionStorage.setItem('gm-home-view', v) }
  const only = (v: string) => (view === v ? '' : 'max-md:hidden')

  const onAction = (a: 'note' | 'task' | 'reminder' | 'alarm' | 'event' | 'focus' | 'chess') => {
    if (a === 'note') { noteRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); noteRef.current?.focus(); return }
    if (a === 'focus') return setFocusOpen(true)
    if (a === 'chess') return nav('/play')
    setQuick(a)
  }

  return (
    <div className="space-y-3 md:space-y-10">
      <HomeTabs tab={tab} set={setTab} />
      <div role="tablist" aria-label="Home sections" className="glass grid grid-cols-3 rounded-full p-1 md:hidden">
        {(['today', 'games', 'overview'] as const).map((v) => <button key={v} role="tab" aria-selected={view === v} onClick={() => pick(v)} className={`h-9 rounded-full text-[13px] font-medium capitalize transition ${view === v ? 'bg-ink text-bg' : 'text-muted'}`}>{v}</button>)}
      </div>

      <section aria-label="Personal assistant" data-testid="pa-section" className={`space-y-3 md:space-y-4 ${only('today')}`}>
        <ReminderBanner />
        <Greeting onAction={onAction} />
        <div className="home-bento grid grid-cols-2 gap-2.5 md:gap-4 xl:grid-cols-3">
          <Private modules={['tasks']}><TodayTasks onAdd={() => setQuick('task')} /></Private>
          <Private modules={['notes']}><QuickNotes ref={noteRef} /></Private>
          <Private modules={['calendar', 'tasks']}><CalendarOverview /></Private>
          <Private modules={['tasks']}><UpcomingReminders onAdd={() => setQuick('reminder')} /></Private>
          <AlarmsWidget onAdd={() => setQuick('alarm')} />
          <Private modules={['tasks']}><DeadlinesWidget /></Private>
        </div>
        <Private modules={['tasks', 'notes', 'progress']}><ProductivityTiles /></Private>
        <Private modules={['cloud']}><CloudCard /></Private>
      </section>

      <div className={only('games')}><Private modules={['games']}><GamesSection /></Private></div>
      <div className={only('overview')}><Private modules={['tasks', 'notes', 'calendar', 'progress']}><OverviewSection /></Private></div>

      <section aria-label="More" className="grid grid-cols-2 gap-2.5 max-lg:pb-16 sm:gap-3">
        {food.enabled && food.home && <Link to="/nutrition" className="glass col-span-2 flex items-center gap-3 rounded-2xl p-4 transition hover:bg-surface-2"><Salad size={20} strokeWidth={1.75} /><span className="text-[15px] font-medium">Nutrition & Wellness</span></Link>}
        {drive && <Link to="/drive" className="glass col-span-2 flex items-center gap-3 rounded-2xl p-4 transition hover:bg-surface-2"><Gauge size={20} strokeWidth={1.75} /><span className="text-[15px] font-medium">Driving Mode</span></Link>}
        <Link to="/workflows" className="glass col-span-2 flex items-center gap-3 rounded-2xl p-4 transition hover:bg-surface-2"><Zap size={20} strokeWidth={1.75} /><span className="text-[15px] font-medium">Automations</span></Link>
        <Link to="/browser" className="glass col-span-2 flex items-center gap-3 rounded-2xl p-4 transition hover:bg-surface-2"><Globe size={20} strokeWidth={1.75} /><span className="text-[15px] font-medium">Browser</span></Link>
        <Link to="/share" className="glass col-span-2 flex items-center gap-3 rounded-2xl p-4 transition hover:bg-surface-2"><Share2 size={20} strokeWidth={1.75} /><span className="text-[15px] font-medium">Share with a nearby device</span></Link>
        <Link to="/notes" className="glass flex items-center gap-3 rounded-2xl p-4 transition hover:bg-surface-2"><StickyNote size={20} strokeWidth={1.75} /><span className="text-[15px] font-medium">Notes</span></Link>
        <Link to="/settings" className="glass flex items-center gap-3 rounded-2xl p-4 transition hover:bg-surface-2"><Cog size={20} strokeWidth={1.75} /><span className="text-[15px] font-medium">Settings</span></Link>
      </section>

      <QuickAddModal kind={quick} onClose={() => setQuick(null)} />
      <Modal open={focusOpen} onClose={() => setFocusOpen(false)} title="Focus session" wide><FocusPanel onStarted={() => setFocusOpen(false)} /></Modal>
    </div>
  )
}
