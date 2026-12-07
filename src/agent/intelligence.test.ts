import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import * as lib from '@/music/library'
import { setBackendFactories, usePlayer } from '@/music/player'
import { findSongs } from '@/music/search'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { acceptToken, patchZoho } from '@/plugins/zoho'
import { dropContextCache, loadContext, patchContext } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import { workflowPreprocess } from './workflow/chat'
import { engine } from './workflow/engine'
import { redact } from './mailText'
import { route } from './pluginFlow'

const NOW = new Date(2026, 11, 7, 10)
const SONGS = [['En Anbe - 4K Video Song | Thiruvilaiyaadal', 'Ayngaran'], ['Poove Sempoove | Paiya Video Song', 'Sony'], ['Adada Mazhaida | Paiya Song', 'Sony'], ['Mehbooba O Mehbooba', 'RD Burman'], ['Kadhalikka Neramillai Title Song', 'Vijay'], ['Kesariya (Hindi)', 'Arijit Singh'], ['Mass Entry Theme', 'Anirudh']]
const say = (t: string) => handleMessage(t, { now: NOW })
const playing = () => usePlayer.getState().current()?.title ?? ''
const online = (v: boolean) => Object.defineProperty(navigator, 'onLine', { value: v, configurable: true })
async function seed() { for (let i = 0; i < SONGS.length; i++) await lib.addYouTubeTrack({ url: `https://youtu.be/aaaaaaaaaa${i}`, title: SONGS[i][0], artist: SONGS[i][1] }) }

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); localStorage.clear(); setPreprocessor(workflowPreprocess)
  await useApp.getState().reload(); await usePA.getState().load(); usePlayer.getState().stop(); online(true)
  setBackendFactories({ youtube: (h) => ({ kind: 'youtube', async load() {}, async play() { h.state('playing') }, pause() {}, seek() {}, setVolume() {}, release() {} }) })
})
afterEach(() => { vi.unstubAllGlobals(); online(true) })

describe('songs by name', () => {
  it.each([
    ['Play Kadhalika Neramillai song.', /Kadhalikka/], ['Play Mehabooba song', /Mehbooba/], ['Play En Anbe', /En Anbe/], ['Play En Anbe song', /En Anbe/],
    ['En Anbe podu', /En Anbe/], ['Play Paiya movie song', /Paiya/], ['play Arijit Singh songs', /Kesariya/], ['play kesar', /Kesariya/],
  ])('%s', async (q, title) => { await seed(); const r = await say(q); expect(r.ok, r.text).toBe(true); expect(playing()).toMatch(title) })
  it('"Paiya paatu podu" lists the Paiya songs to pick from', async () => { await seed(); const r = await say('Paiya paatu podu'); expect(r.text).toMatch(/2 songs irukku/) })
  it('a movie request queues only that movie', async () => { await seed(); await say('Play Paiya movie song'); expect(usePlayer.getState().queue).toHaveLength(2) })
  it('asks when one title fits several songs', async () => { await seed(); const r = await say('play paiya'); expect(r.text).toMatch(/Which one/); await say('2'); expect(playing()).toMatch(/Paiya/) })
  it('a missing song is not invented: offers a YouTube search', async () => { await seed(); const r = await say('Play Vaseegara'); expect(r.ok).toBe(false); expect(r.text).toMatch(/isn’t in your library/); expect(r.cards?.[0].link).toContain('youtube.com/results'); expect(playing()).toBe('') })
  it('offline: no search link, says internet is needed', async () => { await seed(); online(false); const r = await say('Play Vaseegara'); expect(r.cards ?? []).toHaveLength(0); expect(r.text).toMatch(/offline/) })
  it('unrelated words match nothing', async () => { await seed(); expect(findSongs(await lib.listTracks(), 'tower hanoi')).toEqual([]) })
  it('vibe and mass requests make queues', async () => { await seed(); for (const q of ['Play mass songs', 'Enakku vibe songs venum']) expect((await say(q)).text, q).not.toMatch(/didn’t quite|Puriyala/) })
})

describe('playlists and imports', () => {
  it('a playlist of Hindi songs is created with songs in it', async () => { await seed(); const r = await say('Make a playlist of Hindi songs'); expect(r.text).toMatch(/added 1 song/); expect((await lib.listPlaylists())[0]).toMatchObject({ name: 'Hindi Songs' }); expect((await lib.listPlaylists())[0].trackIds).toHaveLength(1) })
  it('with nothing matching, no empty playlist is left', async () => { await seed(); const r = await say('Make a playlist of Telugu songs'); expect(r.ok).toBe(false); expect(await lib.listPlaylists()).toHaveLength(0) })
  it('"what are the 4 songs?" lists the last import', async () => {
    await seed(); const ids = (await lib.listTracks()).slice(0, 2).map((t) => t.id); await patchContext({ lastImport: { added: ids, existing: [] } })
    const r = await say('What are the 4 songs?'); expect(r.text).toMatch(/2 songs newly added/); expect(r.text).not.toMatch(/Wikipedia/)
  })
})

describe('mail', () => {
  it.each([['Any mail from Divya?', 'divya'], ['Anything from Divya', 'divya'], ['From Divya', 'divya']])('%s looks for the sender', (q, from) => { patchZoho({ enabled: true }); expect(route(q)).toMatchObject({ action: 'readMailFrom', params: { from } }) })
  it('today and topic searches are not reminders', () => { expect(route("Today's emails")).toMatchObject({ action: 'searchMail', params: { today: true } }); expect(route('Find emails about website')).toMatchObject({ action: 'searchMail', params: { about: 'website' } }) })
  it('a pending time question does not swallow a mail request', async () => { await say('Naalaikku QMS poganum'); await say('Morning remind pannu'); const r = await say('Any mail from Divya?'); expect(r.text).toMatch(/Zoho/); expect(r.text).not.toMatch(/catch the time/) })
  it('expired sign-in: explains, makes no request, remembers it for retry', async () => {
    acceptToken('t', -10); const f = vi.fn(); vi.stubGlobal('fetch', f)
    const r = await say('Any mail from Divya?'); expect(r.text).toMatch(/expired.*Settings → Plugins/); expect(f).not.toHaveBeenCalled(); expect((await loadContext()).pendingMail?.action).toBe('readMailFrom')
  })
  it('explains the last mail in Thanglish', async () => {
    await patchContext({ lastMail: { from: 'Divya', subject: 'Website review', body: 'Hi. Please review the website before Friday and confirm.', at: 0, attachments: [] } })
    const r = await say('Thanglish la explain pannu'); expect(r.text).toMatch(/Divya anuppina mail/); expect(r.text).toMatch(/review the website/)
  })
  it('hides codes and passwords', () => { expect(redact('Your OTP is 482913. password: hunter2')).not.toMatch(/482913|hunter2/) })
})

describe('automation, search and capabilities', () => {
  it('schedules dark and light mode daily, updates without duplicating, cancels', async () => {
    const before = useApp.getState().settings.theme
    await say('Every evening enable dark mode'); await say('Every morning enable light mode'); await say('Every day at 7 pm switch to dark mode')
    const all = await engine.list(); expect(all).toHaveLength(2); expect(all.find((w) => w.source === 'theme:dark')?.trigger).toMatchObject({ time: '19:00' }); expect(useApp.getState().settings.theme).toBe(before)
    await say('Cancel dark mode automation'); expect((await engine.list()).map((w) => w.source)).toEqual(['theme:light'])
  })
  it('"Sleep time" is about the sleep timer, not a game', async () => { const r = await say('Sleep time'); expect(`${r.text} ${JSON.stringify(r.cards ?? [])}`).not.toMatch(/Hanoi/) })
  it('answers capability questions without a web search', async () => { const r = await say('Can you play songs?'); expect(r.text).toMatch(/library/); expect(r.text).not.toMatch(/Wikipedia/) })
})
