import { parseDj, type DjCommand } from './nlp/musicDj'
import type { Reply } from './dialogue'
import { usePlayer } from '@/music/player'
import { getDj } from '@/music/dj'
import { useRadio } from '@/music/discover'
import { musicSearchFlow } from './musicSearchFlow'
import { parseRequest, type Request } from '@/music/request'
import { trackLanguage } from '@/music/mood'
import { type Mode } from '@/music/mood'

type Exec = (action: string, params: unknown, opts?: { confirmed?: boolean; source?: 'chat' | 'voice' }) => Promise<Reply>
const reply = (text: string, extra: Partial<Reply> = {}): Reply => ({ text, source: 'local', ok: true, ...extra })

const LEAD: Record<Mode, string> = {
  feelgood: 'Super! Un library-la irukkura feel-good songs select panni queue prepare panren.',
  mass: 'Mass-nu match aagura songs mattum queue panniten.',
  melody: 'Melody mode — un library-la irukkura melody songs queue panniten.',
  romantic: 'Library-la irukkura romantic songs queue panren.',
  sad: 'Seri, sad songs queue panren. Konjam heavy-ah irukkalam.',
  relax: 'Relax mode — peaceful-ah irukkura songs queue panren.',
  sleep: 'Sleep mode — calm songs queue panren.',
  workout: 'Workout-ku match aagura songs queue panren.',
  focus: 'Focus mode — distraction illama songs queue panren.',
  party: 'Party songs queue panren.',
  kuthu: 'Kuthu songs queue panren.',
  folk: 'Folk songs queue panren.',
  motivation: 'Motivation songs queue panren.',
  travel: 'Travel mode — payanathukku ethamathiri songs queue panren.',
  devotional: 'Devotional songs queue panren.',
  nostalgia: 'Nostalgia mode — pazhaya songs queue panren.',
  instrumental: 'Instrumental songs queue panren.',
  surprise: 'Surprise! Un library-la irundhu nalla songs select panren.',
}

/** Runs a DJ / queue / sleep-timer request through the real registered actions. The reply only claims what the action verified. */
export async function musicFlow(text: string, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const found = await musicSearchFlow(text, source, exec); if (found) return found
  const r = parseRequest(text)
  if (r) { const out = await runRequest(r, source, exec); if (out) return out }
  const c = parseDj(text); if (!c) return null
  return runDj(c, source, exec)
}

/** Queue requests: "play …" replaces, "add …" appends, "more" and "make it …" build on what is playing now. */
async function runRequest(r: Request, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const p = usePlayer.getState(); const d = getDj()
  const queue = (params: Record<string, unknown>) => exec('generateMusicQueue', params, { source })
  switch (r.kind) {
    case 'play': { const { kind: _, mode, ...w } = r; return queue({ ...w, mode: mode ?? 'surprise' }) }
    case 'add': { const { kind: _, mode, ...w } = r; return queue({ ...w, mode: mode ?? 'surprise', add: true, count: w.count ?? 10 }) }
    case 'more': {
      if (!d && !r.language && !r.artist && !r.mode && !r.genre) return p.queue.length ? reply('Tell me what you want more of — a language, artist or mood.') : null
      const named = !!(r.language || r.artist)
      return queue({ mode: r.mode ?? d?.mode ?? 'surprise', language: r.language ?? (r.artist ? undefined : d?.language), artist: r.artist ?? (r.language ? undefined : d?.artist), genre: r.genre ?? (named ? undefined : d?.genre), count: r.count ?? 10, add: p.queue.length > 0, avoidHeard: !!r.avoidHeard })
    }
    case 'refine': return queue({ mode: r.mode ?? d?.mode ?? 'surprise', language: r.language ?? d?.language, artist: r.artist ?? d?.artist, genre: r.genre ?? d?.genre })
    case 'next': {
      const i = p.queue.findIndex((t, k) => k > p.index && (!r.language || trackLanguage(t) === r.language) && (!r.mode || t.tags?.includes(r.mode)) && !r.artist)
      if (i >= 0) { await p.jumpTo(i); return reply(`Playing: ${usePlayer.getState().current()?.title}.`) }
      const { kind: _, mode, ...w } = r; return queue({ ...w, mode: mode ?? 'surprise', single: true })
    }
    case 'nth': {
      const i = r.n < 0 ? p.queue.length - 1 : r.n - 1
      if (!p.queue[i]) return null
      await p.jumpTo(i); return reply(`Playing: ${p.queue[i].title}.`)
    }
    case 'count': {
      if (!p.queue.length) return reply('The queue is empty.')
      const radio = useRadio.getState().radio
      return reply(`${p.queue.length} song${p.queue.length === 1 ? '' : 's'} in the queue, ${Math.max(0, p.queue.length - p.index - 1)} still to come.${radio?.preparing && radio.queueId === p.queueId ? ' I’m still adding more.' : ''}`)
    }
    case 'shuffle': {
      if (p.queue.length < 2) return reply('There’s nothing to shuffle yet.', { ok: false })
      if (p.shuffle) p.toggleShuffle()
      usePlayer.getState().toggleShuffle(); return reply('Shuffled what’s coming up. The current song keeps playing.')
    }
    case 'resume': return p.queue.length ? exec('resumeMusic', {}, { source }) : null
  }
}

export async function runDj(c: DjCommand, source: 'chat' | 'voice', exec: Exec): Promise<Reply> {
  const th = c.lang === 'thanglish'
  const done = (r: Reply, lead?: string): Reply => (r.ok && lead && th ? { ...r, text: `${lead} ${r.text}` } : r)
  const p = usePlayer.getState()
  switch (c.kind) {
    case 'mood': {
      if (c.add) return exec('generateMusicQueue', { mode: c.mode, language: c.language, count: c.count ?? 5, add: true }, { source })
      const r = await exec('generateMusicQueue', { mode: c.mode, language: c.language, count: c.count, play: c.play, keepCurrent: false, fresh: !!c.fresh }, { source })
      return done(r, LEAD[c.mode])
    }
    case 'boost': {
      if (!getDj() || !p.queue.length) return reply(th ? 'Yaar mood-la innum venum? Mudhalla oru mood sollunga — “mass songs podu” maadhiri.' : 'There’s no music session yet. Tell me a mood first, like “mass songs”.', { chips: ['Mass songs podu', 'Relaxing music'] })
      return exec('setMusicMood', { boost: c.boost }, { source })
    }
    case 'continue': {
      const d = getDj(); if (!d) return reply(th ? 'Edha mood-la continue pannanum? Mood sollunga.' : 'Which mood should I continue? Tell me one first.')
      return exec('generateMusicQueue', { mode: d.mode, language: d.language, artist: d.artist, genre: d.genre, boost: d.boost, count: 10, add: true }, { source })
    }
    case 'block': return exec('blockTrack', {}, { source })
    case 'similar': return exec('playSimilarTracks', {}, { source })
    case 'feedback': return exec('markTrackMood', { verdict: c.verdict, mode: c.mode }, { source })
    case 'history': return exec('playMusic', { mode: 'recent' }, { source })
    case 'sleep': {
      if (c.alsoPlay && !p.current()) { const r = await exec('playMusic', { mode: 'all' }, { source }); if (!r.ok) return r }
      if (c.sleepKind !== 'time') return exec('startSleepTimer', { kind: c.sleepKind }, { source })
      return exec('startSleepTimer', c.atClock ? { kind: 'time', atHour: c.atClock.h, atMinute: c.atClock.m } : { kind: 'time', minutes: c.minutes }, { source })
    }
    case 'sleep_extend': return exec('extendSleepTimer', { minutes: c.minutes }, { source })
    case 'sleep_cancel': return exec('cancelSleepTimer', {}, { source })
    case 'sleep_status': return exec('getPlaybackStatus', {}, { source })
    case 'queue_show': return exec('getUpcomingTracks', { count: 8 }, { source })
    case 'next_info': return exec('getUpcomingTracks', { count: 1 }, { source })
    case 'remove_current': return exec('removeFromQueue', {}, { source })
    case 'repeat': return exec('repeatQueue', { mode: c.mode }, { source })
    case 'skip': return exec('nextTrack', {}, { source })
    case 'stop': return exec('stopMusic', {}, { source })
  }
}
