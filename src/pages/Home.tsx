import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Settings as Cog, StickyNote } from 'lucide-react'
import { Modal } from '@/components/ui'
import { FullscreenReminder } from '@/components/DisplayMode'
import { ReminderBanner } from '@/components/game-hub/ReminderBanner'
import { AlarmsWidget, CalendarOverview, DeadlinesWidget, Greeting, ProductivityTiles, QuickNotes, TodayTasks, UpcomingReminders } from '@/pa/widgets'
import { QuickAddModal, type QuickKind } from '@/pa/forms'
import { FocusPanel } from '@/pa/FocusPanel'
import { GamesSection } from '@/pa/GamesSection'
import { OverviewSection } from '@/pa/OverviewSection'

/**
 * Home = the Personal Assistant workspace, in this fixed order:
 *   1. Personal assistant   2. Games & brain training   3. Daily overview
 */
export default function Home() {
  const nav = useNavigate(); const loc = useLocation()
  const focusId = (loc.state as { focus?: string } | null)?.focus
  useEffect(() => { if (!focusId) return; const t = setTimeout(() => document.querySelector(`[data-testid="${focusId}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 350); return () => clearTimeout(t) }, [focusId, loc.key])
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const [quick, setQuick] = useState<QuickKind>(null)
  const [focusOpen, setFocusOpen] = useState(false)

  const onAction = (a: 'note' | 'task' | 'reminder' | 'alarm' | 'event' | 'focus' | 'chess') => {
    if (a === 'note') { noteRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); noteRef.current?.focus(); return }
    if (a === 'focus') return setFocusOpen(true)
    if (a === 'chess') return nav('/play')
    setQuick(a)
  }

  return (
    <div className="space-y-7 sm:space-y-10">
      <section aria-label="Personal assistant" data-testid="pa-section" className="space-y-3 sm:space-y-4">
        <FullscreenReminder />
        <ReminderBanner />
        <Greeting onAction={onAction} />
        <div className="grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
          <TodayTasks onAdd={() => setQuick('task')} />
          <QuickNotes ref={noteRef} />
          <CalendarOverview />
          <UpcomingReminders onAdd={() => setQuick('reminder')} />
          <AlarmsWidget onAdd={() => setQuick('alarm')} />
          <DeadlinesWidget />
        </div>
        <ProductivityTiles />
      </section>

      <GamesSection />
      <OverviewSection />

      <section aria-label="More" className="grid gap-3 sm:grid-cols-2">
        <Link to="/notes" className="glass flex items-center gap-3 rounded-2xl p-4 transition hover:bg-surface-2"><StickyNote size={20} strokeWidth={1.75} /><span className="text-[15px] font-medium">Notes</span></Link>
        <Link to="/settings" className="glass flex items-center gap-3 rounded-2xl p-4 transition hover:bg-surface-2"><Cog size={20} strokeWidth={1.75} /><span className="text-[15px] font-medium">Settings</span></Link>
      </section>

      <QuickAddModal kind={quick} onClose={() => setQuick(null)} />
      <Modal open={focusOpen} onClose={() => setFocusOpen(false)} title="Focus session" wide><FocusPanel onStarted={() => setFocusOpen(false)} /></Modal>
    </div>
  )
}
