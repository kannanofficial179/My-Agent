/**
 * "About this song": a glass sheet over the player. Profiles stack on top of the song's details and each keeps its place,
 * so Back returns exactly where you were.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronLeft, X } from 'lucide-react'
import { create } from 'zustand'
import type { Track } from '@/db/types'
import { cx } from '@/components/ui'
import { usePagePublish } from '@/agent/page/context'
import { filmProfile, sourceUrl } from '../../info/entities'
import { localInfo, onlineInfo, playlistOfFilm, type Role, type SongInfo } from '../../info/metadata'
import { mayFetch, recall } from '../../info/sources'
import { Artwork, fmt, useLibrary } from '../parts'
import { ArtistProfile, MovieProfile } from './Profiles'
import { glide, useSheetDrag } from './useSheetDrag'
import { Line, Lines, Loading, Names, Problem, Section, Sources, useLoad, useSongs, type Go, type View } from './parts'

export const useAbout = create<{ track: Track | null; open: (t: Track) => void; close: () => void }>((set) => ({ track: null, open: (track) => set({ track }), close: () => set({ track: null }) }))

const capital = (s: string) => s[0].toUpperCase() + s.slice(1)

function SongView({ t, go }: { t: Track; go: Go }) {
  const { playlists } = useLibrary()
  const local = useLoad(() => localInfo(t), `${t.id}|${playlists.length}`)
  const more = useLoad(async () => {
    const base = await localInfo(t)
    const info = await onlineInfo(t, base)
    // director, producer and the Tamil title belong to the film
    const film = info.page && (mayFetch() || recall(`film:${info.page}`, true)) ? await filmProfile({ page: info.page, title: info.movie, year: info.year }) : undefined
    return { info, film }
  }, t.id)
  // the device's own facts show at once, and stay if the lookup fails
  const info: SongInfo | undefined = more.data?.info ?? local.data
  const film = more.data?.film
  if (!info) return <Loading what="Reading this song…" />

  const named = (label: string, names: string[], role: Role) => <Names label={label} role={role} items={names} text={(n) => n} open={(n) => go({ kind: 'person', name: n, role, page: info.page })} />
  const filmPeople = (label: string, refs: { id: string; name: string }[], role: Role) => <Names label={label} role={role} items={refs} text={(r) => r.name} open={(r) => go({ kind: 'person', name: r.name, id: r.id, role, page: info.page })} />
  const movie = info.movie ?? info.album
  const year = info.year ?? film?.year
  const language = info.language ? capital(info.language) : film?.languages.join(', ')
  const composers = info.composers.length ? [] : film?.composers.length === 1 ? film.composers : []
  const credited = !!(info.singers.length || info.composers.length || composers.length || info.lyricists.length || info.artist || film?.directors.length || film?.producers.length || film?.companies.length)
  const art = movie ? playlistOfFilm(playlists, movie, info.page)?.art : undefined
  const openMovie = movie && (info.movie || info.page) ? () => go({ kind: 'movie', title: movie, page: info.page, year }) : undefined

  return (
    <div data-testid="song-info">
      <div className="flex items-center gap-4">
        <span className="block shrink-0 rounded-[18px] shadow-[0_16px_34px_-16px_rgba(0,0,0,.5)]"><Artwork hd track={t} className="h-24 w-24 min-[390px]:h-28 min-[390px]:w-28" rounded="rounded-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-[23px] font-semibold leading-[1.18] tracking-tight">{info.title}</h2>
          {movie && <p className="mt-1.5 break-words text-[15px] leading-snug">{movie}</p>}
          <p className="mt-0.5 text-[13.5px] text-muted">{[year, language].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      {more.loading && mayFetch() && <Loading what="Checking the film’s credits…" />}
      {!mayFetch() && <p className="mt-4 text-[13.5px] text-muted">{navigator.onLine === false ? 'You’re offline' : 'Web Fetch is off'}, so this shows what is saved on this device.</p>}
      {more.error && <Problem message={more.error} retry={more.retry} />}
      {film?.problems.map((m) => <Problem key={m} message={m} retry={more.retry} />)}

      <Section title="Credits">
        {credited ? (
          <Lines>
            {named(info.singers.length > 1 ? 'Singers' : 'Singer', info.singers, 'singer')}
            {named('Composer', info.composers, 'composer')}
            {filmPeople('Composer', composers, 'composer')}
            {named('Lyricist', info.lyricists, 'lyricist')}
            {info.artist && <Line label="Artist">{info.artist}<span className="block text-[12.5px] text-muted">Role not stated</span></Line>}
            {film && filmPeople('Director', film.directors, 'director')}
            {film && filmPeople('Producer', film.producers, 'producer')}
            {film && film.companies.length > 0 && <Line label="Production">{film.companies.join(', ')}</Line>}
          </Lines>
        ) : <p className="py-2 text-[14px] text-muted">No verified credits found for this track.</p>}
      </Section>

      <Section title="Song details">
        <Lines>
          {info.movie || info.page ? <Line label="Movie" name={`${movie}, movie`} onClick={openMovie}>{movie}</Line> : movie ? <Line label="Album">{movie}</Line> : null}
          {film?.tamil && <Line label="In Tamil">{film.tamil}</Line>}
          {year && <Line label="Released">{year}</Line>}
          {language && <Line label="Language">{language}</Line>}
          {info.genre && <Line label="Genre">{info.genre}</Line>}
          {!!info.durationMs && <Line label="Duration">{fmt(info.durationMs)}</Line>}
          <Line label="Plays from">{info.source}</Line>
        </Lines>
      </Section>

      {info.listed && <Section title="About the song"><p className="text-[14.5px] leading-[1.65]">Song {info.listed.n} of {info.listed.of} on the {movie} soundtrack, as listed on Wikipedia.</p></Section>}
      <Sources page={info.creditsFrom ?? (film ? sourceUrl(film.page) : undefined)} wikidata={film?.id ? sourceUrl(undefined, film.id) : undefined} image={art?.provider ? art : undefined} />
    </div>
  )
}

function Sheet({ t, onClose }: { t: Track; onClose: () => void }) {
  const [stack, setStack] = useState<View[]>([{ kind: 'song' }])
  const songs = useSongs()
  usePagePublish('about-song', { selected: { type: 'song', id: t.id, name: t.title }, modal: 'about-song' })
  const [still] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  const box = useRef<HTMLDivElement>(null)
  const go: Go = useCallback((v) => setStack((s) => [...s, v]), [])
  const back = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)), [])
  const depth = stack.length
  useEffect(() => { box.current?.focus({ preventScroll: true }) }, [depth])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // taken first, so Escape steps back here instead of also closing the player underneath
      if (e.key === 'Escape') { e.stopImmediatePropagation(); if (depth > 1) back(); else onClose(); return }
      if (e.key !== 'Tab') return
      // Tab stays inside the sheet
      const all = [...(box.current?.querySelectorAll<HTMLElement>('button, a[href]') ?? [])].filter((x) => !x.closest('.invisible'))
      const at = all.indexOf(document.activeElement as HTMLElement)
      if (all.length && (at < 0 || (e.shiftKey ? at === 0 : at === all.length - 1))) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus() }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [depth, back, onClose])
  // On a phone it opens low, leaving the player in view; drag or scroll it up for full height and down to shrink or close it.
  const sheet = useSheetDrag(box, { pinned: depth > 1, onClose })
  const top = stack[depth - 1]
  const heading = top.kind === 'song' ? 'About this song' : top.kind === 'movie' ? 'Movie' : 'Profile'
  const icon = 'grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink/70 outline-none transition hover:bg-ink/5 focus-visible:ring-2 focus-visible:ring-accent/60 active:scale-95'
  return (
    // The dimming and the glass are siblings: glass inside a blurred or fading parent can't blur the player behind it.
    <motion.div className="fixed inset-0 z-[93] flex items-end justify-center sm:items-center sm:p-6" exit={{ y: 0 }}>
      <motion.div aria-hidden onClick={onClose} className="absolute inset-0 bg-black/20" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }} />
      <motion.div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={heading} data-size={sheet.full ? 'full' : 'low'} onWheel={sheet.onWheel}
        style={{ y: sheet.y }} exit={{ y: window.innerHeight }} transition={glide}
        // see-through frosted glass: a light warm tint, so the picture behind stays visible as soft shapes, with white text
        className={cx("h-[92dvh] will-change-transform relative flex max-h-[calc(100dvh-env(safe-area-inset-top)-8px)] w-full max-w-[34rem] flex-col overflow-hidden rounded-t-[34px] border border-white/20 bg-[rgb(112_102_86/0.38)] text-ink shadow-[0_-18px_50px_-24px_rgba(0,0,0,.45),inset_0_1px_0_rgba(255,255,255,.28)] outline-none backdrop-blur-[26px] backdrop-saturate-[1.5] [--accent:#f0dcae] [--ink:#ffffff] [--line:rgb(255_255_255/0.16)] [--muted:rgb(255_255_255/0.74)] supports-[not_(backdrop-filter:blur(1px))]:bg-[rgb(62_56_48/0.96)] sm:h-[min(84dvh,48rem)] sm:rounded-[34px]")}>
        <button type="button" onClick={() => sheet.setRaised(!sheet.raised)} aria-label={sheet.full ? 'Make smaller' : 'Show more'} aria-expanded={sheet.full} className="mx-auto flex h-5 w-20 shrink-0 items-center justify-center sm:hidden"><span aria-hidden className="h-[5px] w-9 rounded-full bg-ink/25" /></button>
        <header className="flex items-center gap-2 px-3 py-1.5">
          {depth > 1 ? <button onClick={back} aria-label="Back" className={icon}><ChevronLeft size={21} /></button> : <span className="w-11 shrink-0" />}
          <p className="flex-1 truncate text-center text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">{heading}</p>
          <button onClick={onClose} aria-label="Close" className={icon}><X size={19} /></button>
        </header>
        <div className="relative min-h-0 flex-1">
          {stack.map((v, i) => (
            <motion.div key={i} data-scroll onScroll={sheet.onScroll} initial={still || i === 0 ? false : { x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: still ? 0 : 0.22 }}
              className={cx('absolute inset-0 overflow-y-auto overflow-x-hidden overscroll-contain px-5 pb-[calc(env(safe-area-inset-bottom)+28px)] pt-2 sm:px-7', i < depth - 1 && 'invisible')}>
              {v.kind === 'song' ? <SongView t={t} go={go} /> : v.kind === 'person' ? <ArtistProfile view={v} songs={songs} go={go} /> : <MovieProfile view={v} songs={songs} go={go} onLeave={onClose} />}
            </motion.div>
          ))}
        </div>
      </motion.div>
    </motion.div>
  )
}

/** Mounted once beside the player. It stays about the song you opened it for, even when the next one starts. */
export function SongInfoSheet() {
  const track = useAbout((s) => s.track); const close = useAbout((s) => s.close)
  return <AnimatePresence>{track && <Sheet key={track.id} t={track} onClose={close} />}</AnimatePresence>
}
