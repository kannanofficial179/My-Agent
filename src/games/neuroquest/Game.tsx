import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Spinner } from '@/components/ui'
import { consumeGameRequest, type GameRequest } from '@/agent/bridges'
import { dayKey } from '@/db/db'
import { GameFrame, ConfirmModal } from '../shared/ui'
import { finishRun } from '../shared/finish'
import { hashSeed } from '../shared/rng'
import { usePersist } from '../shared/hooks'
import { NeuroQuestEngine } from './engine'
import { GAME_ID, clearSession, emptyProfile, loadProfile, loadSession, recordSession, recentSignatures, saveProfile, saveSession, type Profile, type Recorded } from './profile'
import { startTiers, type Recommendation } from './recommend'
import { setMuted, snd } from './snd'
import { LEVELS, MODES, type Level, type Mode, type Session } from './types'
import { HomeView } from './ui/Home'
import { PlayView } from './ui/Play'
import { ResultView } from './ui/Result'
import { DashboardView } from './ui/Dashboard'

type View = 'home' | 'play' | 'result' | 'dash'

export default function NeuroQuest({ daily }: { daily?: boolean }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [saved, setSaved] = useState<Session | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [rec, setRec] = useState<Recorded | null>(null)
  const [view, setView] = useState<View>('home')
  const [replace, setReplace] = useState<null | (() => void)>(null)
  const today = dayKey()
  const booted = useRef(false)
  const finished = useRef<number | null>(null)

  const avoidDaily = useMemo(() => { const s = recentSignatures(profile ?? emptyProfile(), today); return (sig: string) => s.has(sig) }, [profile, today])

  const persistProfile = useCallback((p: Profile) => { setProfile(p); void saveProfile(p) }, [])

  const start = useCallback((p: Profile, mode: Mode | 'daily', level: Level, timed: boolean) => {
    const s = mode === 'daily'
      ? NeuroQuestEngine.create({ mode, level: 'normal', timed, seed: hashSeed(`neuroquest:${today}`), date: today, avoid: (() => { const set = recentSignatures(p, today); return (sig: string) => set.has(sig) })() })
      : NeuroQuestEngine.create({ mode, level, timed, startTiers: startTiers(p, level) })
    finished.current = null; setSession(s); setSaved(null); setRec(null); setView('play')
  }, [today])

  const begin = useCallback((p: Profile, mode: Mode | 'daily', level = p.prefs.level, timed = p.prefs.timed, hasSaved = false) => {
    if (hasSaved) setReplace(() => () => start(p, mode, level, timed)); else start(p, mode, level, timed)
  }, [start])

  // act on a request from the chat assistant ("play the memory game", "show my progress") or the daily link
  const applyRequest = useCallback((p: Profile, mine: Session | null, req: GameRequest | null, viaLink: boolean) => {
    if (req?.view === 'dash') { setView('dash'); return }
    if (req?.view === 'continue') { if (mine) { finished.current = null; setSession(mine); setSaved(null); setView('play') } else setView('home'); return }
    if ((viaLink || req?.daily) && !p.daily.done[today]) { begin(p, 'daily', 'normal', req?.timed ?? p.prefs.timed, !!mine); return }
    const mode = MODES.find((m) => m === req?.mode)
    if (mode) { const level = LEVELS.find((l) => l === req?.level) ?? p.prefs.level; begin(p, mode, level, req?.timed ?? p.prefs.timed, !!mine); return }
    if (req) setView('home')
  }, [today, begin])
  const live = useRef<{ profile: Profile | null; saved: Session | null }>({ profile: null, saved: null }); live.current = { profile, saved }

  // load the profile and any unfinished challenge
  useEffect(() => {
    let alive = true
    void Promise.all([loadProfile(), loadSession()]).then(([p, s]) => {
      if (!alive || booted.current) return
      booted.current = true
      setMuted(p.prefs.muted); setProfile(p)
      const mine = s ? NeuroQuestEngine.rebuild(s, s.mode === 'daily' ? (() => { const set = recentSignatures(p, today); return (sig: string) => set.has(sig) })() : undefined) : null
      setSaved(mine)
      applyRequest(p, mine, consumeGameRequest(GAME_ID), !!daily)
    })
    return () => { alive = false }
  }, [daily, today, applyRequest])
  // the assistant can also ask while this screen is already open
  useEffect(() => {
    const f = () => { const { profile: p, saved: sv } = live.current; if (!p) return; const r = consumeGameRequest(GAME_ID); if (r) applyRequest(p, sv, r, false) }
    window.addEventListener('neuroquest-request', f); return () => window.removeEventListener('neuroquest-request', f)
  }, [applyRequest])

  // keep an unfinished challenge safe, even if the app is closed in the middle of it
  usePersist('neuroquest', GAME_ID, () => session, [session], { enabled: view === 'play' && !!session && session.status === 'playing', done: session?.status === 'done' })

  // when the last round is answered: record it, update records and streaks, and show the result
  useEffect(() => {
    if (!session || !profile || session.status !== 'done' || finished.current === session.startedAt) return
    finished.current = session.startedAt
    const r = recordSession(profile, session)
    persistProfile(r.profile); setRec(r); setView('result'); void clearSession(); setSaved(null); snd.win()
    const sum = NeuroQuestEngine.summary(session)
    void finishRun({ gameId: GAME_ID, level: `${session.mode}-${session.level}`, won: true, timeMs: Math.round(r.record.timeMs), score: sum.score, accuracy: sum.accuracy })
  }, [session, profile, persistProfile])

  if (!profile) return <GameFrame gameId="neuroquest"><div className="grid place-items-center py-16"><Spinner label="Loading…" /></div></GameFrame>

  const exit = () => { if (session && session.status === 'playing') { void saveSession(session); setSaved(session) } setView('home') }
  const prefs = (p: Partial<Profile['prefs']>) => { if (p.muted !== undefined) setMuted(p.muted); persistProfile({ ...profile, prefs: { ...profile.prefs, ...p } }) }
  const onNext = (r: Recommendation) => begin(profile, r.mode, r.level, profile.prefs.timed, false)
  const back = view === 'dash' || view === 'result'
  const subtitle = view === 'play' ? undefined : view === 'dash' ? 'My progress' : view === 'result' ? 'Result' : 'The Brain Challenge'

  return (
    <GameFrame gameId="neuroquest" subtitle={subtitle}>
      {back && <button type="button" onClick={() => setView('home')} className="mx-auto mb-3 flex w-full max-w-[460px] items-center gap-1 text-[13px] text-muted hover:text-ink"><ArrowLeft size={14} />NeuroQuest home</button>}
      {view === 'home' && <HomeView profile={profile} saved={saved} today={today} onStart={(m) => begin(profile, m, profile.prefs.level, profile.prefs.timed, !!saved)} onDaily={() => begin(profile, 'daily', 'normal', profile.prefs.timed, !!saved)}
        onContinue={() => { if (saved) { finished.current = null; setSession(saved); setSaved(null); setView('play') } }} onDash={() => setView('dash')} onPrefs={prefs} />}
      {view === 'play' && session && session.status === 'playing' && (
        <PlayView session={session} onChange={setSession} onExit={exit} onRestart={() => { const n = NeuroQuestEngine.restart(session, session.mode === 'daily' ? undefined : startTiers(profile, session.level)); setSession(session.mode === 'daily' ? NeuroQuestEngine.create({ mode: 'daily', level: 'normal', timed: session.timed, seed: session.seed, date: session.date, avoid: avoidDaily }) : n) }}
          muted={profile.prefs.muted} onMute={() => prefs({ muted: !profile.prefs.muted })} avoid={session.mode === 'daily' ? avoidDaily : undefined} />
      )}
      {view === 'result' && session && rec && <ResultView session={session} rec={rec} profile={profile} onNext={onNext} onHome={() => setView('home')} onDash={() => setView('dash')} />}
      {view === 'dash' && <DashboardView profile={profile} />}
      <ConfirmModal open={replace !== null} title="Start a new challenge?" body="You have an unfinished challenge. Starting a new one replaces it." confirm="Start new" danger onClose={() => setReplace(null)} onConfirm={() => replace?.()} />
    </GameFrame>
  )
}
