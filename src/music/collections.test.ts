import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { dropContextCache } from '@/agent/context'
import { handleMessage, setPreprocessor } from '@/agent/dialogue'
import { parseFilmRequest } from '@/agent/playlistFlow'
import * as lib from './library'
import * as c from './collections'
import { usePlayer } from './player'
import { parseSoundtrack } from './soundtrack'

const SONGS = ['Yaendi Yaendi', 'Jingiliya', 'Puli Puli', 'Mannavanae Mannavanae', 'Sottavaala']
const WIKI = `{{Infobox film\n| name = Puli\n| music = [[Devi Sri Prasad]]\n| country = India\n}}\n==Soundtrack==\n{{Track listing\n| extra_column = Singer(s)\n${SONGS.map((s, i) => `| title${i + 1} = ${s}\n| extra${i + 1} = [[Singer ${i + 1}]]\n| length${i + 1} = 4:0${i}`).join('\n')}\n}}`

/** Which songs have an upload YouTube will let us embed. */
let uploads: string[] = []
let films: { title: string; description: string }[] = []
let broken: 'quota' | 'network' | null = null
const video = (id: string, title: string, description = '') => ({ id, snippet: { title, channelTitle: 'Label', description, tags: [] }, contentDetails: { duration: 'PT4M5S' }, status: { embeddable: true } })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
let catalogue: ReturnType<typeof video>[] = []

function net(input: RequestInfo | URL) {
  const u = new URL(String(input))
  if (broken === 'network') return Promise.reject(new TypeError('offline'))
  if (u.hostname === 'en.wikipedia.org') {
    const q = u.searchParams
    if (q.get('prop') === 'revisions') return Promise.resolve(json({ query: { pages: q.get('titles')!.split('|').map((t) => ({ title: t, revisions: [{ slots: { main: { content: WIKI } } }] })) } }))
    if (q.get('generator') === 'search') return Promise.resolve(json({ query: { pages: films.map((f, i) => ({ ...f, index: i })) } }))
    if (q.get('action') === 'parse') return Promise.resolve(json({ parse: { wikitext: WIKI } }))
    return Promise.resolve(json({ query: { pages: [{}] } }))          // no free picture
  }
  if (u.hostname === 'www.googleapis.com') {
    if (broken === 'quota') return Promise.resolve(json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403))
    if (u.pathname.endsWith('/search')) {
      const wanted = u.searchParams.get('q')!.toLowerCase()
      catalogue = uploads.filter((s) => wanted.includes(s.toLowerCase())).map((s) => video(`v-${s.replace(/\s/g, '')}`, `${s} Video Song | Puli`, 'Music: Devi Sri Prasad'))
      if (/harris/.test(wanted)) catalogue = [video('h1', 'Vaseegara Video Song', 'Music: Harris Jayaraj'), video('h2', 'Munbe Vaa Video Song Harris Jayaraj', 'Music: A. R. Rahman\nSingers: Harris Jayaraj')]
      return Promise.resolve(json({ items: catalogue.map((v) => ({ id: { videoId: v.id } })) }))
    }
    return Promise.resolve(json({ items: catalogue }))
  }
  return Promise.resolve(json({}))
}

const local = (id: string, title: string) => lib.putTrack({ id, kind: 'youtube', title, album: 'Puli', ytVideoId: id, url: `https://youtu.be/${id}`, addedAt: Date.now(), favourite: false, playCount: 0 })
const say = async (t: string) => (await handleMessage(t)).text
const playlist = async () => (await lib.listPlaylists())[0]

beforeEach(async () => {
  vi.restoreAllMocks(); vi.stubGlobal('fetch', vi.fn(net))
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); setPreprocessor(null); window.location.hash = '#/'; localStorage.clear()
  localStorage.setItem('gm-yt-key', JSON.stringify('test'))
  await useApp.getState().reload(); await usePA.getState().load()
  await useApp.getState().patchSettings({ agentAutoFetch: true })
  films = [{ title: 'Puli (2015 film)', description: '2015 Indian Tamil-language film' }]; uploads = [...SONGS]; broken = null
  for (const [i, s] of SONGS.slice(0, 3).entries()) await local(`loc${i}`, `${s} - Puli`)
})

describe('film soundtracks', () => {
  it('reads the track table and composer', () => {
    const r = parseSoundtrack(WIKI)
    expect(r.composer).toBe('Devi Sri Prasad'); expect(r.songs.map((s) => s.title)).toEqual(SONGS); expect(r.songs[0]).toMatchObject({ singers: 'Singer 1', durationMs: 240000 })
  })
  it('tells a film request from a song or artist request', () => {
    expect(parseFilmRequest('show me puli movie songs')).toEqual({ movie: 'puli', play: false })
    for (const t of ['play tamil movie songs', 'play harris jayaraj songs', 'play vaseegara song']) expect(parseFilmRequest(t), t).toBeNull()
  })
  it('keeps identified and playable apart, and changes nothing without a yes', async () => {
    expect(await say('Show Puli movie songs')).toMatch(/5 soundtrack tracks identified, 3 available to play, 2 not available.*remaining 2/)
    expect((await playlist()).trackIds).toEqual(['loc0', 'loc1', 'loc2'])
    await say('no')
    expect((await playlist()).trackIds).toHaveLength(3)
    expect(await say('Show Puli movie songs')).not.toMatch(/Should I search/)      // not asked again
    expect(await lib.listPlaylists()).toHaveLength(1)
  })
  it('adds the missing songs in track order after a yes', async () => {
    await say('Show Puli movie songs')
    expect(await say('yes')).toMatch(/Added “Mannavanae Mannavanae”, “Sottavaala”/)
    const p = await playlist(); expect(p.trackIds).toHaveLength(5); expect(c.missingOf(p)).toEqual([])
    expect(p.trackIds.slice(3)).toEqual(p.expected!.slice(3).map((e) => e.trackId))
  })
  it('adds what exists and says why the rest could not be added', async () => {
    uploads = ['Mannavanae Mannavanae']
    await say('Show Puli movie songs'); const r = await say('yes')
    expect(r).toMatch(/Added “Mannavanae/); expect(r).toMatch(/couldn’t add “Sottavaala”/)
    expect((await playlist()).trackIds).toHaveLength(4)
  })
  it('follows the conversation, also after a refresh', async () => {
    await say('Show Puli movie songs')
    await closeDb(); dropContextCache()
    expect(await say('How many songs?')).toMatch(/3 available/)
    expect(await say('add the remaining two')).toMatch(/Added/)
    expect(await say('remove the last song')).toMatch(/Removed “Sottavaala/)
    const play = vi.spyOn(usePlayer.getState(), 'playTracks').mockResolvedValue(undefined)
    expect(await say('play the third one')).toMatch(/Puli Puli/)
    expect(play).toHaveBeenCalledWith(expect.any(Array), 2)
  })
  it('asks which film when the name is shared', async () => {
    films = [{ title: 'Puli (2015 film)', description: '2015 Tamil film' }, { title: 'Puli (1985 film)', description: '1985 Tamil film' }]
    expect(await say('Show Puli movie songs')).toMatch(/Which one did you mean/)
    expect(await lib.listPlaylists()).toEqual([])
    expect(await say('2015')).toMatch(/5 soundtrack tracks/)
  })
  it('reports quota and network failures without pretending', async () => {
    await say('Show Puli movie songs'); broken = 'quota'
    expect(await say('yes')).toMatch(/added nothing.*quota/is)
    expect((await playlist()).trackIds).toHaveLength(3)
    broken = 'network'
    expect(await say('Show Vip movie songs')).toMatch(/couldn’t reach Wikipedia/)
  })
})

describe('composer collections', () => {
  it('counts a composer’s songs, not songs they only sang, and never repeats one', async () => {
    await say('Create a Harris Jayaraj playlist')
    let p = await playlist()
    expect(p).toMatchObject({ kind: 'composer', entity: 'Harris Jayaraj' }); expect(p.trackIds).toHaveLength(1)
    expect((await lib.getTrack(p.trackIds[0]))?.title).toMatch(/Vaseegara/)
    await say('add more songs'); p = await playlist()
    expect(p.trackIds).toHaveLength(1); expect(await lib.listPlaylists()).toHaveLength(1)
    // the cover falls back to the song's own picture when no free image exists
    expect(p.art?.url).toContain('i.ytimg.com'); expect(p.art?.license).toBeUndefined()
  })
  it('keeps singers and composers apart for saved songs', () => {
    const t = { id: '1', kind: 'local' as const, title: 'x', artist: 'Sid Sriram', composer: 'D. Imman', addedAt: 0, favourite: false, playCount: 0 }
    expect(c.creditedTo(t, 'Sid Sriram', 'singer')).toBe(true); expect(c.creditedTo(t, 'Sid Sriram', 'composer')).toBe(false); expect(c.creditedTo(t, 'D. Imman', 'composer')).toBe(true)
  })
})
