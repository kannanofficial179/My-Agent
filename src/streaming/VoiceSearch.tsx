import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Mic, X } from 'lucide-react'
import { startListening, stopListening, stopSpeaking } from '@/agent/voice'
import { usePlayer } from '@/music/player'
import { useApp } from '@/store/app'
import * as p from './player'

/** Sections that can be asked for by voice instead of being searched, as in YouTube: "show my watch history". */
const SAID: [RegExp, string][] = [[/\bhistory\b/, 'history'], [/\bwatch later\b/, 'later'], [/\bdownload(s|ed videos)\b/, 'downloads'], [/\b(saved videos|library)\b/, 'library'], [/\bmy list\b/, 'mylist'], [/\b(my )?playlists\b/, 'playlists'], [/\bfavou?rite videos\b/, 'favourites']]
export const sectionSaid = (text: string) => { const t = text.toLowerCase().trim(); return /^(show|open|go to|see)\b|^my\b/.test(t) && t.split(/\s+/).length <= 6 ? SAID.find(([re]) => re.test(t))?.[1] ?? null : null }

/** Listens from the moment it opens, shows the words as they are heard, and hands them over when you stop speaking. */
export function VoiceSearch({ onText, onClose }: { onText: (text: string) => void; onClose: () => void }) {
  const lang = useApp((s) => s.settings.agentLang), [heard, setHeard] = useState(''), [error, setError] = useState(''), [turn, setTurn] = useState(0)
  const box = useRef<HTMLDivElement>(null), done = useRef({ onText, onClose }); done.current = { onText, onClose }
  // what is playing would be heard as well: it waits, and carries on afterwards
  useEffect(() => {
    box.current?.focus(); stopSpeaking()
    const v = p.useVideo.getState(), video = v.status === 'playing' || v.status === 'buffering' ? v.video?.id : undefined, song = usePlayer.getState().status === 'playing'
    if (video) p.pause(); if (song) usePlayer.getState().pause()
    return () => { if (video && p.useVideo.getState().video?.id === video) p.play(); else if (song) void usePlayer.getState().play() }
  }, [])
  useEffect(() => {
    let live = true, words = ''; setHeard(''); setError('')
    const finish = (t: string) => { live = false; done.current.onText(t) }
    startListening({
      lang,
      onText: (t, final) => { if (!live) return; words = t; setHeard(t); if (final && t) finish(t) },
      onError: (m) => { if (live && !words) setError(m) },
      onEnd: () => { if (!live) return; if (words) finish(words); else setError((e) => e || 'I didn’t hear anything.') },
    })
    return () => { live = false; stopListening() }
  }, [turn, lang])
  return createPortal(
    <div ref={box} role="dialog" aria-modal="true" aria-label="Voice search" tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }} className="bobo-in fixed inset-0 z-[90] flex flex-col bg-bg px-6 pb-[max(32px,env(safe-area-inset-bottom))] pt-[max(14px,env(safe-area-inset-top))] outline-none">
      <button aria-label="Close voice search" onClick={onClose} className="-mr-2 grid h-11 w-11 place-items-center self-end rounded-full hover:bg-surface-2"><X size={22} /></button>
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center">
        <p role="status" className="break-words text-[28px] font-semibold leading-tight tracking-tight">{error || heard || 'Listening…'}</p>
        {!heard && <p className="mt-3 text-[15px] text-muted">{error ? 'Tap the microphone to try again.' : 'Say a song, a film or a channel. You can also say “Show my watch history”.'}</p>}
      </div>
      <button aria-label={error ? 'Try again' : 'Stop listening'} onClick={() => (error ? setTurn(turn + 1) : stopListening())} className="relative mx-auto grid h-[76px] w-[76px] place-items-center rounded-full bg-ink text-bg transition active:scale-95">
        {!error && <span aria-hidden className="mic-pulse absolute inset-0 rounded-full bg-ink" />}<Mic size={30} className="relative" />
      </button>
      <p className="mt-5 text-center text-[12px] text-muted">Your browser turns your voice into words. Hobbay keeps no recording.</p>
    </div>, document.body)
}
