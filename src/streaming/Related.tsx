import { memo, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Video } from '@/db/types'
import * as lib from './library'
import * as p from './player'
import { getSearchKey, relatedVideos, SearchError, type Result } from './search'

interface Row { key: string; title: string; image: string; line: string; durationSec?: number; open: () => void }

const clock = (s: number) => { const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(Math.floor(s % 60)).padStart(2, '0')}` }
const views = (n?: number) => (n === undefined ? '' : `${new Intl.NumberFormat(undefined, { notation: 'compact' }).format(n)} views`)
const date = (d?: string) => (d ? new Date(d).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '')

const start = (id: string) => { void p.openVideo(id, { autoplay: true }); window.scrollTo({ top: 0, behavior: 'smooth' }) }

/** Saved videos, those sharing the most words with this one first. */
function fromLibrary(video: Video, saved: Video[]): Row[] {
  const words = (v: Video) => new Set(`${v.title} ${v.channel ?? ''}`.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2))
  const mine = words(video)
  return saved.filter((v) => v.id !== video.id && !v.blocked)
    .map((v) => ({ v, score: [...words(v)].filter((w) => mine.has(w)).length }))
    .sort((a, b) => b.score - a.score).slice(0, 12)
    .map(({ v }) => ({ key: v.id, title: v.title, image: lib.thumb(v), line: v.channel ?? '', durationSec: v.durationSec, open: () => start(v.id) }))
}

const STEP = 6
const why = (e: unknown) => {
  const kind = e instanceof SearchError ? e.kind : 'refused'
  return kind === 'quota' ? 'Today’s lookup limit is reached. Related videos return when it resets.' : kind === 'network' ? 'Related videos need an internet connection.' : 'Related videos couldn’t be fetched. Check your search key in Settings → Modules.'
}

/** What follows the player: videos like the one playing, a few at a time. Give it a `key` per video. */
export const Related = memo(function Related({ video, saved }: { video: Video; saved: Video[] }) {
  const [items, setItems] = useState<Result[] | null>(null)
  const [next, setNext] = useState<string>()
  const [error, setError] = useState('')
  const [limit, setLimit] = useState(STEP)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const hasKey = !!getSearchKey()
  const about = { youtubeVideoId: video.youtubeVideoId, title: video.title, channel: video.channel }
  useEffect(() => {
    if (!hasKey) return
    let gone = false
    // skipping quickly through a queue shouldn't spend a lookup on every video passed
    const t = setTimeout(() => {
      relatedVideos(about).then(
        (page) => { if (!gone) { setItems(page.items); setNext(page.next) } },
        (e) => { if (!gone) setError(why(e)) },
      )
    }, 600)
    return () => { gone = true; clearTimeout(t) }
  }, [video.youtubeVideoId, hasKey, attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  const loading = hasKey && !items && !error
  const online: Row[] = (items ?? []).map((r) => ({
    key: r.id, title: r.title, image: r.thumbnail, durationSec: r.durationSec, line: [r.channel, views(r.views), date(r.published)].filter(Boolean).join(' · '),
    open: () => void lib.saveResult(r).then((v) => start(v.id)),
  }))
  const rows = online.length ? online : loading ? [] : fromLibrary(video, saved)

  const more = async () => {
    if (limit < rows.length) { setLimit(limit + STEP); return }
    if (!next) return
    setBusy(true); setError('')
    try {
      const page = await relatedVideos(about, next)
      setItems((old) => { const have = new Set((old ?? []).map((r) => r.id)); return [...(old ?? []), ...page.items.filter((r) => !have.has(r.id))] })
      setNext(page.next); setLimit(limit + STEP)
    } catch (e) { setError(why(e)) }
    setBusy(false)
  }

  return (
    <section aria-label="Related videos" className="mt-4">
      {!online.length && !loading && !!rows.length && <h2 className="mb-3 text-lg font-semibold">More from your library</h2>}
      {!hasKey && <p className="mb-3 text-sm text-muted">Related videos need your own search key. <Link to="/settings?s=modules" className="text-accent underline">Add it in Settings → Modules</Link>.</p>}
      {loading && <p role="status" className="text-sm text-muted">Finding related videos…</p>}
      {items && !items.length && <p className="mb-3 text-sm text-muted">No related videos were found.</p>}
      <ul className="space-y-4">{rows.slice(0, limit).map((r) => (
        <li key={r.key}>
          <button onClick={r.open} className="block w-full text-left transition active:scale-[0.99]">
            <span className="relative block aspect-video w-full overflow-hidden rounded-2xl bg-surface-2">
              <img src={r.image} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              {!!r.durationSec && <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-[11.5px] font-medium tabular-nums text-white">{clock(r.durationSec)}</span>}
            </span>
            <span className="mt-2 line-clamp-2 text-[14.5px] font-medium leading-snug">{r.title}</span>
            {r.line && <span className="block truncate text-[12.5px] text-muted">{r.line}</span>}
          </button>
        </li>
      ))}</ul>
      {error && <p role="status" className="mt-3 text-sm text-muted">{error} {!items && <button onClick={() => { setError(''); setAttempt((n) => n + 1) }} className="font-medium text-accent">Try again</button>}</p>}
      {(limit < rows.length || !!next) && <button onClick={() => void more()} disabled={busy} className="mt-4 h-11 w-full rounded-full border border-line bg-surface-2 text-sm font-semibold transition active:scale-[0.99] disabled:opacity-60">{busy ? 'Loading…' : 'Load more'}</button>}
    </section>
  )
})
