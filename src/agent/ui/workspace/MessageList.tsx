import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown } from 'lucide-react'
import { cx } from '@/components/ui'
import { ActivityIndicator } from '../ActivityIndicator'
import { useChat, type UiMessage } from '../chatStore'
import { useStream } from '../../stream'
import { Message, Streaming } from './Message'

const PAGE = 60
/** How far from the end each chat was being read, so opening full screen (or closing it) keeps the place. */
const place = new Map<string, number>()

export function MessageList({ messages, wide, hiddenNote, children }: { messages: UiMessage[]; wide?: boolean; hiddenNote?: ReactNode; children?: ReactNode }) {
  const typing = useChat((s) => s.typing); const cid = useChat((s) => s.conversationId) ?? 'new'; const streaming = useStream((s) => s.text.length)
  const box = useRef<HTMLDivElement>(null); const near = useRef(true); const [away, setAway] = useState(false); const [most, setMost] = useState(PAGE); const from = Math.max(0, messages.length - most); const shown = messages.slice(from)
  const toEnd = () => { const b = box.current; if (b) b.scrollTop = b.scrollHeight }
  useLayoutEffect(() => { setMost(PAGE) }, [cid])
  useLayoutEffect(() => { const b = box.current; if (!b) return; const p = place.get(cid) ?? 0; near.current = p < 90; const go = () => { b.scrollTop = b.scrollHeight - b.clientHeight - p }; go(); const r = requestAnimationFrame(go); return () => cancelAnimationFrame(r) }, [cid])
  // your own message always comes into view; a reply only pulls the page down when you are already at the end of it
  const mine = messages[messages.length - 1]?.role === 'user'
  useEffect(() => { if (near.current || mine) { near.current = true; toEnd(); const t = setTimeout(() => { if (near.current) toEnd() }, 120); return () => clearTimeout(t) } }, [messages.length, typing, mine])
  useEffect(() => { if (streaming && near.current) toEnd() }, [streaming])
  const older = () => { const b = box.current; const was = b ? b.scrollHeight - b.scrollTop : 0; setMost(most + PAGE); requestAnimationFrame(() => { if (b) b.scrollTop = b.scrollHeight - was }) }
  const last = messages.length - 1
  return (
    <div className="relative min-h-0 flex-1">
      <div ref={box} onScroll={(e) => { const b = e.currentTarget; const left = b.scrollHeight - b.scrollTop - b.clientHeight; near.current = left < 90; place.set(cid, left); setAway(left > 420) }} className="h-full overflow-y-auto" role="log" aria-live="polite" aria-label="Conversation" tabIndex={0}>
        <div className={cx(wide ? 'mx-auto max-w-[820px] space-y-2 px-4 py-6' : 'space-y-3 px-3.5 py-3')}>
          {hiddenNote}
          {from > 0 && <button type="button" onClick={older} className="mx-auto block rounded-full bg-surface-2 px-4 py-2 text-[12.5px]">Show earlier messages ({from})</button>}
          {shown.map((m, i) => <Message key={m.id} m={m} wide={wide} last={from + i === last} unanswered={!typing && from + i === last && m.role === 'user'} onAnswer={say} />)}
          <Streaming wide={wide} />
          {typing && <ActivityIndicator />}
          {children}
        </div>
      </div>
      {away && <button type="button" onClick={() => { near.current = true; toEnd() }} aria-label="Go to the latest message" className="absolute bottom-3 left-1/2 grid h-9 w-9 -translate-x-1/2 place-items-center rounded-full border border-line bg-surface text-muted shadow-lg hover:text-ink"><ArrowDown size={16} /></button>}
    </div>
  )
}
const say = (t: string) => { window.dispatchEvent(new CustomEvent('chat-say', { detail: t })) }
export { say }
