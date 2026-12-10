/** Shared pieces of the "About this song" sheets. */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ChevronRight, ExternalLink, Loader2, Play } from 'lucide-react'
import { cx } from '@/components/ui'
import { onLibraryChange } from '../../library'
import { usePlayer } from '../../player'
import { librarySongs, type LibrarySong, type Role } from '../../info/metadata'
import type { Art } from '../../soundtrack'
import { Artwork, fmt } from '../parts'

export type View =
  | { kind: 'song' }
  | { kind: 'person'; name: string; role: Role; /** Wikidata id, when already known. */ id?: string; /** The film that credits them. */ page?: string }
  | { kind: 'movie'; title: string; page?: string; year?: number }
export type Go = (v: View) => void

/** Something being fetched: what arrived, what went wrong, and a way to try again. */
export function useLoad<T>(run: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    let live = true
    setState({ loading: true })
    run().then((data) => { if (live) setState({ data, loading: false }) }, (e: unknown) => { if (live) setState({ error: e instanceof Error ? e.message : 'That didn’t load.', loading: false }) })
    return () => { live = false }
  }, [key, turn])  // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, retry: useCallback(() => setTurn((n) => n + 1), []) }
}

export function useSongs() {
  const [songs, setSongs] = useState<LibrarySong[]>([])
  useEffect(() => {
    let live = true
    const load = () => void librarySongs().then((s) => { if (live) setSongs(s) }).catch(() => {})
    load(); const off = onLibraryChange(load)
    return () => { live = false; off() }
  }, [])
  return songs
}

/** A quiet section: a small label under a hairline. No boxes. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-6 border-t border-line pt-4"><h3 className="mb-1 text-[12px] font-semibold uppercase tracking-[0.09em] text-accent">{title}</h3>{children}</section>
}

const line = 'flex min-h-[48px] w-full items-center gap-3 py-2.5'
const press = 'rounded-lg outline-none transition-colors hover:bg-ink/[.035] focus-visible:ring-2 focus-visible:ring-accent/60 active:bg-ink/[.07]'
export const Lines = ({ children }: { children: ReactNode }) => <ul className="divide-y divide-[var(--line)]">{children}</ul>
/** Role on the left, name on the right. With `onClick` the whole row opens it. */
export function Line({ label, children, onClick, name }: { label?: string; children: ReactNode; onClick?: () => void; /** What a screen reader says. */ name?: string }) {
  const inside = (
    <>
      {label !== undefined && <span className="w-24 shrink-0 text-left text-[14px] text-muted">{label}</span>}
      <span className={cx('min-w-0 flex-1 break-words text-[15.5px] leading-snug', label === undefined ? 'text-left' : 'text-right')}>{children}</span>
      <ChevronRight size={15} aria-hidden className={cx('shrink-0 text-muted/70', !onClick && 'invisible')} />
    </>
  )
  return <li>{onClick ? <button onClick={onClick} aria-label={name} className={cx(line, press)}>{inside}</button> : <div className={line}>{inside}</div>}</li>
}
/** One row per person; the role is written once. */
export function Names<T>({ label, items, text, open, role }: { label: string; items: T[]; text: (x: T) => string; open: (x: T) => void; role: string }) {
  return <>{items.map((x, i) => <Line key={text(x)} label={i ? '' : label} name={`${text(x)}, ${role}`} onClick={() => open(x)}>{text(x)}</Line>)}</>
}

export const Loading = ({ what }: { what: string }) => <p role="status" className="mt-4 flex items-center gap-2 px-1 text-[13px] text-muted"><Loader2 size={15} className="animate-spin motion-reduce:animate-none" />{what}</p>
export function Problem({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="mt-4"><p role="alert" className="text-[13.5px] leading-relaxed text-muted">{message}</p>{retry && <button onClick={retry} className="min-h-[40px] text-[13.5px] font-medium text-accent">Try again</button>}</div>
}

export function Bio({ text }: { text: string }) {
  const [all, setAll] = useState(false)
  const long = text.length > 320
  return <div><p className={cx('whitespace-pre-line text-[14.5px] leading-[1.65]', long && !all && 'line-clamp-5')}>{text}</p>{long && <button onClick={() => setAll(!all)} aria-expanded={all} className="min-h-[40px] text-[13.5px] font-medium text-accent">{all ? 'Show less' : 'Read more'}</button>}</div>
}

export function Sources({ page, wikidata, image }: { page?: string; wikidata?: string; image?: Art }) {
  const link = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-all underline decoration-[var(--line)] underline-offset-2">{text}<ExternalLink size={11} className="shrink-0" /></a>
  if (!page && !wikidata && !image) return null
  return (
    <p className="mt-6 flex flex-wrap gap-x-3 gap-y-1.5 border-t border-line pt-3 text-[12px] leading-relaxed text-muted">
      {page && link(page, 'Text: Wikipedia, CC BY-SA')}
      {wikidata && link(wikidata, 'Facts: Wikidata, CC0')}
      {image && link(image.source, `Picture: ${[image.credit, image.license].filter(Boolean).join(', ') || 'source'}`)}
    </p>
  )
}

/** Songs you can play right now, with the player you already have. */
export function Songs({ songs, empty }: { songs: LibrarySong[]; empty: string }) {
  const current = usePlayer((s) => s.queue[s.index]?.id); const status = usePlayer((s) => s.status)
  const [all, setAll] = useState(false)
  if (!songs.length) return <p className="px-1 text-[13px] text-muted">{empty}</p>
  return (
    <>
      <ul className="divide-y divide-[var(--line)]">
        {(all ? songs : songs.slice(0, 8)).map((s, i) => (
          <li key={s.track.id}>
            <button onClick={() => void usePlayer.getState().playTracks(songs.map((x) => x.track), i)} aria-label={`Play ${s.title}`} className={cx('flex w-full items-center gap-3 py-2 text-left', press)}>
              <Artwork track={s.track} className="h-11 w-11" rounded="rounded-lg" playing={current === s.track.id && status === 'playing'} />
              <span className="min-w-0 flex-1"><span className={cx('block truncate text-[15px]', current === s.track.id && 'font-medium text-accent')}>{s.title}</span><span className="block truncate text-[13px] text-muted">{[s.movie, s.year, s.track.durationMs && fmt(s.track.durationMs)].filter(Boolean).join(' · ')}</span></span>
              <Play size={14} className="shrink-0 text-muted" />
            </button>
          </li>
        ))}
      </ul>
      {!all && songs.length > 8 && <button onClick={() => setAll(true)} className="min-h-[40px] text-[13.5px] font-medium text-accent">Show all {songs.length}</button>}
    </>
  )
}
