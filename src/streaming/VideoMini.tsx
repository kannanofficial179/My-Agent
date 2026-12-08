import { useLocation, useNavigate } from 'react-router-dom'
import { Play, SkipForward, X } from 'lucide-react'
import { useApp } from '@/store/app'
import { thumb } from './library'
import { play, step, stop, useVideo } from './player'

/**
 * The video you left, on every other page. Leaving Streaming pauses it (YouTube only plays in a visible player),
 * so this resumes it where it was, on the one player.
 */
export function VideoMini() {
  const { video, queue, front } = useVideo(); const enabled = useApp((s) => s.settings.streamingEnabled)
  const { pathname } = useLocation(); const navigate = useNavigate()
  if (!enabled || !video || !front || pathname.startsWith('/streaming')) return null
  const more = queue.indexOf(video.id) < queue.length - 1
  const open = () => navigate('/streaming')
  const btn = 'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 active:scale-95'
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[56] flex justify-center px-3 lg:bottom-4 lg:left-60 lg:justify-end lg:px-6">
      <div role="region" aria-label="Video mini player" className="glass glass-strong pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-[22px] p-2 lg:max-w-sm">
        <button onClick={open} aria-label="Open full video player" className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <img src={thumb(video)} alt="" className="h-11 w-16 shrink-0 rounded-xl object-cover" />
          <span className="min-w-0"><span className="block truncate text-sm font-medium">{video.title}</span><span className="block truncate text-xs text-muted">Paused{video.channel ? ` · ${video.channel}` : ''}</span></span>
        </button>
        <button className={btn} aria-label="Resume video" onClick={() => { open(); play() }}><Play size={16} fill="currentColor" /></button>
        {more && <button className={btn} aria-label="Next in video queue" onClick={() => { open(); void step(1) }}><SkipForward size={16} /></button>}
        <button className={btn} aria-label="Close video mini player" onClick={stop}><X size={16} /></button>
      </div>
    </div>
  )
}
