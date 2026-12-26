/**
 * The task registry. Each check reads the real app (records, statuses, services) and reports only what it saw; each
 * repair is a named function here. Nothing is generated or run from text, and source code is out of reach: a browser app
 * can't read or change it, so anything that needs it says so.
 */
import { Chess } from 'chess.js'
import { getDb, STORES } from '@/db/db'
import { DEFAULT_SETTINGS, type Availability, type Settings, type Track } from '@/db/types'
import { ACTIONS } from '@/agent/actions/registry'
import { getApiKey, isOnline } from '@/agent/online'
import { useAuth } from '@/lib/auth'
import { pushToCloud, useCloud } from '@/lib/cloud'
import { firebaseConfigured } from '@/lib/firebase'
import { allUsage } from '@/lib/apiUsage'
import { bytes } from '@/lib/storageUsage'
import { sysNotifyState } from '@/lib/sysNotify'
import { fetchPublished, isNewer, running } from '@/update/build'
import { useApp } from '@/store/app'
import { missingOf } from '@/music/collections'
import { coverOf } from '@/music/cover'
import { refreshArtwork } from '@/music/artwork'
import { duplicateGroups, mergeDuplicates } from '@/music/dedupe'
import * as lib from '@/music/library'
import { fetchable, fetchMissing, PER_RUN, STATUS_TEXT } from '@/music/missing'
import { usePlayer } from '@/music/player'
import { syncNow, trackKey, useMusicSync } from '@/music/sync'
import { firestoreCloud } from '@/music/syncCloud'
import { getSearchKey } from '@/streaming/search'
import { useVideo } from '@/streaming/player'
import { PLUGINS } from '@/plugins/center/catalog'
import { status, testConnection } from '@/plugins/center/manager'
import { seenErrors } from './errors'
import type { Check, CheckResult, Found, RecordRef } from './types'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const names = (list: string[], max = 4) => `${list.slice(0, max).map((n) => `“${n.slice(0, 40)}”`).join(', ')}${list.length > max ? ` and ${list.length - max} more` : ''}`
const result = (note: string, findings: Found[] = [], state?: CheckResult['state']): CheckResult => ({ state: state ?? (findings.length ? 'warning' : 'healthy'), note, findings })
const within = <T>(p: Promise<T>, ms = 6000) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('No answer in time.')), ms))])

// ------------------------------------------------------------ database
const database: Check = {
  id: 'db', area: 'App storage',
  async run() {
    const db = await getDb()
    const missing = STORES.filter((s) => !db.objectStoreNames.contains(s))
    if (!missing.length) return result(`All ${STORES.length} data stores open and are present.`)
    return result('Part of the database is missing.', [{ id: 'db.stores', title: 'Part of the app database is missing', explanation: `These stores don’t exist: ${missing.join(', ')}.`, module: 'App storage', priority: 'critical', kind: 'bug', improvement: 'Features that save there would work again.', complexity: 'large', execution: 'dev', changes: ['Needs a database upgrade in the source code.'] }])
  },
}

// ------------------------------------------------------------ records the screens rely on
const DATE = /^\d{4}-\d{2}-\d{2}$/
const validDate = (d: unknown) => typeof d === 'string' && DATE.test(d) && !Number.isNaN(Date.parse(d))

/** Fields that can be put right without losing anything the user wrote. */
function repair<S extends 'notes' | 'tasks'>(o: { check: string; area: string; store: S; word: string; broken: (r: Record<string, unknown>) => Record<string, unknown> | null; link: string }): Check {
  const bad = async () => ((await (await getDb()).getAll(o.store)) as unknown as Record<string, unknown>[]).flatMap((r) => { const patch = o.broken(r); return patch ? [{ r, patch }] : [] })
  return {
    id: o.check, area: o.area,
    async run() {
      const total = await (await getDb()).count(o.store); const list = await bad()
      if (!list.length) return result(`${plural(total, o.word)} checked.`)
      return result(`${list.length} of ${plural(total, o.word)} damaged.`, [{
        id: o.check, title: `Repair ${plural(list.length, `damaged ${o.word}`)}`, explanation: `Some fields hold values the ${o.area} screen can’t read.`, module: o.area, priority: 'high', kind: 'bug',
        improvement: 'They display and sort correctly again.', complexity: 'small', execution: 'auto', reversible: true, link: o.link,
        changes: list.slice(0, 5).map((x) => `“${String(x.r.title ?? x.r.id).slice(0, 40)}”: reset ${Object.keys(x.patch).join(', ')}`),
        fix: {
          touches: async () => (await bad()).map((x) => ({ store: o.store, key: String(x.r.id) })),
          run: async () => { const db = await getDb(); const now = await bad(); for (const x of now) await db.put(o.store, { ...x.r, ...x.patch } as never); return `Repaired ${plural(now.length, o.word)}.` },
        },
      }])
    },
  }
}
const notes = repair({
  check: 'notes.fields', area: 'Notes', store: 'notes', word: 'note', link: '/notes',
  broken: (r) => { const p: Record<string, unknown> = {}; if (typeof r.title !== 'string') p.title = ''; if (typeof r.body !== 'string') p.body = ''; if (!Number.isFinite(r.updatedAt)) p.updatedAt = Number(r.createdAt) || Date.now(); return Object.keys(p).length ? p : null },
})
const tasks = repair({
  check: 'tasks.fields', area: 'Tasks', store: 'tasks', word: 'task', link: '/tasks',
  broken: (r) => { const p: Record<string, unknown> = {}; if (typeof r.title !== 'string') p.title = 'Untitled task'; if (!['low', 'normal', 'high'].includes(r.priority as string)) p.priority = 'normal'; if (r.due !== undefined && !validDate(r.due)) p.due = undefined; if (typeof r.done !== 'boolean') p.done = false; return Object.keys(p).length ? p : null },
})

const home: Check = {
  id: 'home.data', area: 'Home',
  async run() {
    const db = await getDb()
    const [events, alarms] = await Promise.all([db.getAll('events'), db.getAll('alarms')])
    const badEvents = events.filter((e) => !validDate(e.date)); const badAlarms = alarms.filter((a) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(a.time))
    const findings: Found[] = []
    if (badEvents.length) findings.push({ id: 'home.events', title: `${plural(badEvents.length, 'calendar event')} without a valid date`, explanation: `${names(badEvents.map((e) => e.title))} can’t be placed on the calendar.`, module: 'Home', priority: 'medium', kind: 'bug', improvement: 'The events show on the right day.', complexity: 'small', execution: 'user', link: '/calendar', changes: ['You choose the date; Bobo won’t guess it.'] })
    if (badAlarms.length) findings.push({ id: 'home.alarms', title: `${plural(badAlarms.length, 'alarm')} with an unreadable time`, explanation: `${names(badAlarms.map((a) => a.label || a.time))} will never ring.`, module: 'Home', priority: 'high', kind: 'bug', improvement: 'The alarm rings when you expect.', complexity: 'small', execution: 'user', link: '/', changes: ['You set the time; Bobo won’t guess it.'] })
    return result(`${plural(events.length, 'event')} and ${plural(alarms.length, 'alarm')} checked.`, findings)
  },
}

const progress: Check = {
  id: 'progress.data', area: 'Progress',
  async run() {
    const days = await (await getDb()).getAll('daily')
    const keys = ['practiceMs', 'xp', 'puzzles', 'puzzlesSolved', 'games', 'lessons', 'training'] as const
    const bad = days.filter((d) => keys.some((k) => !Number.isFinite(d[k])))
    if (!bad.length) return result(`${plural(days.length, 'day')} of progress checked.`)
    const run = async () => { const db = await getDb(); let n = 0; for (const d of await db.getAll('daily')) { if (!keys.some((k) => !Number.isFinite(d[k]))) continue; await db.put('daily', { ...d, ...Object.fromEntries(keys.map((k) => [k, Number.isFinite(d[k]) ? d[k] : 0])) }); n++ } return `Repaired ${plural(n, 'day')}.` }
    return result('Some totals are unreadable.', [{ id: 'progress.data', title: `Repair progress totals on ${plural(bad.length, 'day')}`, explanation: 'A total that isn’t a number breaks the weekly sums.', module: 'Progress', priority: 'medium', kind: 'bug', improvement: 'Progress adds up again.', complexity: 'small', execution: 'auto', reversible: true, changes: ['Unreadable totals become 0.'], link: '/progress', fix: { touches: async () => bad.map((d) => ({ store: 'daily' as const, key: d.day })), run } }])
  },
}

const games: Check = {
  id: 'games.saves', area: 'Games',
  async run() {
    const all = await (await getDb()).getAll('games')
    const broken = all.filter((g) => { try { const c = new Chess(g.startFen || undefined); for (const san of g.sans) c.move(san); return false } catch { return true } })
    if (!broken.length) return result(`${plural(all.length, 'saved chess game')} replay correctly.`)
    return result('Some saved games can’t be replayed.', [{ id: 'games.saves', title: `${plural(broken.length, 'saved chess game')} can’t be replayed`, explanation: 'The stored moves don’t form a legal game, so analysis and resume fail for them.', module: 'Games', priority: 'medium', kind: 'bug', improvement: 'History only lists games that open.', complexity: 'small', execution: 'user', link: '/games', changes: ['You decide whether to delete them; Bobo won’t.'] }])
  },
}

// ------------------------------------------------------------ settings
const BAD_SETTING: Partial<Record<keyof Settings, (v: unknown) => boolean>> = {
  theme: (v) => v !== 'light' && v !== 'dark',
  volume: (v) => typeof v !== 'number' || v < 0 || v > 1,
  focusMinutes: (v) => typeof v !== 'number' || v <= 0 || v > 600,
  dailyGoalMinutes: (v) => typeof v !== 'number' || v < 0,
  timezone: (v) => { try { new Intl.DateTimeFormat('en', { timeZone: String(v) }); return false } catch { return true } },
}
const settings: Check = {
  id: 'settings.values', area: 'Settings',
  async run() {
    const now = useApp.getState().settings
    const bad = (Object.keys(BAD_SETTING) as (keyof Settings)[]).filter((k) => BAD_SETTING[k]!(now[k]))
    if (!bad.length) return result('Saved settings hold valid values.')
    return result('A setting holds an invalid value.', [{
      id: 'settings.values', title: `Reset ${plural(bad.length, 'invalid setting')}`, explanation: `Unusable value in: ${bad.join(', ')}.`, module: 'Settings', priority: 'high', kind: 'bug', improvement: 'The screens that read it behave normally.', complexity: 'small', execution: 'auto', reversible: true, link: '/settings',
      changes: bad.map((k) => `${k}: ${String(now[k])} → ${String(DEFAULT_SETTINGS[k])}`),
      fix: {
        touches: async () => bad.map((k) => ({ store: 'settings' as const, key: k })),
        run: async () => { await useApp.getState().patchSettings(Object.fromEntries(bad.map((k) => [k, DEFAULT_SETTINGS[k]])) as Partial<Settings>); return `Reset ${bad.join(', ')} to the default.` },
      },
    }])
  },
}

// ------------------------------------------------------------ music
const songKey = (t: Track) => (t.kind === 'youtube' && (t.ytVideoId || t.ytListId) ? trackKey(t) : null)
async function duplicateSongs(): Promise<Track[][]> {
  const groups = new Map<string, Track[]>()
  for (const t of await (await getDb()).getAll('tracks')) { const k = songKey(t); if (k) groups.set(k, [...(groups.get(k) ?? []), t]) }
  // the copy kept is the favourite, else the most played, else the oldest
  return [...groups.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => Number(b.favourite) - Number(a.favourite) || b.playCount - a.playCount || a.addedAt - b.addedAt || a.id.localeCompare(b.id)))
}
const referencing = async (ids: Set<string>) => (await (await getDb()).getAll('playlists')).filter((p) => p.trackIds.some((x) => ids.has(x)) || p.expected?.some((e) => e.trackId && ids.has(e.trackId)))

const musicDuplicates: Check = {
  id: 'music.duplicateSongs', area: 'Music',
  async run() {
    const groups = await duplicateSongs()
    if (!groups.length) return result('No song is saved twice.')
    const extra = groups.flatMap((g) => g.slice(1))
    return result(`${plural(extra.length, 'extra copy', 'extra copies')} of songs.`, [{
      id: 'music.duplicateSongs', title: `Merge ${plural(extra.length, 'duplicate song')}`, explanation: `The same upload is saved more than once: ${names(groups.map((g) => g[0].title))}.`, module: 'Music', priority: 'medium', kind: 'bug',
      improvement: 'One entry per song, with the play counts added together.', complexity: 'small', execution: 'approval', reversible: true, link: '/music',
      changes: [`Deletes ${plural(extra.length, 'duplicate record')}.`, 'Playlists that used a deleted copy point to the one kept.', 'Favourite and play count move to the one kept.'],
      fix: { deletes: true,
        touches: async () => {
          const g = await duplicateSongs()
          const lists = await referencing(new Set(g.flatMap((x) => x.slice(1).map((t) => t.id))))
          return [...g.flatMap((x) => x.map((t): RecordRef => ({ store: 'tracks', key: t.id }))), ...lists.map((p): RecordRef => ({ store: 'playlists', key: p.id }))]
        },
        run: async () => {
          const db = await getDb(); const g = await duplicateSongs(); const to = new Map<string, string>()
          for (const [keep, ...rest] of g) {
            for (const t of rest) to.set(t.id, keep.id)
            await db.put('tracks', { ...keep, favourite: keep.favourite || rest.some((t) => t.favourite), playCount: rest.reduce((n, t) => n + t.playCount, keep.playCount), lastPlayedAt: Math.max(0, keep.lastPlayedAt ?? 0, ...rest.map((t) => t.lastPlayedAt ?? 0)) || undefined })
          }
          const swap = (id: string) => to.get(id) ?? id
          for (const p of await referencing(new Set(to.keys()))) await db.put('playlists', { ...p, trackIds: [...new Set(p.trackIds.map(swap))], expected: p.expected?.map((e) => (e.trackId ? { ...e, trackId: swap(e.trackId) } : e)) })
          for (const id of to.keys()) await db.delete('tracks', id)
          lib.notifyLibrary()
          return `Merged ${plural(to.size, 'duplicate song')}.`
        },
      },
    }])
  },
}

/** Playlist entries pointing at songs that no longer exist. Account keys (t_…) are songs still on their way from another device. */
async function deadRefs() {
  const db = await getDb(); const have = new Set(await db.getAllKeys('tracks'))
  const dead = (id: string) => !have.has(id) && !id.startsWith('t_')
  return (await db.getAll('playlists')).flatMap((p) => {
    const ids = new Set([...p.trackIds.filter(dead), ...(p.expected ?? []).flatMap((e) => (e.trackId && dead(e.trackId) ? [e.trackId] : []))])
    return ids.size ? [{ p, ids }] : []
  })
}
const musicRefs: Check = {
  id: 'music.deadRefs', area: 'Music',
  async run() {
    const list = await deadRefs()
    if (!list.length) return result('Every playlist entry points to a song that exists.')
    const n = list.reduce((a, x) => a + x.ids.size, 0)
    return result(`${plural(n, 'playlist entry', 'playlist entries')} lead nowhere.`, [{
      id: 'music.deadRefs', title: `Fix ${plural(n, 'missing playlist track')}`, explanation: `${names(list.map((x) => x.p.name))} ${list.length === 1 ? 'lists' : 'list'} songs that are no longer in your library, so they are counted but can’t play.`, module: 'Music', priority: 'high', kind: 'bug',
      improvement: 'Song counts match what actually plays.', complexity: 'small', execution: 'approval', reversible: true, after: ['music.duplicateSongs'], link: '/music?tab=playlists',
      changes: list.slice(0, 5).map((x) => `“${x.p.name.slice(0, 40)}”: remove ${plural(x.ids.size, 'broken entry', 'broken entries')}`),
      fix: {
        touches: async () => (await deadRefs()).map((x) => ({ store: 'playlists' as const, key: x.p.id })),
        run: async () => {
          const db = await getDb(); const now = await deadRefs()
          for (const { p, ids } of now) await db.put('playlists', { ...p, trackIds: p.trackIds.filter((i) => !ids.has(i)), expected: p.expected?.map((e) => (e.trackId && ids.has(e.trackId) ? { ...e, trackId: undefined } : e)), updatedAt: Date.now() })
          lib.notifyLibrary()
          return `Cleaned ${plural(now.length, 'playlist')}.`
        },
      },
    }])
  },
}

const musicCopies: Check = {
  id: 'music.duplicateLists', area: 'Music',
  async run() {
    const groups = await duplicateGroups()
    if (!groups.length) return result('One playlist per film and artist.')
    const extra = groups.reduce((n, g) => n + g.length - 1, 0)
    return result(`${plural(extra, 'copied collection')}.`, [{
      id: 'music.duplicateLists', title: `Merge ${plural(extra, 'duplicate film or artist playlist')}`, explanation: `The same collection appears more than once: ${names(groups.map((g) => g[0].name))}.`, module: 'Music', priority: 'medium', kind: 'bug',
      improvement: 'One playlist each, keeping every song and favourite.', complexity: 'small', execution: 'auto', reversible: true, link: '/music?tab=playlists',
      changes: groups.slice(0, 5).map((g) => `“${g[0].name.slice(0, 40)}”: fold ${plural(g.length - 1, 'copy', 'copies')} into one`),
      fix: { deletes: true,
        touches: async () => (await duplicateGroups()).flat().map((p) => ({ store: 'playlists' as const, key: p.id })),
        run: async () => `Folded in ${plural(await mergeDuplicates(), 'copy', 'copies')}.`,
      },
    }])
  },
}

const musicFiles: Check = {
  id: 'music.files', area: 'Music',
  async run() {
    const db = await getDb()
    const [tracks, keys] = await Promise.all([db.getAll('tracks'), db.getAllKeys('musicFiles')])
    const have = new Set(keys.map(String)); const used = new Set(tracks.map((t) => t.fileId).filter(Boolean))
    const lost = tracks.filter((t) => t.kind === 'local' && (!t.fileId || !have.has(t.fileId)))
    const orphans = [...have].filter((k) => !used.has(k))
    const findings: Found[] = []
    if (lost.length) findings.push({ id: 'music.lostAudio', title: `${plural(lost.length, 'song')} without its audio file`, explanation: `${names(lost.map((t) => t.title))} ${lost.length === 1 ? 'is' : 'are'} listed, but the file isn’t on this device, so it can’t play.`, module: 'Music playback', priority: 'high', kind: 'bug', improvement: 'The songs play again.', complexity: 'small', execution: 'user', link: '/music', changes: ['Add the same file again; Bobo can’t recreate it.'] })
    if (orphans.length) {
      let size = 0; for (const k of orphans) size += (await db.get('musicFiles', k))?.blob?.size ?? 0
      findings.push({
        id: 'music.orphanFiles', title: `Delete ${plural(orphans.length, 'unused audio file')} (${bytes(size)})`, explanation: 'These files are stored on this device, but no song in your library uses them.', module: 'Music', priority: 'low', kind: 'suggestion', improvement: `Frees ${bytes(size)}.`, complexity: 'small', execution: 'approval', reversible: false,
        changes: [`Permanently deletes ${plural(orphans.length, 'stored file')}. This can’t be undone.`],
        fix: { deletes: true, run: async () => { for (const k of orphans) await db.delete('musicFiles', k); return `Deleted ${plural(orphans.length, 'file')} (${bytes(size)}).` } },
      })
    }
    return result(`${plural(tracks.length, 'song')} checked.`, findings)
  },
}

const webFetchOn = () => { const s = useApp.getState().settings; return !!s.agentAutoFetch }
const neverLooked = async () => (await lib.listPlaylists()).filter((p) => p.kind && !coverOf(p) && !p.artAt)
const musicArt: Check = {
  id: 'music.covers', area: 'Music',
  async run() {
    const list = await neverLooked()
    if (!list.length) return result('Covers have been looked for on every collection.')
    if (!webFetchOn() || useApp.getState().settings.musicArtwork === false) return result(`${plural(list.length, 'collection')} without a looked-up cover. Fetching is switched off.`, [], 'not_configured')
    return result(`${plural(list.length, 'collection')} never had a cover looked up.`, [{
      id: 'music.covers', title: `Look up ${plural(list.length, 'missing playlist cover')}`, explanation: `No picture has been searched for yet: ${names(list.map((p) => p.name))}.`, module: 'Music', priority: 'low', kind: 'suggestion', improvement: 'Real posters where a source has one.', complexity: 'small', execution: 'auto', after: ['music.duplicateLists'], link: '/music?tab=playlists',
      changes: ['Asks Wikimedia and TMDB, and saves the picture’s address on the playlist.'],
      fix: { run: async () => { const found = await refreshArtwork(); return `Found ${plural(found, 'cover')}.` } },
    }])
  },
}

const unsearched = async () => (await lib.listPlaylists()).filter((p) => p.kind === 'movie' && fetchable(p).some((e) => !e.checkedAt))
const unsearchedCount = async () => (await unsearched()).reduce((n, p) => n + fetchable(p).filter((e) => !e.checkedAt).length, 0)
const musicMissing: Check = {
  id: 'music.unsearched', area: 'Music',
  async run() {
    const all = await lib.listPlaylists(); const gaps = all.reduce((n, p) => n + missingOf(p).length, 0)
    const list = await unsearched(); const n = await unsearchedCount()
    if (!n) return result(gaps ? `${plural(gaps, 'soundtrack song')} can’t be played; each has already been searched for.` : 'No soundtrack song is waiting to be searched.')
    if (!webFetchOn() || !getSearchKey()) return result(`${plural(n, 'soundtrack song')} not searched yet. Needs Web Fetch on and a YouTube key.`, [], 'permission_required')
    // one playlist per run, so the title promises only what one run does
    const batch = Math.min(fetchable(list[0]).filter((e) => !e.checkedAt).length, PER_RUN)
    return result(`${plural(n, 'soundtrack song')} not searched yet.`, [{
      id: 'music.unsearched', title: `Search for ${plural(batch, 'song')} in “${list[0].name.slice(0, 40)}”`, explanation: `${plural(n, 'soundtrack song')} across ${plural(list.length, 'playlist')} ${n === 1 ? 'has' : 'have'} never been searched for. This does one playlist at a time.`, module: 'Music', priority: 'optional', kind: 'suggestion', improvement: 'More of each soundtrack plays.', complexity: 'medium', execution: 'approval', link: '/music?tab=playlists',
      changes: [`Uses up to ${batch * 2} searches from your daily YouTube allowance.`, 'Only adds songs; nothing is removed.'],
      fix: {
        run: async () => { const r = await fetchMissing(list[0].id); if (!r) throw new Error('The search didn’t start.'); return `${r.message}${(await unsearchedCount()) ? ` ${plural(await unsearchedCount(), 'song')} still waiting.` : ''}` },
        verify: async () => (await unsearchedCount()) < n,
      },
    }])
  },
}

/** Film playlists where most listed songs can't play, explained by what each search actually recorded. */
const mostlyUnplayable = async () => (await lib.listPlaylists()).filter((p) => p.kind === 'movie' && (p.expected?.length ?? 0) >= 3 && missingOf(p).length * 2 > p.expected!.length && missingOf(p).every((e) => e.checkedAt))
const PASSING_STATUS: Availability[] = ['TEMPORARILY_UNAVAILABLE', 'API_ERROR']
const musicUnplayable: Check = {
  id: 'music.unplayable', area: 'Music', expected: 'Most songs a soundtrack lists can be played.',
  async run() {
    const list = await mostlyUnplayable()
    if (!list.length) return result('No searched soundtrack is mostly unplayable.')
    return result(`${plural(list.length, 'soundtrack')} mostly unplayable.`, list.slice(0, 3).map((p): Found => {
      const gaps = missingOf(p); const by = new Map<Availability, number>()
      for (const e of gaps) by.set(e.status ?? 'SEARCH_REQUIRED', (by.get(e.status ?? 'SEARCH_REQUIRED') ?? 0) + 1)
      const why = [...by].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${n}: ${STATUS_TEXT[s]}`).join('; ')
      const retry = gaps.filter((e) => PASSING_STATUS.includes(e.status!)).length
      const can = !!retry && webFetchOn() && !!getSearchKey()
      return {
        id: `music.unplayable.${p.id}`, title: `Only ${p.expected!.length - gaps.length} of ${p.expected!.length} songs play in “${p.name.slice(0, 40)}”`,
        explanation: `What the searches recorded: ${why}.`, module: 'Music', priority: 'medium', kind: 'bug', improvement: 'More of the soundtrack plays.', complexity: 'medium', link: '/music?tab=playlists',
        cause: retry ? `${plural(retry, 'search', 'searches')} failed for a passing reason, so searching again may find them.` : 'No upload that matches and may be played here was found. Searching again is unlikely to change that.',
        confidence: 'confirmed', execution: can ? 'approval' : 'user',
        changes: can ? [`Searches again, using up to ${Math.min(gaps.length, PER_RUN) * 2} searches from your daily YouTube allowance.`, 'Only adds songs; nothing is removed.'] : ['Add the missing songs yourself with a link.'],
        fix: can ? { run: async () => { const r = await fetchMissing(p.id); if (!r) throw new Error('The search didn’t start.'); return r.message }, verify: async () => { const now = await lib.getPlaylist(p.id); return !!now && missingOf(now).length < gaps.length } } : undefined,
      }
    }))
  },
}

const playback: Check = {
  id: 'music.playback', area: 'Music playback',
  async run() {
    const p = usePlayer.getState(); const stop = p.lastStop
    if (p.status === 'playing') return result('The player confirms a song is playing.')
    if (p.status === 'error') return result(`The player reports: ${p.error}`, [], 'degraded')
    return result(stop ? `Nothing is playing. Last unexpected stop: ${stop.reason}.` : 'Nothing is playing, so playback hasn’t been tested.', [], 'unknown')
  },
}

// ------------------------------------------------------------ streaming
async function danglingItems() {
  const db = await getDb(); const have = new Set(await db.getAllKeys('videos'))
  return (await db.getAll('videoCollections')).filter((c) => c.items.some((i) => !have.has(i.videoId))).map((c) => ({ c, have }))
}
const orphanHistory = async () => { const db = await getDb(); const have = new Set(await db.getAllKeys('videos')); return (await db.getAll('watchHistory')).filter((h) => !have.has(h.videoId)) }
const streamingChanged = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event('streaming-changed')) }
const streaming: Check = {
  id: 'streaming.data', area: 'Streaming',
  async run() {
    const lists = await danglingItems(); const history = await orphanHistory(); const findings: Found[] = []
    if (lists.length) findings.push({
      id: 'streaming.items', title: `Fix ${plural(lists.length, 'video playlist')} with missing episodes`, explanation: `${names(lists.map((x) => x.c.name))} ${lists.length === 1 ? 'lists' : 'list'} videos that are no longer saved.`, module: 'Streaming', priority: 'high', kind: 'bug', improvement: 'Episode lists and “next” work.', complexity: 'small', execution: 'auto', reversible: true, link: '/streaming',
      changes: ['Removes the entries that point to no video.'],
      fix: {
        touches: async () => (await danglingItems()).map((x) => ({ store: 'videoCollections' as const, key: x.c.id })),
        run: async () => { const db = await getDb(); const now = await danglingItems(); for (const { c, have } of now) await db.put('videoCollections', { ...c, items: c.items.filter((i) => have.has(i.videoId)), updatedAt: Date.now() }); streamingChanged(); return `Cleaned ${plural(now.length, 'playlist')}.` },
      },
    })
    if (history.length) findings.push({
      id: 'streaming.history', title: `Clear ${plural(history.length, 'watch-history entry', 'watch-history entries')} for deleted videos`, explanation: 'The videos are gone, so these entries can’t be opened.', module: 'Streaming', priority: 'low', kind: 'suggestion', improvement: 'History only holds videos you can open.', complexity: 'small', execution: 'approval', reversible: true,
      changes: [`Deletes ${plural(history.length, 'history record')}.`],
      fix: { deletes: true,
        touches: async () => (await orphanHistory()).map((h) => ({ store: 'watchHistory' as const, key: h.videoId })),
        run: async () => { const db = await getDb(); const now = await orphanHistory(); for (const h of now) await db.delete('watchHistory', h.videoId); streamingChanged(); return `Deleted ${plural(now.length, 'entry', 'entries')}.` },
      },
    })
    const off = !useApp.getState().settings.streamingEnabled
    return result(off ? 'Streaming is switched off in Settings.' : `Saved videos and playlists checked.${getSearchKey() ? '' : ' No YouTube key, so in-app search is off.'}`, findings, findings.length ? 'warning' : off ? 'not_configured' : 'healthy')
  },
}
const streamingPlayback: Check = {
  id: 'streaming.playback', area: 'Streaming playback',
  async run() {
    const videos = await (await getDb()).getAll('videos'); const blocked = videos.filter((v) => v.blocked).length
    const v = useVideo.getState()
    const note = blocked ? `${plural(blocked, 'video')} can’t be embedded (the owner’s choice). ` : ''
    if (v.status === 'playing') return result(`${note}The player confirms a video is playing.`)
    if (v.status === 'error') return result(`${note}The player reports: ${v.error}`, [], 'degraded')
    return result(`${note}No video is playing, so playback hasn’t been tested.`, [], videos.length ? 'unknown' : 'not_configured')
  },
}

// ------------------------------------------------------------ assistant, memory, automations
const orphanMessages = async () => { const db = await getDb(); const have = new Set(await db.getAllKeys('conversations')); return (await db.getAll('messages')).filter((m) => !have.has(m.conversationId)) }
const unknownSteps = async () => (await (await getDb()).getAll('workflows')).filter((w) => w.enabled && w.steps.some((s) => !ACTIONS[s.action]))
const assistant: Check = {
  id: 'assistant.data', area: 'Assistant',
  async run() {
    const flows = await unknownSteps(); const findings: Found[] = []
    if (flows.length) findings.push({
      id: 'assistant.workflows', title: `Pause ${plural(flows.length, 'automation')} that can’t run`, explanation: `${names(flows.map((w) => w.name))} ${flows.length === 1 ? 'uses' : 'use'} a step this version doesn’t have, so it fails every time.`, module: 'Assistant', priority: 'high', kind: 'bug', improvement: 'No more repeated failures.', complexity: 'small', execution: 'auto', reversible: true, link: '/workflows',
      changes: ['Switches the automation off. It is not deleted.'],
      fix: {
        touches: async () => (await unknownSteps()).map((w) => ({ store: 'workflows' as const, key: w.id })),
        run: async () => { const db = await getDb(); const now = await unknownSteps(); for (const w of now) await db.put('workflows', { ...w, enabled: false, updatedAt: Date.now() }); return `Paused ${plural(now.length, 'automation')}.` },
      },
    })
    return result(`${plural(Object.keys(ACTIONS).length, 'assistant action')} registered; automations checked.`, findings)
  },
}
const memory: Check = {
  id: 'assistant.memory', area: 'Bobo memory & context',
  async run() {
    const orphans = await orphanMessages()
    if (!orphans.length) return result('Conversations and messages match up.')
    return result('Some saved messages belong to no conversation.', [{
      id: 'assistant.orphanMessages', title: `Delete ${plural(orphans.length, 'unreachable chat message')}`, explanation: 'Their conversation was removed, so they can never be shown, but they are still stored and backed up.', module: 'Assistant', priority: 'low', kind: 'suggestion', improvement: 'Less stored data.', complexity: 'small', execution: 'approval', reversible: true,
      changes: [`Deletes ${plural(orphans.length, 'message')}.`],
      fix: { deletes: true,
        touches: async () => (await orphanMessages()).map((m) => ({ store: 'messages' as const, key: m.id })),
        run: async () => { const db = await getDb(); const now = await orphanMessages(); for (const m of now) await db.delete('messages', m.id); return `Deleted ${plural(now.length, 'message')}.` },
      },
    }])
  },
}

// ------------------------------------------------------------ account and services
const auth: Check = {
  id: 'auth', area: 'Authentication',
  async run() {
    if (!firebaseConfigured) return result('Sign-in isn’t set up in this build.', [], 'not_configured')
    return useAuth.getState().user ? result('Signed in.') : result('Not signed in.', [], 'permission_required')
  },
}
const accountSync: Check = {
  id: 'sync', area: 'Account sync',
  async run() {
    const user = useAuth.getState().user
    if (!firebaseConfigured) return result('No account sync in this build.', [], 'not_configured')
    if (!user) return result('Sign in to sync.', [], 'permission_required')
    const findings: Found[] = []; const backup = useCloud.getState(); const music = useMusicSync.getState()
    const rules = (m: string | null) => /isn’t allowed/.test(m ?? '')
    if (backup.status === 'error' && isOnline()) findings.push({
      id: 'sync.backup', title: 'Retry the failed account backup', explanation: backup.message ?? 'The last backup failed.', module: 'Account sync', priority: 'critical', kind: 'bug', improvement: 'Your data is copied to your account again.', complexity: 'small', execution: rules(backup.message) ? 'user' : 'approval', link: '/settings?s=account',
      changes: rules(backup.message) ? ['Whoever looks after this copy of Hobbay needs to allow cloud saving.'] : ['Uploads this device’s data to your own account.'],
      fix: rules(backup.message) ? undefined : { run: async () => { if (!(await pushToCloud({ force: true }))) throw new Error(useCloud.getState().message ?? 'The backup failed again.'); return 'Backed up to your account.' } },
    })
    if (music.state === 'error') findings.push({
      id: 'sync.music', title: 'Retry the failed music sync', explanation: `${music.message}${music.pending ? ` ${plural(music.pending, 'change')} not yet sent.` : ''}`, module: 'Account sync', priority: 'high', kind: 'bug', improvement: 'Playlists match across your devices.', complexity: 'small', execution: rules(music.message) ? 'user' : 'approval', after: ['music.duplicateSongs', 'music.duplicateLists', 'music.deadRefs'], link: '/settings?s=account',
      changes: rules(music.message) ? ['Whoever looks after this copy of Hobbay needs to allow cloud saving.'] : ['Writes music changes to your account.'],
      fix: rules(music.message) ? undefined : { run: async () => { await syncNow(user.uid, await firestoreCloud(user.uid)); const s = useMusicSync.getState(); if (s.state !== 'synced') throw new Error(s.message || 'Sync did not finish.'); return 'Music synced.' } },
    })
    return result(isOnline() ? 'Backup and music sync status checked. Server-side data is not inspected.' : 'Offline: sync can’t be checked now.', findings, !findings.length && !isOnline() ? 'unknown' : undefined)
  },
}

const backend: Check = {
  id: 'backend', area: 'Backend APIs',
  async run() {
    if (!isOnline()) return result('Offline: the server functions can’t be reached.', [], 'unknown')
    const ask = async (path: string) => {
      try { const res = await within(fetch(path, { cache: 'no-store' })); if (res.status >= 500) return 'error' as const; const j = (await res.json()) as { configured?: boolean }; return j.configured ? 'on' as const : 'off' as const } catch { return 'unreachable' as const }
    }
    const [posters, mail] = await Promise.all([ask('/api/tmdb'), ask('/api/zoho-token')])
    const say = { on: 'working', off: 'no key set on the server', unreachable: 'not reachable here', error: 'server error' }
    const note = `Posters: ${say[posters]}. Zoho sign-in: ${say[mail]}. Server logs and database are not accessible from the app.`
    const failing = [posters === 'error' && '/api/tmdb', mail === 'error' && '/api/zoho-token'].filter(Boolean)
    if (failing.length) return result(note, [{ id: 'backend.error', title: 'A server function is failing', explanation: `${failing.join(' and ')} answered with a server error.`, module: 'Backend APIs', priority: 'high', kind: 'bug', improvement: 'Posters and mail sign-in work.', complexity: 'medium', execution: 'dev', changes: ['Check the function’s logs in Vercel.'] }])
    return result(note, [], posters === 'on' || mail === 'on' ? 'healthy' : posters === 'unreachable' && mail === 'unreachable' ? 'unknown' : 'not_configured')
  },
}

const plugins: Check = {
  id: 'plugins', area: 'Integrations & plugins',
  async run() {
    const real = PLUGINS.filter((p) => p.kind !== 'planned'); const findings: Found[] = []
    for (const p of real.filter((x) => status(x.id) === 'error')) {
      const own = p.kind === 'token'
      findings.push({
        id: `plugins.${p.id}`, title: `Reconnect ${p.name}`, explanation: `${p.name} stopped accepting the saved sign-in.`, module: 'Integrations', priority: 'high', kind: 'bug', improvement: `${p.name} commands work again.`, complexity: 'small', execution: own ? 'auto' : 'user', link: `/settings?s=plugins&p=${p.id}`,
        changes: own ? [`Tests the saved key with ${p.name} again.`] : ['Sign in again on the plugin screen.'],
        fix: own ? { run: async () => { const r = await testConnection(p.id); if (!r.ok) throw new Error(`${r.error} Sign in again on the plugin screen.`); return `${p.name} accepted the sign-in.` } } : undefined,
      })
    }
    const limited = allUsage().filter((x) => x.usage.limited)
    for (const x of limited) findings.push({ id: `usage.${x.service.id}`, title: `${x.service.name} is out of allowance`, explanation: `The provider refused more requests today. ${x.service.note}`, module: 'Integrations', priority: 'medium', kind: 'bug', improvement: 'Searches and lookups work after it resets.', complexity: 'small', execution: 'user', link: '/settings?s=data', changes: ['Wait for the reset, or raise the limit with the provider.'] })
    const on = real.filter((p) => ['connected', 'ready'].includes(status(p.id))).length
    return result(`${plural(on, 'plugin')} connected or ready.`, findings, findings.length ? 'warning' : on ? 'healthy' : 'not_configured')
  },
}

// ------------------------------------------------------------ the app itself
const errors: Check = {
  id: 'errors', area: 'Error handling',
  async run() {
    const seen = seenErrors().filter((e) => Date.now() - e.at < 7 * 86400_000)
    if (!seen.length) return result('No unhandled error recorded on this device in the last 7 days.')
    return result(`${plural(seen.length, 'distinct error')} recorded.`, seen.slice(0, 5).map((e): Found => ({
      id: `error.${e.message.slice(0, 60)}`, title: `App error on ${e.screen}`, explanation: `“${e.message}”${e.where ? ` (${e.where})` : ''}, seen ${e.count}×, last ${new Date(e.at).toLocaleString()}.`, module: 'Error handling', priority: e.count >= 3 ? 'high' : 'medium', kind: 'bug', improvement: 'The failing action works.', complexity: 'medium', execution: 'dev', changes: ['Needs a source-code fix.'],
    })))
  },
}

const security: Check = {
  id: 'security', area: 'Security',
  async run() {
    const s = useApp.getState().settings; const findings: Found[] = []
    const local = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
    if (location.protocol === 'http:' && !local(location.hostname)) findings.push({ id: 'security.https', title: 'The app is served without encryption', explanation: 'Others on the network could read or change what you load.', module: 'Security', priority: 'critical', kind: 'bug', improvement: 'An encrypted connection.', complexity: 'medium', execution: 'dev', changes: ['Serve the app over https.'] })
    let url: URL | null = null; try { url = new URL(s.agentOnlineUrl) } catch { /* not an address */ }
    if (s.agentOnlineEnabled && url?.protocol === 'http:' && !local(url.hostname)) findings.push({
      id: 'security.aiUrl', title: 'Your AI provider is called without encryption', explanation: `Requests${getApiKey() ? ', including your API key,' : ''} go to ${url.host} over plain http.`, module: 'Security', priority: 'critical', kind: 'bug', improvement: 'Nothing is sent in the clear.', complexity: 'small', execution: 'approval', reversible: true, link: '/settings?s=assistant',
      changes: ['Switches the online AI provider off until you give it an https address.'],
      fix: { touches: async () => [{ store: 'settings', key: 'agentOnlineEnabled' }], run: async () => { await useApp.getState().patchSettings({ agentOnlineEnabled: false }); return 'Switched the online AI provider off.' } },
    })
    return result('Connection and AI-provider address checked. Server rules and dependencies are not accessible from the app.', findings)
  },
}

const notifications: Check = {
  id: 'notifications', area: 'Notifications',
  async run() {
    const state = sysNotifyState()
    if (state === 'unsupported') return result('This browser can’t show phone notifications.', [], 'unknown')
    if (state === 'granted') return result('Permission granted.')
    const db = await getDb()
    const waiting = (await db.getAll('reminders')).filter((r) => !r.done && r.at > Date.now()).length + (await db.getAll('alarms')).filter((a) => a.enabled).length
    if (!waiting) return result('Permission not granted; nothing is waiting to notify you.', [], 'permission_required')
    return result('Permission not granted.', [{ id: 'notifications.permission', title: 'Allow notifications for your reminders', explanation: `${plural(waiting, 'reminder or alarm', 'reminders and alarms')} can only reach you while the app is on screen.`, module: 'Notifications', priority: 'medium', kind: 'suggestion', improvement: 'Reminders also appear when the app is in the background.', complexity: 'small', execution: 'user', link: '/settings?s=notifications', changes: ['Only you can grant this, with your browser’s prompt.'] }], 'permission_required')
  },
}
const reminders: Check = {
  id: 'reminders', area: 'Reminders',
  async run() {
    const all = await (await getDb()).getAll('reminders')
    const bad = all.filter((r) => !r.done && !Number.isFinite(r.at))
    if (!bad.length) return result(`${plural(all.length, 'reminder')} checked. They fire while the app is running.`)
    return result('Some reminders have no time.', [{ id: 'reminders.time', title: `${plural(bad.length, 'reminder')} without a time`, explanation: `${names(bad.map((r) => r.title))} will never fire.`, module: 'Reminders', priority: 'high', kind: 'bug', improvement: 'The reminder fires.', complexity: 'small', execution: 'user', link: '/', changes: ['You set the time; Bobo won’t guess it.'] }])
  },
}

const storage: Check = {
  id: 'storage', area: 'Offline functionality',
  async run() {
    const s = typeof navigator === 'undefined' ? undefined : navigator.storage
    if (!s?.persisted || !s.persist) return result('Data is on this device; the browser doesn’t say how safely it keeps it.', [], 'unknown')
    const findings: Found[] = []
    if (!(await s.persisted())) findings.push({
      id: 'storage.persist', title: 'Ask the browser to keep your data', explanation: 'The browser may clear this app’s data on its own when the device runs low on space.', module: 'Offline', priority: 'medium', kind: 'suggestion', improvement: 'Notes, music and games are not evicted automatically.', complexity: 'small', execution: 'auto',
      changes: ['Requests persistent storage. The browser may refuse.'],
      fix: { run: async () => { if (!(await lib.requestPersistence())) throw new Error('The browser declined. Installing the app usually makes it agree.'); return 'The browser will keep the data.' } },
    })
    const e = await lib.storageEstimate()
    if (e?.quota && e.usage !== undefined && e.usage / e.quota > 0.8) findings.push({ id: 'storage.full', title: 'Storage is nearly full', explanation: `${bytes(e.usage)} of ${bytes(e.quota)} used.`, module: 'Offline', priority: 'high', kind: 'bug', improvement: 'Saving keeps working.', complexity: 'small', execution: 'user', link: '/settings?s=data', changes: ['You choose what to delete.'] })
    return result(e?.usage !== undefined ? `${bytes(e.usage)} stored on this device.` : 'Storage checked.', findings)
  },
}

const pwa: Check = {
  id: 'pwa', area: 'PWA behaviour',
  async run() {
    if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return result('The offline worker only runs in the published app in a supporting browser.', [], 'unknown')
    const findings: Found[] = []
    if (!(await navigator.serviceWorker.getRegistration())) findings.push({ id: 'pwa.worker', title: 'The offline copy isn’t installed', explanation: 'No service worker is registered, so the app won’t open without internet.', module: 'PWA', priority: 'high', kind: 'bug', improvement: 'The app opens offline.', complexity: 'small', execution: 'user', link: '/settings?s=about', changes: ['Reload the app while online.'] })
    if (isOnline()) {
      const published = await within(fetchPublished()).catch(() => null)
      if (published && isNewer(published, running)) findings.push({ id: 'pwa.update', title: 'A newer version of the app is available', explanation: 'The published version is newer than your copy.', module: 'PWA', priority: 'optional', kind: 'suggestion', improvement: 'You get the latest fixes.', complexity: 'small', execution: 'user', link: '/settings?s=about', changes: ['Updating reloads the app, so you start it yourself.'] })
    }
    return result('Offline worker and version checked.', findings)
  },
}

/** Only what is on screen can be measured; other screens aren't rendered. */
function screenScan() {
  const named = (el: Element) => !!(el.textContent?.trim() || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') || el.querySelector('img[alt]:not([alt=""]), svg[aria-label]'))
  const unnamed = [...document.querySelectorAll('button, a[href]')].filter((el) => !named(el)).length
  const noAlt = document.querySelectorAll('img:not([alt])').length
  const root = document.documentElement
  return { unnamed, noAlt, overflow: root.clientWidth > 0 && root.scrollWidth > root.clientWidth + 2 ? root.scrollWidth - root.clientWidth : 0, screen: location.hash.slice(1).split('?')[0] || '/' }
}
const accessibility: Check = {
  id: 'a11y', area: 'Accessibility',
  async run() {
    const s = screenScan(); const n = s.unnamed + s.noAlt
    const note = `Only the screen that is open (${s.screen}) was measured; the others need a development environment.`
    if (!n) return result(note, [], 'unknown')
    return result(note, [{ id: `a11y.${s.screen}`, title: `Unlabelled controls on ${s.screen}`, explanation: `${plural(s.unnamed, 'button or link', 'buttons or links')} without a name and ${plural(s.noAlt, 'picture')} without a description.`, module: 'Accessibility', priority: 'low', kind: 'bug', improvement: 'Screen readers can announce them.', complexity: 'small', execution: 'dev', changes: ['Add labels in the source code.'] }])
  },
}
const layout: Check = {
  id: 'layout', area: 'Responsive layouts',
  async run() {
    const s = screenScan()
    const note = `Only the open screen (${s.screen}) at this window size was measured.`
    if (!s.overflow) return result(note, [], 'unknown')
    return result(note, [{ id: `layout.${s.screen}`, title: `${s.screen} is wider than the window`, explanation: `It overflows sideways by ${s.overflow}px at ${document.documentElement.clientWidth}px wide.`, module: 'Responsive layout', priority: 'medium', kind: 'bug', improvement: 'No sideways scrolling.', complexity: 'small', execution: 'dev', changes: ['Needs a layout fix in the source code.'] }])
  },
}
const performanceCheck: Check = {
  id: 'performance', area: 'Performance',
  async run() {
    const nav = typeof performance === 'undefined' ? undefined : (performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined)
    const load = nav?.loadEventEnd ? `This visit loaded in ${(nav.loadEventEnd / 1000).toFixed(1)} s. ` : ''
    return result(`${load}Profiling renders and network calls needs a development environment.`, [], 'unknown')
  },
}
const unreachable = (id: string, area: string, note: string): Check => ({ id, area, run: async () => result(note, [], 'unknown') })

export const CHECKS: Check[] = [
  home, musicDuplicates, musicRefs, musicCopies, musicFiles, musicArt, musicMissing, musicUnplayable, streaming, games, notes, tasks, progress, settings, assistant,
  unreachable('navigation', 'Navigation', 'Routes live in the source code; they are covered by the project’s tests, not from inside the app.'),
  auth, accountSync, database, backend, plugins, playback, streamingPlayback, memory, errors, notifications, reminders, performanceCheck, layout, accessibility, security, pwa, storage,
  unreachable('source', 'Source code & server logs', 'No development environment is connected. Bobo can’t read or change code, run tests or deploy.'),
]
