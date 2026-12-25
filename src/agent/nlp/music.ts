import { parseYouTubeUrl } from '@/music/youtube'

export interface MusicCommand { action: string; params: Record<string, unknown> }

const cap = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase())
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
const MUSIC_WORD = /\b(music|songs?|tracks?|tunes?|playlists?|playback)\b/

/** Understands music requests. Returns null when the sentence is not about music so other intents can handle it. */
export function parseMusic(raw: string, now: Date, ctx: { chessActive?: boolean } = {}): MusicCommand | null {
  const text = raw.trim()
  const t = text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/[.!?]+$/, '')

  // ---- a pasted YouTube link
  const url = text.match(/(?:https?:\/\/)?(?:[\w-]+\.)*(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\/[^\s]*/i)?.[0]
  if (url) {
    const pr = parseYouTubeUrl(url)
    if (!pr.ok) return { action: '__invalid', params: { error: pr.error } }
  }
  if (url && parseYouTubeUrl(url).ok) {
    const title = /\b(?:called|titled|named)\s+["“']?([^"”']+?)["”']?$/i.exec(text.replace(url, '').trim())?.[1]
    return { action: 'addYouTubeLink', params: { url, title: title?.trim(), play: /\bplay\b/.test(t) } }
  }
  if (/\b(add|save)\b.*\b(youtube)\b.*\b(link|video|song|track|playlist)\b/.test(t) || /\bsave this (youtube )?(link|video)\b/.test(t)) return { action: '__needUrl', params: {} }

  // ---- transport
  if (/^(please )?(pause|stop)( the| my| this| that)?( current| currently playing| playing)? (music|song|track|playback|playing)\b|^pause (it|this)$/.test(t) && !/\bstop (the )?music\b/.test(t)) return { action: 'pauseMusic', params: {} }
  if (/^(please )?stop( the| my)? (music|playback)\b/.test(t)) return { action: 'stopMusic', params: {} }
  if (/^(please )?(resume|continue|unpause|restart)( the| my)? (music|song|track|playback)\b|^(please )?(un-?pause)\b/.test(t)) return { action: 'resumeMusic', params: {} }
  if (/^(please )?(next|skip)( this| the)?( song| track)?$|\b(next|skip) (song|track)\b|^skip (this|it)\b/.test(t) && (MUSIC_WORD.test(t) || t.split(' ').length <= 3) && !ctx.chessActive) return { action: 'nextTrack', params: {} }
  if (/\b(previous|last|go back a) (song|track)\b|^(play )?(the )?previous\b/.test(t)) return { action: 'previousTrack', params: {} }
  { const m = /\b(?:set |turn )?(?:the )?(?:music )?volume (?:to )?(\d{1,3})\s*%?/.exec(t); if (m && /volume/.test(t)) return { action: 'setMusicVolume', params: { percent: Math.min(100, +m[1]) } } }
  if (/\b(turn|make)( the)?( music)? (it )?(up|louder)\b|\bvolume up\b|\blouder\b/.test(t) && MUSIC_WORD.test(t + ' music')) return { action: 'setMusicVolume', params: { delta: 15 } }
  if (/\b(turn|make)( the)?( music)? (it )?(down|quieter|softer)\b|\bvolume down\b|\bquieter\b/.test(t)) return { action: 'setMusicVolume', params: { delta: -15 } }
  if (/\bwhat('?s| is)( the)?( song| music)? (playing|this|on)\b|\bwhat song is (this|playing)\b|\bnow playing\b/.test(t)) return { action: 'getNowPlaying', params: {} }

  // ---- favourites
  if (/\b(add|save|put)\b.*\b(this|the current|current|that)\b.*\b(song|track|music|one)?\b.*\b(to|in|into) (my )?favou?rites?\b|\b(favou?rite|like|love) this (song|track)\b|\bmark this (song|track) as (a )?favou?rite\b/.test(t)) return { action: 'favouriteCurrentTrack', params: {} }
  { const m = /\b(?:remove|take)\b.*\b(?:this|current) (?:song|track)\b.*\bfavou?rites?\b|\bunfavou?rite this/.exec(t); if (m) return { action: 'favouriteCurrentTrack', params: { value: false } } }
  { const m = /\badd (?:the )?(?:song |track )?(.+?) to (?:my )?favou?rites?\b/.exec(t); if (m && !/^(this|that|it|the current)/.test(m[1])) return { action: 'favouriteCurrentTrack', params: { query: m[1] } } }

  // ---- playlists
  { const m = /\badd (?:this|the current|that)(?: song| track)? to (?:my |the )?(.+?)(?: playlist)?$/.exec(t); if (m && !/favou?rites?/.test(m[1])) return { action: 'addCurrentToPlaylist', params: { playlist: m[1] } } }
  { const m = /\b(?:create|make|build|prepare)\b(?: me)?(?: an?| the| a new)?(?: new)? playlist (?:of|with|for|full of) (.+?) (?:songs|music|tracks)$/.exec(t)
      ?? /\b(?:create|make|build|prepare)\b(?: me)?(?: an?| the)? (.+?) songs playlist$/.exec(t) ?? /^(.+?) songs playlist (?:podu|pannu|ready pannu|create pannu)$/.exec(t)
    if (m) return { action: 'createMusicPlaylist', params: { name: cap(`${m[1].trim()} songs`), of: m[1].trim() } } }
  { const m = /\b(?:create|make|start|build|new)\b(?: me)?(?: an?| my| the| a new)?(?: new)? ?(?:playlist (?:called|named|for|titled)? ?(.+)|(.+?) playlist)/.exec(t)
    if (m && /\bplaylist\b/.test(t) && !/\bplay\b/.test(t.split('playlist')[0])) {
      const name = (m[1] ?? m[2] ?? '').replace(/^(a|an|the|my|new)\s+/g, '').trim()
      if (name) return { action: 'createMusicPlaylist', params: { name: cap(name), withCurrent: /\b(with|add) (this|the current)\b/.test(t), withFavourites: /\bfrom (my )?favou?rites\b|\bwith (my )?favou?rites\b/.test(t) } }
    } }

  // ---- play
  const shuffle = /\bshuffle\b/.test(t) ? true : undefined
  { const m = /\bplay (?:the )?(?:song|track|music) (?:that )?i (?:added|saved|imported|uploaded) (yesterday|today|last week|this week|recently|last)\b|\bplay (?:the )?(?:song|track)(?: that)? i (?:just )?(added|saved)\b/.exec(t)
    if (m) {
      const when = m[1] ?? 'last'; const today = startOfDay(now)
      if (when === 'yesterday') return { action: 'playMusic', params: { mode: 'added', from: today - 86400000, to: today } }
      if (when === 'today') return { action: 'playMusic', params: { mode: 'added', from: today, to: today + 86400000 } }
      if (when === 'last week' || when === 'this week') return { action: 'playMusic', params: { mode: 'added', from: today - 7 * 86400000, to: today + 86400000 } }
      return { action: 'playMusic', params: { mode: 'added' } }
    } }
  if (/\bplay (?:my |the )?(?:recently added|latest|newest|last added)\b/.test(t)) return { action: 'playMusic', params: { mode: 'added' } }
  if (/\bplay (?:my |the |some )?(?:offline|downloaded|local|imported)(?: music| songs| tracks)?\b|\bplay (?:music|songs) (?:that )?(?:works|plays) offline\b/.test(t)) return { action: 'playMusic', params: { mode: 'offline', shuffle } }
  if (/\b(play|put on|start)\b.*\b(my )?favou?rite(s| music| songs| tracks)?\b/.test(t) && !/\bgame\b/.test(t)) return { action: 'playMusic', params: { mode: 'favourites', shuffle } }
  if (/\bplay (?:my |the )?(?:recently played|recent|last played)(?: music| songs| tracks)?\b/.test(t)) return { action: 'playMusic', params: { mode: 'recent' } }
  { const m = /\b(?:play|start|shuffle|put on)(?: my| the)?(?: playlist)? (?:called |named )?(.+?) playlist\b|\b(?:play|start|shuffle) (?:my |the )?playlist (?:called |named )?(.+)$/.exec(t); if (m) return { action: 'playMusic', params: { mode: 'playlist', playlist: (m[1] ?? m[2]).trim(), shuffle } } }
  // "play a song" / "play the song" with no name → the assistant asks which one.
  if (/^(please )?(?:can|could) you (?:please )?(?:play|put on)(?: me)?(?: an?| the| any| one| some)? ?(?:song|track|tune)(?: for me)?(?: please)?$|^(please )?(?:play|put on|start)(?: me)?(?: an?| the| any| one| some)? ?(?:song|track|tune)(?: for me)?(?: please)?$|^(?:i want to|let'?s|let me) (?:listen to|hear) (?:a |some |the )?(?:song|music|something)$/.test(t)) return { action: '__askSong', params: {} }
  { const m = /\bplay (?:the )?(?:song|track) (.+)$/.exec(t); if (m) return { action: 'playMusic', params: { mode: 'search', query: m[1].replace(/^(called|named|titled)\s+/, '') } } }
  { const m = /^(?:please )?(?:play|put on|start)(?: me)?(?: some| a bit of| a little)? (relaxing|relaxed|calm|chill|soothing|peaceful|study|focus|workout|gym|party|sad|happy|romantic|energetic|upbeat|sleep|morning|night|lofi|lo-fi|classical|instrumental|devotional|melody|melodies|love|dance|rock|pop|hip hop|jazz|old|new|tamil|hindi|telugu|malayalam|kannada|english)(?: music| songs?| tracks?| tunes?| playlist)?$/.exec(t)
    if (m) return { action: 'playMusic', params: { mode: 'search', query: m[1] } } }
  if (/^play all( of)?( my)?( music| songs| tracks)?$/.test(t)) return { action: 'playMusic', params: { mode: 'all', shuffle: false } }
  if (/^(please )?(play|put on|start|shuffle)( some| my| the)?( music| songs| tracks| tunes)\b|^play something\b|^shuffle( my)? (music|library|songs)\b/.test(t)) return { action: 'playMusic', params: { mode: 'all', shuffle: shuffle ?? true } }

  if (/\b(open|show|go to|take me to)\b.*\b(music|music library|my songs)\b/.test(t) && MUSIC_WORD.test(t)) return { action: 'navigateTo', params: { path: '/music' } }
  if (/\b(find|search|look for)\b.*\b(song|track|music)\b/.test(t)) { const m = /\b(?:for|called|named)\s+(.+)$/.exec(t); if (m) return { action: 'searchMusic', params: { query: m[1] } } }
  return null
}
