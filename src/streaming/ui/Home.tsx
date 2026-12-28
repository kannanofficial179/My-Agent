import { Check, Info, MoreHorizontal, Plus } from 'lucide-react'
import type { Video, VideoCollection } from '@/db/types'
import { useApp } from '@/store/app'
import { clock } from '@/cloud/logic'
import type { Data } from '@/pages/Streaming'
import * as lib from '../library'
import { useOffline } from '../downloads'
import { shelves } from '../shelves'
import { mine } from '../source'
import { openSheet } from '../sheets'
import { PlayButton, Quiet, Row, VideoCard, Where } from './bits'

function Hero({ v, data, resume, onPlay }: { v: Video; data: Data; resume: boolean; onPlay: (id: string) => void }) {
  const e = data.history.find((h) => h.videoId === v.id), pc = lib.percent(e), listed = lib.inMyList(data.collections, v.id), yt = !!v.youtubeVideoId
  const line = [v.year, v.durationSec ? clock(v.durationSec) : '', v.genre, v.language, v.channel].filter(Boolean)
  return (
    <section aria-label={resume ? 'Pick up where you left off' : 'Featured'} className="cine-hero px-3.5 sm:px-6 lg:px-10">
      <div aria-hidden className="cine-hero-art"><img key={v.id} src={yt ? lib.thumb(v).replace('mqdefault', 'hq720') : lib.thumb(v)} onError={(x) => { if (yt && x.currentTarget.src !== lib.thumb(v)) x.currentTarget.src = lib.thumb(v) }} alt="" /></div>
      <div className="cine-in relative w-full max-w-[620px] pb-4">
        <p className="mb-2 flex items-center gap-2 text-[13px] font-medium text-white/75">{resume ? 'Pick up where you left off' : 'New in your library'}<Where v={v} /></p>
        <p className="line-clamp-3 break-words text-[32px] font-bold leading-[1.06] tracking-tight text-white drop-shadow sm:text-[46px]">{v.title}</p>
        {line.length > 0 && <p className="mt-3 text-[14px] text-white/75">{line.join(' · ')}</p>}
        {v.description && <p className="mt-3 line-clamp-3 max-w-[56ch] text-[15px] leading-relaxed text-white/85">{v.description}</p>}
        {resume && pc !== null && e && <div className="mt-4 max-w-[300px]"><div className="h-1 overflow-hidden rounded-full bg-white/25"><div className="h-full bg-accent" style={{ width: `${pc}%` }} /></div></div>}
        <div className="mt-5 flex flex-wrap items-center gap-2"><PlayButton onClick={() => onPlay(v.id)}>{resume ? 'Resume Watching' : 'Watch Now'}</PlayButton><Quiet pressed={listed} onClick={() => void lib.setMyList(v.id, !listed)}>{listed ? <Check size={18} /> : <Plus size={18} />}My List</Quiet><span className="max-sm:hidden"><Quiet label="View details" onClick={() => openSheet('details', v.id)}><Info size={18} /></Quiet></span><Quiet label="More" onClick={() => openSheet('menu', v.id)}><MoreHorizontal size={18} /></Quiet></div>
      </div>
    </section>
  )
}

const Tile = ({ c, cover, onOpen }: { c: VideoCollection; cover?: Video; onOpen: () => void }) => <div className="cine-card min-w-0"><button onClick={onOpen} className="block w-full text-left"><span className="cine-art relative block aspect-video overflow-hidden rounded-md bg-surface-2">{cover && <img src={lib.thumb(cover)} alt="" loading="lazy" className="h-full w-full object-cover" />}</span><span className="mt-1.5 block truncate text-[13.5px] font-medium">{c.name}</span><span className="text-[12px] text-muted">{c.items.length} {c.type === 'serial' ? 'episode' : 'video'}{c.items.length === 1 ? '' : 's'}</span></button></div>

/** The front of Streaming: one big picture and a shelf for each kind of video there really is. */
export function Home({ data, watching, onOpen, onCollection }: { data: Data; watching: boolean; onOpen: (id: string) => void; onCollection: (c: VideoCollection) => void }) {
  const settings = useApp((s) => s.settings), copies = useOffline((s) => s.list).filter(mine), s = shelves({ ...data, copies }, settings.streamKeepDone), byId = new Map(data.videos.map((v) => [v.id, v]))
  const going = settings.continueWatchingOn ? s.continuing : [], entry = (id: string) => data.history.find((h) => h.videoId === id), first = going.find((v) => !entry(v.id)?.completed), hero = first ?? data.videos.find((v) => !v.blocked && !entry(v.id)?.completed) ?? data.videos.find((v) => !v.blocked)
  const cards = (l: Video[]) => l.slice(0, 20).map((v) => <VideoCard key={v.id} v={v} entry={entry(v.id)} onOpen={() => onOpen(v.id)} />), tiles = (l: VideoCollection[]) => l.map((c) => <Tile key={c.id} c={c} cover={byId.get(c.coverVideoId ?? c.items[0]?.videoId ?? '')} onOpen={() => onCollection(c)} />)
  const shelf = (title: string, l: Video[]) => (l.length ? <Row key={title} title={title}>{cards(l)}</Row> : null)
  return (
    <>
      {hero && !watching && <Hero v={hero} data={data} resume={hero === first} onPlay={onOpen} />}
      {shelf('Continue Watching', going)}{shelf('My List', s.myList)}{shelf('Downloaded for Offline', s.offline)}{shelf('Recently Watched', s.recent)}{shelf('My Movies', s.movies)}
      {s.serials.length > 0 && <Row title="My Serials">{tiles(s.serials)}</Row>}{s.collections.length > 0 && <Row title="Personal Collections">{tiles(s.collections)}</Row>}
      {shelf('Recently Added', s.added)}{s.like && shelf(`Because you watched “${s.like.of.title}”`, s.like.videos)}
    </>
  )
}
