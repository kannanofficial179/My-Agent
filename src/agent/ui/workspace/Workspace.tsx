import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Layers, Minimize2, MoreHorizontal, PanelLeft, Share2, SquarePen, X } from 'lucide-react'
import { cx } from '@/components/ui'
import { useApp } from '@/store/app'
import { useChat, type UiMessage } from '../chatStore'
import { Composer, DropHint, useDrop } from './Composer'
import { ContextPanel } from './ContextPanel'
import { MessageList } from './MessageList'
import { ShareDialog } from './ShareDialog'
import { Menu, Sidebar } from './Sidebar'

const useWide = (px: number) => { const q = `(min-width: ${px}px)`; const [on, set] = useState(() => window.matchMedia?.(q).matches ?? true); useEffect(() => { const m = window.matchMedia?.(q); if (!m) return; const h = () => set(m.matches); m.addEventListener('change', h); return () => m.removeEventListener('change', h) }, [q]); return on }
const LIST = 'hobbay-chat-list'

export function Workspace({ messages, hidden, picker, status, suggestions, hiddenNote, onShrink, onClose }: { messages: UiMessage[]; /** Chats stay out of sight while a page is locked. */ hidden: boolean; picker: ReactNode; status: ReactNode; suggestions: ReactNode; hiddenNote: ReactNode; onShrink: () => void; onClose: () => void }) {
  const desk = useWide(1024), roomy = useWide(1200); const [list, setList] = useState(() => { try { return localStorage.getItem(LIST) !== 'closed' } catch { return true } }); const [drawer, setDrawer] = useState(false); const [ctx, setCtx] = useState(false); const [sharing, setSharing] = useState(false)
  const cid = useChat((s) => s.conversationId); const row = useChat((s) => s.history.find((c) => c.id === cid)); const keep = useApp((s) => s.settings.agentHistory); const { over, on } = useDrop(); const root = useRef<HTMLDivElement>(null)
  useEffect(() => { const h = () => setCtx(true); window.addEventListener('open-context', h); return () => window.removeEventListener('open-context', h) }, [])
  useEffect(() => { root.current?.querySelector('textarea')?.focus({ preventScroll: true }) }, [])
  // Escape closes what is on top first: a drawer, then the workspace itself (handled where it was opened)
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key !== 'Escape' || document.querySelector('[aria-modal=true]')) return; if (drawer && !desk) { e.stopImmediatePropagation(); setDrawer(false) } else if (ctx && !roomy) { e.stopImmediatePropagation(); setCtx(false) } }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true) }, [drawer, desk, ctx, roomy])
  const setSide = (open: boolean) => { if (!desk) { setDrawer(open); return } setList(open); try { localStorage.setItem(LIST, open ? 'open' : 'closed') } catch { /* not remembered */ } }
  const real = messages.filter((m) => m.id !== 'welcome'); const empty = !real.length
  const icon = 'grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-40'
  const side = <Sidebar onClose={() => setSide(false)} onChosen={() => { if (!desk) setDrawer(false) }} />
  const slide = { type: 'tween' as const, duration: 0.2, ease: 'easeOut' as const }
  return (
    <div ref={root} className="relative flex h-full w-full overflow-hidden bg-bg" role="dialog" aria-label="Hobbay Assistant" data-testid="workspace" {...on}>
      {desk && list && !hidden && <aside aria-label="Chat list" className="w-[272px] shrink-0 border-r border-line bg-surface-1/60">{side}</aside>}
      <AnimatePresence>{!desk && drawer && !hidden && <>
        <motion.div key="veil" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={slide} onClick={() => setDrawer(false)} className="absolute inset-0 z-20 bg-black/25" />
        <motion.aside key="drawer" aria-label="Chat list" initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={slide} className="absolute inset-y-0 left-0 z-30 w-[min(310px,86vw)] border-r border-line chat-solid shadow-2xl">{side}</motion.aside></>}</AnimatePresence>
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[calc(56px+env(safe-area-inset-top))] shrink-0 items-center gap-1 px-2.5 pt-[env(safe-area-inset-top)] sm:gap-1.5 sm:px-3.5">
          {(!desk || !list || hidden) && <button type="button" onClick={() => setSide(true)} disabled={hidden} aria-label="Open chat list" title={hidden ? 'Unlock your pages to see your chats' : 'Chats'} className={icon}><PanelLeft size={18} /></button>}
          {picker}
          <div className="min-w-0 flex-1 px-1 leading-tight"><h1 className="truncate text-[14.5px] font-semibold" data-testid="chat-title">{row?.title ?? 'New chat'}</h1>{status}</div>
          {!keep && <span className="mr-1 hidden text-[11.5px] text-muted sm:block">Not saved</span>}
          <button type="button" onClick={() => void useChat.getState().newChat()} aria-label="New conversation" title="New chat" className={icon}><SquarePen size={17} /></button>
          <button type="button" onClick={() => setSharing(true)} disabled={!real.length} aria-label="Share or export this chat" title="Share or export" className={cx(icon, 'max-[430px]:hidden')}><Share2 size={17} /></button>
          <button type="button" onClick={() => setCtx(!ctx)} aria-label="Context window" title="Context window" aria-pressed={ctx} className={cx(icon, ctx && 'bg-surface-2 text-ink')}><Layers size={17} /></button>
          {row && !hidden && <Menu c={row} label="Chat options" icon={<MoreHorizontal size={18} />} className={icon} onShare={() => setSharing(true)} />}
          <button type="button" onClick={onShrink} aria-label="Shrink to panel" title="Back to the small chat" className={cx(icon, 'max-[430px]:hidden')}><Minimize2 size={17} /></button>
          <button type="button" onClick={onClose} aria-label="Close assistant" title="Close" className={icon}><X size={19} /></button>
        </header>
        {empty ? <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 text-center" role="log" aria-label="Conversation"><h2 className="text-[clamp(22px,3vw,30px)] font-semibold">What can I help with?</h2><p className="mt-2 max-w-[46ch] text-[14.5px] text-muted">Ask about your day, your files or anything in Hobbay. Drop a PDF, Word, Excel or picture here to talk about it.</p><div className="mt-5 flex max-w-[640px] flex-wrap justify-center">{suggestions}</div>{hiddenNote}</div>
          : <MessageList messages={messages} wide hiddenNote={hiddenNote} />}
        <Composer full />
      </main>
      <AnimatePresence>{ctx && (roomy ? <aside key="ctx" aria-label="Context" className="w-[340px] shrink-0 border-l border-line bg-surface-1/60"><ContextPanel onClose={() => setCtx(false)} /></aside>
        : [<motion.div key="veil2" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={slide} onClick={() => setCtx(false)} className="absolute inset-0 z-20 bg-black/25" />, <motion.aside key="ctx2" aria-label="Context" initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={slide} className="absolute inset-y-0 right-0 z-30 w-[min(360px,92vw)] border-l border-line chat-solid shadow-2xl"><ContextPanel onClose={() => setCtx(false)} /></motion.aside>])}</AnimatePresence>
      {over && <DropHint />}
      {sharing && createPortal(<ShareDialog chat={{ title: row?.title ?? 'Chat with Bobo' }} messages={real} onClose={() => setSharing(false)} />, document.body)}
    </div>
  )
}
