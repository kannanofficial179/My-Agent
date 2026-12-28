import { ControlOverlay } from '@/control/ui/ControlOverlay'
import { useControl } from '@/control/store'
import { LearningSign } from '@/adaptive/ui/LearningSign'
import { veil } from '@/privacy/notices'
import { useLock } from '@/privacy/store'
import { startHealthMonitor } from '@/audit/monitor'
import { useVideo } from '@/streaming/player'
import { setStageTop } from '@/streaming/stage'
import { lockedOf } from '@/privacy/store'
import { lazy, Suspense, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { updater } from '@/update/updater'
import { AnimatePresence, motion } from 'framer-motion'
import { Gauge, Salad, Cloud,
  LayoutDashboard, StickyNote, Swords, Users, Puzzle, Library, GraduationCap, Bot, History, ListTodo, Timer, Activity, Dices,
  Globe, Settings as Cog, Music as MusicIcon, WifiOff, X, Crown, Flame, Zap,
  Share2,
} from 'lucide-react'
import { Notifications } from '@/components/Notifications'
import { DriveNudge, RoadSafeVideo } from '@/driving/ui/Nudge'
import { useNutritionPrefs } from '@/nutrition/prefs'
import { NutritionBackground } from '@/nutrition/ui/Background'
import { useDrive, useDrivePrefs } from '@/driving/store'
import { useApp } from '@/store/app'
import { levelFromXp, skillTitle } from '@/lib/progress'
import { cx, Progress } from './ui'
import { GameSwitcher } from './game-switcher/Switcher'
import { useOpenNotice } from './Notifications'
import { enterFullscreen, fullscreenSupported, isFullscreen } from '@/lib/display'
import { RingOverlay } from '@/pa/RingOverlay'
import { MusicDock } from '@/music/ui/Dock'
import { usePlayer } from '@/music/player'
import { setNavigator } from '@/agent/nav'
import { Assistant } from '@/agent/ui/Assistant'
import { BoboIndicator } from '@/voice/BoboUi'
import { startActivityTracking } from '@/lib/activity'
import { startAgent } from '@/agent'
import { usePA } from '@/pa/store'
import { useNow } from '@/pa/hooks'
import { focusRemaining, fmtMMSS } from '@/pa/logic'

const VideoStage = lazy(() => import('@/streaming/VideoStage'))

/** The five primary destinations — identical in the desktop sidebar and the mobile bottom bar. Notes and Settings live at the bottom of Home. */
const PRIMARY = [
  { to: '/', label: 'Home', icon: LayoutDashboard },
  { to: '/hub', label: 'Games', icon: Dices },
  { to: '/music', label: 'Music', icon: MusicIcon },
  { to: '/tasks', label: 'Tasks', icon: ListTodo },
  { to: '/progress', label: 'Progress', icon: Activity },
] as const
/** Chess-specific pages (desktop sidebar group; on phones they are reached from the Games hub and Home). */
const CHESS = [
  { to: '/play', label: 'Play vs AI', icon: Swords }, { to: '/versus', label: 'Pass & Play', icon: Users }, { to: '/puzzles', label: 'Puzzles', icon: Puzzle },
  { to: '/openings', label: 'Openings', icon: Library }, { to: '/learn', label: 'Lessons', icon: GraduationCap }, { to: '/coach', label: 'AI Coach', icon: Bot }, { to: '/games', label: 'Chess history', icon: History },
]

/**
 * Phone-style Back: from any main tab, Back returns Home. Switching tab to tab replaces the history entry instead of piling up,
 * and tapping Home steps back to the Home you came from.
 */
function useTabNav() {
  const { pathname } = useLocation(); const navigate = useNavigate()
  return (to: string) => ({
    replace: pathname !== '/',
    onClick: (e: { preventDefault: () => void }) => {
      const depth = (window.history.state as { idx?: number } | null)?.idx ?? 0
      if (to === '/' && pathname !== '/' && depth > 0) { e.preventDefault(); navigate(-depth) }
    },
  })
}

function useOnline() {
  const [on, setOn] = useState(navigator.onLine)
  useEffect(() => {
    const u = () => setOn(true), d = () => setOn(false)
    window.addEventListener('online', u); window.addEventListener('offline', d)
    return () => { window.removeEventListener('online', u); window.removeEventListener('offline', d) }
  }, [])
  return on
}

/** Android's Back closes the keyboard but leaves the field focused, which would keep the tab bar hidden. Treat that as done typing. */
function useBlurOnKeyboardClose() {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv || !window.matchMedia?.('(pointer: coarse)').matches) return
    let width = vv.width, tallest = vv.height, open = false
    const h = () => {
      if (Math.abs(vv.width - width) > 1) { width = vv.width; tallest = vv.height; open = false; return }   // rotated
      tallest = Math.max(tallest, vv.height)
      if (vv.height < tallest - 150) { open = true; return }
      if (!open || vv.height < tallest - 60) return
      open = false
      const el = document.activeElement
      if (el instanceof HTMLElement && el.matches('input, textarea, [contenteditable="true"]')) el.blur()
    }
    vv.addEventListener('resize', h); return () => vv.removeEventListener('resize', h)
  }, [])
}

function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className={cx('grid place-items-center bg-ink text-bg', compact ? 'h-8 w-8 rounded-[10px]' : 'h-9 w-9 rounded-xl')}><Crown size={compact ? 15 : 17} strokeWidth={2} /></div>
      <div className="leading-none"><div className="text-[15px] font-semibold tracking-tight">Hobbay</div></div>
    </div>
  )
}

function Sidebar() {
  const tab = useTabNav(), drive = useDrivePrefs().enabled, food = useNutritionPrefs().enabled
  const link = (to: string, label: string, Icon: typeof Cog, small = false) => (
    <NavLink key={to} to={to} {...tab(to)} end={to === '/'} className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 transition-colors duration-200', small ? 'py-1.5 text-[13px]' : 'py-2 text-[14px]', isActive ? 'nav-active bg-surface-2 font-medium text-ink' : 'text-muted hover:bg-surface-2/70 hover:text-ink')}>
      <Icon size={small ? 16 : 18} strokeWidth={1.75} />{label}
    </NavLink>
  )
  return (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {PRIMARY.map((n) => link(n.to, n.label, n.icon))}
      <div className="mb-1 mt-4 px-3 text-[11px] font-medium text-muted/80">Chess</div>
      {CHESS.map((n) => link(n.to, n.label, n.icon, true))}
      <div className="mt-3">{food && link('/nutrition', 'Nutrition', Salad)}{drive && link('/drive', 'Driving Mode', Gauge)}{link('/cloud', 'Cloud', Cloud)}{link('/browser', 'Browser', Globe)}{link('/workflows', 'Automations', Zap)}{link('/notes', 'Notes', StickyNote)}{link('/share', 'Share', Share2)}{link('/settings', 'Settings', Cog)}</div>
    </nav>
  )
}

function ProfileChip() {
  const p = useApp((s) => s.profile)!
  const lv = levelFromXp(p.xp)
  return (
    <NavLink to="/profile" className="block rounded-2xl p-2.5 transition hover:bg-surface-2">
      <div className="flex items-center gap-3">
        <div className="grid h-9 w-9 place-items-center rounded-full text-sm font-semibold text-white" style={{ background: p.color }}>{p.name[0]?.toUpperCase()}</div>
        <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-medium">{p.name}</div><div className="text-xs text-muted">Level {lv.level} · {skillTitle(lv.level)}</div></div>
        <div className="flex items-center gap-1 text-xs text-muted" title="Learning streak"><Flame size={14} />{p.streak.current}</div>
      </div>
      <Progress className="mt-2.5 h-1" value={lv.pct} />
    </NavLink>
  )
}

function Toasts() {
  const { toasts: all, dismissToast } = useApp(); const openNotice = useOpenNotice(); const lock = useLock()
  // on the road only warnings pop up, unless the person wants them all; the rest waits in Notifications
  const driving = useDrive((s) => s.active), quiet = useDrivePrefs().quiet, toasts = driving && quiet ? all.filter((t) => t.kind === 'warn') : all
  return (
    <div className="pointer-events-none fixed inset-x-4 z-[63] flex flex-col items-end gap-2 bottom-[calc(140px+var(--dock,0px)+env(safe-area-inset-bottom))] lg:inset-x-auto lg:bottom-[calc(84px+var(--dock,0px))] lg:right-6" aria-live="polite">
      <AnimatePresence>
        {toasts.map((raw) => veil(raw, lock)).map((t) => (
          <motion.div key={t.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.22 }} className="glass glass-strong pointer-events-auto flex w-full max-w-xs items-start gap-3 rounded-2xl px-4 py-3">
            <div className={cx('min-w-0 flex-1', (t.to || t.assistant) && 'cursor-pointer')} onClick={() => { if (t.to || t.assistant) { dismissToast(t.id); openNotice(t) } }}><div className="text-sm font-medium">{t.title}</div>{t.body && <div className="text-xs text-muted">{t.body}</div>}</div>
            <button onClick={() => dismissToast(t.id)} aria-label="Dismiss" className="text-muted hover:text-ink"><X size={14} /></button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

function StatusBar({ online }: { online: boolean }) {
  const home = useLocation().pathname === '/'   // Home has its own bell
  return (
    <div className="pointer-events-none pt-safe sticky top-0 z-30 flex justify-end px-3 pt-1.5 sm:px-4 lg:px-8">
      <div className="glass glass-strong pointer-events-auto flex items-center gap-1 rounded-full p-1">
        {!home && <Notifications panel={false} />}
        {!online && <span className="tint t-remind flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium" role="status"><WifiOff size={12} />Offline</span>}
        <FocusChip />
      </div>
    </div>
  )
}

function FocusChip() {
  const active = usePA((x) => x.active); const now = useNow(1000).getTime()
  if (!active) return null
  return <NavLink to="/" aria-label="Focus session running" className="tint t-focus mr-1 flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium tabular-nums"><Timer size={13} />{active.pausedAt ? 'Paused' : fmtMMSS(focusRemaining(active, now))}</NavLink>
}

export function Shell({ children }: { children: ReactNode }) {
  useEffect(() => startActivityTracking(), [])
  const hasTrack = usePlayer((p) => !!p.queue[p.index])
  const hasVideo = useVideo((s) => !!s.video)
  const streamingOn = useApp((s) => s.settings.streamingEnabled)
  const videoLocked = useLock((s) => lockedOf(['streaming'], s).length > 0)
  const online = useOnline()
  const focusing = usePA((x) => !!x.active)
  useBlurOnKeyboardClose()
  const { notify } = useApp()
  const loc = useLocation()
  const navigate = useNavigate()
  const tab = useTabNav()
  const browsing = loc.pathname === '/browser'          // the browser fills the space between the edges and the tab bar
  useEffect(() => { setNavigator((to, o) => navigate(to, o)); return () => setNavigator(null) }, [navigate])
  useEffect(() => { void startAgent() }, [])
  useEffect(() => { void useControl.getState().load() }, [])
  useEffect(() => startHealthMonitor(), [])
  useEffect(() => updater.start(({ kind }) => {
    if (kind === 'offline-ready') notify({ title: 'Ready for offline use', body: 'Everything is cached on this device, including the chess engine.', kind: 'success' }, true)
    else if (kind === 'updated') notify({ title: 'App updated', body: 'You’re now on the new version.', kind: 'success' })
    else notify({ title: 'Update available', body: 'A newer version is published. Install it whenever it suits you.', kind: 'info', to: '/settings?s=about' })
  }), [notify])
  useEffect(() => { window.scrollTo(0, 0) }, [loc.pathname])
  useEffect(() => {   // tapping a phone notification asks the open app to go to its page
    const h = (e: MessageEvent) => { if (e.data?.type === 'hobbay-open' && typeof e.data.to === 'string') navigate(e.data.to) }
    navigator.serviceWorker?.addEventListener('message', h); return () => navigator.serviceWorker?.removeEventListener('message', h)
  }, [navigate])
  // Full screen is the default display mode. Browsers only allow it after a tap, so it starts on the first tap in the app.
  const displayMode = useApp((x) => x.settings.displayMode); const patchSettings = useApp((x) => x.patchSettings)
  useEffect(() => { try { if (!localStorage.getItem('gm-fs-default')) { localStorage.setItem('gm-fs-default', '1'); if (displayMode !== 'fullscreen') void patchSettings({ displayMode: 'fullscreen' }) } } catch { /* storage unavailable */ } }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (displayMode !== 'fullscreen' || navigator.webdriver || !fullscreenSupported() || isFullscreen()) return
    const go = () => { void enterFullscreen() }
    window.addEventListener('pointerup', go, { once: true }); return () => window.removeEventListener('pointerup', go)
  }, [displayMode])
  const paLoaded = usePA((x) => x.loaded)
  useEffect(() => { void usePA.getState().load() }, [])
  useEffect(() => {
    if (!paLoaded) return
    usePA.getState().tick()
    const id = setInterval(() => usePA.getState().tick(), 1000)
    const vis = () => { if (!document.hidden) usePA.getState().tick() }
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis) }
  }, [paLoaded])

  return (
    <div className="app-min-h flex" style={{ '--dock': hasTrack || hasVideo ? '72px' : '0px' } as CSSProperties}>
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-5 border-r border-line p-4 lg:flex">
        <div className="flex items-center justify-between px-2 pt-1"><Logo /><GameSwitcher /></div>
        <div className="-mx-1 flex-1 overflow-auto px-1"><Sidebar /></div>
        <ProfileChip />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {(!online || focusing) && <StatusBar online={online} />}
        <Notifications bell={false} />
        <main className={browsing ? 'w-full flex-1 px-2 pt-[max(8px,env(safe-area-inset-top))] sm:px-3' : `mx-auto w-full max-w-[1320px] flex-1 px-[max(14px,env(safe-area-inset-left))] pt-4 sm:px-6 lg:px-10 lg:pt-8 ${hasTrack || hasVideo ? 'pb-[calc(196px+env(safe-area-inset-bottom))] lg:pb-28' : 'pb-[calc(136px+env(safe-area-inset-bottom))] lg:pb-14'}`} id="main">
          <div ref={setStageTop} />
          {hasVideo && streamingOn && !videoLocked && <Suspense fallback={null}><RoadSafeVideo><VideoStage /></RoadSafeVideo></Suspense>}
          <motion.div key={loc.pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}>{children}</motion.div>
        </main>
      </div>

      {/* Page content fades out behind the floating bars instead of showing through the gaps between them */}
      <div aria-hidden className={cx('float-chrome pointer-events-none fixed inset-x-0 bottom-0 z-[15] bg-gradient-to-t from-bg from-60% to-transparent lg:hidden', hasTrack || hasVideo ? 'h-[calc(168px+env(safe-area-inset-bottom))]' : 'h-[calc(84px+env(safe-area-inset-bottom))]')} />
      {/* Floating glass tab bar (phones/tablets): exactly five destinations */}
      <nav className="float-chrome pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 lg:hidden" style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }} aria-label="Quick navigation">
        <div className="glass glass-strong pointer-events-auto grid w-full max-w-md grid-cols-5 rounded-[24px] p-1">
          {PRIMARY.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} {...tab(to)} end={to === '/'} className={({ isActive }) => cx('relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-[18px] text-[10px] font-medium transition-colors duration-200', isActive ? 'nav-active text-ink' : 'text-muted')}>
              {({ isActive }) => (<>{isActive && <motion.span layoutId="tab-pill" className="tab-pill absolute inset-0 rounded-[18px] bg-surface-2" transition={{ type: 'spring', stiffness: 520, damping: 42 }} />}<Icon size={20} strokeWidth={isActive ? 2 : 1.75} className="relative" /><span className="relative">{label}</span></>)}
            </NavLink>
          ))}
        </div>
      </nav>
      <Toasts />
      <DriveNudge />
      <NutritionBackground />
      <MusicDock />
      <Assistant />
      <BoboIndicator />
      <ControlOverlay />
      <LearningSign />
      <RingOverlay />
    </div>
  )
}
