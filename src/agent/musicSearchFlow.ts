import type { Reply } from './dialogue'
import { usePlayer } from '@/music/player'
import { SHOWN_FRESH_MS, useSearch } from '@/music/searchState'
import { parseIntent } from '@/music/universalSearch'

type Exec = (action: string, params: unknown, opts?: { confirmed?: boolean; source?: 'chat' | 'voice' }) => Promise<Reply>
const reply = (text: string, extra: Partial<Reply> = {}): Reply => ({ text, source: 'local', ok: true, ...extra })

const ORD: Record<string, number> = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5, sixth: 6, '6th': 6, last: -1 }
const MUSICAL = /\b(songs?|music|albums?|soundtracks?|movie songs?|film songs?|tracks?|melod\w+|paatu|paattu|padal)\b/

/**
 * Bobo's use of the Music search: "show Shreya Ghoshal songs" runs the same engine as the search bar, and "play the second one"
 * means the second item of the list that was just shown (not the play queue). Returns null when the sentence is not about this.
 */
export async function musicSearchFlow(text: string, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const t = text.toLowerCase().replace(/[!?]+|\.+$/g, ' ').replace(/^\s*(hey |ok )?bobo[,\s]+/, '').replace(/\s+/g, ' ').trim()
  if (!t) return null

  // ---- a follow-up about the list on screen
  const m = /^(?:please )?(?:play |open |start )?(?:the )?(?:(first|second|third|fourth|fifth|sixth|last|\d(?:st|nd|rd|th))|(?:number|no\.?|#) ?(\d))(?: one| song| result| track| item)?$/.exec(t)
  if (m) {
    const shown = useSearch.getState().shown
    if (!shown || Date.now() - shown.at > SHOWN_FRESH_MS || !shown.items.length) return null      // nothing was shown: the queue handles it
    const n = m[2] ? Number(m[2]) : ORD[m[1]]
    const it = shown.items[n < 0 ? shown.items.length + n : n - 1]
    if (!it) return reply(`The list only has ${shown.items.length} item${shown.items.length === 1 ? '' : 's'}.`, { ok: false })
    if (it.type === 'song') {
      if (!it.hit.track) return reply(`“${it.hit.title}” isn’t playable here yet. Hobbay has nothing to play for it.`, { ok: false })
      await usePlayer.getState().playTracks([it.hit.track], 0)
      const cur = usePlayer.getState().current()
      return cur?.id === it.hit.track.id ? reply(`Playing: ${cur.title}.`) : reply(`I couldn’t start “${it.hit.title}”.`, { ok: false })
    }
    if (it.type === 'playlist') return exec('playMusic', { mode: 'playlist', playlist: it.playlist.name }, { source })
    if (it.type === 'album') { await usePlayer.getState().playTracks(it.tracks, 0); return reply(`Playing the album ${it.name}.`) }
    return null
  }

  // ---- a request to look something up (never to play it)
  const q = /^(?:please |can you |could you )?(?:show|find|search(?: for)?|look for|list|display|get)(?: me)?(?: all)?(?: the)? (.+)$/.exec(t)?.[1]
  if (!q || /\b(my (tasks?|notes?|reminders?|routines?|rules?|people|playlists?)|weather|news|chess|game|video|episode|series|email|mail|alarm|timer|calendar)\b/.test(q)) return null
  const intent = parseIntent(q)
  if (intent.kind === 'empty') return null
  if (/\b(web|internet|google|online|wikipedia)\b/.test(t)) return null
  if (!(MUSICAL.test(q) || intent.known || intent.wantAlbums)) return null
  return exec('searchMusic', { query: q.replace(/\s+(?:please|for me)$/, '') }, { source })
}
