import type { NetStatus } from '@/lib/network'
import { usePlayer } from './player'

export const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
export const netLabel: Record<NetStatus, string> = { online: 'Online', limited: 'Poor connection', offline: 'Offline' }
export const CACHE_LIMIT = 'Streamed songs come from an embedded player that does not let this app save or pre-load its audio, so there is no cache size to set and the next song can’t be prepared in advance.'

export const asksStreaming = (text: string) =>
  /\b(buffer(ed|ing)?|streaming cache|music cache|network status|(internet|connection) status)\b|\bwhy (did|has) (my |the )?(music|song) (stop|pause)|\bnext song\b.*\bready\b/i.test(text) && !/\b(remind|note|task|event)\b/i.test(text)

/** Only facts the player and the network check report right now. */
export function streamingReport(net: NetStatus): string {
  const s = usePlayer.getState(); const t = s.current(); const lines = [`Network: ${netLabel[net]}.`]
  if (!t) lines.push('Nothing is in the player.')
  else if (t.kind === 'local') lines.push(`“${t.title}” is a file on this device, so it needs no internet.`)
  else {
    const ahead = s.bufferedAhead()
    lines.push(ahead === null ? `“${t.title}”: the player isn’t reporting how much is buffered.` : `“${t.title}”: about ${clock(ahead)} is buffered ahead.`)
    const next = s.queue[s.index + 1]
    if (next) lines.push(next.kind === 'local' ? `Next, “${next.title}”, is on this device.` : `Next, “${next.title}”, is not buffered.`)
  }
  const stop = s.lastStop
  if (stop) {
    const why = stop.reason === 'network' ? 'the internet dropped and the buffer ran out' : stop.reason === 'interrupted' ? 'the phone or browser paused it (a call, headphones, another app)' : 'the song hit a playback error'
    lines.push(`Last unexpected stop: ${why}, at ${clock(stop.position)} of “${stop.title}”.`)
  }
  lines.push(CACHE_LIMIT)
  return lines.join('\n')
}
