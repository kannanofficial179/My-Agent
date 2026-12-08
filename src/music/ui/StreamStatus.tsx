import { useEffect, useState } from 'react'
import { Wifi, WifiOff } from 'lucide-react'
import { Button, Card } from '@/components/ui'
import { checkNetwork, useNetwork } from '@/lib/network'
import { usePlayer } from '../player'
import { CACHE_LIMIT, clock, netLabel } from '../streaming'

/** The buffered amount lives in the player, not in React state, so it is read once a second. */
function useBuffered() {
  const [ms, setMs] = useState<number | null>(() => usePlayer.getState().bufferedAhead())
  useEffect(() => { const t = setInterval(() => setMs(usePlayer.getState().bufferedAhead()), 1000); return () => clearInterval(t) }, [])
  return ms
}

/** One quiet line in the player, shown only when the connection needs mentioning. */
export function StreamStatus() {
  const net = useNetwork((n) => n.status); const waiting = usePlayer((s) => s.waiting); const status = usePlayer((s) => s.status); const ahead = useBuffered()
  if (net === 'online' && !waiting) return null
  const text = waiting ? (net === 'online' ? 'Reconnecting…' : 'Offline — waiting for the internet')
    : net === 'limited' ? 'Poor connection'
    : status === 'playing' ? `Offline — playing buffered audio${ahead === null ? '' : ` (about ${clock(ahead)} left)`}` : 'Offline — this song needs the internet'
  return <div role="status" className="mt-3 flex items-center gap-2 rounded-2xl bg-black/25 px-3.5 py-2 text-[12.5px] text-white/80">{net === 'offline' ? <WifiOff size={14} /> : <Wifi size={14} />}{text}</div>
}

export function StreamingCard() {
  const { status, checkedAt } = useNetwork(); const track = usePlayer((s) => s.queue[s.index]); const ahead = useBuffered()
  useEffect(() => { void checkNetwork() }, [])
  return (
    <Card className="space-y-2">
      <h2 className="text-xl font-semibold">Streaming &amp; buffer</h2>
      <p className="text-sm">Network: {netLabel[status]}{checkedAt ? ` · checked ${new Date(checkedAt).toLocaleTimeString()}` : ''}</p>
      <p className="text-sm">{!track ? 'Nothing is playing.' : ahead === null ? `${track.title}: buffer amount not reported.` : `${track.title}: about ${clock(ahead)} buffered ahead.`}</p>
      <p className="text-xs text-muted">If the internet drops, the song plays on while the player has data, then pauses and continues from the same place when you reconnect (within 30 minutes). {CACHE_LIMIT}</p>
      <Button onClick={() => void checkNetwork()}>Check connection</Button>
    </Card>
  )
}
