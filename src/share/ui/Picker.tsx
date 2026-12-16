import { useEffect, useMemo, useState } from 'react'
import { FileUp, ListMusic, Lock, Music2, NotebookPen, ListChecks, Repeat, ScrollText, Swords, Clapperboard } from 'lucide-react'
import { Button, Empty, cx } from '@/components/ui'
import { usePA } from '@/pa/store'
import { useLife } from '@/life/store'
import { getDb } from '@/db/db'
import * as lib from '@/music/library'
import * as streaming from '@/streaming/library'
import type { GameRecord, Playlist, Track, VideoCollection } from '@/db/types'
import { isLocked } from '@/privacy/store'
import { useShareSettings } from '../settings'
import { fromFiles, fromGame, fromMusic, fromNotes, fromRoutines, fromRules, fromTasks, fromVideos, MAX_ITEMS, type Prepared } from '../serialize'
import { RISKY } from '../protocol'
import { FilesDrop } from './FilesDrop'

type Cat = 'playlists' | 'songs' | 'tasks' | 'notes' | 'routines' | 'rules' | 'chess' | 'videos' | 'files'
const CATS: { id: Cat; label: string; icon: typeof Music2; lock?: Parameters<typeof isLocked>[0] }[] = [
  { id: 'playlists', label: 'Playlists', icon: ListMusic, lock: 'music' }, { id: 'songs', label: 'Songs', icon: Music2, lock: 'music' },
  { id: 'tasks', label: 'Tasks', icon: ListChecks, lock: 'tasks' }, { id: 'notes', label: 'Notes', icon: NotebookPen, lock: 'notes' },
  { id: 'routines', label: 'Routines', icon: Repeat, lock: 'routines' }, { id: 'rules', label: 'Rules', icon: ScrollText, lock: 'rules' },
  { id: 'chess', label: 'Chess', icon: Swords, lock: 'games' }, { id: 'videos', label: 'Videos', icon: Clapperboard, lock: 'streaming' }, { id: 'files', label: 'Files', icon: FileUp },
]
interface Row { id: string; title: string; sub?: string }

/** Choose what to send. A category whose page is locked stays closed until that page has been unlocked, so sharing can't be a way around the lock. */
export function Picker({ onPrepared }: { onPrepared: (p: Prepared) => void }) {
  const pa = usePA(); const life = useLife(); const [cat, setCat] = useState<Cat>('playlists'); const [picked, setPicked] = useState<Set<string>>(new Set())
  const [tracks, setTracks] = useState<Track[]>([]); const [lists, setLists] = useState<Playlist[]>([]); const [games, setGames] = useState<GameRecord[]>([]); const [cols, setCols] = useState<VideoCollection[]>([])
  const [withAudio, setWithAudio] = useState(false); const [files, setFiles] = useState<File[]>([]); const [busy, setBusy] = useState(false); const [note, setNote] = useState('')
  const maxMB = useShareSettings((s) => s.maxMB)
  useEffect(() => { void pa.load(); void life.load(); void lib.listTracks().then(setTracks); void lib.listPlaylists().then(setLists); void streaming.listCollections().then(setCols); void getDb().then((d) => d.getAll('games')).then((g) => setGames(g.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30))) }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setPicked(new Set()); setNote('') }, [cat])
  const locked = !!CATS.find((c) => c.id === cat)?.lock && isLocked(CATS.find((c) => c.id === cat)!.lock!)
  const rows: Row[] = useMemo(() => {
    switch (cat) {
      case 'playlists': return lists.map((p) => ({ id: p.id, title: p.name, sub: `${p.trackIds.length} songs` }))
      case 'songs': return tracks.map((t) => ({ id: t.id, title: t.title, sub: [t.artist, t.kind === 'local' ? 'audio file' : 'YouTube link'].filter(Boolean).join(' · ') }))
      case 'tasks': return pa.tasks.filter((t) => !t.done).map((t) => ({ id: t.id, title: t.title, sub: t.due }))
      case 'notes': return pa.notes.map((n) => ({ id: n.id, title: n.title || 'Untitled note', sub: n.body.slice(0, 60) }))
      case 'routines': return life.routines.map((r) => ({ id: r.id, title: r.name, sub: `${r.start}${r.end ? `–${r.end}` : ''}` }))
      case 'rules': return life.rules.map((r) => ({ id: r.id, title: r.title, sub: r.category }))
      case 'chess': return games.map((g) => ({ id: g.id, title: `${g.white.name} vs ${g.black.name}`, sub: `${g.sans.length} moves · ${g.status === 'finished' ? g.result : 'in progress'}` }))
      case 'videos': return cols.map((c) => ({ id: c.id, title: c.name, sub: `${c.items.length} videos` }))
      default: return []
    }
  }, [cat, lists, tracks, pa.tasks, pa.notes, life.routines, life.rules, games, cols])
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const go = async () => {
    setBusy(true); setNote('')
    try {
      const ids = [...picked]; let p: Prepared | null = null
      if (cat === 'files') {
        const bad = files.find((f) => RISKY.test(f.name)); if (bad) return setNote(`“${bad.name}” could run as a program, so it can’t be shared.`)
        if (files.reduce((n, f) => n + f.size, 0) > maxMB * 1024 * 1024) return setNote(`That is more than ${maxMB} MB. Choose fewer or smaller files, or raise the limit in Settings.`)
        p = fromFiles(files)
      } else if (!ids.length) return
      else if (cat === 'playlists') { const pl = lists.find((x) => x.id === ids[0])!; p = await fromMusic(pl.name, pl.trackIds.map((i) => tracks.find((t) => t.id === i)).filter((t): t is Track => !!t), { playlist: pl, withAudio }) }
      else if (cat === 'songs') p = await fromMusic('Songs', tracks.filter((t) => ids.includes(t.id)), { withAudio })
      else if (cat === 'tasks') p = fromTasks(pa.tasks.filter((t) => ids.includes(t.id)))
      else if (cat === 'notes') p = fromNotes(pa.notes.filter((t) => ids.includes(t.id)))
      else if (cat === 'routines') p = fromRoutines(life.routines.filter((t) => ids.includes(t.id)))
      else if (cat === 'rules') p = fromRules(life.rules.filter((t) => ids.includes(t.id)))
      else if (cat === 'chess') p = fromGame(games.find((g) => g.id === ids[0])!)
      else if (cat === 'videos') { const c = cols.find((x) => x.id === ids[0])!; const all = await streaming.listVideos(); p = fromVideos(c.items.map((i) => all.find((v) => v.id === i.videoId)).filter((v): v is NonNullable<typeof v> => !!v), c) }
      if (p) { if (p.offer.totalBytes > maxMB * 1024 * 1024) return setNote(`That is more than ${maxMB} MB. Raise the limit in Settings or send less.`); if (p.offer.count > MAX_ITEMS) return setNote(`You can share up to ${MAX_ITEMS} items at once.`); onPrepared(p) }
    } finally { setBusy(false) }
  }
  const single = cat === 'playlists' || cat === 'chess' || cat === 'videos'
  const current = CATS.find((c) => c.id === cat)!
  return (
    <div>
      <div role="tablist" aria-label="What to share" className="-mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {CATS.map(({ id, label, icon: Icon }) => <button key={id} role="tab" aria-selected={cat === id} onClick={() => setCat(id)} className={cx('flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13px] font-medium transition', cat === id ? 'border-gold bg-gold/12 text-accent' : 'border-line bg-surface-1 text-muted hover:text-ink')}><Icon size={14} />{label}</button>)}
      </div>
      {locked ? <Empty icon={<Lock size={24} />} title="This part is locked">Open it from the main menu and unlock it first. Sharing never bypasses your page lock.</Empty>
        : cat === 'files' ? (
          <FilesDrop files={files} onChange={setFiles} maxBytes={maxMB * 1024 * 1024} />
        ) : !rows.length ? <Empty icon={<current.icon size={26} />} title={`No ${current.label.toLowerCase()} to share yet`}>Add some first, then come back.</Empty>
        : <ul className="max-h-[46vh] space-y-1 overflow-y-auto pr-1">{rows.map((r) => (
          <li key={r.id}><label className={cx('flex cursor-pointer items-center gap-3 rounded-2xl border px-3.5 py-2.5 transition', picked.has(r.id) ? 'border-gold bg-gold/10' : 'border-transparent hover:bg-surface-2/70')}>
            <input type={single ? 'radio' : 'checkbox'} name="pick" checked={picked.has(r.id)} onChange={() => (single ? setPicked(new Set([r.id])) : toggle(r.id))} className="h-4 w-4 accent-[var(--accent)]" />
            <span className="min-w-0 flex-1"><span className="m-row-title block truncate">{r.title}</span>{r.sub && <span className="m-meta block truncate">{r.sub}</span>}</span></label></li>))}</ul>}
      {(cat === 'playlists' || cat === 'songs') && !locked && <label className="mt-3 flex items-start gap-2 text-[13px]"><input type="checkbox" checked={withAudio} onChange={(e) => setWithAudio(e.target.checked)} className="mt-0.5 accent-[var(--accent)]" /><span>Include audio files I own<span className="m-meta block">Off by default. YouTube songs are only ever shared as links — Hobbay never copies streamed audio. Only share files you have the right to share.</span></span></label>}
      {note && <p role="alert" className="mt-3 text-[13px] text-bad">{note}</p>}
      <div className="mt-4"><Button variant="primary" size="lg" disabled={busy || locked || (cat === 'files' ? !files.length : !picked.size)} onClick={() => void go()}>{busy ? 'Preparing…' : cat === 'files' && files.length ? `Continue with ${files.length} file${files.length === 1 ? '' : 's'}` : 'Continue'}</Button></div>
    </div>
  )
}
