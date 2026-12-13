import { DialogHost } from './components/Dialogs'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Recover } from './components/Recover'
import { useApp } from './store/app'
import { Shell } from './components/Shell'
import { AppBackground } from './life/ui/AppBackground'
import { Spinner } from './components/ui'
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
const GameRoute = lazy(() => import('./pages/GameRoute'))
const Settings = lazy(() => import('./pages/Settings'))
const Music = lazy(() => import('./pages/Music'))
const Streaming = lazy(() => import('./pages/Streaming'))
const VideoPlaylist = lazy(() => import('./pages/VideoPlaylist'))
const MusicAdd = lazy(() => import('./pages/MusicAdd'))
const Workflows = lazy(() => import('./pages/Workflows'))

export default function App() {
  const { ready, profile, init } = useApp()
  const auth = useAuth()
  const { pathname } = useLocation()
  const [restoredFor, setRestoredFor] = useState<string | null>(null)
  useEffect(() => { void init() }, [init])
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

  if (!ready || (firebaseConfigured && !auth.ready)) return <div className="grid h-full place-items-center"><Spinner label="Opening your library…" /></div>
  if (firebaseConfigured && !auth.user) return <Suspense fallback={null}><Login /></Suspense>
  if (auth.user && restoredFor !== auth.user.uid) return <div className="grid h-full place-items-center"><Spinner label="Syncing your data…" /></div>

  return (
    <Suspense fallback={<div className="grid h-full place-items-center"><Spinner label="Loading…" /></div>}>
      <DialogHost />
      {!profile ? (
        <Routes><Route path="*" element={<Welcome />} /></Routes>
      ) : (
        <>
        <AppBackground />
        <Shell>
          <LaunchGame />
          <Recover reset={pathname}><Suspense fallback={<div className="grid h-full place-items-center"><Spinner label="Loading…" /></div>}><Routes>
            <Route path="/" element={<Home />} />
            <Route path="/notes" element={<Notes />} />
            <Route path="/tasks" element={<Tasks />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/progress" element={<ProgressPage />} />
            <Route path="/hub" element={<Hub />} />
            <Route path="/training" element={<Training />} />
            <Route path="/g/:id" element={<GameRoute />} />
            <Route path="/play" element={<Play />} />
            <Route path="/versus" element={<Versus />} />
            <Route path="/puzzles" element={<Puzzles />} />
            <Route path="/openings" element={<Openings />} />
            <Route path="/learn" element={<Learn />} />
            <Route path="/coach" element={<Coach />} />
            <Route path="/games" element={<Games />} />
            <Route path="/analysis/:id" element={<Analysis />} />
            <Route path="/brain" element={<Brain />} />
            <Route path="/leaderboard" element={<Leaderboard />} />
            <Route path="/achievements" element={<Achievements />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/music" element={<Music />} />
            <Route path="/streaming" element={<Streaming />} />
            <Route path="/streaming/playlist/:id" element={<VideoPlaylist />} />
            <Route path="/music/add" element={<MusicAdd />} />
            <Route path="/workflows" element={<Workflows />} />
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
