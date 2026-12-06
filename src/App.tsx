import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useApp } from './store/app'
import { Shell } from './components/Shell'
import { Spinner } from './components/ui'
import { LaunchGame } from './components/LaunchGame'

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
const Workflows = lazy(() => import('./pages/Workflows'))

export default function App() {
  const { ready, profile, init } = useApp()
  useEffect(() => { void init() }, [init])

  if (!ready) return <div className="grid h-full place-items-center"><Spinner label="Opening your local library…" /></div>

  return (
    <Suspense fallback={<div className="grid h-full place-items-center"><Spinner label="Loading…" /></div>}>
      {!profile ? (
        <Routes><Route path="*" element={<Welcome />} /></Routes>
      ) : (
        <Shell>
          <LaunchGame />
          <Routes>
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
            <Route path="/workflows" element={<Workflows />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/welcome" element={<Welcome />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Shell>
      )}
    </Suspense>
  )
}
