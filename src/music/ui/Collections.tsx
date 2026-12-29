import { useEffect, useRef, useState } from 'react'
import { Film as Film_, Play, Settings2, UserRound } from 'lucide-react'
import type { Playlist, Track } from '@/db/types'
import { Button, Modal, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import type { Settings } from '@/db/types'
import { coverOf } from '../artwork'
import { SmartMusicArtwork } from './SmartMusicArtwork'
import { curate, stopCuration, useCurator } from '../curator'
import { useMissing, whyMissing } from '../missing'
import * as c from '../collections'
import { recentlyAdded, recentlyPlayed } from '../library'
import { classifyMood, modeLabel, trackLanguage } from '../mood'
import { usePlayer } from '../player'
import { ARTISTS } from '../request'
import { findFilms, type Film } from '../soundtrack'
import { Artwork } from './parts'
import { CollectionCard, Grid, Group } from './kit'

/** Always a square. Film and artist collections show their verified picture or a titled cover, never a song's thumbnail. */
export function Cover({ p, list }: { p?: Playlist; list: Track[] }) {
  const art = p ? coverOf(p) : undefined
  const box = 'aspect-square w-full'
  if (p?.kind) {
    const Icon = p.kind === 'movie' ? Film_ : UserRound
    const named = <div className={cx(box, 'flex flex-col items-center justify-center gap-2 overflow-hidden rounded-xl bg-surface-2 p-2 text-center')}><Icon size={22} className="shrink-0 text-accent" aria-hidden /><span className="line-clamp-3 break-words text-[13px] font-semibold leading-tight">{p.entity ?? p.name}</span></div>
    return art ? <SmartMusicArtwork url={art.url} focal={art.focal} fallback={named} className={cx(box, 'rounded-xl bg-surface-2')} /> : named
  }
  const four = list.slice(0, 4)
  if (!four.length) return <Artwork track={{ title: p?.name ?? 'Playlist', kind: 'local' }} className={box} rounded="rounded-xl" />
  if (four.length < 4) return <Artwork track={four[0]} className={box} rounded="rounded-xl" />
  return <div className={cx(box, 'grid grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-xl')}>{four.map((t) => <Artwork key={t.id} track={t} className="h-full w-full" rounded="rounded-none" />)}</div>
}

export const TYPE_LABEL = { movie: 'Movie soundtrack', composer: 'Composer', singer: 'Singer' } as const

/** Collections worked out from your library and listening. Nothing here is stored or made up. */
export function mixes(tracks: Track[], years = new Map<string, number>()): { group: string; name: string; tracks: Track[] }[] {
  const out: { group: string; name: string; tracks: Track[] }[] = []
  const add = (group: string, name: string, list: Track[], least = 1) => { if (list.length >= least) out.push({ group, name, tracks: list }) }
  const usable = tracks.filter((t) => !t.blocked)
  add('Made for you', 'Recently played', recentlyPlayed(usable, 30))
  add('Made for you', 'Most played', usable.filter((t) => t.playCount > 1).sort((a, b) => b.playCount - a.playCount))
  add('Made for you', 'Favourites', usable.filter((t) => t.favourite))
  add('Made for you', 'Recently added', recentlyAdded(usable, 30))
  // by language, mood and decade — from what is saved here, never padded
  const home = useApp.getState().settings.musicLanguage
  const Home = home[0].toUpperCase() + home.slice(1)
  const local = usable.filter((t) => trackLanguage(t) === home)
  add(`${Home} hits`, `${Home} Latest Discoveries`, recentlyAdded(local, 50), 3)
  for (const m of ['melody', 'mass', 'romantic', 'sad', 'travel'] as const) add(`${Home} hits`, `${Home} ${m[0].toUpperCase()}${m.slice(1)} Songs`, local.filter((t) => classifyMood(t).slice(0, 2).some((x) => x.mode === (m as string))), 3)
  for (const [label, from] of [['90s Classics', 1990], ['2000s Hits', 2000], ['2010s Hits', 2010]] as const) add('Decades', `${Home} ${label}`, local.filter((t) => { const y = years.get(t.id); return !!y && y >= from && y < from + 10 }), 3)
  const plays = new Map<string, number>()
  for (const t of usable) if (t.artist) plays.set(t.artist, (plays.get(t.artist) ?? 0) + t.playCount)
  const top = [...plays].filter(([, n]) => n > 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a]) => a)
  add('Made for you', 'Based on your listening', usable.filter((t) => t.artist && top.includes(t.artist)).sort((a, b) => (a.lastPlayedAt ?? 0) - (b.lastPlayedAt ?? 0)), 3)
  const by = (key: (t: Track) => string | undefined) => { const m = new Map<string, Track[]>(); for (const t of usable) { const k = key(t); if (k) m.set(k, [...(m.get(k) ?? []), t]) } return [...m].sort((a, b) => b[1].length - a[1].length) }
  for (const [k, l] of by((t) => { const m = classifyMood(t)[0]; return m ? modeLabel(m.mode) : undefined }).slice(0, 8)) add('Mood collections', k, l, 3)
  for (const [k, l] of by((t) => trackLanguage(t) ?? undefined).slice(0, 5)) add('Languages', k[0].toUpperCase() + k.slice(1), l, 3)
  for (const [k, l] of by((t) => t.album).slice(0, 8)) add('Albums', k, l, 3)
  return out
}

export function Mixes({ tracks, playlists }: { tracks: Track[]; playlists: Playlist[] }) {
  // release years come from the soundtrack catalogue
  const years = new Map<string, number>()
  for (const p of playlists) for (const e of p.expected ?? []) if (e.trackId && e.year) years.set(e.trackId, e.year)
  const all = mixes(tracks, years)
  return <>{[...new Set(all.map((m) => m.group))].map((group) => (
    <Group key={group} title={group}>
      <Grid>{all.filter((m) => m.group === group).map((m) => (
        <CollectionCard key={m.name} label={`Play ${m.name}`} onClick={() => void usePlayer.getState().playTracks(m.tracks, 0)} cover={<Cover list={m.tracks} />} badge={<Play size={15} fill="currentColor" />}
          title={m.name} kind="Mix" meta={`${m.tracks.length} track${m.tracks.length === 1 ? '' : 's'}`} />
      ))}</Grid>
    </Group>
  ))}</>
}

/** "Movie or composer" box: shows matches as you type. Nothing is created until you tap one. */
export function Finder({ onOpen }: { onOpen: (id: string) => void }) {
  const [q, setQ] = useState(''); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [films, setFilms] = useState<Film[]>([])
  const fetchOn = useApp((s) => s.settings.agentAutoFetch)
  const latest = useRef(0)
  const text = q.trim()
  const artist = text.length > 1 ? ARTISTS.find((a) => a.re.test(text)) : undefined
  const lookUp = async () => {
    const mine = ++latest.current
    setMsg(''); setFilms([])
    if (!text || artist) return
    if (!fetchOn) { setMsg('Web Fetch is off. Turn it on in discovery settings to find films.'); return }
    setBusy(true)
    try {
      const found = await findFilms(text)
      if (mine !== latest.current) return
      setFilms(found.slice(0, 4))
      if (!found.length) setMsg(`No film called “${text}” was found. For a composer or singer, type their full name.`)
    } catch (e) { if (mine !== latest.current) return; setMsg(e instanceof Error ? e.message : 'The search failed.') }
    setBusy(false)
  }
  useEffect(() => {
    latest.current++; setBusy(false); setMsg(''); setFilms([])
    if (text.length < 2) return
    const t = setTimeout(() => void lookUp(), 700)
    return () => clearTimeout(t)
  }, [text, fetchOn])   // eslint-disable-line react-hooks/exhaustive-deps
  const open = async (make: () => Promise<string | null>, none: string) => {
    latest.current++; setBusy(true); setMsg('')
    try { const id = await make(); if (id) { setQ(''); onOpen(id) } else setMsg(none) }
    catch (e) { setMsg(e instanceof Error ? e.message : 'The search failed.') }
    setBusy(false)
  }
  const chip = 'm-button min-h-[40px] rounded-full border border-line bg-bg px-4 text-left disabled:opacity-40'
  return (
    <div className="mb-5">
      <form onSubmit={(e) => { e.preventDefault(); void lookUp() }}>
        <input type="search" enterKeyHint="search" aria-label="Find a movie or composer" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Movie or composer, e.g. Puli" className="h-11 w-full rounded-full border border-line bg-bg px-4 text-[16px]" />
      </form>
      {busy && <p role="status" className="m-meta mt-2">Finding…</p>}
      {msg && <p role="status" className="m-meta mt-2">{msg}</p>}
      {(artist || films.length > 0) && <div className="mt-2 flex flex-wrap gap-2">
        {artist && <button disabled={busy} className={chip} onClick={() => void open(async () => (await c.artistPlaylist(artist.name, artist.role)).playlist?.id ?? null, `No verified songs found for ${artist.name}.`)}>{artist.name} collection</button>}
        {films.map((f) => <button key={f.page} disabled={busy} className={chip} onClick={() => void open(async () => (await c.soundtrackPlaylist(f))?.id ?? null, `“${f.title}” has no soundtrack track list on Wikipedia.`)}>{f.title}{f.year ? ` (${f.year})` : ''}</button>)}
      </div>}
    </div>
  )
}

/** Subtle progress and the discovery switches. The first one is the same Web Fetch setting as in Assistant. */
export function Discovery() {
  const s = useApp((x) => x.settings); const patch = useApp((x) => x.patchSettings); const { running, message } = useCurator(); const [open, setOpen] = useState(false)
  const row = (label: string, key: keyof Settings, hint?: string) => (
    <label className="flex min-h-[44px] items-center justify-between gap-3 py-1 text-sm"><span>{label}{hint && <span className="block text-[12px] text-muted">{hint}</span>}</span>
      <input type="checkbox" role="switch" checked={!!s[key]} onChange={(e) => { void patch({ [key]: e.target.checked }); if (key === 'agentAutoFetch' && !e.target.checked) stopCuration() }} className="h-5 w-5 shrink-0 accent-[var(--accent)]" /></label>
  )
  return (
    <div className="mb-4">
      <div className="flex items-center gap-2">
        <p role="status" className="m-meta min-w-0 flex-1">{!s.agentAutoFetch ? 'Web Fetch is off: showing only what is on this device.' : message || (running ? 'Organising your music…' : '')}</p>
        {s.agentAutoFetch && <Button size="sm" disabled={running} onClick={() => void curate()}>{running ? 'Discovering…' : 'Discover'}</Button>}
        <button onClick={() => setOpen(true)} aria-label="Discovery settings" title="Discovery settings" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-muted hover:text-ink"><Settings2 size={17} /></button>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Music discovery">
        {row('Autoplay', 'musicAutoplay', 'When the list ends, songs with the same feeling follow')}
        {row('Smooth transitions', 'musicBlend', 'One song fades out, the next fades in')}
        {row('Web Fetch', 'agentAutoFetch', 'Search Wikidata, Wikipedia and YouTube for music')}
        {row('Automatic playlist discovery', 'musicAutoCurate')}
        {row('Refresh collections monthly', 'musicAutoRefresh')}
        {row('Auto-add found songs to my soundtrack playlists', 'musicAutoAdd', 'Off: you are asked first')}
        {row('Find playlist artwork', 'musicArtwork')}
        {row('Discover on Wi-Fi only', 'musicWifiOnly', 'Where the browser can tell')}
        <label className="flex min-h-[44px] items-center justify-between gap-3 text-sm">Discovery language
          <select value={s.musicLanguage} onChange={(e) => void patch({ musicLanguage: e.target.value as Settings['musicLanguage'] })} className="h-10 rounded-full border border-line bg-bg px-3">{['tamil', 'hindi', 'telugu', 'malayalam', 'english'].map((l) => <option key={l} value={l}>{l[0].toUpperCase() + l.slice(1)}</option>)}</select></label>
      </Modal>
    </div>
  )
}

/** On a playlist's page: what the soundtrack has that you can't play yet, and where the information came from. */
export function Details({ p }: { p: Playlist }) {
  const job = useMissing((x) => x.jobs[p.id])
  const [find_, setFind] = useState(''); const [decade, setDecade] = useState(0); const [shown, setShown] = useState(30)
  const all = c.missingOf(p)
  const decades = [...new Set(all.map((e) => (e.year ? Math.floor(e.year / 10) * 10 : 0)).filter(Boolean))].sort()
  const missing = all.filter((e) => (!decade || (e.year && Math.floor(e.year / 10) * 10 === decade)) && `${e.title} ${e.movie ?? ''} ${e.singers ?? ''}`.toLowerCase().includes(find_.toLowerCase()))
  const running = useCurator((x) => x.running)
  return (
    <>
      {p.auto && p.kind === 'composer' && <div className="mb-3 flex items-center gap-2 text-[13px] text-muted"><span>{p.status === 'complete' ? 'Complete for this source.' : running ? 'More is being fetched.' : 'Partly discovered.'}</span><Button size="sm" disabled={running} onClick={() => void curate({ only: p.entity })}>Refresh</Button></div>}
      {job && <p role="status" className="card mb-3 !px-3 !py-2 text-[13px] text-muted">{job.running ? `${job.message} ${job.added} found${job.failed ? `, ${job.failed} not found` : ''}, ${job.total - job.checked} to go${job.current ? ` · ${job.current}` : ''}` : job.message}</p>}
      {all.length > 0 && (
        <details className="card mb-4 !px-3 !py-1">
          <summary className="m-button flex min-h-[44px] cursor-pointer items-center justify-between gap-2">Not available yet ({all.length})<span className="m-label">Show</span></summary>
          {all.length > 8 && <div className="mb-2 flex gap-2"><input type="search" aria-label="Filter by song, movie or singer" placeholder="Song, movie or singer" value={find_} onChange={(e) => setFind(e.target.value)} className="h-10 min-w-0 flex-1 rounded-full border border-line bg-bg px-3 text-[14px]" />{decades.length > 1 && <select aria-label="Decade" value={decade} onChange={(e) => setDecade(Number(e.target.value))} className="h-10 rounded-full border border-line bg-bg px-3 text-sm"><option value={0}>All years</option>{decades.map((d) => <option key={d} value={d}>{d}s</option>)}</select>}</div>}
          <ul aria-label="Missing songs" className="text-[13px] text-muted">{missing.slice(0, shown).map((m) => <li key={`${m.page}${m.title}`} className="min-w-0 py-1"><span className="block truncate text-ink">{m.title}</span><span className="m-label block truncate">{[m.movie, m.singers].filter(Boolean).join(' · ')}{m.movie || m.singers ? ' · ' : ''}{whyMissing(p, m)}</span></li>)}</ul>
          {missing.length > shown && <button onClick={() => setShown(shown + 100)} className="mt-1 text-[13px] font-medium text-accent">Show more ({missing.length - shown})</button>}
          <div className="h-2" />
        </details>
      )}
    </>
  )
}

/** Where a playlist's information and picture came from. */
export function Credits({ p }: { p: Playlist }) {
  const art = coverOf(p)
  if (!p.sourceUrl && !art) return null
  return (
    <p className="m-label mt-4">
        {p.sourceUrl && <>Track names: <a href={p.sourceUrl} target="_blank" rel="noreferrer" className="underline">Wikipedia</a> (CC BY-SA). Playback: YouTube. </>}
        {art && <>Cover: <a href={art.source} target="_blank" rel="noreferrer" className="underline">{art.provider === 'tmdb' ? 'TMDB' : `${art.credit ?? 'Wikimedia Commons'}, ${art.license}`}</a>{art.provider === 'tmdb' && '. This product uses the TMDB API but is not endorsed or certified by TMDB.'}</>}
    </p>
  )
}
