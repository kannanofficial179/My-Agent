import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import type { Video } from '@/db/types'
import { VideoPlayer, type Stream } from '@/cloud/ui/VideoPlayer'
import { viewed } from '@/cloud/ops'
import type { CloudFile } from '@/cloud/types'
import type { Data } from '@/pages/Streaming'
import { busy, copyOf } from './downloads'
import * as lib from './library'
import * as p from './player'
import { cloudFile, open, PLACE, placeOf } from './source'
import { useCopy } from './ui/bits'
import { VideoSettings } from './ui/VideoSettings'
import { SaveTo, startSave } from './ui/SaveTo'

/** The shape Hobbay's file player understands. */
const media = (v: Video, position = 0): CloudFile => ({
  id: v.id, ownerUid: '', name: v.title, path: '', thumbPath: lib.thumb(v), kind: 'video', mime: v.file?.mime ?? 'video/mp4', size: v.file?.size || copyOf(v.id)?.size || 0, uploadedAt: v.createdAt, updatedAt: v.updatedAt, modifiedAt: v.file?.modifiedAt ?? 0,
  width: v.file?.width ?? null, height: v.file?.height ?? null, duration: v.durationSec ?? null, favourite: false, folderId: null, albumIds: [], trashedAt: null, viewedAt: null, position,
})

/** A video that is a file: played by the same player as Cloud, with its place kept in the watch history. */
export function FileStage({ video, data }: { video: Video; data: Data }) {
  const queue = p.useVideo((s) => s.queue), collectionId = p.useVideo((s) => s.collectionId), { pathname } = useLocation()
  const start = useRef(p.useVideo.getState().position), wants = useRef(p.useVideo.getState().wants), held = useRef<{ blob?: Blob; free: () => void } | null>(null)
  const file = useMemo(() => media(video, start.current), [video])
  const list = useMemo(() => { const byId = new Map(data.videos.map((v) => [v.id, v])); const l = queue.map((id) => (id === video.id ? file : byId.get(id) && media(byId.get(id)!))).filter((x) => !!x); return l.length ? l : [file] }, [queue, data.videos, file, video.id])
  const serial = data.collections.find((c) => c.id === collectionId)?.type === 'serial'
  /** Seconds really watched since the last jump ahead: reaching the end by dragging isn't watching. */
  const seen = useRef({ at: start.current, since: Infinity })
  const go = (f: CloudFile) => void p.openVideo(f.id, { autoplay: true, queue, collectionId })
  const copy = useCopy(video.id), [saving, setSaving] = useState(false), kept = copy?.status === 'completed'
  const stream: Stream = {
    save: { label: kept ? 'Saved on this device' : copy && busy(copy) ? 'Downloading' : 'Download', done: kept || (!!copy && busy(copy)), open: () => startSave(video, () => setSaving(true)) },
    where: PLACE[placeOf(video, copyOf(video.id)) ?? 'file'], autoplay: wants.current, nextWord: serial ? 'Next episode' : 'Play next',
    async src(fresh) { held.current?.free(); held.current = null; const got = await open(video, copyOf(video.id), fresh); held.current = got; return got.url },
    blob: () => held.current?.blob,
    moved(at, length) {
      const s = seen.current, d = at - s.at; if (d > 3) s.since = 0; else if (d > 0) s.since += d; s.at = at
      p.useVideo.setState({ position: at, duration: length })
    },
    keep(at, length, done) {
      void lib.saveProgress(video.id, done ? length : at, length, seen.current.since < Math.min(30, length / 2)).catch(() => undefined)
      void lib.syncPosition(video, done ? 0 : at, length)
    },
    state: (state, error) => p.useVideo.setState({ status: state, error: error || null }),
    sound: (volume, muted, rate) => p.useVideo.setState({ volume: Math.round(volume * 100), muted, rate, rates: [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] }),
    settings: (close) => <VideoSettings inside file onClose={close} />, again: () => p.goesOn() && p.useVideo.getState().repeat,
    control: p.holdFilm,
  }
  useEffect(() => { const f = cloudFile(video); if (f && navigator.onLine) void viewed(f).catch(() => undefined); return () => { held.current?.free(); held.current = null } }, [video.id])      // eslint-disable-line react-hooks/exhaustive-deps
  // the picture covers the page, so going to another part of Hobbay closes it (its place is kept)
  const was = useRef(pathname)
  useEffect(() => { if (was.current.startsWith('/streaming') && !pathname.startsWith('/streaming')) p.stop(); was.current = pathname }, [pathname])
  // the player covers everything, so the question where to save it is lifted above it
  return <><VideoPlayer file={file} queue={list} onGo={go} onClose={p.stop} stream={stream} />{saving && createPortal(<div className="relative z-[90]"><SaveTo v={video} onClose={() => setSaving(false)} /></div>, document.body)}</>
}
