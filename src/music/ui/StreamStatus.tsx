import { useEffect, useState } from 'react'
import { Radio } from 'lucide-react'
import { Action, Actions, Row, Section, Status } from '@/settings/kit'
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
    <Section title="Music streaming" icon={Radio} footer={`If the internet drops, the song plays on while the player has data, then pauses and continues from the same place when you reconnect (within 30 minutes). ${CACHE_LIMIT}`}>
      <Row label="Network" desc={checkedAt ? `Checked ${new Date(checkedAt).toLocaleTimeString()}` : 'Not checked yet'}><Status tone={status === 'offline' ? 'bad' : status === 'online' ? 'good' : 'warn'}>{netLabel[status]}</Status></Row>
      <Row label="Buffer" desc={!track ? 'Nothing is playing.' : ahead === null ? `${track.title}: buffer amount not reported.` : `${track.title}: about ${clock(ahead)} buffered ahead.`} />
      <Actions><Action onRun={() => checkNetwork()}>Check connection</Action></Actions>
    </Section>
  )
}
