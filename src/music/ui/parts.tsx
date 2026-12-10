import { mergeDuplicates } from '../dedupe'
import { useEffect, useState, type CSSProperties } from 'react'
import { Music2, Heart } from 'lucide-react'
import type { Playlist, Track } from '@/db/types'
import { cx } from '@/components/ui'
import { listPlaylists, listTracks, onLibraryChange } from '../library'
import { usePlayer } from '../player'
import { thumbnailUrl } from '../youtube'
import { posterIn, usePosters, watchPosters } from '../posters'
import { SmartMusicArtwork, position, useFocal } from './SmartMusicArtwork'

export function fmt(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00'
  const s = Math.floor(ms / 1000); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

/** Library data that stays in sync with IndexedDB. */
export function useLibrary() {
  const [tracks, setTracks] = useState<Track[]>([]); const [playlists, setPlaylists] = useState<Playlist[]>([]); const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let alive = true
    const load = async () => { const [t, p] = await Promise.all([listTracks(), listPlaylists()]); if (alive) { setTracks(t); setPlaylists(p); setLoaded(true) } }
    // copies of one film or artist (say, from another device) are folded together before and after every change
    const tidy = () => void mergeDuplicates().catch(() => 0)
    void load(); tidy(); const off = onLibraryChange(() => { void load(); tidy() })
    return () => { alive = false; off() }
  }, [])
  return { tracks, playlists, loaded }
}

export function useOnline() {
  const [on, setOn] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  useEffect(() => { const u = () => setOn(true), d = () => setOn(false); window.addEventListener('online', u); window.addEventListener('offline', d); return () => { window.removeEventListener('online', u); window.removeEventListener('offline', d) } }, [])
  return on
}

const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h) }
/** Warm ivory → lavender / champagne gradients, stable per title. */
const PALETTE: [string, string][] = [['#d9cff2', '#f3e6c8'], ['#c9bfe8', '#efe3cf'], ['#e7d9bd', '#cfc3ea'], ['#d6d0ee', '#ecdcc0'], ['#c8d8d0', '#e8dcc4'], ['#e3cfd8', '#d8d0ee']]

export function Artwork({ track, className, rounded = 'rounded-2xl', playing, hd }: { track: (Pick<Track, 'title' | 'artwork' | 'kind' | 'ytVideoId'> & Partial<Pick<Track, 'id' | 'album'>>) | null; className?: string; rounded?: string; playing?: boolean; hd?: boolean }) {
  const [broken, setBroken] = useState(false)
  const online = useOnline()
  const [noHd, setNoHd] = useState(false)
  useEffect(() => { setBroken(false); setNoHd(false) }, [track?.ytVideoId, track?.artwork])
  const [a, b] = PALETTE[hash(track?.title ?? 'x') % PALETTE.length]
  // the film's poster when there is one, else the file's own cover or the video's thumbnail
  useEffect(watchPosters, [])
  const found = usePosters((m) => posterIn(m, track))
  const poster = found
  const own = usePosters((m) => (found ? m.focal?.get(found) : undefined))
  const src = track?.artwork ?? (track?.kind === 'youtube' && track.ytVideoId && online && !broken ? thumbnailUrl(track.ytVideoId) : null)
  // YouTube's 4:3 thumbnail has black bands baked in above and below. Large covers ask for the 16:9 HD one; otherwise the bands are zoomed out of view.
  const yt = src?.match(/ytimg\.com\/vi\/([^/]+)\/(?:hq|sd)default/)?.[1]
  const useHd = !!(hd && yt && !noHd)
  // The square is cut from the band-free 16:9 picture, slid to where the people are.
  const shown = yt ? `https://i.ytimg.com/vi/${yt}/${useHd ? 'maxresdefault' : 'mqdefault'}.jpg` : src
  const probe = yt ? `https://i.ytimg.com/vi/${yt}/mqdefault.jpg` : src
  const focus = useFocal(probe)
  const style: CSSProperties = { background: `linear-gradient(145deg, ${a}, ${b})` }
  return (
    <div className={cx('relative isolate grid shrink-0 place-items-center overflow-hidden shadow-[0_8px_24px_-12px_rgba(60,50,90,.45)] ring-1 ring-black/5', rounded, className)} style={style} aria-hidden>
      {src ? <img src={shown!} style={{ objectPosition: position(focus) }} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={() => (useHd ? setNoHd(true) : setBroken(true))} onLoad={(e) => { if (useHd && e.currentTarget.naturalWidth <= 120) setNoHd(true) }} draggable={false} />
        : <><div className="absolute inset-0 opacity-60" style={{ background: 'radial-gradient(circle at 25% 20%, rgba(255,255,255,.7), transparent 55%)' }} />{track?.kind === 'youtube' ? <Music2 className="relative text-[#6b5b95]/70" size={22} strokeWidth={1.6} /> : <Music2 className="relative text-[#6b5b95]/70" size={22} strokeWidth={1.6} />}</>}
      {/* over the thumbnail, so something shows even if the poster can't load just now */}
      {poster && <SmartMusicArtwork url={poster} focal={own} className="absolute inset-0 h-full w-full" />}
      {playing && <span className="absolute bottom-1.5 right-1.5 flex h-4 items-end gap-[2px] rounded-md bg-black/45 px-1 py-[3px]">{[0, 0.2, 0.4].map((d) => <i key={d} className="eq-bar block h-full w-[3px] rounded-full bg-white" style={{ animationDelay: `${d}s` }} />)}</span>}
    </div>
  )
}

export function SeekBar({ className }: { className?: string }) {
  const position = usePlayer((s) => s.position); const duration = usePlayer((s) => s.duration); const seek = usePlayer((s) => s.seek)
  const [drag, setDrag] = useState<number | null>(null)
  const value = drag ?? position; const pct = duration > 0 ? Math.min(100, (value / duration) * 100) : 0
  return (
    <div className={className}>
      <input type="range" className="music-range" aria-label="Seek" min={0} max={Math.max(duration, 1)} step={500} value={Math.min(value, Math.max(duration, 1))} disabled={!duration}
        style={{ '--p': `${pct}%` } as CSSProperties} onChange={(e) => setDrag(+e.target.value)} onPointerUp={() => { if (drag !== null) { seek(drag); setDrag(null) } }} onKeyUp={() => { if (drag !== null) { seek(drag); setDrag(null) } }} />
      <div className="-mt-0.5 flex justify-between text-[11px] tabular-nums text-muted"><span>{fmt(value)}</span><span>{duration ? `-${fmt(Math.max(0, duration - value))}` : '--:--'}</span></div>
    </div>
  )
}

export function TrackMeta({ t, sub }: { t: Track; sub?: string }) {
  return (
    <div className="min-w-0 flex-1 text-left">
      <div className="flex items-center gap-1 truncate text-[14px] font-medium">{t.favourite && <Heart size={11} className="shrink-0 fill-current text-[#c4808f]" aria-label="Favourite" />}<span className="truncate">{t.title}</span></div>
      <div className="truncate text-[12px] text-muted">{sub ?? t.artist ?? ''}</div>
    </div>
  )
}
