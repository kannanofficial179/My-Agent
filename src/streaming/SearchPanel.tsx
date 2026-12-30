import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowUpLeft, History, Mic, MoreVertical, Search, SlidersHorizontal, X } from 'lucide-react'
import type { Video, VideoCategory, VideoCollection } from '@/db/types'
import { Button, Modal, cx } from '@/components/ui'
import * as lib from './library'
import { enqueue } from './player'
import * as api from './search'
import { sectionSaid, VoiceSearch } from './VoiceSearch'

const field = 'h-10 w-full min-w-0 truncate rounded-full border border-line bg-bg px-3 text-[13.5px]'
const chip = 'inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium transition active:scale-95 disabled:opacity-40'
const clock = (s: number) => { const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}` }
/** "Kinds" the API has no filter for are searched as extra words. */
const TOPIC = { movie: 'full movie', comedy: 'comedy', music: 'music video', serial: 'serial episode' }
type Pick_ = api.Kind | 'all' | keyof typeof TOPIC
const TYPES: [Pick_, string][] = [['all', 'All'], ['video', 'Videos'], ['movie', 'Movies'], ['serial', 'Serials'], ['music', 'Music videos'], ['comedy', 'Comedy'], ['playlist', 'Playlists'], ['channel', 'Channels']]
const LANGUAGES = [['', 'Any language'], ['ta', 'Tamil'], ['en', 'English'], ['hi', 'Hindi'], ['te', 'Telugu'], ['ml', 'Malayalam']]
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const ago = (date: string) => {
  const d = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 86400_000))
  const [n, unit] = d >= 365 ? [Math.floor(d / 365), 'year'] : d >= 30 ? [Math.floor(d / 30), 'month'] : d >= 7 ? [Math.floor(d / 7), 'week'] : [d, 'day']
  return d === 0 ? 'today' : `${n} ${unit}${n === 1 ? '' : 's'} ago`
}
const save = (r: api.Result, category: VideoCategory = 'other') => lib.saveResult(r, category)

/**
 * Searching YouTube. With `onClose` its field is the page's header (back arrow, field, clear), as in YouTube's own app: earlier
 * searches and matching saved videos are offered until there are results. Without it, it is a part of a page.
 */
export function SearchPanel({ collections, onPlay, target, initial, saved = [], open = true, focus = 0, onClose, onOpenSaved, onSection }: { onSection?: (tab: string) => void; collections: VideoCollection[]; onPlay: (videoId: string) => void; target?: VideoCollection; initial?: string; saved?: Video[]; open?: boolean; focus?: number; onClose?: () => void; onOpenSaved?: (id: string) => void }) {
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
  const mark = (words: string, kind = type) => JSON.stringify([words, kind, order, length, language, embeddable])
  const asked = useRef(initial ? mark(initial, 'video') : undefined)
  useEffect(() => {
    const words = q.trim()
    if (mark(q) === asked.current) return                                   // the assistant's search is already running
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
  const [voice, setVoice] = useState(false)
  const input = useRef<HTMLInputElement>(null); const [focused, setFocused] = useState(false); const [recent, setRecent] = useState(api.recentSearches)
  const done = useRef(0)
  useEffect(() => { if (open && focus !== done.current) { done.current = focus; input.current?.focus() } }, [open, focus])   // asked for by a press, not by coming back to the results
  const submit = (words: string) => { if (!words.trim()) return; asked.current = mark(words); setQ(words); input.current?.blur(); void run(words) }
  const suggesting = !busy && (items ? focused && q.trim() !== last.q.trim() : focused || !!onClose)
  const typed = q.trim().toLowerCase()
  const earlier = recent.filter((s) => s.toLowerCase() !== typed && s.toLowerCase().includes(typed)).slice(0, 8)
  const kept = typed && onOpenSaved ? lib.searchVideos(saved, typed).slice(0, 4) : []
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
      <form onSubmit={(e) => { e.preventDefault(); submit(q) }} className={cx('flex items-center gap-2', onClose && 'sticky top-0 z-20 -mx-3.5 -mt-4 bg-bg px-3.5 pb-2 pt-[max(12px,env(safe-area-inset-top))] sm:mx-0 sm:px-0')}>
        {onClose && <button type="button" aria-label="Close search" onClick={onClose} className="-ml-2 grid h-11 w-10 shrink-0 place-items-center rounded-full hover:bg-surface-2 active:scale-95"><ArrowLeft size={21} /></button>}
        <div className="relative min-w-0 flex-1">
          {!onClose && <Search size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />}
          <input ref={input} type="search" enterKeyHint="search" autoComplete="off" aria-label="Search YouTube videos" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => { setFocused(true); setRecent(api.recentSearches()) }} onBlur={() => setFocused(false)} onKeyDown={(e) => { if (e.key === 'Escape' && onClose) onClose() }} placeholder="Search videos" className={cx('h-11 w-full !rounded-full border border-transparent bg-surface-2 pr-11 text-[16px] outline-none focus:border-line [&::-webkit-search-cancel-button]:hidden', onClose ? 'pl-4' : 'pl-10')} />
          {q && <button type="button" aria-label="Clear search" onMouseDown={(e) => e.preventDefault()} onClick={() => { setQ(''); input.current?.focus() }} className="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-full text-muted hover:text-ink"><X size={18} /></button>}
        </div>
        <button type="button" aria-label="Search with your voice" title="Search with your voice" onClick={() => { input.current?.blur(); setVoice(true) }} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-2 transition hover:bg-surface-3 active:scale-95"><Mic size={20} /></button>
      </form>
      {voice && <VoiceSearch onClose={() => setVoice(false)} onText={(t) => { setVoice(false); const to = onSection && sectionSaid(t); if (to) onSection(to); else submit(t.replace(/[.?!]+$/, '')) }} />}
      {/* pressing a suggestion must not take the focus first: the list would be gone before the tap lands */}
      {suggesting && (kept.length > 0 || earlier.length > 0) && <ul aria-label="Search suggestions" onMouseDown={(e) => e.preventDefault()} className="mt-1">
        {kept.map((v) => <li key={v.id}><button type="button" onClick={() => { input.current?.blur(); onOpenSaved?.(v.id) }} className="flex min-h-[48px] w-full items-center gap-4 rounded-xl px-1 text-left hover:bg-surface-2"><Search size={18} className="shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate text-[15px]">{v.title}</span><img src={lib.thumb(v)} alt="" className="h-9 w-16 shrink-0 rounded-md object-cover" /></button></li>)}
        {earlier.map((s) => <li key={s} className="flex items-center rounded-xl hover:bg-surface-2"><button type="button" onClick={() => submit(s)} className="flex min-h-[48px] min-w-0 flex-1 items-center gap-4 px-1 text-left"><History size={18} className="shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate text-[15px]">{s}</span></button><button type="button" aria-label={`Edit “${s}”`} onClick={() => { setQ(s); input.current?.focus() }} className="grid h-11 w-11 shrink-0 place-items-center text-muted"><ArrowUpLeft size={18} /></button></li>)}
      </ul>}
      {hasKey && !suggesting && (items || busy || error) && <div className="hide-scrollbar -mx-3.5 mt-1 flex gap-2 overflow-x-auto px-3.5 py-1 sm:mx-0 sm:px-0">
        <button type="button" aria-expanded={filters} onClick={() => setFilters(!filters)} className={cx(chip, 'bg-surface-2')}><SlidersHorizontal size={15} />Filters{active ? ` (${active})` : ''}</button>
        <div role="radiogroup" aria-label="Result type" className="flex gap-2">{TYPES.map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={type === id} disabled={embeddable} onClick={() => setType(id)} className={cx(chip, type === id ? 'bg-ink text-bg' : 'bg-surface-2')}>{label}</button>)}</div>
      </div>}
      {filters && !suggesting && <div className="bobo-in mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <select aria-label="Sort by" value={order} onChange={(e) => setOrder(e.target.value as typeof order)} className={field}><option value="relevance">Relevance</option><option value="date">Newest</option><option value="viewCount">Most viewed</option></select>
        <select aria-label="Duration" value={length} onChange={(e) => setLength(e.target.value as typeof length)} className={field}><option value="">Any length</option><option value="short">Under 4 min</option><option value="medium">4–20 min</option><option value="long">Over 20 min</option></select>
        <select aria-label="Preferred language" value={language} onChange={(e) => setLanguage(e.target.value)} className={field}>{LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <label className="col-span-2 flex min-h-[40px] items-center gap-2 text-[13px] sm:col-span-3"><input type="checkbox" checked={embeddable} onChange={(e) => setEmbeddable(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />Only videos that play here</label>
        {hasKey && <p className="col-span-2 text-[12px] text-muted sm:col-span-3">{api.searchesToday()} of {api.DAILY_SEARCHES} searches used today on this device</p>}
      </div>}
      {!hasKey && <p className="mt-2 text-sm text-muted">Search needs your own YouTube Data API key. <Link to="/settings?s=modules" className="text-accent underline">Add it in Settings → Modules</Link>.</p>}
      {error && <p role="alert" className="mt-3 rounded-2xl bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}
      {note && <p role="status" className="mt-3 text-sm">{note}</p>}
      {items && !suggesting && (
        <div className="mt-3">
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
