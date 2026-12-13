/**
 * "This", "here", "it": turns them into real stored records using what is on screen, then runs the ordinary validated actions.
 * Order of preference: a name you said → what you selected → the page you are on → what was last talked about. When that still
 * leaves more than one answer, it asks.
 */
import type { Playlist } from '@/db/types'
import * as lib from '@/music/library'
import { usePlayer } from '@/music/player'
import { ARTISTS, findArtist } from '@/music/request'
import { bestSongs } from '@/music/search'
import { nameKey } from '@/music/catalogue'
import { searchTracks } from '@/music/library'
import { usePA } from '@/pa/store'
import { loadContext, patchContext, type AgentContext } from '../context'
import type { Reply } from '../dialogue'
import { go } from '../nav'
import type { PageContext } from './context'
import { lifeFlow } from './life'
import { peopleFlow } from './people'
import { studioFlow } from './studio'
import { brainFlow } from './brain'
import { guidanceAnswer, guidanceFlow, researchFlow } from './guidance'

type Exec = (action: string, params: unknown, opts?: { source?: 'chat' | 'voice' }) => Promise<Reply>
const say = (text: string, ok = true, extra: Partial<Reply> = {}): Reply => ({ text, ok, source: 'local', ...extra })
const FRESH = 30 * 60_000

const normal = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[!?,]+/g, ' ').replace(/\.+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/^(?:hey |ok |okay )?(?:bobo )?(?:can you |could you |please |pls )?/, '').replace(/ please$/, '')
  // Thanglish: "intha playlist la APT add pannu" reads as "add APT to this playlist"
  .replace(/\b(?:intha|indha)[ -]playlist(?:[ -](?:la|le|il|ku|kku))?\b/g, 'this playlist').replace(/\b(?:inga|ingu)\b/g, 'here').replace(/\b(?:idha|itha|idhai)\b/g, 'this')
  .replace(/^(this playlist|here) (.+?) add (?:pannu|panni|pannunga)$/, 'add $2 to this playlist').replace(/^(.+?) (this playlist|here) add (?:pannu|panni|pannunga)$/, 'add $1 to this playlist')
  .replace(/^(.+?) (add|remove|play) (?:pannu|panni|pannunga)$/, '$2 $1')

const TO_HERE = String.raw`(?:(?:to|into|in) (?:this|the current|that) (?:playlist|collection|list)|(?:to |in )?here|to (?:it|this))`
/** A kind of music, not a name. */
const KIND = /^(?:(?:new|old|latest|good|best|some|any|my|these|this|that|tamil|hindi|telugu|malayalam|english|kannada|mass|melody|melodies|romantic|love|sad|happy|kuthu|similar|favou?rite) ?)+$/
const POINTER = /^(?:this|that|it|the (?:selected|current)(?: one)?)(?: song| track| video| one)?$/
const NOT_MUSIC = /\b(remind|reminder|tasks?|notes?|calendar|queue|favou?rites?|video|movie playlist)\b/

const remember = (action: string, params: Record<string, unknown>, key: 'playlistId' | 'collectionId') => patchContext({ lastPageAction: { action, params, key, at: Date.now() } })

/** The playlist meant by "this": the one on screen; otherwise the one just talked about. */
async function thisPlaylist(page: PageContext, ctx: AgentContext) {
  const id = page.entity?.type === 'playlist' ? page.entity.id : ctx.musicList && Date.now() - ctx.musicList.at < FRESH ? ctx.musicList.playlistId : undefined
  return id ? lib.getPlaylist(id) : undefined
}
async function namedPlaylist(name: string) {
  const all = await lib.listPlaylists(); const n = name.trim()
  const exact = all.filter((p) => p.name.toLowerCase() === n)
  return exact.length ? exact : all.filter((p) => p.name.toLowerCase().includes(n))
}
const whichPlaylist = () => say('Which playlist? Open it, or tell me its name.', false)

/** The song meant by "this song": picked on screen, else the one playing; "it" can also be the one last talked about. */
async function thisSong(page: PageContext, ctx: AgentContext, word: string) {
  if (page.selectedEntity?.type === 'song') return lib.getTrack(page.selectedEntity.id)
  if (word.startsWith('it') && ctx.lastTrack) return lib.getTrack(ctx.lastTrack.id)
  const playing = usePlayer.getState().current()
  return playing ? lib.getTrack(playing.id) : undefined
}

// ---------------------------------------------------------------- answers to a question this flow asked
const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 }
/** "2", "1 and 2", "first one", "both", "all" → positions in the list (from 0). Empty when it isn't a choice by number. */
function picks(t: string, size: number): number[] {
  const s = t.replace(/^(?:add |the )?(?:numbers? )?/, '').replace(/ (?:one|ones|songs?)$/, '')
  if (/^(?:all|all of them|them all|ellam)$/.test(s)) return Array.from({ length: size }, (_, i) => i)
  if (/^both(?: of them)?$/.test(s)) return size === 2 ? [0, 1] : []
  const words = s.split(/\s*(?:\band\b|\bum\b|&|\+)\s*|\s+/).filter(Boolean)
  const n = words.map((w) => ORDINALS[w] ?? (/^\d$/.test(w) ? Number(w) : 0))
  return n.length && n.every((x) => x > 0) ? [...new Set(n.map((x) => x - 1))] : []
}

async function answer(t: string, ctx: AgentContext, run: (a: string, p: unknown) => Promise<Reply>, original: string): Promise<Reply | null> {
  const ask = ctx.pageAsk
  if (!ask) return null
  if (Date.now() - ask.at > FRESH) { await patchContext({ pageAsk: undefined }); return null }
  if (/^(?:no|cancel|never ?mind|stop|forget it|vendam|venam)$/.test(t)) { await patchContext({ pageAsk: undefined }); return say('Okay, nothing changed.') }
  const picked = picks(t, ask.kind === 'song' || ask.kind === 'task' ? ask.ids.length : 0)
  const at = picked.length === 1 ? picked[0] : -1
  /** Runs one step per chosen number and reports each. */
  const each = async (action: string, params: unknown[]) => {
    const done: Reply[] = []
    for (const x of params) done.push(await run(action, x))
    return done.length === 1 ? done[0] : say(done.map((r) => r.text).join('\n'), done.every((r) => r.ok !== false), { source: 'app' })
  }
  if (ask.kind === 'note') {
    await patchContext({ pageAsk: undefined })
    return run('updateNote', { id: ask.noteId, append: original.trim() })
  }
  if (ask.kind === 'meaning') {
    const film = /^(?:the )?(?:film|movie|padam)(?: songs)?$/.test(t)
    if (!film && !/^(?:the |that )?(?:song|one song)$/.test(t)) return null
    await patchContext({ pageAsk: undefined })
    return run(film ? 'addSoundtrackToPlaylist' : 'addSongToPlaylist', film ? { playlistId: ask.playlistId, movie: ask.query } : { playlistId: ask.playlistId, query: ask.query })
  }
  if (ask.kind === 'song') {
    const options = (await Promise.all(ask.ids.map((id) => lib.getTrack(id)))).filter((x) => !!x)
    const byName = searchTracks(options, t.replace(/^(?:add )?(?:the )?/, '').replace(/ (?:one|song|version)$/, ''))
    const chosen = picked.length ? picked.map((i) => ask.ids[i]).filter(Boolean) : byName.length === 1 ? [byName[0].id] : []
    if (!chosen.length) return null                                        // something else: the question stays open
    await patchContext({ pageAsk: undefined })
    return each('addSongToPlaylist', chosen.map((trackId) => ({ playlistId: ask.playlistId, trackId })))
  }
  if (ask.kind === 'film') {
    const f = at >= 0 ? ask.films[at] : ask.films.find((x) => (x.year && t.includes(String(x.year))) || x.page.toLowerCase() === t)
    if (!f) return null
    await patchContext({ pageAsk: undefined })
    return run('addSoundtrackToPlaylist', { playlistId: ask.playlistId, movie: f.title, page: f.page })
  }
  if (ask.kind === 'task') {
    const byName = usePA.getState().tasks.filter((x) => ask.ids.includes(x.id) && x.title.toLowerCase().includes(t))
    const chosen = picked.length ? picked.map((i) => ask.ids[i]).filter(Boolean) : byName.length === 1 ? [byName[0].id] : []
    if (!chosen.length) return null
    await patchContext({ pageAsk: undefined })
    return each('completeTask', chosen.map((id) => ({ id })))
  }
  return null
}

// ---------------------------------------------------------------- notes
const VAGUE = /^(?:(?:today'?s|the|my|these|some)? ?)?(?:meeting )?(?:points?|notes?|text|something|this|more|details)$/
async function notes(t: string, original: string, page: PageContext, run: (a: string, p: unknown) => Promise<Reply>): Promise<Reply | null> {
  const note = page.entity?.type === 'note' ? usePA.getState().notes.find((n) => n.id === page.entity!.id) : undefined
  if (!note) return null
  const name = note.title || 'Untitled'
  const typed = /^\s*(?:please )?(?:add|append|write)\s*(?:here|to (?:this note|this|it))?\s*:\s*([\s\S]+)$/i.exec(original)
  const add = typed ?? /^\s*(?:please )?(?:add|append|write)\s+([\s\S]+?)\s+(?:here|(?:to|in|into) (?:this note|this|it|the note))[.!]?\s*$/i.exec(original)
  if (add) {
    const text = add[1].trim()
    if (!VAGUE.test(text.toLowerCase())) return run('updateNote', { id: note.id, append: text })
    await patchContext({ pageAsk: { kind: 'note', noteId: note.id, at: Date.now() } })
    return say(`What should I add to “${name}”?`, true, { chips: ['Cancel'] })
  }
  const rename = /^\s*(?:rename (?:this(?: note)?|it) (?:to|as)|change (?:the )?title to)\s+(.+?)[.!]?\s*$/i.exec(original)
  if (rename) return run('updateNote', { id: note.id, title: rename[1] })
  if (/^(?:delete|remove) (?:this(?: note)?|it)$/.test(t)) return run('deleteNote', { id: note.id })          // asks for confirmation itself
  return null
}

// ---------------------------------------------------------------- tasks
async function tasks(t: string, page: PageContext, ctx: AgentContext, run: (a: string, p: unknown) => Promise<Reply>): Promise<Reply | null> {
  const all = usePA.getState().tasks
  const selected = page.selectedEntity?.type === 'task' ? all.find((x) => x.id === page.selectedEntity!.id) : undefined
  const done = /^(?:mark (?:this|it|that)(?: task| one)? (?:as )?(?:done|complete|completed|finished)|(?:complete|finish|tick off) (?:this|that)(?: task| one)?|(?:this|this task) is (?:done|finished|complete))$/.test(t)
  if (done && (page.module === 'tasks' || selected)) {
    if (selected) return run('completeTask', { id: selected.id })
    const last = all.find((x) => x.id === ctx.lastTask?.id && !x.done)
    if (last) return run('completeTask', { id: last.id })
    const open = all.filter((x) => !x.done)
    if (open.length === 1) return run('completeTask', { id: open[0].id })
    if (!open.length) return say('You have no open task.')
    const shown = open.slice(0, 5)
    await patchContext({ pageAsk: { kind: 'task', ids: shown.map((x) => x.id), at: Date.now() } })
    return say(`Which task?\n${shown.map((x, i) => `${i + 1}. ${x.title}`).join('\n')}`)
  }
  if (!selected) return null
  const rename = /^(?:rename (?:this|it)(?: task)? (?:to|as)|change (?:this|it)(?: task)? to) (.+)$/.exec(t)
  if (rename) return run('updateTask', { id: selected.id, title: rename[1] })
  return null
}

// ---------------------------------------------------------------- videos
async function videos(t: string, page: PageContext, run: (a: string, p: unknown) => Promise<Reply>): Promise<Reply | null> {
  const col = page.entity?.type === 'collection' ? page.entity : undefined
  const video = page.selectedEntity?.type === 'video' ? page.selectedEntity : undefined
  if (!col) return null
  if (new RegExp(`^(?:add|save|put) (?:this|that|it|the current)(?: video| movie| one)?(?: ${TO_HERE})?$`).test(t) && / (?:here|this|it)\b/.test(t)) {
    if (!video) return say(`Open the video you want in “${col.name}” first.`, false)
    await remember('addVideoToCollection', { collectionId: col.id, videoId: video.id }, 'collectionId')
    return run('addVideoToCollection', { collectionId: col.id, videoId: video.id })
  }
  if (/^remove (?:this|that|it)(?: video| one)?(?: from (?:here|this(?: playlist| collection)?|it))?$/.test(t)) {
    return video ? run('removeVideoFromCollection', { collectionId: col.id, videoId: video.id }) : say('Open the video you want removed first.', false)
  }
  if (/^play (?:this|the current)(?: playlist| collection)?$|^play it$/.test(t)) return run('playCollection', { collectionId: col.id })
  return null
}

// ---------------------------------------------------------------- songs that fit a playlist
async function fill(p: Playlist, run: (a: string, p: unknown) => Promise<Reply>): Promise<Reply> {
  if (p.kind === 'movie' && p.expected) return run('addMissingTracks', { id: p.id })
  if ((p.kind === 'composer' || p.kind === 'singer') && p.entity) return run('createArtistPlaylist', { artist: p.entity, role: p.kind, more: true, into: p.id })
  const name = p.name.replace(/[-–—]?\s*original soundtrack/i, ' ').replace(/\b(?:songs?|playlist|movie|film|padam|hits|mix|collection)\b/gi, ' ').replace(/\s+/g, ' ').trim()
  const star = ARTISTS.find((a) => a.re.test(name) && !name.replace(a.re, '').trim())
  if (star) return run('createArtistPlaylist', { artist: star.name, role: star.role, more: true, into: p.id })
  if (!name || KIND.test(name.toLowerCase())) return say(`The name “${p.name}” doesn’t tell me which songs fit. Name a film, singer or song.`, false)
  // otherwise the name is read as a film's; go straight ahead only when something saved backs that up
  const lists = await lib.listPlaylists()
  const inside = (await Promise.all(p.trackIds.map((id) => lib.getTrack(id)))).filter((x) => !!x)
  const params = { playlistId: p.id, movie: name }
  await remember('addSoundtrackToPlaylist', params, 'playlistId')
  if (lists.some((x) => x.kind === 'movie' && nameKey(x.entity ?? '') === nameKey(name)) || bestSongs(inside, name).length) return run('addSoundtrackToPlaylist', params)
  const question = `Is “${name}” a film? Add its songs to “${p.name}”?`
  await patchContext({ offer: { action: 'addSoundtrackToPlaylist', params, text: question } })
  return say(question, true, { chips: ['Yes', 'No'] })
}

// ---------------------------------------------------------------- music
async function music(said_: string, page: PageContext, ctx: AgentContext, run: (a: string, p: unknown) => Promise<Reply>): Promise<Reply | null> {
  const onPlaylist = page.entity?.type === 'playlist'
  const added = ctx.lastAdded && Date.now() - ctx.lastAdded.at < FRESH ? ctx.lastAdded : undefined
  // carrying on: "also X", "and X", "add X too", "add it again"
  let t = added && onPlaylist ? said_.replace(/^(?:and|also) (?:add )?/, 'add ') : said_
  if (t.startsWith('add ')) t = t.replace(/ (?:also|too|as well|again|back)$/, '')

  // ---- about what was just added
  if (added && /^(?:what|which)(?: songs?| tracks?)? (?:did you|have you) (?:just )?add(?:ed)?(?: now| just now)?$|^enna add (?:panna|panninga|pannirukka)$/.test(t)) {
    const [p, songs] = await Promise.all([lib.getPlaylist(added.playlistId), Promise.all(added.ids.map((id) => lib.getTrack(id)))])
    return say(`I added to “${p?.name ?? 'that playlist'}”:\n${songs.filter((x) => !!x).map((x, i) => `${i + 1}. ${x.title}`).join('\n')}`)
  }
  if (added && /^(?:remove (?:them|those|the ones you added|what you added)|undo (?:that|it|this))$/.test(t) && (!onPlaylist || page.entity!.id === added.playlistId)) {
    const done: Reply[] = []
    for (const trackId of added.ids) done.push(await run('removeSongFromPlaylist', { playlistId: added.playlistId, trackId }))
    await patchContext({ lastAdded: undefined })
    return say(done.map((r) => r.text).join('\n'), done.every((r) => r.ok !== false), { source: 'app' })
  }
  const refers = new RegExp(`(?:${TO_HERE}|\\bthis playlist\\b|\\bfrom (?:here|this|it)\\b)$`).test(t)

  if (/^(?:show|what is|how much is|tell me)?(?: me)? ?(?:(?:this|the) month'?s )?(?:my )?(?:music )?listening (?:time|history)(?: (?:this|for this) month)?$/.test(t) && /month/.test(t)) return run('getMonthlyPlays', {})

  // ---- "create a similar playlist"
  const similar = /^(?:create|make|build) (?:me )?(?:a )?(?:similar playlist|playlist (?:like|similar to) this(?: one| playlist)?)(?: (?:called|named) (.+))?$/.exec(t)
  if (similar) { const p = await thisPlaylist(page, ctx); return p ? run('createSimilarPlaylist', { playlistId: p.id, name: similar[1] }) : whichPlaylist() }

  // ---- "play this", "shuffle this playlist"
  const play = /^(play|shuffle) (this|it|the current)( playlist| song| track| one)?$/.exec(t)
  if (play && (onPlaylist || page.selectedEntity?.type === 'song')) {
    const song = page.selectedEntity?.type === 'song' && play[3] !== ' playlist' && play[1] === 'play' ? page.selectedEntity : undefined
    if (song && !onPlaylist) return run('playMusic', { mode: 'search', query: song.name })
    const p = await thisPlaylist(page, ctx)
    return p ? run('playPlaylist', { playlistId: p.id, shuffle: play[1] === 'shuffle', trackId: song && p.trackIds.includes(song.id) ? song.id : undefined }) : whichPlaylist()
  }

  // ---- "remove this song", "remove X from here"
  const remove = /^remove (.+?)(?: (?:from (?:here|this|it|this playlist|the playlist)))?$/.exec(t)
  if (remove && (onPlaylist || refers) && !NOT_MUSIC.test(t)) {
    const what = remove[1].replace(/^the /, '')
    // "remove the second song" is the playlist conversation's own
    if (/^(?:first|second|third|fourth|fifth|sixth|last) /.test(what)) return null
    if (!POINTER.test(what) && !refers) return null
    const p = onPlaylist ? await lib.getPlaylist(page.entity!.id) : await thisPlaylist(page, ctx)
    if (!p) return whichPlaylist()
    const inside = (await Promise.all(p.trackIds.map((id) => lib.getTrack(id)))).filter((x) => !!x)
    let target
    if (POINTER.test(what)) {
      const playing = usePlayer.getState().current()
      const recent = what === 'it' && added?.playlistId === p.id ? added.ids.filter((id) => p.trackIds.includes(id)) : []
      if (recent.length > 1 && page.selectedEntity?.type !== 'song') return say(`I just added ${recent.length} songs. Name one, or say “remove them”.`, false)
      const picked = page.selectedEntity?.type === 'song' ? page.selectedEntity.id : recent[0] ?? playing?.id
      target = inside.find((x) => x.id === picked)
    } else {
      const hits = searchTracks(inside, what.replace(/ (?:song|track)$/, ''))
      if (hits.length > 1) return say(`Several songs in “${p.name}” match: ${hits.slice(0, 4).map((x) => `“${x.title}”`).join(', ')}. Which one?`, false)
      target = hits[0]
    }
    return target ? run('removeSongFromPlaylist', { playlistId: p.id, trackId: target.id }) : say(`Which song in “${p.name}”? Name it, or open its menu first.`, false)
  }

  // ---- "add apt songs", "add related songs", "fill this playlist": songs that fit it, judged by what the playlist is
  const fits = new RegExp(`^(?:add (?:the |some |all )?(?:(?:apt|related|suitable|matching|relevant|correct|right|proper|its) (?:songs|tracks)(?: (?:${TO_HERE}|for (?:this|the) (?:playlist|one)))?|(?:songs|tracks) ${TO_HERE})|fill (?:up )?(?:this|the) playlist)$`).test(t)
  const moreOfPlain = new RegExp(`^(?:add more(?: songs)?|add the rest|(?:add|fetch|find|get)(?: me)?(?: the)? (?:remaining|missing|other)(?: songs?| tracks?)?)(?: ${TO_HERE})?$`).test(t)
  if ((fits || moreOfPlain) && (onPlaylist || refers)) {
    const p = await thisPlaylist(page, ctx)
    if (!p) return whichPlaylist()
    if (moreOfPlain && p.kind) return null                       // a collection already knows how to grow
    return fill(p, run)
  }

  if (!/^add /.test(t) || NOT_MUSIC.test(t)) return null

  // ---- "add Paiyaa movie songs to this playlist"
  const film = new RegExp(`^add (?:all )?(?:the )?(?:songs (?:from|of) )?(.+?) (?:(?:movie|film|padam)(?:'s)? (?:songs?|soundtrack)|soundtrack)(?: ${TO_HERE})?$`).exec(t)
  if (film && (onPlaylist || refers) && !findArtist(film[1]) && !/^(?:more|the|this|that|some)$/.test(film[1])) {
    const p = await thisPlaylist(page, ctx)
    if (!p) return whichPlaylist()
    await remember('addSoundtrackToPlaylist', { playlistId: p.id, movie: film[1] }, 'playlistId')
    return run('addSoundtrackToPlaylist', { playlistId: p.id, movie: film[1] })
  }

  // ---- "add APT to this playlist", "add it here", "add APT song", "add APT to my Drive playlist"
  const here = new RegExp(`^add (.+?) ${TO_HERE}$`).exec(t)
  const named = !here ? /^add (.+?) (?:to|into) (?:my |the )?(.+?) playlist$/.exec(t) : null
  const bare = !here && !named && onPlaylist ? /^add (.+?) (?:songs?|tracks?)$/.exec(t) : null
  // "add Munbe Vaa" with a playlist open: only when that really is a saved song's name, so other things you add aren't taken
  let plain: string | undefined
  if (!here && !named && !bare && onPlaylist) {
    const x = /^add (.+)$/.exec(t)?.[1]
    if (x && !/ (?:to|in|into|on|at|for) /.test(x) && (POINTER.test(x) || bestSongs(await lib.listTracks(), x).length)) plain = x
  }
  const said = (here ?? named)?.[1] ?? (bare ? `${bare[1]} ${t.endsWith('s') ? 'songs' : 'song'}` : plain)
  const plural = /(?:songs|tracks)$/.test(said ?? '')
  const what = said?.replace(/^(?:all )?(?:the |a )?(?:song )?/, '').replace(/ (?:songs?|tracks?)$/, '').trim()
  if (!what) return null
  // "add more songs", "add Anirudh songs also", "add the remaining ones" belong to the playlist conversation
  if (/\b(more|remaining|missing|rest|all|them|those|songs|tracks|also|too)\b/.test(what)) return null
  if (plural && (findArtist(what) || KIND.test(what))) return null
  let target
  if (named) {
    const hits = await namedPlaylist(named[2])
    if (!hits.length) return POINTER.test(what) ? null : say(`I have no playlist called “${named[2]}”.`, false)
    if (hits.length > 1) return say(`Which one: ${hits.slice(0, 4).map((x) => x.name).join(', ')}?`, false)
    target = hits[0]
  } else target = await thisPlaylist(page, ctx)
  if (!target) return whichPlaylist()
  if (POINTER.test(what)) {
    const song = await thisSong(page, ctx, what)
    if (!song) return say('Which song? Name it, or play or select it first.', false)
    await remember('addSongToPlaylist', { playlistId: target.id, trackId: song.id }, 'playlistId')
    return run('addSongToPlaylist', { playlistId: target.id, trackId: song.id })
  }
  // "apt songs" may be one song's name or a film's: a saved soundtrack or a saved title settles it, otherwise ask
  if (plural) {
    const film = (await lib.listPlaylists()).some((p) => p.kind === 'movie' && nameKey(p.entity ?? '') === nameKey(what))
    if (film) {
      await remember('addSoundtrackToPlaylist', { playlistId: target.id, movie: what }, 'playlistId')
      return run('addSoundtrackToPlaylist', { playlistId: target.id, movie: what })
    }
    if (!bestSongs(await lib.listTracks(), what).length) {
      await patchContext({ pageAsk: { kind: 'meaning', playlistId: target.id, query: what, at: Date.now() } })
      return say(`Do you mean the song “${what}”, or the songs from a film called “${what}”?`, true, { chips: ['The song', 'The film'] })
    }
  }
  await remember('addSongToPlaylist', { playlistId: target.id, query: what }, 'playlistId')
  return run('addSongToPlaylist', { playlistId: target.id, query: what })
}

/** Actions after which "play it" means the song just handled. */
const ABOUT_A_SONG = new Set(['addYouTubeLink', 'addSongToPlaylist', 'addSoundtrackToPlaylist', 'addCurrentToPlaylist', 'favouriteCurrentTrack', 'addToFavourites'])

export async function pageFlow(text: string, page: PageContext, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const t = normal(text)
  if (!t) return null
  const ctx = await loadContext()
  const run = async (action: string, params: unknown) => { const r = await exec(action, params, { source }); return (await loadContext()).offer ? { ...r, chips: ['Yes', 'No'] } : r }

  { const g = await guidanceAnswer(t, run); if (g) return g }
  { const b = await brainFlow(t, run); if (b) return b }

  // a new command beats an open question; a plain reply answers it
  if (ctx.pageAsk && (ctx.pageAsk.kind === 'note' ? !/^(?:open|go to|show|play|remind)\b/.test(t) : true)) { const r = await answer(t, ctx, run, text); if (r) return r }

  // "play it" straight after saving or adding a song: that song, on any screen
  const last = ctx.lastDone
  const nothingOpen = !page.entity && !page.selectedEntity
  if (last && ABOUT_A_SONG.has(last.action) && Date.now() - last.at < FRESH && (/^(?:now )?play (?:it|that|them|adha|that song|the song|that one)(?: now)?$/.test(t) || (nothingOpen && /^play this(?: song)?$/.test(t)))) {
    const ids = ctx.lastTrack ? [ctx.lastTrack.id] : last.action === 'addYouTubeLink' ? [...(ctx.lastImport?.added ?? []), ...(ctx.lastImport?.existing ?? [])] : ctx.lastAdded?.ids ?? []
    if (ids.length) return run('playMusic', { mode: 'ids', ids, shuffle: false })
  }

  if (/^(?:do|add) the same(?: thing)?(?: (?:here|to this|to this one|to this playlist))?$/.test(t)) {
    const last = ctx.lastPageAction
    const target = page.entity && page.entity.type === (last?.key === 'collectionId' ? 'collection' : 'playlist') ? page.entity.id : undefined
    if (!last || Date.now() - last.at > FRESH) return say('There is nothing recent for me to repeat.', false)
    if (!target) return say(`Open the ${last.key === 'collectionId' ? 'video playlist' : 'playlist'} you want it done to.`, false)
    return run(last.action, { ...last.params, [last.key]: target })
  }

  if (page.module === 'home' && /^show (?:me )?(?:my )?(?:pending |open )?tasks$/.test(t)) { await go('/tasks'); return run('searchTasks', { filter: 'pending' }) }

  return (await lifeFlow(t, page, run)) ?? (await guidanceFlow(t, page, run)) ?? (await researchFlow(t, page, run)) ?? (await peopleFlow(t, page, run)) ?? (await studioFlow(t, page, run)) ?? (await notes(t, text, page, run)) ?? (await tasks(t, page, ctx, run)) ?? (await videos(t, page, run)) ?? (await music(t, page, ctx, run))
}
