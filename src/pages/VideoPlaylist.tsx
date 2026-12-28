import { askConfirm } from '../components/Dialogs'

import { fromVideos } from '@/share/serialize'
import { ShareIcon } from '@/share/ui/ShareButton'
import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, ListVideo, Play, Plus, RefreshCw, Shuffle, Trash2, X } from 'lucide-react'
import { Button, Empty, Modal, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import * as lib from '@/streaming/library'
import * as p from '@/streaming/player'
import { SearchPanel } from '@/streaming/SearchPanel'
import { playlistVideos } from '@/streaming/search'
import { clock, useData } from './Streaming'
import { AboveVideo } from '@/streaming/stage'
import { usePagePublish } from '@/agent/page/context'
import { useCinema, Where } from '@/streaming/ui/bits'

const tool = 'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 transition active:scale-95'
const field = 'w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm'

function NewPlaylist() {
  const [name, setName] = useState(''); const [description, setDescription] = useState(''); const navigate = useNavigate()
  const create = async (e: React.FormEvent) => {
    e.preventDefault(); if (!name.trim()) return
    const c = await lib.createCollection(name, 'playlist')
    if (description.trim()) await lib.saveCollection({ ...c, description: description.trim() })
    navigate(`/streaming/playlist/${c.id}`, { replace: true })
  }
  return (
    <form onSubmit={create} className="mx-auto max-w-lg space-y-3">
      <Link to="/streaming?tab=playlists" className="inline-flex items-center gap-1 text-sm font-medium text-accent"><ArrowLeft size={14} />My playlists</Link>
      <h1 className="text-[28px] font-semibold tracking-tight">New video playlist</h1>
      <label className="block text-sm">Playlist name<input value={name} onChange={(e) => setName(e.target.value)} className={field} maxLength={80} required autoFocus /></label>
      <label className="block text-sm">Description (optional)<textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className={field} /></label>
      <Button variant="primary" type="submit">Create playlist</Button>
    </form>
  )
}

export default function VideoPlaylist() {
  useCinema(); const { id } = useParams(); const enabled = useApp((s) => s.settings.streamingEnabled)
  const data = useData(); const current = p.useVideo((s) => s.video?.id); const navigate = useNavigate()
  const [adding, setAdding] = useState(false); const [shown, setShown] = useState(100); const [filter, setFilter] = useState(''); const [note, setNote] = useState('')
  const viewing = data?.collections.find((x) => x.id === id)
  usePagePublish('collection', viewing ? { entity: { type: 'collection', id: viewing.id, name: viewing.name } } : null)
  if (!enabled) return <Navigate to="/music" replace />
  if (id === 'new') return <NewPlaylist />
  if (!data) return null
  const c = data.collections.find((x) => x.id === id)
  if (!c) return <Empty title="This playlist no longer exists"><Link to="/streaming?tab=playlists" className="text-accent underline">Back to playlists</Link></Empty>

  const byId = new Map(data.videos.map((v) => [v.id, v]))
  const videos = c.items.map((i) => byId.get(i.videoId)).filter((v) => !!v)
  const ids = videos.map((v) => v.id)
  const cover = byId.get(c.coverVideoId ?? ids[0] ?? '')
  const seconds = videos.reduce((n, v) => n + (v.durationSec ?? 0), 0)
  const known = videos.every((v) => v.durationSec)
  const matches = filter.trim() ? new Set(lib.searchVideos(videos, filter).map((v) => v.id)) : null
  const rows = videos.map((v, i) => ({ v, i })).filter((x) => !matches || matches.has(x.v.id))
  const blocked = videos.filter((v) => v.blocked).length
  const playable = ids.filter((_, i) => !videos[i].blocked)
  const refresh = async () => {
    setNote('Reading the playlist…')
    try {
      const list = await playlistVideos(c.sourceListId!, (n) => setNote(`Reading the playlist… ${n}`))
      const r = await lib.savePlaylist(c.sourceListId!, c.name, list.videos)
      setNote(`Up to date: ${r.total} videos (${r.added} new), ${list.unavailable} private or deleted.`)
    } catch (e) { setNote(e instanceof Error ? e.message : 'The playlist couldn’t be updated.') }
  }
  const open = (videoId: string, queue = ids) => { void p.openVideo(videoId, { autoplay: true, queue, collectionId: c.id }); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const shuffle = () => { const q = [...(playable.length ? playable : ids)]; for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [q[i], q[j]] = [q[j], q[i]] } open(q[0], q) }

  return (
    <div>
      <AboveVideo><Link to="/streaming?tab=playlists" className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-accent"><ArrowLeft size={14} />My playlists</Link></AboveVideo>
      <div className="grid gap-6 lg:grid-cols-[320px_1fr] lg:items-start">
        <header data-share-host className="relative overflow-hidden rounded-[28px] shadow-xl lg:sticky lg:top-4">
          {cover && <img src={lib.thumb(cover)} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-125 object-cover opacity-60 blur-2xl" />}
          <div className="glass glass-strong relative space-y-3 rounded-[28px] p-4">
            <div className="grid aspect-video place-items-center overflow-hidden rounded-2xl bg-surface-2 text-muted shadow-lg">{cover ? <img src={lib.thumb(cover)} alt="" className="h-full w-full object-cover" /> : <ListVideo size={32} />}</div>
            <textarea aria-label="Playlist name" rows={c.name.length > 22 ? 2 : 1} maxLength={80} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} key={c.name} defaultValue={c.name} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== c.name) void lib.saveCollection({ ...c, name }) }} className="block w-full resize-none bg-transparent text-[24px] font-semibold leading-tight tracking-tight outline-none [field-sizing:content]" />
            <input aria-label="Description" key={`d${c.description}`} defaultValue={c.description} placeholder="Add a description" onBlur={(e) => { if (e.target.value !== (c.description ?? '')) void lib.saveCollection({ ...c, description: e.target.value }) }} className="w-full bg-transparent text-sm text-muted outline-none" />
            <p className="text-[13px] text-muted">{videos.length} video{videos.length === 1 ? '' : 's'}{seconds && known ? ` · ${clock(seconds)}` : ''}{blocked ? ` · ${blocked} can’t play here` : ''}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" className="min-w-[8.5rem] flex-1 whitespace-nowrap" disabled={!ids.length} onClick={() => open(playable[0] ?? ids[0])} icon={<Play size={15} fill="currentColor" />}>Play all</Button>
              <Button className="min-w-[8.5rem] flex-1 whitespace-nowrap" disabled={!ids.length} onClick={shuffle} icon={<Shuffle size={15} />}>Shuffle</Button>
              <button aria-label="Add saved" title="Add saved videos" onClick={() => setAdding(true)} className={tool}><Plus size={17} /></button>
              {c.sourceListId && <button aria-label="Update playlist" title="Fetch new videos" onClick={() => void refresh()} className={tool}><RefreshCw size={16} /></button>}
              <ShareIcon build={() => fromVideos(videos, c)} label="Share playlist" className={tool} />
              <button aria-label="Delete" title="Delete playlist" className={cx(tool, 'text-bad')} onClick={() => { void askConfirm(`Delete the playlist “${c.name}”?`, { body: 'The videos stay in your library.', yes: 'Delete', danger: true }).then((ok) => { if (ok) void lib.deleteCollection(c.id).then(() => navigate('/streaming?tab=playlists', { replace: true })) }) }}><Trash2 size={16} /></button>
            </div>
            {note && <p role="status" className="text-[12.5px] text-muted">{note}</p>}
          </div>
        </header>

        <div className="min-w-0">
          <SearchPanel collections={data.collections} target={c} onPlay={(videoId) => open(videoId, ids.includes(videoId) ? ids : [videoId])} />
          {!videos.length ? <Empty icon={<ListVideo size={26} />} title="This playlist is empty">Search above and tap “Add”, or use “Add saved”.</Empty> : (
            <div className="glass glass-strong rounded-3xl p-2">
            {videos.length > 12 && <input type="search" aria-label="Find in playlist" placeholder="Find in this playlist" value={filter} onChange={(e) => setFilter(e.target.value)} className={cx(field, 'mb-2')} />}
            <ol aria-label="Playlist videos" className="space-y-1">
              {rows.slice(0, shown).map(({ v, i }) => (
                <li key={v.id} className={cx('flex flex-wrap items-center gap-x-2 rounded-2xl p-2 sm:flex-nowrap', current === v.id ? 'bg-accent/12' : 'hover:bg-surface-2')}>
                  <span className="w-6 shrink-0 text-center text-[13px] tabular-nums text-muted">{current === v.id ? '▶' : i + 1}</span>
                  <button onClick={() => open(v.id)} aria-label={`Play ${v.title}`} className="flex min-w-0 flex-1 basis-[calc(100%-2rem)] items-center gap-3 text-left sm:basis-0">
                    <span className="relative shrink-0"><img src={lib.thumb(v)} alt="" loading="lazy" className="h-14 w-24 rounded-xl object-cover" />{!!v.durationSec && <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 text-[10.5px] tabular-nums text-white">{clock(v.durationSec)}</span>}</span>
                    <span className="min-w-0"><span className="line-clamp-2 break-words text-sm font-medium">{v.title}</span><span className={cx('block truncate text-xs', v.blocked ? 'text-bad' : 'text-muted')}>{v.blocked ? 'Can’t play inside Hobbay' : v.channel}</span></span><Where v={v} className="ml-auto shrink-0" />
                  </button>
                  <div className="ml-auto flex shrink-0">
                    <button aria-label={`Move ${v.title} up`} disabled={i === 0} onClick={() => void lib.moveItem(c.id, i, i - 1)} className="rounded-full p-2 text-muted disabled:opacity-30"><ArrowUp size={16} /></button>
                    <button aria-label={`Move ${v.title} down`} disabled={i === videos.length - 1} onClick={() => void lib.moveItem(c.id, i, i + 1)} className="rounded-full p-2 text-muted disabled:opacity-30"><ArrowDown size={16} /></button>
                  </div>
                  <button aria-label={`Remove ${v.title} from playlist`} onClick={() => void lib.removeFromCollection(c.id, v.id)} className="shrink-0 rounded-full p-2 text-muted"><X size={16} /></button>
                </li>
              ))}
            </ol>
            {rows.length > shown && <div className="p-2 text-center"><Button onClick={() => setShown(shown + 200)}>Show more ({rows.length - shown} left)</Button></div>}
            </div>
          )}
        </div>
      </div>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add saved videos">
        {data.videos.length ? data.videos.map((v) => <label key={v.id} className="flex items-center gap-3 py-1.5 text-sm"><input type="checkbox" checked={ids.includes(v.id)} onChange={(e) => void (e.target.checked ? lib.addToCollection(c.id, v.id) : lib.removeFromCollection(c.id, v.id))} /><img src={lib.thumb(v)} alt="" className="h-10 w-16 rounded-lg object-cover" /><span className="line-clamp-2">{v.title}</span></label>) : <p className="text-sm text-muted">No saved videos yet. Search on the playlist page and tap “Add”.</p>}
      </Modal>
    </div>
  )
}
