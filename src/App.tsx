import { DialogHost } from './components/Dialogs'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Recover } from './components/Recover'
import { useApp } from './store/app'
import { Shell } from './components/Shell'
import { Guard } from './privacy/ui/Guard'
import { watchVisibility } from './privacy/store'
import { AppBackground } from './life/ui/AppBackground'
import { PageLoader } from './components/ui'
import { LaunchGame } from './components/LaunchGame'
import { startAuth, useAuth } from './lib/auth'
import { firebaseConfigured } from './lib/firebase'
import { startAutoSync, syncOnSignIn } from './lib/cloud'
import { restoreKeys } from './lib/cloudKeys'
import { claimDevice } from './music/sync'
import { startMusicSync } from './music/syncCloud'
import { usePlayer } from './music/player'
import { stopCuration } from './music/curator'

const Login = lazy(() => import('./pages/Login'))
const Welcome = lazy(() => import('./pages/Welcome'))
const Home = lazy(() => import('./pages/Home'))
const Notes = lazy(() => import('./pages/Notes'))
const Tasks = lazy(() => import('./pages/Tasks'))
const CalendarPage = lazy(() => import('./pages/Calendar'))
const ProgressPage = lazy(() => import('./pages/Progress'))
const Play = lazy(() => import('./pages/Play'))
const Versus = lazy(() => import('./pages/Versus'))
const Puzzles = lazy(() => import('./pages/Puzzles'))
const Openings = lazy(() => import('./pages/Openings'))
const Learn = lazy(() => import('./pages/Learn'))
const Coach = lazy(() => import('./pages/Coach'))
const Games = lazy(() => import('./pages/Games'))
const Analysis = lazy(() => import('./pages/Analysis'))
const Brain = lazy(() => import('./pages/Brain'))
const Leaderboard = lazy(() => import('./pages/Leaderboard'))
const Achievements = lazy(() => import('./pages/Achievements'))
const Profile = lazy(() => import('./pages/Profile'))
const Training = lazy(() => import('./pages/Training'))
const Hub = lazy(() => import('./pages/Hub'))
const Share = lazy(() => import('./pages/Share'))
const BrowserPage = lazy(() => import('./pages/Browser'))
const CloudPage = lazy(() => import('./pages/Cloud'))
const DrivePage = lazy(() => import('./pages/Drive'))
const NutritionPage = lazy(() => import('./pages/Nutrition'))
const GameRoute = lazy(() => import('./pages/GameRoute'))
const LegalPage = lazy(() => import('./legal/LegalPage'))
const Settings = lazy(() => import('./pages/Settings'))
const Music = lazy(() => import('./pages/Music'))
const Streaming = lazy(() => import('./pages/Streaming'))
const VideoPlaylist = lazy(() => import('./pages/VideoPlaylist'))
const MusicAdd = lazy(() => import('./pages/MusicAdd'))
const Workflows = lazy(() => import('./pages/Workflows'))
const WorkflowBuilder = lazy(() => import('./pages/WorkflowBuilder'))

export default function App() {
  const { ready, profile, init } = useApp()
  const auth = useAuth()
  const { pathname } = useLocation()
  const [restoredFor, setRestoredFor] = useState<string | null>(null)
  useEffect(() => { void init() }, [init])
  useEffect(() => watchVisibility(), [])
  // Google session: when someone signs in, merge their cloud copy into this device first (so a new device gets its data
  // before the "create profile" screen), then keep the cloud copy fresh.
  useEffect(() => {
    void startAuth(async (u) => {
      try {
        // before anything is merged or uploaded: another account's music on this device is set aside
        let previous = ''; try { previous = localStorage.getItem('gm-cloud-uid') ?? '' } catch { /* storage unavailable */ }
        await useApp.getState().init()
        if (await claimDevice(u.uid, previous || undefined)) { stopCuration(); usePlayer.getState().stop(); try { localStorage.removeItem('gm-music-queue') } catch { /* */ } }
        if (navigator.onLine) await Promise.race([syncOnSignIn(), new Promise((r) => setTimeout(r, 20_000))]); await useApp.getState().reload(); void restoreKeys() } finally { setRestoredFor(u.uid) }
    })
  }, [])
  useEffect(() => (auth.user ? startAutoSync() : undefined), [auth.user])
  useEffect(() => (auth.user && restoredFor === auth.user.uid ? startMusicSync() : undefined), [auth.user, restoredFor])

  // public pages: readable without signing in
  if (pathname === '/privacy' || pathname === '/terms') return <Suspense fallback={null}><LegalPage kind={pathname === '/privacy' ? 'privacy' : 'terms'} /></Suspense>
  if (!ready || (firebaseConfigured && !auth.ready)) return <PageLoader label="Opening your library…" full />
  if (firebaseConfigured && !auth.user) return <Suspense fallback={null}><Login /></Suspense>
  if (auth.user && restoredFor !== auth.user.uid) return <PageLoader label="Syncing your data…" full />

  return (
    <Suspense fallback={<PageLoader label="Loading…" full />}>
      <DialogHost />
      {!profile ? (
        <Routes><Route path="*" element={<Welcome />} /></Routes>
      ) : (
        <>
        <AppBackground />
        <Shell>
          <LaunchGame />
          <Recover reset={pathname}><Suspense fallback={<PageLoader label="Loading…" />}><Routes>
            <Route path="/" element={<Guard tabs={{ routines: 'routines' }}><Home /></Guard>} />
            <Route path="/notes" element={<Guard module="notes"><Notes /></Guard>} />
            <Route path="/tasks" element={<Guard module="tasks"><Tasks /></Guard>} />
            <Route path="/calendar" element={<Guard module="calendar"><CalendarPage /></Guard>} />
            <Route path="/progress" element={<Guard module="progress" tabs={{ people: 'people', rules: 'rules', plan: ['rules', 'routines'] }}><ProgressPage /></Guard>} />
            <Route path="/hub" element={<Guard module="games"><Hub /></Guard>} />
            <Route path="/training" element={<Guard module="games"><Training /></Guard>} />
            <Route path="/g/:id" element={<Guard module="games"><GameRoute /></Guard>} />
            <Route path="/play" element={<Guard module="games"><Play /></Guard>} />
            <Route path="/versus" element={<Guard module="games"><Versus /></Guard>} />
            <Route path="/puzzles" element={<Guard module="games"><Puzzles /></Guard>} />
            <Route path="/openings" element={<Guard module="games"><Openings /></Guard>} />
            <Route path="/learn" element={<Guard module="games"><Learn /></Guard>} />
            <Route path="/coach" element={<Guard module="games"><Coach /></Guard>} />
            <Route path="/games" element={<Guard module="games"><Games /></Guard>} />
            <Route path="/analysis/:id" element={<Guard module="games"><Analysis /></Guard>} />
            <Route path="/brain" element={<Guard module="games"><Brain /></Guard>} />
            <Route path="/leaderboard" element={<Guard module="games"><Leaderboard /></Guard>} />
            <Route path="/achievements" element={<Guard module="progress"><Achievements /></Guard>} />
            <Route path="/profile" element={<Guard module="profile"><Profile /></Guard>} />
            <Route path="/music" element={<Guard module="music"><Music /></Guard>} />
            <Route path="/streaming" element={<Guard module="streaming"><Streaming /></Guard>} />
            <Route path="/streaming/playlist/:id" element={<Guard module="streaming"><VideoPlaylist /></Guard>} />
            <Route path="/music/add" element={<Guard module="music"><MusicAdd /></Guard>} />
            <Route path="/workflows" element={<Guard module="automations"><Workflows /></Guard>} />
            <Route path="/workflows/:id" element={<Guard module="automations"><WorkflowBuilder /></Guard>} />
            <Route path="/workflows/template/:templateId" element={<Guard module="automations"><WorkflowBuilder /></Guard>} />
            <Route path="/automations" element={<Navigate to="/workflows" replace />} />
            <Route path="/browser" element={<Guard module="browser"><BrowserPage /></Guard>} />
            <Route path="/cloud" element={<Guard module="cloud"><CloudPage /></Guard>} />
            <Route path="/drive" element={<DrivePage />} />
            <Route path="/nutrition" element={<Guard module="nutrition"><NutritionPage /></Guard>} />
            <Route path="/share" element={<Share />} />
            <Route path="/share/join" element={<Share />} />
            <Route path="/share/import" element={<Share />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/welcome" element={<Welcome />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes></Suspense></Recover>
        </Shell>
        </>
      )}
    </Suspense>
  )
}
