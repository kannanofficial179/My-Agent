import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Play, Search } from 'lucide-react'
import type { VideoCategory, VideoCollection } from '@/db/types'
import { Button, Modal, cx } from '@/components/ui'
import * as lib from './library'
import * as api from './search'

const field = 'rounded-xl border border-line bg-bg px-3 py-2 text-sm'
const clock = (s: number) => { const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}` }
const save = (r: api.Result, category: VideoCategory = 'other') => lib.saveResult(r, category)

export function SearchPanel({ collections, onPlay, target, initial }: { collections: VideoCollection[]; onPlay: (videoId: string) => void; target?: VideoCollection; initial?: string }) {
  const [q, setQ] = useState(initial ?? ''); const [type, setType] = useState<api.Kind | 'all'>(initial ? 'video' : 'all'); const [embeddable, setEmbeddable] = useState(false)
  const [items, setItems] = useState<api.Result[] | null>(null); const [next, setNext] = useState<string>(); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [note, setNote] = useState('')
  const [channel, setChannel] = useState<{ id: string; info: Awaited<ReturnType<typeof api.channelInfo>> } | null>(null)
  const [last, setLast] = useState<{ q: string; channelId?: string }>({ q: '' })
  const hasKey = !!api.getSearchKey()

  // A search runs only when asked (each one uses daily quota), never while typing.
  const run = async (query: string, o: { channelId?: string; pageToken?: string } = {}) => {
    if (busy) return
    setBusy(true); setError(''); setNote(''); setLast({ q: query, channelId: o.channelId })
    try {
      const page = await api.search(query, { type, embeddable, ...o })
      setItems((prev) => (o.pageToken ? [...(prev ?? []), ...page.items] : page.items)); setNext(page.next)
    } catch (e) { setError(e instanceof Error ? e.message : 'Search failed.') }
    setBusy(false)
  }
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
    if (target === 'movie' || target === 'serial') { const v = await save(r, target); await lib.updateVideo(v.id, { category: target }); setNote(`Saved “${r.title}” as a ${target}.`) }
    else if (target) { const v = await save(r); await lib.addToCollection(target, v.id); setNote(`Added “${r.title}” to ${collections.find((c) => c.id === target)?.name}.`) }
  }

  return (
    <section aria-label="Search YouTube" className="mb-6">
      <div className="glass glass-strong rounded-3xl p-3">
      <form onSubmit={(e) => { e.preventDefault(); void run(q) }} className="flex gap-2">
        <input type="search" aria-label="Search YouTube videos" list="gm-recent" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search movies, serials, videos…" className={cx(field, 'min-w-0 flex-1 !rounded-full !px-4 !py-3 text-[15px]')} />
        <datalist id="gm-recent">{api.recentSearches().map((s) => <option key={s} value={s} />)}</datalist>
        <Button variant="primary" type="submit" disabled={busy || !q.trim()} icon={<Search size={15} />}>Search</Button>
      </form>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-[13px] text-muted">
        <select aria-label="Result type" value={type} onChange={(e) => setType(e.target.value as api.Kind | 'all')} disabled={embeddable} className={field}><option value="all">Everything</option><option value="video">Videos</option><option value="playlist">Playlists</option><option value="channel">Channels</option></select>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={embeddable} onChange={(e) => setEmbeddable(e.target.checked)} />Only videos that play here</label>
        {hasKey && <span>{api.searchesToday()} of {api.DAILY_SEARCHES} daily searches used on this device</span>}
      </div>
      </div>
      {!hasKey && <p className="mt-2 text-sm text-muted">Search needs your own YouTube Data API key. <Link to="/settings?s=modules" className="text-accent underline">Add it in Settings → Modules</Link>.</p>}
      {items === null && api.recentSearches().length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{api.recentSearches().map((s) => <button key={s} onClick={() => { setQ(s); void run(s) }} className="rounded-full border border-line px-3 py-1 text-[12.5px]">{s}</button>)}</div>}
      {error && <p role="alert" className="mt-3 rounded-2xl bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}
      {note && <p role="status" className="mt-3 text-sm">{note}</p>}
      {items && (
        <div className="mt-3">
          <button onClick={() => { setItems(null); setNext(undefined); setError(''); setNote('') }} className="mb-2 text-sm font-medium text-accent">Close results</button>
          {!items.length && !busy && <p className="text-sm text-muted">No results.</p>}
          <ul aria-label="Search results" className="space-y-2">
            {items.map((r) => (
              <li key={`${r.kind}${r.id}`} className="card flex flex-wrap items-center gap-3 !p-2">
                <img src={r.thumbnail} alt="" loading="lazy" className={cx('h-16 shrink-0 object-cover', r.kind === 'channel' ? 'w-16 rounded-full' : 'w-28 rounded-xl')} />
                <div className="min-w-0 flex-1 basis-48">
                  <div className="line-clamp-2 text-sm font-medium">{r.title}</div>
                  <div className="text-xs text-muted">{[r.kind !== 'video' ? r.kind : null, r.kind !== 'channel' ? r.channel : null, r.durationSec ? clock(r.durationSec) : null, r.published].filter(Boolean).join(' · ')}</div>
                  {r.embeddable === false && <div className="text-xs text-bad">The owner doesn’t allow this to play inside other apps.</div>}
                </div>
                {r.kind === 'video' && <>
                  <Button disabled={r.embeddable === false} onClick={async () => onPlay((await save(r)).id)} icon={<Play size={14} />}>Play</Button>
                  {target && <Button variant="primary" onClick={() => void addTo(r, target.id)}>Add</Button>}
                  <select aria-label={`Add ${r.title} to`} value="" onChange={(e) => void addTo(r, e.target.value)} className={field}><option value="">Add to…</option><option value="movie">Movies</option><option value="serial">Serials</option>{collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                  {r.channelId && <Button onClick={() => void openChannel(r.channelId)}>Channel</Button>}
                </>}
                {r.kind === 'playlist' && <Button onClick={() => void importPlaylist(r)}>Save playlist</Button>}
                {r.kind === 'channel' && <Button onClick={() => void openChannel(r.id)}>Open channel</Button>}
              </li>
            ))}
          </ul>
          {next && <div className="mt-3 text-center"><Button disabled={busy} onClick={() => void run(last.q, { channelId: last.channelId, pageToken: next })}>More results (uses 1 search)</Button></div>}
        </div>
      )}
      {busy && <p role="status" className="mt-3 text-sm text-muted">Searching…</p>}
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
