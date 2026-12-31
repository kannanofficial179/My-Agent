import { Heart } from 'lucide-react'
import type { Track } from '@/db/types'
import { cx } from '@/components/ui'
import { likeTrack } from '../like'
import * as lib from '../library'

const BASE = 'grid h-9 w-9 shrink-0 place-items-center rounded-full transition active:scale-90'
/** On a cover the heart sits on a dark disc so it reads over any picture. */
const look = (on: boolean, cover?: boolean) => cx(BASE, cover ? cx('absolute right-1.5 top-1.5 bg-black/45 backdrop-blur-sm', on ? 'text-[#ff9db0]' : 'text-white') : on ? 'text-[#c4808f]' : 'text-muted hover:text-ink')

/** The one heart for a song. It must sit beside a row's or cover's own button, never inside it. */
export function LikeButton({ track, cover, className }: { track: Track; cover?: boolean; className?: string }) {
  const on = track.favourite
  return <button type="button" onClick={() => void likeTrack(track)} aria-pressed={on} aria-label={on ? `Remove ${track.title} from favourites` : `Add ${track.title} to favourites`} className={cx(look(on, cover), className)}><Heart size={17} fill={on ? 'currentColor' : 'none'} aria-hidden /></button>
}
export function LikeList({ id, name, on }: { id: string; name: string; on: boolean }) {
  return <button type="button" onClick={() => void lib.togglePlaylistFavourite(id)} aria-pressed={on} aria-label={on ? `Remove playlist ${name} from favourites` : `Add playlist ${name} to favourites`} className={look(on, true)}><Heart size={17} fill={on ? 'currentColor' : 'none'} aria-hidden /></button>
}
