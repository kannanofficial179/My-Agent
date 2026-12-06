import { useEffect, useState } from 'react'
import { Users, Globe, WifiOff, Play as PlayIcon } from 'lucide-react'
import { useApp } from '@/store/app'
import { Badge, Button, Card, PageHeader, cx } from '@/components/ui'
import { GameScreen } from '@/components/GameScreen'
import { getActiveGame, putGame, deleteGame } from '@/db/db'
import type { GameRecord } from '@/db/types'
import { newId, TIME_CONTROLS } from '@/lib/game'
import { START_FEN } from '@/lib/chessUtils'

function make(w: string, b: string, tcIndex: number): GameRecord {
  const tc = TIME_CONTROLS[tcIndex]; const t = Date.now()
  return {
    id: newId(), createdAt: t, updatedAt: t, mode: 'local', status: 'active',
    white: { name: w, kind: 'human' }, black: { name: b, kind: 'human' }, playerColor: null,
    startFen: START_FEN, fen: START_FEN, sans: [], pgn: '', result: '*', reason: null, rated: false,
    timeControl: tc.baseMs ? { baseMs: tc.baseMs, incMs: tc.incMs } : null, clocks: tc.baseMs ? { w: tc.baseMs, b: tc.baseMs } : null, durationMs: 0,
  }
}

export default function Versus() {
  const profile = useApp((s) => s.profile)!
  const [white, setWhite] = useState(profile.name)
  const [black, setBlack] = useState('Player 2')
  const [tc, setTc] = useState(0)
  const [game, setGame] = useState<GameRecord | null>(null)
  const [resume, setResume] = useState<GameRecord | null>(null)
  const [online, setOnline] = useState(navigator.onLine)

  useEffect(() => { void getActiveGame().then((g) => setResume(g?.mode === 'local' ? g : null)) }, [])
  useEffect(() => {
    const u = () => setOnline(true), d = () => setOnline(false)
    window.addEventListener('online', u); window.addEventListener('offline', d)
    return () => { window.removeEventListener('online', u); window.removeEventListener('offline', d) }
  }, [])

  const start = async () => { const g = make(white || 'White', black || 'Black', tc); await putGame(g); setResume(null); setGame(g) }

  if (game) {
    return (
      <><PageHeader title="Pass & Play" subtitle={`${game.white.name} vs ${game.black.name} — one device, two players.`} />
        <GameScreen key={game.id} initial={game} onNewGame={() => setGame(null)} onRematch={() => { if (game.status === 'active') void deleteGame(game.id); void (async () => { const g = make(game.black.name, game.white.name, tc); await putGame(g); setGame(g) })() }} /></>
    )
  }

  return (
    <div>
      <PageHeader title="Human Multiplayer" subtitle="Play a friend on this device, or (optionally, later) online." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-5">
          <div className="flex items-center gap-2"><Users className="text-accent" size={20} /><h2 className="text-xl font-semibold">Pass &amp; Play</h2><Badge tone="good">Works offline</Badge></div>
          <p className="text-sm text-muted">Two people share one screen. Full rules, clocks, draw offers, resignation and PGN export. The board is flippable with the F key.</p>
          {resume && <div className="flex items-center justify-between rounded-xl border border-gold/30 p-3 text-sm"><span>Unfinished game: {resume.white.name} vs {resume.black.name} ({resume.sans.length} moves)</span><Button size="sm" variant="gold" onClick={() => setGame(resume)} icon={<PlayIcon size={14} />}>Continue</Button></div>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm"><span className="text-muted">White</span><input value={white} onChange={(e) => setWhite(e.target.value)} maxLength={24} className="mt-1 h-10 w-full rounded-xl border border-line bg-surface-2 px-3 outline-none focus:border-accent" /></label>
            <label className="text-sm"><span className="text-muted">Black</span><input value={black} onChange={(e) => setBlack(e.target.value)} maxLength={24} className="mt-1 h-10 w-full rounded-xl border border-line bg-surface-2 px-3 outline-none focus:border-accent" /></label>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TIME_CONTROLS.map((t, i) => <button key={t.label} onClick={() => setTc(i)} aria-pressed={tc === i} className={cx('rounded-lg px-3 py-1.5 text-xs', tc === i ? 'bg-accent text-white' : 'bg-surface-2 text-muted hover:text-ink')}>{t.label}</button>)}
          </div>
          <Button variant="gold" size="lg" className="w-full" onClick={start} icon={<PlayIcon size={18} />}>Start game</Button>
        </Card>
        <Card className="space-y-4">
          <div className="flex items-center gap-2"><Globe className="text-muted" size={20} /><h2 className="text-xl font-semibold">Online multiplayer</h2><Badge tone="warn">Optional · not enabled</Badge></div>
          <p className="text-sm text-muted">Private rooms, matchmaking, ratings and cloud sync would need a server. GRANDMASTER AI is built local-first, so none of that is required — and none of it is faked here.</p>
          <div className={cx('flex items-center gap-2 rounded-xl p-3 text-sm', online ? 'bg-surface-2 text-muted' : 'bg-warn/10 text-warn')}>
            {online ? <Globe size={16} /> : <WifiOff size={16} />}
            {online ? 'You are online, but no multiplayer service is configured in this build.' : 'You are offline. Local play is unaffected.'}
          </div>
          <Button disabled className="w-full">Create online room — coming later</Button>
        </Card>
      </div>
    </div>
  )
}
