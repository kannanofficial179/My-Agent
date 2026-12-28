import { useVideo } from './player'
import { hasList } from './listed'
import { usePlayer } from '@/music/player'
import { sheetVideo } from './sheets'

export interface StreamCommand { action: string; params: Record<string, unknown> }
const cmd = (action: string, params: Record<string, unknown> = {}): StreamCommand => ({ action, params })
/** Whether "this video" can only mean one in Streaming: it is open, or its menu or details are on screen. */
export const aboutVideo = () => !!(useVideo.getState().video || sheetVideo())
const THIS = '(?:this|that|the current|the)', FILM = '(?:video|movie|film|episode|padam)'
/** "Save this video to my cloud", while a video of Streaming is meant. Without one it stays a question for Cloud. */
export function parseVideoToCloud(raw: string): StreamCommand | null {
  const t = raw.toLowerCase().replace(/[.!?,]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:hey |ok |okay )?(?:bobo )?(?:can you |could you |please |pls )?/, '')
  return aboutVideo() && new RegExp(`^(?:save|upload|send|put|add|back ?up|store) ${THIS} ${FILM}(?: file)? (?:to|in|into|on) (?:my |the )?(?:hobbay )?cloud(?: storage)?$`).test(t) ? cmd('saveStreamingVideoToCloud') : null
}
const NUM: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 }

/** English, Thanglish and Tamil requests about videos. Anything that could mean music is left alone. */
export function parseStreaming(textIn: string): StreamCommand | null {
  const url = /https?:\/\/\S*(?:youtube\.com|youtu\.be)\S*/i.exec(textIn)?.[0]
  const t = textIn.toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/[.!?,]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:hey |ok |okay )?(?:bobo )?(?:can you |could you |please |pls )?/, '')
  if (!t || /\b(remind|reminder|note|task|every|songs?|music|paatu|paattu|pattu|bgm)\b|பாட்டு|பாடல்/.test(t)) return null
  const video = useVideo.getState(); const open = !!video.video
  const type = /\bserials?\b|சீரியல்/.test(t) ? 'serial' : /\bmovies?\b|\bfilm\b|\bpadam\b|படம்/.test(t) ? 'movie' : undefined
  if (url) return /\b(video|streaming|movies?|serials?|padam)\b/.test(t) ? cmd('addYouTubeVideo', { url, category: type }) : null

  // copies on this device
  if (new RegExp(`^download ${THIS} ${FILM}(?: to (?:my |this |the )?(?:device|phone|computer|laptop))?$|^(?:save|keep) ${THIS} ${FILM} (?:offline|for offline|(?:to|on) (?:my |this )?(?:device|phone|computer|laptop))$|^(?:indha|intha) ${FILM} (?:ah |a )?download (?:pannu|panu)$`).test(t)) return cmd('downloadStreamingVideo')
  const fetchOne = /^download (?:the |my )?(?:video|movie|film|episode) (?:called |named )?(.+)$/.exec(t); if (fetchOne) return cmd('downloadStreamingVideo', { query: fetchOne[1] })
  if (/^(?:show|open|see|list|go to)(?: me)? (?:my |the |all )*(?:downloaded|offline) (?:videos?|movies?|films?|serials?)$|^(?:show|open)(?: me)? (?:my |the )?video downloads$|^(?:which|what) (?:videos?|movies?) (?:are|have i) downloaded$/.test(t)) return cmd('showDownloadedVideos', { category: type })
  if (/^(?:play|watch) (?:my |the |all )*(?:downloaded|offline) (?:videos?|movies?|films?|serials?)$/.test(t)) return cmd('playDownloadedVideos')
  if (/^(?:delete|remove) (?:this|the|that|my) (?:downloaded|offline) (?:copy|video|movie)$|^(?:delete|remove) (?:the |this )?download(?:ed copy)?(?: of this (?:video|movie))?$/.test(t)) return cmd('deleteDownloadedCopy')
  const drop = /^(?:delete|remove) (?:the )?(?:downloaded|offline) copy of (.+)$/.exec(t); if (drop) return cmd('deleteDownloadedCopy', { query: drop[1] })
  if (/^how much (?:storage|space)(?: space)? (?:is |do i have |have i )?(?:still )?(?:remaining|left|free|available)(?: for (?:videos|downloads|movies))?$|^(?:storage|space) (?:left|remaining)$/.test(t)) return cmd('getStreamingStorage')
  if (/^(?:open|show|go to)(?: me)? my list$/.test(t)) return cmd('openStreaming', { tab: 'mylist' })
  if (open) {
    const watching = video.status === 'playing' || video.status === 'buffering'
    if (/^(pause|stop|nirutthu|niruthu)$/.test(t) && watching) return cmd('pauseStreamingVideo')
    const jump = /^(?:go |skip |seek )?(forward|ahead|back|backward|rewind)(?: by)? (\d+) ?(second|sec|minute|min)/.exec(t)
    if (jump) return cmd('seekStreamingVideo', { by: (/back|rewind/.test(jump[1]) ? -1 : 1) * Number(jump[2]) * (jump[3].startsWith('min') ? 60 : 1) })
  }
  if (/\bpause\b.*\b(video|movie|serial|padam)\b|\b(video|padam)\b.*\b(pause pannu|nirutthu|niruthu)\b/.test(t)) return cmd('pauseStreamingVideo')
  if (/\b(close|stop)\b.*\bvideo\b/.test(t)) return cmd('stopStreamingVideo')
  if (/\bnext episode\b|\badutha episode\b|அடுத்த எபிசோட்/.test(t)) return cmd('playNextEpisode')
  const nth = /^play (?:the )?(first|second|third|fourth|fifth) (?:one|video|movie|episode)$/.exec(t)
  // "the first one" means a video only while a video list is the latest one; otherwise it is about the music queue.
  if (nth && (!/ one$/.test(t) || hasList() || !usePlayer.getState().queue.length)) return cmd('playStreamingVideo', { number: NUM[nth[1]] })
  const add = /^(?:add|save|put) (?:this|that|the current)(?: video| movie| one)? (?:to|in|into) (?:my |the )?(.+?)(?: collection| playlist)?$/.exec(t)
  if (add && (open || type || /video/.test(t))) { const name = add[1]; return cmd('addVideoToCollection', /^(movies?|serials?)$/.test(name) ? { type: name.startsWith('movie') ? 'movie' : 'serial' } : { collection: name }) }
  if (/\bhow (much|far)\b.*\b(video|movie|serial|episode)\b.*\b(watch|watched|seen)\b/.test(t)) return cmd('getVideoProgress')
  if (/\blast (watched|seen) (video|movie|serial|one)\b|\blast watched\b|\bkadaisi(?:ya)? (paatha|patha) (video|padam|serial)\b/.test(t)) return /^(what|which|enna)/.test(t) ? cmd('getLastWatchedVideo') : cmd('playLastWatchedVideo', { category: type })
  if (/^(?:play|open|watch) (?:the |my )?last video$/.test(t)) return cmd('playLastWatchedVideo')
  if (/\bwhere i (stopped|left off)\b|\b(continue|resume) that video\b/.test(t)) return cmd('resumeStreamingVideo')
  if (/\bcontinue watching\b|\b(continue|resume)\b.*\b(video|movie|serial|padam)\b|\bgo back to the (movie|video|serial)\b|\b(video|padam|serial)\b.*\bvitta idathula\b/.test(t)) return cmd('continueWatching', { category: type })
  if (/\bwatch history\b|\brecently watched\b/.test(t)) return cmd('getWatchHistory')
  const made = /^(?:create|make|new) (?:a )?(?:video )?collection (?:called |named )?(.+)$/.exec(t)
  if (made) return cmd('createVideoCollection', { name: made[1] })
  const mine = /^(?:play|open|watch) (?:my |the )?(watch later|favou?rite videos?)$/.exec(t)
  if (mine) return cmd('playCollection', { name: mine[1].startsWith('watch') ? 'Watch Later' : 'Favourite Videos' })
  if (open && /^(?:play )?(?:the )?next video$/.test(t)) return cmd('playNextEpisode')
  const look = /^search (?:youtube |streaming )?(?:for )?(.+ (?:scenes?|clips?|comedy))$/.exec(t)
  if (look) return cmd('findStreamingVideos', { query: look[1] })
  if (/\bvideo collections\b/.test(t)) return cmd('getVideoCollections')
  if (/\b(video|movie|serial) playlists?\b/.test(t)) return cmd('openStreaming', { tab: type === 'movie' ? 'movies' : type === 'serial' ? 'serials' : 'playlists' })
  if (/^(open|show|go to) (?:the |my )?(streaming|videos?|video (player|library))( page)?$|^streaming (open pannu|po)$|\bmy videos\b/.test(t)) return cmd('openStreaming')
  if (/^(open|show)(?: me)? (?:my )?(serials?|movies?)(?: list)?$|^(?:en )?(serials?|movies?|padam) (kaatu|kaattu|kaami|open pannu)$/.test(t)) return cmd('openStreaming', { tab: type === 'serial' ? 'serials' : 'movies' })
  const named = /^(?:play|watch|open) (?:the )?(video|movie|serial) (.+)$/.exec(t)
  if (named) return named[1] === 'serial' ? cmd('playCollection', { name: named[2], type: 'serial' }) : cmd('playStreamingVideo', { query: named[2] })
  // "play Bachelor movie", "Bachelor padam podu", "play Tamil movies": a search whose results are shown, not auto-played
  const asked = /^(?:play|watch|search(?: for)?|find|show(?: me)?|put on) (?:the |a |some )?(.+?) (movies?|films?|padam|serials?|videos?|trailer|episodes?)$/.exec(t)
    ?? /^(.+?) (movies?|film|padam|serial|video|trailer|படம்|சீரியல்) (?:podu|poadu|play(?: pannu| panu)?|paakanum|paaka venum|venum|போடு)$/.exec(t)
  if (asked && !/^(my|the|this|that|last|a|an|saved|recent|en)$/.test(asked[1])) {
    const word = asked[2]
    return cmd('findStreamingVideos', { query: `${asked[1]} ${/padam|படம்/.test(word) ? 'movie' : /சீரியல்/.test(word) ? 'serial' : word}`, category: type })
  }
  return null
}
