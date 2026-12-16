import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { MoreVertical, Search, SlidersHorizontal } from 'lucide-react'
import type { VideoCategory, VideoCollection } from '@/db/types'
import { Button, Modal, cx } from '@/components/ui'
import * as lib from './library'
import { enqueue } from './player'
import * as api from './search'

const field = 'h-10 w-full min-w-0 truncate rounded-full border border-line bg-bg px-3 text-[13.5px]'
const clock = (s: number) => { const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}` }
/** "Kinds" the API has no filter for are searched as extra words. */
const TOPIC = { movie: 'full movie', comedy: 'comedy', music: 'music video', serial: 'serial episode' }
type Pick_ = api.Kind | 'all' | keyof typeof TOPIC
const LANGUAGES = [['', 'Any language'], ['ta', 'Tamil'], ['en', 'English'], ['hi', 'Hindi'], ['te', 'Telugu'], ['ml', 'Malayalam']]
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const ago = (date: string) => {
  const d = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 86400_000))
  const [n, unit] = d >= 365 ? [Math.floor(d / 365), 'year'] : d >= 30 ? [Math.floor(d / 30), 'month'] : d >= 7 ? [Math.floor(d / 7), 'week'] : [d, 'day']
  return d === 0 ? 'today' : `${n} ${unit}${n === 1 ? '' : 's'} ago`
}
const save = (r: api.Result, category: VideoCategory = 'other') => lib.saveResult(r, category)

export function SearchPanel({ collections, onPlay, target, initial }: { collections: VideoCollection[]; onPlay: (videoId: string) => void; target?: VideoCollection; initial?: string }) {
  const [q, setQ] = useState(initial ?? ''); const [type, setType] = useState<Pick_>(initial ? 'video' : 'all'); const [embeddable, setEmbeddable] = useState(false)
  const [items, setItems] = useState<api.Result[] | null>(null); const [next, setNext] = useState<string>(); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [note, setNote] = useState('')
  const [channel, setChannel] = useState<{ id: string; info: Awaited<ReturnType<typeof api.channelInfo>> } | null>(null)
  const [last, setLast] = useState<{ q: string; channelId?: string }>({ q: '' })
  const hasKey = !!api.getSearchKey()
  const [order, setOrder] = useState<'relevance' | 'date' | 'viewCount'>('relevance'); const [length, setLength] = useState<'' | 'short' | 'medium' | 'long'>(''); const [language, setLanguage] = useState('')
  const [filters, setFilters] = useState(false)
  const active = [order !== 'relevance', !!length, !!language, embeddable].filter(Boolean).length
  // only the newest search may show its answer; the same one is never sent twice at once
  const latest = useRef(0); const pendingKey = useRef('')

  // Runs by itself once typing pauses (below); Enter runs it at once.
  const run = async (query: string, o: { channelId?: string; pageToken?: string } = {}) => {
    const topic = TOPIC[type as keyof typeof TOPIC]
    const words = topic && !o.channelId ? `${query} ${topic}` : query
    const options = { type: (topic ? 'video' : type) as api.Kind | 'all', embeddable, order, length: length || undefined, language: language || undefined, ...o }
    const key = JSON.stringify([words, options])
    if (pendingKey.current === key) return
    pendingKey.current = key
    const mine = ++latest.current
    setBusy(true); setError(''); setNote(''); setLast({ q: query, channelId: o.channelId })
    try {
      const page = await api.search(words, options)
      if (mine !== latest.current) return
      setItems((prev) => (o.pageToken ? [...(prev ?? []), ...page.items] : page.items)); setNext(page.next)
    } catch (e) { if (mine !== latest.current) return; setError(e instanceof Error ? e.message : 'Search failed.') }
    pendingKey.current = ''; setBusy(false)
  }
  const cancel = () => { latest.current++; pendingKey.current = ''; setBusy(false) }
  const queue = async (r: api.Result) => {
    const done = await enqueue((await save(r)).id)
    setNote(done === 'added' ? `Added “${r.title}” to the queue.` : done === 'opened' ? `“${r.title}” is ready in the player.` : `“${r.title}” is already in the queue.`)
  }
  // each search uses daily quota, so wait for a pause and at least three letters
  const asked = useRef(initial)
  useEffect(() => {
    const words = q.trim()
    if (q === asked.current) return                                   // the assistant's search is already running
    asked.current = undefined
    if (!words) { cancel(); setItems(null); setNext(undefined); setError(''); return }
    if (words.length < 3 || !api.getSearchKey()) return
    const t = setTimeout(() => void run(words), 900)
    return () => clearTimeout(t)
  }, [q, type, order, length, language, embeddable])   // eslint-disable-line react-hooks/exhaustive-deps
  // a search the assistant asked for
  useEffect(() => {
    if (!initial || !api.getSearchKey()) return
    setQ(initial); setType('video'); setError(''); setLast({ q: initial })
    api.search(initial, { type: 'video' }).then((page) => { setItems(page.items); setNext(page.next) }, (e) => setError(e instanceof Error ? e.message : 'Search failed.'))
  }, [initial])
  const openChannel = async (id: string) => {
    setError('')
    try { setChannel({ id, info: await api.channelInfo(id) }) } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t load the channel.') }
  }
  const importPlaylist = async (r: api.Result) => {
    setNote('Importing…'); setError('')
    try {
      const list = await api.playlistVideos(r.id, (n) => setNote(`Importing… ${n} read`))
      const saved = await lib.savePlaylist(r.id, r.title, list.videos)
      setNote(`Saved “${saved.collection.name}” to My Playlists: ${saved.total} videos (${saved.added} new), ${list.unavailable} private or deleted${saved.blocked ? `, ${saved.blocked} that the owner won’t let play inside other apps` : ''}${list.more ? '. The list is very long, so only the first 5,000 were read' : ''}.`)
    } catch (e) { setNote(''); setError(e instanceof Error ? e.message : 'Import failed.') }
  }
  const addTo = async (r: api.Result, target: string) => {
    if (target === 'next') { await enqueue((await save(r)).id, true); setNote(`“${r.title}” plays next.`) }
    else if (target.startsWith('new:')) { const c = await lib.createCollection(target.slice(4), 'custom'); await lib.addToCollection(c.id, (await save(r)).id); setNote(`Added “${r.title}” to ${c.name}.`) }
    else if (target === 'movie' || target === 'serial') { const v = await save(r, target); await lib.updateVideo(v.id, { category: target }); setNote(`Saved “${r.title}” as a ${target}.`) }
    else if (target) { const v = await save(r); await lib.addToCollection(target, v.id); setNote(`Added “${r.title}” to ${collections.find((c) => c.id === target)?.name}.`) }
  }

  return (
    <section aria-label="Search YouTube" className="mb-6">
      <div className="glass glass-strong mx-auto max-w-2xl rounded-3xl p-3">
      <form onSubmit={(e) => { e.preventDefault(); void run(q) }} className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input type="search" enterKeyHint="search" aria-label="Search YouTube videos" list="gm-recent" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search videos" className="h-11 w-full rounded-full border border-line bg-bg pl-10 pr-3 text-[16px]" />
        </div>
        <datalist id="gm-recent">{api.recentSearches().map((s) => <option key={s} value={s} />)}</datalist>
      </form>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[12rem_auto] sm:justify-start">
        <select aria-label="Result type" value={type} onChange={(e) => setType(e.target.value as Pick_)} disabled={embeddable} className={field}><option value="all">Everything</option><option value="video">Videos</option><option value="playlist">Playlists</option><option value="channel">Channels</option><option value="movie">Movies</option><option value="comedy">Comedy</option><option value="music">Music videos</option><option value="serial">Serials</option></select>
        <button type="button" aria-expanded={filters} onClick={() => setFilters(!filters)} className={cx(field, 'inline-flex items-center justify-center gap-2 sm:w-36')}><SlidersHorizontal size={15} />Filters{active ? ` (${active})` : ''}</button>
      </div>
      {filters && <div className="bobo-in mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <select aria-label="Sort by" value={order} onChange={(e) => setOrder(e.target.value as typeof order)} className={field}><option value="relevance">Relevance</option><option value="date">Newest</option><option value="viewCount">Most viewed</option></select>
        <select aria-label="Duration" value={length} onChange={(e) => setLength(e.target.value as typeof length)} className={field}><option value="">Any length</option><option value="short">Under 4 min</option><option value="medium">4–20 min</option><option value="long">Over 20 min</option></select>
        <select aria-label="Preferred language" value={language} onChange={(e) => setLanguage(e.target.value)} className={field}>{LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <label className="col-span-2 flex min-h-[40px] items-center gap-2 text-[13px] sm:col-span-3"><input type="checkbox" checked={embeddable} onChange={(e) => setEmbeddable(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />Only videos that play here</label>
      </div>}
      {hasKey && <p className="mt-2 px-1 text-[11.5px] text-muted">{api.searchesToday()} of {api.DAILY_SEARCHES} daily searches used on this device (counted here, not by Google)</p>}
      </div>
      {!hasKey && <p className="mt-2 text-sm text-muted">Search needs your own YouTube Data API key. <Link to="/settings?s=modules" className="text-accent underline">Add it in Settings → Modules</Link>.</p>}
      {error && <p role="alert" className="mt-3 rounded-2xl bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}
      {note && <p role="status" className="mt-3 text-sm">{note}</p>}
      {items && (
        <div className="mt-3">
          <button onClick={() => { setItems(null); setNext(undefined); setError(''); setNote('') }} className="mb-2 text-sm font-medium text-accent">Close results</button>
          {!items.length && !busy && <p className="text-sm text-muted">No results.</p>}
          <ul aria-label="Search results" className="grid grid-cols-1 gap-x-3 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((r) => {
              const playable = r.kind === 'video' && r.embeddable !== false
              const open = () => { if (playable) void save(r).then((v) => onPlay(v.id)); else if (r.kind === 'channel') void openChannel(r.id); else if (r.kind === 'playlist') void importPlaylist(r) }
              const label = playable ? `Play ${r.title}` : r.kind === 'channel' ? `Open channel ${r.title}` : r.kind === 'playlist' ? `Save playlist ${r.title}` : r.title
              return (
                <li key={`${r.kind}${r.id}`} className="min-w-0">
                  <button type="button" aria-label={label} disabled={r.kind === 'video' && !playable} onClick={open} className="relative block aspect-video w-full overflow-hidden rounded-2xl bg-surface-2 transition active:scale-[0.98]">
                    <img src={r.thumbnail.replace('/mqdefault.', '/hq720.')} onError={(e) => { if (e.currentTarget.src !== r.thumbnail) e.currentTarget.src = r.thumbnail }} alt="" loading="lazy" className={cx('h-full w-full', r.kind === 'channel' ? 'object-contain' : 'object-cover')} />
                    {(!!r.durationSec || r.kind !== 'video') && <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[12px] font-medium tabular-nums text-white">{r.durationSec ? clock(r.durationSec) : r.kind === 'playlist' ? 'Playlist · tap to save' : 'Channel'}</span>}
                  </button>
                  <div className="mt-2 flex items-start gap-1 px-0.5">
                    <div className="min-w-0 flex-1">
                      <div onClick={open} className="line-clamp-2 cursor-pointer break-words text-[14.5px] font-medium leading-snug">{r.title}</div>
                      <div className="truncate text-[12.5px] text-muted">{[r.kind !== 'channel' && r.channel, r.views !== undefined && `${compact.format(r.views)} views`, r.kind !== 'channel' && r.published && ago(r.published)].filter(Boolean).join(' · ')}</div>
                      {r.embeddable === false && <div className="text-[12px] text-bad">Can’t play inside other apps. <a href={`https://www.youtube.com/watch?v=${r.id}`} target="_blank" rel="noreferrer" className="underline">Watch on YouTube</a></div>}
                    </div>
                    {r.kind === 'video' && (
                      // a native menu: it never gets clipped and works with the keyboard and screen readers
                      <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted">
                        <MoreVertical size={18} aria-hidden />
                        <select aria-label={`Add ${r.title} to`} value="" onChange={(e) => { const v = e.target.value; if (v === 'queue') void queue(r); else if (v === 'channel') void openChannel(r.channelId); else void addTo(r, v) }} className="absolute inset-0 cursor-pointer opacity-0">
                          <option value="">More actions</option>
                          {target && <option value={target.id}>Add to {target.name}</option>}
                          {playable && <><option value="queue">Add to queue</option><option value="next">Play next</option></>}
                          {r.channelId && <option value="channel">Open channel</option>}
                          <optgroup label="Add to"><option value="movie">Movies</option><option value="serial">Serials</option>{lib.DEFAULT_COLLECTIONS.filter((n) => !collections.some((c) => c.name === n)).map((n) => <option key={n} value={`new:${n}`}>{n}</option>)}{collections.filter((c) => c.id !== target?.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
                        </select>
                      </span>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          {next && <div className="mt-3 text-center"><Button disabled={busy} onClick={() => void run(last.q, { channelId: last.channelId, pageToken: next })}>More results (uses 1 search)</Button></div>}
        </div>
      )}
      {busy && <p role="status" className="mt-3 text-sm text-muted">Searching… <button onClick={cancel} className="font-medium text-accent">Cancel</button></p>}
      <Modal open={!!channel} onClose={() => setChannel(null)} title={channel?.info?.title ?? 'Channel'}>
        {channel?.info ? <div className="space-y-3 text-sm">
          <img src={channel.info.thumbnail} alt="" className="h-20 w-20 rounded-full" />
          <p className="text-muted">{[channel.info.subscribers && `${Number(channel.info.subscribers).toLocaleString()} subscribers`, channel.info.videos && `${Number(channel.info.videos).toLocaleString()} videos`].filter(Boolean).join(' · ')}</p>
          <p className="line-clamp-6 whitespace-pre-line">{channel.info.description}</p>
          <Button onClick={() => { const id = channel.id; setChannel(null); void run('', { channelId: id }) }}>Latest videos (uses 1 search)</Button>
        </div> : <p className="text-sm text-muted">This channel isn’t available.</p>}
      </Modal>
    </section>
  )
}
