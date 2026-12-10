import { useEffect, useState } from 'react'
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
