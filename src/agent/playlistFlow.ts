/**
 * Bobo's playlist conversation: asking for a film's or composer's songs, and the follow-ups about "this playlist".
 * What is being talked about is kept with the rest of the conversation context, so it survives a refresh.
 */
import type { Playlist, Track } from '@/db/types'
import * as c from '@/music/collections'
import * as lib from '@/music/library'
import { nameKey } from '@/music/catalogue'
import { moodIn, findArtist, ARTISTS, type Role } from '@/music/request'
import { usePlayer } from '@/music/player'
import { loadContext, patchContext } from './context'
import type { Reply } from './dialogue'

type Exec = (action: string, params: unknown, opts?: { source?: 'chat' | 'voice' }) => Promise<Reply>
const say = (text: string, ok = true): Reply => ({ text, ok, source: 'local' })
const FRESH = 12 * 3600_000
/** Names as typed or heard in Tamil, turned into the ones the catalogue uses. */
const TAMIL: [RegExp, string][] = [
  [/ஹாரிஸ்\s*(ஜெயராஜ்)?/g, 'harris jayaraj'], [/(ஏ\.?\s*ஆர்\.?\s*)?ரஹ்மான்/g, 'ar rahman'], [/அனிருத்/g, 'anirudh'], [/(இளையராஜா|இசைஞானி)/g, 'ilaiyaraaja'],
  [/யுவன்(\s*ஷங்கர்\s*ராஜா)?/g, 'yuvan'], [/வித்யாசாகர்/g, 'vidyasagar'], [/தேவா/g, 'deva'], [/பாடல்கள்|பாட்டு/g, 'songs'], [/திரைப்பட|படம்|பட(?=\s)/g, 'movie'], [/போடு/g, 'podu'],
]
const ORDINAL: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, last: -1 }
/** Not a film's name: "play Tamil movie songs" is a language request, "this movie songs" is not a title. */
const NOT_FILM = /^(?:(?:a|an|the|any|some|my|this|that|new|old|latest|good|best|hit|more|tamil|hindi|telugu|malayalam|english|kannada|mass|melody|romantic|love|sad|kuthu)\s*)+$/

export function parseFilmRequest(t: string): { movie: string; play: boolean } | null {
  const m = /^(?:(show|play|open|find|get|create|make|search)(?: me)?(?: for)? )?(?:a |the )?(.+?) (?:movie|film|padam)(?:'s)? (?:songs|soundtrack|playlist|album|paatu|paattu|pattu|padal)(?: playlist)?(?: (podu|venum|kaatu|kaattu|play pannu))?$/.exec(t)
    ?? /^(?:(show|play|open|find|get|create|make)(?: me)? )?(?:the )?(.+?) (?:original )?soundtrack(?: playlist)?$/.exec(t)
    ?? /^(?:(show|play|open|find|get|create|make)(?: me)? )?(?:the )?songs (?:from|of) (?:the )?(?:movie|film) (.+?)()$/.exec(t)
  if (!m || NOT_FILM.test(m[2]) || findArtist(m[2])) return null
  return { movie: m[2], play: m[1] === 'play' || /podu|play/.test(m[3] ?? '') }
}

const artistIn = (t: string) => ARTISTS.find((a) => a.re.test(t))
const play = async (tracks: Track[], index: number) => {
  if (!tracks[index]) return say('This playlist has nothing playable at that position.', false)
  await usePlayer.getState().playTracks(tracks, index)
  return say(`Playing “${tracks[index].title}”.`)
}

function missingLine(p: Playlist) {
  if (!p.expected) return `Nothing is listed as missing from “${p.name}”.`
  const missing = c.missingOf(p)
  return `${missing.length} of ${p.expected.length} in “${p.name}” can’t be played yet${missing.length ? `, including ${missing.slice(0, 3).map((x) => x.title).join(', ')}` : ''}.`
}

export async function playlistFlow(textIn: string, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const t = TAMIL.reduce((x, [re, to]) => x.replace(re, to), textIn.toLowerCase()).replace(/[’‘]/g, "'").replace(/[!?.,]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:hey |ok |okay )?(?:bobo )?(?:can you |could you |please )?/, '')
  const ctx = await loadContext()
  // a pending yes/no gets buttons
  const run = async (action: string, params: unknown) => { const r = await exec(action, params, { source }); return (await loadContext()).offer ? { ...r, chips: ['Yes', 'No'] } : r }

  // answer to "which film did you mean?"
  const choice = ctx.musicChoice
  if (choice && Date.now() - choice.at < 10 * 60_000) {
    const n = /^(?:the )?(first|second|third|fourth|\d)(?: one)?$/.exec(t)?.[1]
    const i = n ? (ORDINAL[n] ?? Number(n)) - 1 : choice.options.findIndex((f) => (f.year && t.includes(String(f.year))) || t === f.page.toLowerCase())
    await patchContext({ musicChoice: undefined })
    const f = choice.options[i]
    if (f) return run('showSoundtrack', { movie: f.title, page: f.page, play: choice.play })
  }

  const film = parseFilmRequest(t)
  if (film) return run('showSoundtrack', film)

  const made = /^(?:create|make|build) (?:me )?(?:a |an )?(.+?) (?:songs? )?(?:playlist|collection)$/.exec(t)
  const maker = made && artistIn(made[1])
  if (made && maker && made[1].replace(maker.re, '').replace(/\b(songs?|new|my)\b/g, '').trim() === '') return run('createArtistPlaylist', { artist: maker.name, role: maker.role })

  // "play Harris songs": the collection that is already organised
  const wants = /^(?:play|put on) (.+?)(?:'s)? (?:songs|hits|collection)$|^(.+?) (?:songs|hits) (?:podu|play pannu)$/.exec(t)
  const star = wants && artistIn(wants[1] ?? wants[2])
  if (wants && star && (wants[1] ?? wants[2]).replace(star.re, '').trim() === '') {
    const mine = (await lib.listPlaylists()).find((x) => x.kind === star.role && x.entity === star.name && x.trackIds.length)
    if (mine) {
      const songs = (await Promise.all(mine.trackIds.map((id) => lib.getTrack(id)))).filter((x): x is Track => !!x)
      await patchContext({ musicList: { playlistId: mine.id, at: Date.now() } })
      await usePlayer.getState().playTracks(songs, 0)
      return say(`Playing your ${mine.name} (${songs.length} song${songs.length === 1 ? '' : 's'}).`)
    }
  }
  // "show Puli songs": only when that film is already one of your soundtracks
  const bare = /^(?:show|open)(?: me)? (.+?) songs$/.exec(t)
  if (bare && !artistIn(bare[1])) {
    const known = (await lib.listPlaylists()).filter((x) => x.kind === 'movie' && nameKey(x.entity ?? '') === nameKey(bare[1]))
    if (known.length === 1) return run('showSoundtrack', { movie: known[0].entity!, page: known[0].wiki })
  }

  // "fetch the missing songs in Vanakkam Chennai" / "how many are missing from Puli"
  const named = /^(?:(fetch|find|get|add|search(?: for)?)(?: me)?(?: the)? (?:remaining|missing|unavailable|rest of the)(?: \w+)?(?: songs?| tracks?)?|(how many)(?: songs?| tracks?)?(?: are)?(?: still)? (?:missing|unavailable|not available)) (?:in|for|from|of) (?:the )?(.+?)(?: playlist| soundtrack| movie| film)?$/.exec(t)
  if (named && !/^(?:this|that|it|playlist)$/.test(named[3])) {
    const want = nameKey(named[3])
    const lists = (await lib.listPlaylists()).filter((x) => x.expected)
    const exact = lists.filter((x) => nameKey(x.entity ?? '') === want || nameKey(x.name) === want)
    const found = exact.length ? exact : lists.filter((x) => nameKey(x.name).includes(want))
    if (found.length > 1) return say(`I have ${found.length} playlists like that: ${found.slice(0, 4).map((x) => x.name).join(', ')}. Which one?`, false)
    if (!found.length) return say(`I have no soundtrack playlist called “${named[3]}”.`, false)
    await patchContext({ musicList: { playlistId: found[0].id, at: Date.now() }, offer: undefined })
    return named[2] ? say(missingLine(found[0])) : run('addMissingTracks', { id: found[0].id })
  }

  const list = ctx.musicList && Date.now() - ctx.musicList.at < FRESH ? ctx.musicList : undefined
  if (!list) return null
  const p: Playlist | undefined = await lib.getPlaylist(list.playlistId)
  if (!p || /\bqueue\b/.test(t)) return null
  const tracks = (await Promise.all(p.trackIds.map((id) => lib.getTrack(id)))).filter((x): x is Track => !!x)
  const touch = () => patchContext({ musicList: { playlistId: p.id, at: Date.now() } })
  const artist = p.kind === 'composer' || p.kind === 'singer' ? { artist: p.entity!, role: p.kind as Role } : p.composer ? { artist: p.composer.split(',')[0], role: 'composer' as Role } : null

  if (/^how many (?:songs?|tracks?)(?: are there| does it have)?(?: in (?:this|the|that) playlist| in it)?$|^how many$/.test(t)) { await touch(); return say(`“${p.name}”: ${c.summary(p)}.`) }
  if (/^(?:try (?:to )?)?(?:add|find|get|fetch|search(?: for)?|finding|fetching|adding|searching(?: for)?)(?: me)?(?: the)? (?:remaining|missing|unavailable|other|rest)(?: \w+)?(?: songs?| tracks?)?(?: again)?$|^(?:try|fetch|search) again$|^(?:make it complete|complete (?:it|this|the playlist|this playlist))$|^add the rest$/.test(t)) {
    await patchContext({ offer: undefined })
    return p.expected ? run('addMissingTracks', { id: p.id }) : say(`“${p.name}” has no official track list to complete. Say “add more songs” to extend it.`)
  }
  if (/^play (?:this|the|that) (?:playlist|collection|soundtrack)$|^play (?:it )?from (?:the )?(?:beginning|start)$/.test(t)) { await touch(); return play(tracks, 0) }
  if (/^how many (?:songs |tracks )?(?:are )?(?:still )?(?:missing|not available|unavailable)$/.test(t)) {
    await touch()
    return say(missingLine(p))
  }
  if (/^(?:find|get) (?:them|those)$|^add (?:all|them|those)(?: of them)?$/.test(t)) { await patchContext({ offer: undefined }); return run('addMissingTracks', { id: p.id }) }
  if (/^(?:play |show )?(?:more |some )?(?:old|older)(?: ones| songs| hits)$/.test(t) && p.expected) {
    await touch()
    const old = new Set(p.expected.filter((e) => e.trackId && e.year && e.year < 2010).map((e) => e.trackId))
    const songs = tracks.filter((x) => old.has(x.id))
    if (!songs.length) return say(`I have no playable songs from before 2010 in “${p.name}” yet.`, false)
    await usePlayer.getState().playTracks(songs, 0)
    return say(`Playing ${songs.length} song${songs.length === 1 ? '' : 's'} from before 2010 in “${p.name}”.`)
  }
  const also = /^add (.+?) (?:also|too|as well)$/.exec(t)
  const other = also && artistIn(also[1])
  if (also && other && also[1].replace(other.re, '').trim() === '') {
    const question = `Add ${other.name} songs into “${p.name}”? Say yes, or no to open the ${other.name} collection instead.`
    await patchContext({ offer: { action: 'createArtistPlaylist', params: { artist: other.name, role: other.role, more: true, into: p.id }, text: question, otherwise: { action: 'createArtistPlaylist', params: { artist: other.name, role: other.role } } } })
    return { ...say(question), chips: ['Yes', 'No'] }
  }

  const nth = /^play (?:the )?(first|second|third|fourth|fifth|sixth|last) (?:one|song|track)$/.exec(t)
  if (nth) { await touch(); const n = ORDINAL[nth[1]]; return play(tracks, n < 0 ? tracks.length - 1 : n - 1) }

  const remove = /^remove (?:the )?(first|second|third|fourth|fifth|sixth|last|this|current) (?:song|track|one)(?: from (?:this|the) playlist)?$/.exec(t)
  if (remove) {
    const cur = usePlayer.getState().current()
    const target = remove[1] === 'this' || remove[1] === 'current' ? tracks.find((x) => x.id === cur?.id) : tracks[ORDINAL[remove[1]] < 0 ? tracks.length - 1 : ORDINAL[remove[1]] - 1]
    if (!target) return say(`I’m not sure which song you mean in “${p.name}”.`, false)
    await lib.removeFromPlaylist(p.id, target.id); await touch()
    return say(`Removed “${target.title}” from “${p.name}”. The song stays in your library.`)
  }

  if (/^(?:show|list)(?: me)?(?: all)?(?: his| her| their| the)?(?: movie| film)? (?:songs|tracks)$/.test(t)) {
    await touch()
    return say(tracks.length ? `“${p.name}”:\n${tracks.slice(0, 20).map((x, i) => `${i + 1}. ${x.title}`).join('\n')}` : `“${p.name}” has no playable songs yet.`)
  }

  // "add more", "find his older songs", "add Anirudh songs also"
  const more = /^(?:add|find|get|show)(?: me)? (?:some )?(more|his|her|their)?\s*(.*?)\s*(songs?|melodies|tracks)(?: also| too| as well| to (?:it|this playlist))?$|^add more$/.exec(t)
  if (more) {
    const named = artistIn(t)
    const extends_ = !!more[1] || /\b(also|too|as well|to it|to this playlist)\b/.test(t) || t === 'add more'
    const who = named ? { artist: named.name, role: named.role } : artist
    const rest = (more[2] ?? '').replace(named?.re ?? /$^/, '').replace(/\b(old|older|latest|new|newer|melody|melodies|romantic|sad|mass|love)\b/g, '').trim()
    if (extends_ && who && !rest) {
      const era = /\bold(er)?\b/.test(t) ? 'old' : /\b(latest|newer|new)\b/.test(t) ? 'latest' : undefined
      const mode = /melodies/.test(t) ? 'melody' : moodIn(t)
      await touch()
      return run('createArtistPlaylist', { ...who, more: true, into: p.id, ...(era ? { era } : {}), ...(mode ? { mode } : {}) })
    }
  }
  return null
}
