/** Films as covers: on the home page and in search. Pressing one opens its playlist. */
import { useEffect, useRef, useState } from 'react'
import { Film as FilmIcon } from 'lucide-react'
import { Loader } from '@/components/Loader'
import { cx } from '@/components/ui'
import { useApp } from '@/store/app'
import { filmArt } from '../artwork'
import { openFilm } from '../films'
import type { Film } from '../soundtrack'
import { SmartMusicArtwork } from './SmartMusicArtwork'

const KEY = 'gm-film-art', DAY = 86400_000
type Saved = Record<string, { url: string | null; at: number }>
const read = (): Saved => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved } catch { return {} } }
const known = (page: string) => { const s = read()[page]; return s && Date.now() - s.at < (s.url ? 30 : 3) * DAY ? s.url : undefined }
let line: Promise<unknown> = Promise.resolve()
/** One film at a time: the picture services turn away a page that asks for a dozen at once. */
const look = (f: Film, wanted: () => boolean): Promise<string | null> => {
  const next = line.then(async () => {
    const was = known(f.page)
    if (was !== undefined || !wanted()) return was ?? null
    const url = (await filmArt(f))?.url ?? null
    try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [f.page]: { url, at: Date.now() } })) } catch { /* private mode */ }
    return url
  })
  line = next.catch(() => null)
  return next
}

export function FilmCover({ film, className = 'aspect-square w-full', small }: { film: Film; className?: string; small?: boolean }) {
  const on = useApp((s) => !!s.settings.agentAutoFetch && s.settings.musicArtwork !== false)
  const [url, setUrl] = useState<string | null>(() => known(film.page) ?? null)
  useEffect(() => {
    let live = true
    setUrl(known(film.page) ?? null)
    if (on) void look(film, () => live).then((u) => { if (live) setUrl(u) }, () => undefined)
    return () => { live = false }
  }, [film.page, on])   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className={cx('relative grid shrink-0 place-items-center overflow-hidden rounded-xl bg-surface-2 text-center', className)}>
      <span className="flex flex-col items-center gap-2 p-2"><FilmIcon size={22} className="shrink-0 text-accent" aria-hidden />{!small && <span className="line-clamp-3 break-words text-[13px] font-semibold leading-tight">{film.title}</span>}</span>
      {url && <SmartMusicArtwork url={url} className="absolute inset-0 h-full w-full" />}
    </span>
  )
}

/** Opening a film reads its track list first, so it says which one is on its way and what went wrong. */
export function useOpenFilm(onOpen: (id: string) => void) {
  const [busy, setBusy] = useState<string | null>(null); const [error, setError] = useState(''); const run = useRef(0)
  useEffect(() => () => { run.current++ }, [])
  const open = async (f: Film) => {
    const mine = ++run.current
    setBusy(f.page); setError('')
    let id: string | null = null, wrong = ''
    try { id = await openFilm(f); if (!id) wrong = `No song list was found for “${f.title}”.` } catch (e) { wrong = e instanceof Error ? e.message : 'The film couldn’t be opened. Try again.' }
    if (run.current !== mine) return                                       // another film was pressed, or the page was left
    setBusy(null); setError(wrong)
    if (id) onOpen(id)
  }
  return { open, busy, error }
}

export function FilmCard({ film, busy, onOpen, className }: { film: Film; busy: boolean; onOpen: () => void; className?: string }) {
  return (
    <button onClick={onOpen} disabled={busy} aria-busy={busy} aria-label={`Open songs from ${film.title}`} data-testid="film-card" className={cx('text-left transition active:scale-[.97]', className)}>
      <span className="relative block"><FilmCover film={film} />{busy && <span role="status" aria-label="Opening" className="absolute inset-0 grid place-items-center rounded-xl bg-black/45 text-white"><Loader size={22} /></span>}</span>
      <span className="mt-2 block truncate text-[13.5px] font-semibold leading-snug">{film.title}</span>
      <span className="m-meta block truncate">{['Movie', film.year].filter(Boolean).join(' · ')}</span>
    </button>
  )
}
