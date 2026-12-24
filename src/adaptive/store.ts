/**
 * UniversalObservationEngine + BehaviourProfileService. Observes only during a session the person started, only on what they approved:
 * pages opened in Hobbay's browser, and Hobbay's own saved chess games.
 * Nothing watches in the background, and a refresh ends the session.
 */
import { create } from 'zustand'
import { bus } from '@/agent/bus'
import { putMemory } from '@/agent/memory'
import { useSafety } from '@/browser/safetyState'
import { activeTab, cached, entryOf, setPrefs, useBrowser } from '@/browser/store'
import { hostOf } from '@/browser/url'
import { getAnalysis, getDb, getGame, getSettingsRaw, listGames, putAnalysis, saveSettingsRaw } from '@/db/db'
import type { GameRecord } from '@/db/types'
import { getAnalysisEngine } from '@/engine/browser'
import { analyzeGame, type GameAnalysis } from '@/lib/analysis'
import { useAuth } from '@/lib/auth'
import { newId } from '@/lib/game'
import { adapterFor, isPrivatePage, progressOf, understand, type Glimpse } from './adapters'
import { boboGames } from './boboGames'
import { chessPreferences, featuresOf, type Growth } from './chessStyle'
import { findMethods, infer, merge } from './infer'
import type { AdapterId, BehaviourRow, GameReview, LearnSession, Method, Mode, Observation, Preference, Source } from './types'

/** What the engine is really doing right now. The animation follows this and nothing else. */
export type Phase = 'idle' | 'observing' | 'analysing' | 'learning' | 'paused' | 'stopped'
interface Settings { mode: Mode; growth: Growth; consentAt: number | null; blocked: string[]; playedLikeMe: number }
const DEFAULTS: Settings = { mode: 'observe', growth: 'preserve', consentAt: null, blocked: [], playedLikeMe: 0 }
interface State {
  loaded: boolean; settings: Settings
  observations: Observation[]; preferences: Preference[]; sessions: LearnSession[]; methods: Method[]; reviews: GameReview[]
  session: LearnSession | null; phase: Phase
  now: { title: string; site: string; adapter: AdapterId } | null
  /** Real work only: games analysed out of games to analyse. */
  progress: { done: number; total: number; what: string } | null
  problem: string | null
  /** The consent dialog, and what it is for. */ asking: { source: Source } | null
}
export const useLearning = create<State>(() => ({ loaded: false, settings: DEFAULTS, observations: [], preferences: [], sessions: [], methods: [], reviews: [], session: null, phase: 'idle', now: null, progress: null, problem: null, asking: null }))
const get = useLearning.getState, set = useLearning.setState
const KEY = 'adaptiveLearning', MAX = 3000, KEEP = 120 * 86_400_000
const owner = () => useAuth.getState().user?.uid
const mine = (r: BehaviourRow) => (r.owner ?? undefined) === owner()
const stamp = <T extends BehaviourRow>(r: T): T => (owner() ? { ...r, owner: owner() } : r)
const put = async (...rows: BehaviourRow[]) => { const tx = (await getDb()).transaction('behaviour', 'readwrite'); for (const r of rows) void tx.store.put(stamp(r)); await tx.done }
const drop = async (ids: string[]) => { const tx = (await getDb()).transaction('behaviour', 'readwrite'); for (const i of ids) void tx.store.delete(i); await tx.done }
// two accounts on one device must never overwrite each other's rows
const scoped = (id: string) => (owner() ? `${owner()}|${id}` : id)
const plain = (id: string) => id.slice(id.indexOf('|') + 1)

let loadedFor: string | undefined | null = null
export async function loadLearning(force = false) {
  if (get().loaded && loadedFor === owner() && !force) return
  const who = owner(); if (get().session && loadedFor !== who) await endSession('The account changed')
  const all = (await (await getDb()).getAll('behaviour')).filter(mine).map((r) => ('source' in r && r.source !== 'chess' ? { ...r, source: 'browser' as const } : r)), raw = (await getSettingsRaw())[KEY] as Record<string, Settings> | undefined, old = all.filter((r) => r.kind === 'observation' && Date.now() - r.at > KEEP).map((r) => r.id)
  if (old.length) await drop(old)
  const pick = <K extends BehaviourRow['kind']>(k: K) => all.filter((r) => r.kind === k && !old.includes(r.id)) as Extract<BehaviourRow, { kind: K }>[]
  // a session cut off by a refresh is closed, never resumed
  const sessions = pick('session').map((s) => (s.status === 'ended' ? s : { ...s, status: 'ended' as const, endedAt: s.endedAt ?? Date.now(), why: 'Hobbay was closed or refreshed' })); if (sessions.some((s, i) => s !== pick('session')[i])) await put(...sessions)
  loadedFor = who
  set({ loaded: true, settings: { ...DEFAULTS, ...raw?.[who ?? 'local'] }, observations: pick('observation').sort((a, b) => a.at - b.at), preferences: pick('preference').map((p) => ({ ...p, id: plain(p.id) })), sessions: sessions.sort((a, b) => b.startedAt - a.startedAt), methods: pick('method').map((m) => ({ ...m, id: plain(m.id) })), reviews: pick('game').map((g) => ({ ...g, id: plain(g.id) })) })
}
export async function patchLearning(p: Partial<Settings>) { set({ settings: { ...get().settings, ...p } }); const raw = ((await getSettingsRaw())[KEY] as Record<string, Settings>) ?? {}; await saveSettingsRaw({ [KEY]: { ...raw, [owner() ?? 'local']: get().settings } }) }

/** Rebuilds the profile from stored facts. */
async function relearn() {
  const s = get(), kept = s.preferences.filter((p) => p.origin !== 'inferred')
  const preferences = merge([...infer(s.observations), ...chessPreferences(s.reviews)], kept), methods = [...findMethods(s.observations, s.methods), ...s.methods.filter((m) => m.status !== 'suggested')].filter((m, i, a) => a.findIndex((x) => x.id === m.id) === i)
  const gone = [...s.preferences.filter((p) => !preferences.some((x) => x.id === p.id)), ...s.methods.filter((m) => !methods.some((x) => x.id === m.id))]
  set({ preferences, methods }); await drop(gone.map((x) => scoped(x.id))); await put(...preferences.map((p) => ({ ...p, id: scoped(p.id) })), ...methods.map((m) => ({ ...m, id: scoped(m.id) })))
}

// ---------- observing
let look: { page: Glimpse; since: number; best: number | null } | null = null, offs: (() => void)[] = [], stopAnalysis: { cancelled: boolean } | null = null
const learnable = (site: string) => { const st = get().settings; return !st.blocked.some((b) => site === b || site.endsWith(`.${b}`)) }
const same = (a: Glimpse, b: Glimpse) => a.host === b.host && a.url.replace(/[?#].*$/, '') === b.url.replace(/[?#].*$/, '') && a.title === b.title
async function leave(now = Date.now()) {
  const l = look, s = get().session; look = null; if (!l || !s) return
  const o = understand(l.page, now - l.since, { id: newId(), session: s.id, at: l.since, source: s.source, owner: owner() }, l.best); if (!o) return
  const observations = [...get().observations, o].slice(-MAX), session = { ...s, observed: s.observed + 1 }
  set({ observations, session, phase: 'learning' }); await put(o, session); await relearn()
  if (get().session?.status === 'learning') set({ phase: 'observing' })
}
let queue: Promise<unknown> = Promise.resolve()
/** One look at a page. A change of page closes the previous one and measures it. */
export function saw(p: Glimpse, now = Date.now()): Promise<unknown> {
  return (queue = queue.then(async () => {
    const s = get().session; if (!s || s.status !== 'learning') return
    const site = p.host.replace(/^www\./, ''), ok = !!p.host && learnable(site) && !isPrivatePage(p)
    if (look && ok && same(look.page, p)) { const b = progressOf(p.text); if (b !== null) look.best = Math.max(look.best ?? 0, b); return }
    await leave(now)
    if (!ok) { set({ now: null }); return }
    look = { page: p, since: now, best: progressOf(p.text) }; set({ now: { title: p.title, site, adapter: adapterFor(p).id }, phase: 'observing' })
  }).catch(() => undefined))
}

/** Opens the explanation. Nothing is observed until it is accepted. */
export const askToLearn = (source: Source) => set({ asking: { source }, problem: null })
export const declineLearning = () => set({ asking: null })
export async function startLearning(source: Source): Promise<string | null> {
  await loadLearning(); if (get().session) await endSession('A new session started')
  if (source === 'browser' && useSafety.getState().bobo === 'disabled') { const no = 'Bobo’s browser control is switched off, so it can’t learn from your browsing. Turn it on in Settings → Browser first.'; set({ problem: no, asking: null, phase: 'idle' }); return no }
  await patchLearning({ consentAt: Date.now() })
  const session: LearnSession = { kind: 'session', id: newId(), adapter: source === 'chess' ? 'gaming' : 'any', source, startedAt: Date.now(), observed: 0, status: 'learning', owner: owner() }
  await put(session); set({ session, sessions: [session, ...get().sessions], phase: 'observing', problem: null, asking: null })
  if (source === 'browser') {
    const nothing = { host: '', url: '', title: '', text: '' }
    const now = () => {
      const t = activeTab(), e = entryOf(t)
      if (document.hidden || !t || e.kind !== 'page' || t.moved || !['ready', 'slow'].includes(t.state)) return void saw(nothing)     // after a link inside the site we do not know the page
      const c = cached(e.url); void saw({ host: hostOf(e.url), url: e.url.replace(/^https?:\/\//, ''), title: e.title, text: c ? c.blocks.map((b) => b.text).join('\n').slice(0, 2000) : '' })
    }
    now(); offs.push(useBrowser.subscribe((a, b) => { if (a.tabs !== b.tabs || a.active !== b.active) now() }))
    // time away from the page is not reading time
    document.addEventListener('visibilitychange', now); offs.push(() => document.removeEventListener('visibilitychange', now))
  } else { offs.push(bus.on('chess.finished', (e) => { void getGame(e.gameId).then((g) => { if (g) void studyGames([g]) }) })); void studySaved() }
  return null
}
/** Accepted in the explanation. Browsing is learned from only while the browser is on screen, so the session may start later. */
export async function acceptLearning(source: Source, onScreen: boolean): Promise<string | null> {
  if (source === 'browser') { await setPrefs({ learn: true }); if (!onScreen) { set({ asking: null, problem: null }); return null } }
  return startLearning(source)
}
/** The browser came on screen, or left it. */
export async function browserShown(on: boolean) {
  if (!on) { if (get().session?.source === 'browser') await endSession('The browser was closed'); return }
  if (useBrowser.getState().prefs.learn && useSafety.getState().bobo !== 'disabled') { await loadLearning(); if (!get().session) await startLearning('browser') }
}
export async function pauseLearning(p: boolean) {
  const s = get().session; if (!s || (s.status === 'paused') === p) return
  if (p) { queue = queue.then(() => leave()); await queue; if (stopAnalysis) stopAnalysis.cancelled = true }
  const next = { ...get().session!, status: p ? 'paused' as const : 'learning' as const }; set({ session: next, phase: p ? 'paused' : 'observing', now: null }); await put(next)
  if (!p && s.source === 'chess') void studySaved()
}
/** The person switched learning off: browsing does not start it again next time. */
export async function stopLearning() { if (get().session?.source !== 'chess' && useBrowser.getState().prefs.learn) await setPrefs({ learn: false }); await endSession() }
export async function endSession(why = 'You ended it') {
  const was = get().session; if (!was) return
  for (const f of offs.splice(0)) f(); if (stopAnalysis) stopAnalysis.cancelled = true
  const stopped = why.startsWith('Emergency'); if (stopped) look = null; else { queue = queue.then(() => leave()); await queue }
  const done: LearnSession = { ...(get().session ?? was), status: 'ended', endedAt: Date.now(), why }
  set({ session: null, now: null, progress: null, phase: stopped ? 'stopped' : 'idle', sessions: [done, ...get().sessions.filter((s) => s.id !== done.id)] }); await put(done)
  // opening the browser and looking at nothing is not worth a line in the history
  if (was.source === 'browser' && !done.observed) { set({ sessions: get().sessions.filter((s) => s.id !== done.id) }); await drop([done.id]) }
}
// Stop All outranks everything, learning included
useSafety.subscribe((a, b) => { if (a.stops !== b.stops) void endSession('Emergency stop') })

// ---------- chess
/** Games the person really played: rated ones (Bobo never plays those), and unrated ones Bobo did not play. */
export async function ownGames(): Promise<GameRecord[]> { const b = boboGames(); return (await listGames()).filter((g) => g.mode === 'ai' && g.status === 'finished' && g.playerColor && g.sans.length >= 16 && !b.ids.includes(g.id) && (g.rated || g.createdAt >= b.since)) }
const studySaved = async () => { const known = new Set(get().reviews.map((r) => r.gameId)); const games = (await ownGames()).filter((g) => !known.has(g.id)).slice(0, 12); if (!games.length && !known.size) set({ problem: 'I have no finished chess games of yours to learn from yet. Play one while this session is on and I will study it when it ends.' }); await studyGames(games) }
let analyse = async (g: GameRecord, signal: { cancelled: boolean }): Promise<GameAnalysis> => { const a = await analyzeGame(await getAnalysisEngine(), g.sans, { depth: 10, startFen: g.startFen, signal }); await putAnalysis(g.id, a); return a }
/** Tests run without the browser engine. */
export const setAnalyser = (f: typeof analyse) => { analyse = f }
export async function studyGames(games: GameRecord[]) {
  const signal = (stopAnalysis = { cancelled: false }), b = boboGames(), list = games.filter((g) => g.playerColor && !b.ids.includes(g.id) && g.sans.length >= 16)
  for (const [i, g] of list.entries()) {
    const s = get().session; if (signal.cancelled || !s || s.status !== 'learning') break
    set({ phase: 'analysing', progress: { done: i, total: list.length, what: 'Studying your games' } })
    try {
      const a = (await getAnalysis(g.id)) ?? await analyse(g, signal); if (signal.cancelled || get().session?.id !== s.id) break
      const own = a.moves.filter((m) => m.color === g.playerColor), side = g.playerColor === 'w' ? a.white : a.black, won = g.playerColor === 'w' ? '1-0' : '0-1'
      const r: GameReview = { kind: 'game', id: `game:${g.id}`, gameId: g.id, at: g.updatedAt, session: s.id, features: featuresOf(g.sans, g.playerColor!, g.startFen), mistakes: own.filter((m) => m.quality === 'mistake' || m.quality === 'blunder').map((m) => ({ fen: m.fenBefore, uci: m.uci, san: m.san, loss: Math.round(m.winLoss), phase: m.phase })), phases: Object.fromEntries(Object.entries(side.phases).map(([k, v]) => [k, { n: v.moves, acc: v.accuracy ?? 0 }])), missedWins: side.missedWins, result: g.result === '1/2-1/2' ? 'draw' : g.result === won ? 'win' : 'loss' }
      const session = { ...get().session!, observed: get().session!.observed + 1 }
      set({ phase: 'learning', reviews: [...get().reviews.filter((x) => x.gameId !== g.id), r], session, problem: null }); await put({ ...r, id: scoped(r.id) }, session); await relearn()
    } catch (e) { if (signal.cancelled) break; set({ problem: `One game could not be studied (${e instanceof Error ? e.message : 'engine problem'}). The others are kept.` }) }
  }
  if (stopAnalysis === signal) { stopAnalysis = null; set({ progress: null, ...(get().session?.status === 'learning' ? { phase: 'observing' as const } : {}) }) }
}

// ---------- the person's word
/** Confirming or correcting makes it a lasting preference, kept in Bobo's ordinary memory. Evidence stays here. */
export async function judge(id: string, verdict: 'confirm' | 'reject' | { value: string }) {
  const p = get().preferences.find((x) => x.id === id); if (!p) return
  const next: Preference = verdict === 'reject' ? { ...p, origin: 'rejected', confidence: 0, halfLife: null } : { ...p, value: verdict === 'confirm' ? p.value : verdict.value.trim().slice(0, 80) || p.value, origin: verdict === 'confirm' ? 'confirmed' : 'corrected', confidence: 1, term: 'long-term', halfLife: null }
  set({ preferences: get().preferences.map((x) => (x.id === id ? next : x)) }); await put({ ...next, id: scoped(id) })
  if (verdict !== 'reject') await putMemory({ kind: 'preference', key: next.label, value: next.value, source: 'you' }); else await forgetMemory(p.label)
}
async function forgetMemory(label: string) { const db = await getDb(); for (const m of await db.getAll('memories')) if (m.key.toLowerCase() === label.toLowerCase() && (!m.owner || m.owner === owner())) await db.delete('memories', m.id) }
/** Something the person says outright: “I don’t like these videos”. */
export async function state(p: Pick<Preference, 'adapter' | 'attribute' | 'label' | 'value'>, rejected = false) {
  const row: Preference = { kind: 'preference', id: `pref:${p.adapter}:${p.attribute}`, ...p, confidence: 1, count: 0, sessions: 0, evidence: 'You told Bobo.', lastAt: Date.now(), origin: rejected ? 'rejected' : 'confirmed', term: 'long-term', halfLife: null }
  const old = get().preferences.find((x) => x.id === row.id); const next = old ? { ...row, count: old.count, sessions: old.sessions, evidence: `You told Bobo. ${old.evidence}` } : row
  set({ preferences: [next, ...get().preferences.filter((x) => x.id !== row.id)] }); await put({ ...next, id: scoped(row.id) }); await putMemory({ kind: 'preference', key: p.label, value: p.value, source: 'you' })
}
export async function decideMethod(id: string, status: 'approved' | 'dismissed') { set({ methods: get().methods.map((m) => (m.id === id ? { ...m, status } : m)) }); const m = get().methods.find((x) => x.id === id); if (m) await put({ ...m, id: scoped(id) }) }
export async function blockSite(site: string) { await patchLearning({ blocked: [...new Set([...get().settings.blocked, site])] }); if (get().now?.site === site) { look = null; set({ now: null }) } }
export const allowSite = (site: string) => patchLearning({ blocked: get().settings.blocked.filter((x) => x !== site) })

// ---------- forgetting
export async function forget(which: { session: string } | { since: number } | 'all') {
  if (which === 'all' || get().session && ('session' in which ? which.session === get().session!.id : true)) await endSession('Its data was deleted')
  look = null; const s = get(), hit = (r: { session: string; at: number }) => which === 'all' || ('session' in which ? r.session === which.session : r.at >= which.since)
  const goneS = s.sessions.filter((x) => which === 'all' || ('session' in which ? x.id === which.session : x.startedAt >= which.since)).map((x) => x.id), hitR = (r: GameReview) => which === 'all' || goneS.includes(r.session)
  const ids = [...s.observations.filter(hit).map((o) => o.id), ...goneS, ...s.reviews.filter(hitR).map((r) => scoped(r.id)), ...(which === 'all' ? [...s.preferences, ...s.methods].map((x) => scoped(x.id)) : [])]
  if (which === 'all') for (const p of s.preferences) if (p.origin === 'confirmed' || p.origin === 'corrected') await forgetMemory(p.label)
  await drop(ids); set({ observations: s.observations.filter((o) => !hit(o)), sessions: s.sessions.filter((x) => !goneS.includes(x.id)), reviews: s.reviews.filter((r) => !hitR(r)), ...(which === 'all' ? { preferences: [], methods: [] } : {}) })
  if (which === 'all') await patchLearning({ ...DEFAULTS }); else await relearn()
  return ids.length
}
/** Everything learned from browsing. What was learned from chess stays. */
export async function forgetBrowsing() {
  await loadLearning(); if (get().session?.source === 'browser') await endSession('Its data was deleted'); look = null
  const s = get(), obs = s.observations.filter((o) => o.source === 'browser'), ses = s.sessions.filter((x) => x.source === 'browser'), prefs = s.preferences.filter((p) => p.adapter !== 'gaming')
  for (const p of prefs) if (p.origin === 'confirmed' || p.origin === 'corrected') await forgetMemory(p.label)
  await drop([...obs, ...ses].map((x) => x.id).concat([...prefs, ...s.methods].map((x) => scoped(x.id))))
  set({ observations: s.observations.filter((o) => o.source !== 'browser'), sessions: s.sessions.filter((x) => x.source !== 'browser'), preferences: s.preferences.filter((p) => p.adapter === 'gaming'), methods: [] }); await patchLearning({ blocked: [] })
}
export const exportLearning = () => { const { settings, observations, preferences, sessions, methods, reviews } = get(); return JSON.stringify({ app: 'Hobbay', kind: 'learning-profile', exportedAt: new Date().toISOString(), settings, preferences, methods, sessions, observations, chessGames: reviews }, null, 2) }
