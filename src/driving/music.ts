/** Starts what the person chose for driving, through Bobo's own music actions and the app's one player. Returns why it didn't, or ''. */
import { usePlayer } from '@/music/player'
import type { DrivePrefs } from './prefs'

export async function startMusic(p: Pick<DrivePrefs, 'playlist' | 'mood'>, fresh = false): Promise<string> {
  const s = usePlayer.getState()
  if (!fresh && s.status === 'playing') return ''
  if (!fresh && s.queue[s.index]) { await s.toggle(); return '' }                    // go on with what was playing before
  const { exec } = await import('@/agent/dialogue')
  if (p.playlist) {
    const list = await (await import('@/music/library')).getPlaylist(p.playlist)
    if (list) { const r = await exec('playMusic', { mode: 'playlist', playlist: list.name }); return usePlayer.getState().status === 'idle' ? r.text : '' }
    if (!p.mood) return 'That playlist isn’t in your library any more.'
  }
  if (!p.mood) return ''
  const r = await exec('generateMusicQueue', { mode: p.mood, play: true })
  return usePlayer.getState().status === 'idle' ? r.text : ''
}
