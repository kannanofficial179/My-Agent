import { useEffect, useState } from 'react'
import type { Track } from '@/db/types'
import { Button, Modal, cx } from '@/components/ui'
import * as lib from '@/music/library'
import { usePlayer } from '@/music/player'
import { MODE_LIST, classifyTrack, modeLabel } from '@/music/mood'

const field = 'mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-[14px] outline-none focus:border-accent'

/** Correct a song's details and say which moods it really is. Your choice outranks any estimate. */
export function SongDetails({ t, onClose }: { t: Track | null; onClose: () => void }) {
  const [f, setF] = useState({ title: '', artist: '', album: '', language: '', genre: '' }); const [moods, setMoods] = useState<Record<string, 'yes' | 'no'>>({})
  useEffect(() => { if (t) { setF({ title: t.title, artist: t.artist ?? '', album: t.album ?? '', language: t.language ?? '', genre: t.genre ?? '' }); setMoods(t.userMoods ?? {}) } }, [t])
  if (!t) return null
  const cycle = (m: string) => setMoods((o) => { const n = { ...o }; if (!n[m]) n[m] = 'yes'; else if (n[m] === 'yes') n[m] = 'no'; else delete n[m]; return n })
  const save = async () => {
    const n = await lib.updateTrack(t.id, { title: f.title.trim(), artist: f.artist.trim() || undefined, album: f.album.trim() || undefined, language: f.language.trim().toLowerCase() || undefined, genre: f.genre.trim() || undefined, userMoods: moods })
    if (n) usePlayer.getState().patchTrack(n); onClose()
  }
  return (
    <Modal open onClose={onClose} title="Edit details">
      <form onSubmit={(e) => { e.preventDefault(); if (f.title.trim()) void save() }} className="space-y-3">
        {([['title', 'Title'], ['artist', 'Artist'], ['album', 'Movie / album'], ['language', 'Language'], ['genre', 'Genre']] as const).map(([k, label]) => <label key={k} className="block text-[13px] font-medium">{label}<input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} maxLength={160} className={field} /></label>)}
        <div><div className="text-[13px] font-medium">Moods <span className="font-normal text-muted">— tap: yes → no → automatic</span></div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">{MODE_LIST.filter((m) => m !== 'surprise').map((m) => { const v = moods[m]; const auto = !v && classifyTrack({ ...t, userMoods: undefined }, m).score > 0
            return <button key={m} type="button" onClick={() => cycle(m)} aria-pressed={v === 'yes'} className={cx('rounded-full px-3 py-1.5 text-[12.5px] font-medium', v === 'yes' ? 'bg-ink text-bg' : v === 'no' ? 'bg-surface-2 text-bad line-through' : auto ? 'bg-accent/15 text-accent' : 'bg-surface-2 text-muted')}>{modeLabel(m)}</button> })}</div></div>
        <div className="flex justify-end gap-2"><Button type="button" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={!f.title.trim()}>Save</Button></div>
      </form>
    </Modal>
  )
}
