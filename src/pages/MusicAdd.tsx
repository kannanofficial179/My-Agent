import { Link } from 'react-router-dom'
import { ArrowLeft, ChevronRight, Clapperboard, Link2, ListMusic, ListVideo, type LucideIcon } from 'lucide-react'
import { useApp } from '@/store/app'

function Action({ to, icon: Icon, title, hint }: { to: string; icon: LucideIcon; title: string; hint: string }) {
  return (
    <li>
      <Link to={to} aria-label={title} className="card flex items-center gap-4 !p-4 transition active:scale-[0.99]">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-accent/12 text-accent"><Icon size={22} strokeWidth={1.75} /></span>
        <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold">{title}</span><span className="block text-[13px] text-muted">{hint}</span></span>
        <ChevronRight size={18} className="shrink-0 text-muted" />
      </Link>
    </li>
  )
}

export default function MusicAdd() {
  const streaming = useApp((s) => s.settings.streamingEnabled)
  return (
    <div className="mx-auto max-w-2xl">
      <Link to="/music" className="inline-flex items-center gap-1 text-sm font-medium text-accent"><ArrowLeft size={14} />Music</Link>
      <h1 className="mb-5 text-[30px] font-semibold leading-tight tracking-tight">Create &amp; add</h1>
      <ul className="space-y-3">
        <Action to="/music?do=link" icon={Link2} title="Add song link" hint="Paste one link or many" />
        <Action to="/music?do=playlist" icon={ListMusic} title="New playlist" hint="A playlist of songs" />
        {streaming && <Action to="/streaming" icon={Clapperboard} title="Streaming" hint="Movies, serials and videos" />}
        {streaming && <Action to="/streaming/playlist/new" icon={ListVideo} title="New video playlist" hint="Collect videos and play them in order" />}
      </ul>
    </div>
  )
}
