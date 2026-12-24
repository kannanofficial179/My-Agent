import { beforeEach, describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { dumpAll, getDb, putGame } from '@/db/db'
import type { GameRecord } from '@/db/types'
import type { InfoLine } from '@/engine/uci'
import { useSafety } from '@/browser/safetyState'
import { loadBrowser, setPrefs, useBrowser } from '@/browser/store'
import { adapterFor, adapters, isPrivatePage, languageOf, progressOf, registerAdapter, topicsOf, understand } from './adapters'
import { interests, styleHints } from './adapt'
import { markBoboGame } from './boboGames'
import { allowance, buildStyle, choose, featuresOf, improvements } from './chessStyle'
import { adaptiveFlow, resetLearningTalk } from './flow'
import { findMethods, infer, merge } from './infer'
import { acceptLearning, allowSite, blockSite, browserShown, declineLearning, endSession, exportLearning, forget, forgetBrowsing, judge, loadLearning, ownGames, patchLearning, pauseLearning, saw, setAnalyser, startLearning, state, stopLearning, studyGames, useLearning } from './store'
import type { GameReview, Observation } from './types'

const NOW = Date.parse('2026-12-20T10:00:00'), DAY = 86_400_000
const ob = (o: Partial<Observation> = {}): Observation => ({ kind: 'observation', id: Math.random().toString(36), session: 's1', at: NOW, adapter: 'video', source: 'browser', site: 'youtube.com', url: 'youtube.com/watch', title: 'x', ms: 90_000, signal: 'engaged', topics: ['food'], ...o })
const page = (host: string, title: string, text = '', url = `${host}/a`) => ({ host, url, title, text })
const play = () => ({ text: 'playing', ok: true })
const S = useLearning.getState
beforeEach(async () => { await endSession(); const db = await getDb(); await Promise.all((['behaviour', 'memories', 'games', 'analyses', 'settings'] as const).map((s) => db.clear(s))); localStorage.clear(); resetLearningTalk(); useLearning.setState({ loaded: false, problem: null, asking: null, phase: 'idle' }); useBrowser.setState({ loaded: false }); useSafety.setState({ bobo: 'ready' }); await loadBrowser(); await loadLearning(true) })

describe('adapters', () => {
  it('routes activities and lets new ones be added', () => {
    expect([page('www.instagram.com', 'Reel'), page('www.youtube.com', 'Short', '', 'youtube.com/shorts/1'), page('www.youtube.com', 'V'), page('shop.test', 'Mug', 'Add to cart'), page('www.google.com', 'tea - Google Search'), page('github.com', 'PR'), page('news.test', 'Story', 'x'.repeat(400)), page('a.test', 'Home')].map((p) => adapterFor(p).id)).toEqual(['social', 'social', 'video', 'shopping', 'research', 'productivity', 'reading', 'navigation'])
    expect(adapters()).toHaveLength(9); const was = adapters().find((a) => a.id === 'custom')!; registerAdapter({ ...was, match: (p) => p.host === 'my.test' }, true); expect(adapterFor(page('my.test', '')).id).toBe('custom'); registerAdapter(was)
  })
  it('claims a topic, language or progress only when the page shows it', () => {
    expect(topicsOf(page('a', 'Chicken biryani recipe'))).toEqual(['food']); expect(topicsOf(page('a', 'Hello there'))).toEqual([]); expect(languageOf('இன்று சென்னையில் நல்ல மழை பெய்தது என்று தெரிகிறது')).toBe('Tamil'); expect(languageOf('ok')).toBeUndefined()
    expect(progressOf('3:55 / 4:00')).toBeGreaterThan(.95); expect(progressOf('no player')).toBeNull()
  })
  it('refuses private pages and drops queries', () => {
    for (const h of ['mail.google.com', 'web.whatsapp.com', 'netbank.test', 'accounts.google.com']) expect(isPrivatePage({ host: h, url: h }), h).toBe(true); expect(isPrivatePage({ host: 'instagram.com', url: 'instagram.com/direct/inbox' })).toBe(true)
    const m = { id: '1', session: 's', at: NOW, source: 'browser' as const }; expect(understand(page('mail.google.com', 'x'), 9000, m)).toBeNull(); const o = understand(page('a.test', 'Hi', 'SECRET BODY', 'a.test/p?token=1'), 9000, m)!; expect(o.url).toBe('a.test/p'); expect(JSON.stringify(o)).not.toContain('SECRET')
  })
})

describe('inference', () => {
  it('needs repeated evidence, weighs it, and fades', () => {
    expect(infer([ob(), ob()], NOW)).toEqual([]); const few = infer([ob(), ob(), ob()], NOW)[0], many = infer(Array.from({ length: 12 }, () => ob()), NOW).find((p) => p.attribute === 'topic:food')!
    expect(few).toMatchObject({ value: 'Often stays with it', count: 3, term: 'temporary', origin: 'inferred' }); expect(many.confidence).toBeGreaterThan(few.confidence); expect(many.confidence).toBeLessThan(1)
    expect(infer(Array.from({ length: 12 }, () => ob()), NOW + 90 * DAY).find((p) => p.attribute === 'topic:food')!.confidence).toBeLessThan(many.confidence)
    expect(infer([ob({ signal: 'skipped' }), ob({ signal: 'skipped' }), ob({ signal: 'skipped' })], NOW)[0].value).toBe('Often skips it'); expect(infer([ob(), ob({ signal: 'skipped' }), ob(), ob({ signal: 'skipped' })], NOW).some((p) => p.attribute === 'topic:food')).toBe(false)
  })
  it('is long-term only across separate days and sessions', () => { expect(infer([1, 2, 3].map((d) => ob({ at: NOW - d * DAY, session: `s${d}` })), NOW)[0].term).toBe('long-term') })
  it('keeps the person’s word over new counts', () => { const f = infer([ob(), ob(), ob()], NOW); expect(merge(f, [{ ...f[0], origin: 'rejected' }])[0]).toMatchObject({ origin: 'rejected', confidence: 0 }); expect(merge(f, [{ ...f[0], origin: 'corrected', value: 'Only on Sundays' }])[0].value).toBe('Only on Sundays') })
  it('finds a path walked in three visits, not two', () => {
    const walk = (n: number) => ['a', 'b', 'c'].map((u, i) => ob({ session: `w${n}`, at: NOW + n * DAY + i * 1000, site: 'x.test', url: `x.test/${u}`, title: u })); expect(findMethods([...walk(1), ...walk(2)], [])).toEqual([])
    const m = findMethods([...walk(1), ...walk(2), ...walk(3)], []); expect(m).toHaveLength(1); expect(m[0]).toMatchObject({ seen: 3, status: 'suggested', steps: [{ title: 'a' }, { title: 'b' }, { title: 'c' }] })
  })
})

const SANS = 'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d3 d6 c3 O-O Re1 a6 Bb3 Ba7 h3 h6'.split(' ')
const game = (id: string, o: Partial<GameRecord> = {}): GameRecord => ({ id, createdAt: Date.now(), updatedAt: Date.now(), mode: 'ai', status: 'finished', white: { name: 'You', kind: 'human' }, black: { name: 'SF', kind: 'ai' }, playerColor: 'w', startFen: new Chess().fen(), fen: '', sans: SANS, pgn: '', result: '1-0', reason: 'resignation', rated: true, timeControl: null, clocks: null, durationMs: 1, ...o } as GameRecord)
const side = { accuracy: 80, acpl: 30, counts: {}, blunders: 0, mistakes: 0, inaccuracies: 0, missedWins: 0, phases: { opening: { accuracy: 80, moves: 9 } } }
const review = (id: string, o: Partial<GameReview> = {}): GameReview => ({ kind: 'game', id: `game:${id}`, gameId: id, at: Date.now(), session: 's', features: featuresOf(SANS, 'w', new Chess().fen()), mistakes: [], phases: {}, missedWins: 0, result: 'win', ...o })
const line = (uci: string, cp: number, multipv = 1) => ({ depth: 10, multipv, cp, pv: [uci] }) as unknown as InfoLine

describe('chess: learn, play like me, improve', () => {
  it('measures real moves', () => { expect(featuresOf(SANS, 'w', new Chess().fen())).toMatchObject({ moves: 9, castledAt: 4, first: 'e4', captures: 0 }) })
  it('prefers the person’s own move within the allowance, never beyond it', () => {
    const st = buildStyle([review('1')], [game('1')]), fen = new Chess().fen()
    expect(choose(fen, [line('d2d4', 40), line('e2e4', 30, 2)], st, 12)).toMatchObject({ uci: 'e2e4', learned: true }); expect(choose(fen, [line('d2d4', 300), line('e2e4', -300, 2)], st, 12)!.uci).toBe('d2d4')
  })
  it('avoids a known mistake and always takes a forced mate', () => {
    const fen = new Chess().fen(), st = buildStyle([review('1', { mistakes: [{ fen, uci: 'e2e4', san: 'e4', loss: 20, phase: 'opening' }] })], [game('1')]); const c = choose(fen, [line('d2d4', 40), line('e2e4', 39, 2)], st, 12)!; expect(c.uci).toBe('d2d4'); expect(c.why).toContain('went badly')
    expect(choose(fen, [{ ...line('d2d4', 0), cp: undefined, mate: 2 } as InfoLine, line('e2e4', 39, 2)], st, 12)!.uci).toBe('d2d4')
  })
  it('tightens gradually and names only repeated mistakes', () => { expect(allowance('gradual', 0)).toBe(12); expect(allowance('gradual', 10)).toBe(3); expect(improvements([review('1')])).toEqual([]); expect(improvements([review('1', { missedWins: 1 }), review('2', { missedWins: 1 })])[0].evidence).toContain('2 times in 2 games') })
  it('learns only from games the person played', async () => {
    markBoboGame('bot'); for (const g of [game('mine'), game('bot', { rated: false }), game('short', { sans: ['e4'] }), game('live', { status: 'active' }), game('old', { rated: false, createdAt: 5 })]) await putGame(g)
    expect((await ownGames()).map((g) => g.id)).toEqual(['mine'])
  })
  it('studies games in a session, builds a profile, and stops half-way when told', async () => {
    const seen: string[] = []; setAnalyser(async (g) => { seen.push(g.id); return { depth: 1, moves: [], white: side, black: side } as never }); expect(await startLearning('chess')).toBeNull(); await studyGames([game('a'), game('b')])
    expect(S().reviews).toHaveLength(2); expect(S().preferences.find((p) => p.attribute === 'chess:king')?.value).toBe('Castles early')
    setAnalyser(async (g) => { seen.push(g.id); await endSession(); return { depth: 1, moves: [], white: side, black: side } as never }); await studyGames([game('c'), game('d')]); expect(seen).toEqual(['a', 'b', 'c']); expect(S().reviews).toHaveLength(2)
  })
})

describe('sessions, consent and deletion', () => {
  const read = async (n: number, title = 'Chicken biryani recipe') => { for (let i = 0; i < n; i++) { await saw(page('food.test', `${title} ${i}`, '', `food.test/${i}`), NOW + i * 60_000); } await saw(page('', ''), NOW + n * 60_000) }
  it('observes nothing without a session, while paused, or after a stop', async () => {
    await read(3); expect(S().observations).toHaveLength(0); await startLearning('browser'); await read(3); expect(S().observations).toHaveLength(3); expect(S().phase).toBe('observing')
    await pauseLearning(true); await read(3); expect(S().observations).toHaveLength(3); expect(S().phase).toBe('paused'); await pauseLearning(false); await endSession(); await read(2); expect(S().observations).toHaveLength(3)
  })
  it('Stop All ends learning too', async () => { await startLearning('browser'); useSafety.setState({ stops: useSafety.getState().stops + 1 }); await Promise.resolve(); await new Promise((r) => setTimeout(r, 30)); expect(S().session).toBeNull(); expect(S().phase).toBe('stopped') })
  it('learns from browsing only while the browser is on screen, until switched off', async () => {
    await browserShown(true); expect(S().session).toBeNull(); await acceptLearning('browser', false); expect(S().session).toBeNull(); expect(useBrowser.getState().prefs.learn).toBe(true); await browserShown(true); expect(S().session?.source).toBe('browser'); await read(1); await browserShown(false); expect(S().session).toBeNull(); expect(S().sessions).toHaveLength(1)
    await browserShown(true); await browserShown(false); expect(S().sessions).toHaveLength(1); await browserShown(true); await stopLearning(); await browserShown(true); expect(S().session).toBeNull(); await setPrefs({ learn: true }); useSafety.setState({ bobo: 'disabled' }); await browserShown(true); expect(S().session).toBeNull(); expect(await startLearning('browser')).toContain('switched off')
  })
  it('leaves out a site when asked, and forgets browsing without touching chess', async () => {
    await startLearning('browser'); await blockSite('food.test'); await read(4); expect(S().observations).toHaveLength(0); await allowSite('food.test'); await read(4); expect(S().preferences.length).toBeGreaterThan(0); await state({ adapter: 'gaming', attribute: 'chess:playstyle', label: 'Playing style', value: 'Aggressive' }); await forgetBrowsing(); expect(S().observations).toEqual([]); expect(S().preferences.map((p) => p.adapter)).toEqual(['gaming'])
  })
  it('reads sessions saved by the older version', async () => { await (await getDb()).put('behaviour', { ...ob(), source: 'chrome' } as never); await loadLearning(true); expect(S().observations[0].source).toBe('browser') })
  it('survives a reload, closed, never resumed', async () => { await startLearning('browser'); await read(4); await judge(S().preferences[0].id, 'confirm'); const live = S().session!; await loadLearning(true); expect(S().observations).toHaveLength(4); expect(S().sessions.find((s) => s.id === live.id)?.status).toBe('ended'); expect(S().preferences.some((p) => p.origin === 'confirmed')).toBe(true) })
  it('forgets one session and everything drawn from it; delete all leaves nothing', async () => {
    await startLearning('browser'); await read(4); const id = S().session!.id; expect(S().preferences.length).toBeGreaterThan(0); await forget({ session: id }); expect(S().observations).toEqual([]); expect(S().preferences).toEqual([])
    await state({ adapter: 'video', attribute: 'topic:food', label: 'Interest in food', value: 'Interested' }); expect(await (await getDb()).count('memories')).toBe(1); await forget('all'); expect(await (await getDb()).count('behaviour')).toBe(0); expect(await (await getDb()).count('memories')).toBe(0)
  })
  it('exports for the person but is kept out of the cloud copy', async () => { await state({ adapter: 'video', attribute: 'topic:food', label: 'Interest in food', value: 'Interested' }); expect(JSON.parse(exportLearning()).preferences).toHaveLength(1); expect(JSON.stringify(await dumpAll({ cloud: true }))).not.toContain('"behaviour"') })
  it('changes nothing in Observe only', async () => { await state({ adapter: 'reading', attribute: 'topic:food', label: 'Interest in food', value: 'Interested' }); await state({ adapter: 'navigation', attribute: 'language', label: 'Language', value: 'Tamil' }); expect(interests()).toEqual([]); expect(styleHints()).toBe(''); await patchLearning({ mode: 'assist' }); expect(interests()).toEqual(['food']); expect(styleHints()).toContain('Tamil') })
})

describe('talking to it', () => {
  const f = (t: string) => adaptiveFlow(t, play)
  it('asks for consent before learning', async () => { expect((await f('Learn how I play'))?.text).toContain('approve'); expect(S().asking?.source).toBe('chess'); expect(S().session).toBeNull(); declineLearning(); await f('learn how I browse'); expect(S().asking?.source).toBe('browser') })
  it('is plain about games it cannot touch', async () => { for (const t of ['play free fire like me', 'learn how I play bgmi']) expect((await f(t))?.text, t).toContain('can’t play') })
  it('will not imitate without enough games, then hands over to the real board', async () => { expect(await f('play like me')).toMatchObject({ ok: false }); useLearning.setState({ reviews: ['1', '2', '3'].map((x) => review(x)) }); expect((await f('Play like me'))?.text).toBe('playing') })
  it('handles corrections and follow-ups', async () => { useLearning.setState({ reviews: [review('1', { missedWins: 1 }), review('2', { missedWins: 1 })] }); expect((await f('Improve my gameplay'))?.text).toContain('clearly ahead'); expect((await f('But keep my aggressive style'))?.text).toContain('Aggressive'); expect(S().preferences.find((p) => p.attribute === 'chess:playstyle')?.origin).toBe('confirmed') })
  it('confirms before deleting', async () => { await state({ adapter: 'video', attribute: 'topic:food', label: 'x', value: 'y' }); await f('forget everything you learned about me'); expect(S().preferences).toHaveLength(1); await f('no'); await f('forget everything you learned about me'); await f('yes'); expect(S().preferences).toHaveLength(0) })
  it('pauses, resumes and stops', async () => { await startLearning('browser'); await f('pause learning'); expect(S().session?.status).toBe('paused'); await f('resume learning'); expect(S().session?.status).toBe('learning'); await f('stop the gameplay session'); expect(S().session).toBeNull() })
  it('leaves other requests alone', async () => { for (const t of ['play music', 'delete this note', 'show my notes', 'learn javascript', 'why did you do that', 'i like this', 'stop', 'yes', 'play chess', "don't repeat that"]) expect(await f(t), t).toBeNull() })
})
