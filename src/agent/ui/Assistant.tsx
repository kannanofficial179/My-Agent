import { historyHidden } from '@/privacy/notices'
import { useLock } from '@/privacy/store'
import { askConfirm } from '../../components/Dialogs'
import { useVideo } from '@/streaming/player'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useControl } from '@/control/store'
import { GAME_NAMES, PAGES } from '../nlp/intents'
import { motion } from 'framer-motion'
import { Bot, Clock3, History, Maximize2, MonitorCog, SquarePen, Trash2, WifiOff, X } from 'lucide-react'
import { cx } from '@/components/ui'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { usePlayer } from '@/music/player'
import { dateKey } from '@/pa/logic'
import { getActiveGame } from '@/db/db'
import { entryOf, useBrowser } from '@/browser/store'
import { useChat } from './chatStore'
import { Composer, DropHint, useDrop } from './workspace/Composer'
import { MessageList, say } from './workspace/MessageList'
import { askDelete } from './workspace/Sidebar'
import { Workspace } from './workspace/Workspace'
import { Energy, useFx } from '@/transform/Energy'
import { useAnimation } from '@/transform/manager'
import { useWorkingWith } from '../page/context'
import { Avatar } from '@/studio/ui/AssistantStudio'
import { BOBO_ID, useStudio } from '@/studio/store'

/** Gentle, non-intrusive suggestions built only from the user's real data. */
function useSuggestions(): string[] {
  const tasks = usePA((s) => s.tasks); const reminders = usePA((s) => s.reminders); const focus = usePA((s) => s.focus); const active = usePA((s) => s.active)
  const [chess, setChess] = useState(false)
  useEffect(() => { void getActiveGame().then((g) => setChess(!!g && g.mode === 'ai')).catch(() => {}) }, [])
  return useMemo(() => {
    const out: string[] = []; const today = dateKey(new Date())
    const overdue = tasks.filter((t) => !t.done && t.due && t.due < today).length; const pending = tasks.filter((t) => !t.done).length
    if (overdue) out.push(`Show my ${overdue} overdue task${overdue === 1 ? '' : 's'}`); else if (pending) out.push('Show my pending tasks')
    if (reminders.some((r) => !r.done && r.at > Date.now() && r.at < Date.now() + 3600_000)) out.push('Show my upcoming reminders')
    if (chess) out.push('Resume my chess game'); else out.push('Let’s play chess')
    if (!active && !focus.some((f) => dateKey(new Date(f.startedAt)) === today)) out.push('Start a 25 minute focus session')
    out.push('Play my favourite music')
    return out.slice(0, 4)
  }, [tasks, reminders, focus, active, chess])
}

/** Bobo's face in the header. It stays on screen after the reply, so it is where the transformation is seen from start to finish. */
function BoboIcon() {
  const ref = useRef<HTMLSpanElement>(null); const fx = useFx(); const phase = useAnimation((s) => s.phase)
  return (
    <span ref={ref} aria-hidden data-testid="bobo-face" data-phase={fx ? phase : undefined} className="fx-host relative block h-8 w-8 shrink-0">
      <img src={`${import.meta.env.BASE_URL}bobo/icon.png`} alt="" draggable={false} className="fx-warm h-8 w-8 object-contain" />
      {fx && <Energy host={ref} />}
    </span>
  )
}

/** Who is answering. Only shows once there is more than Bobo to choose from. */
/** Attached automatically whenever the assistant opens: Bobo is looking at this Hobbay screen. Lit green when Bobo Control is on, so Bobo can also operate it. */
function ScreenChip() {
  const on = useControl((x) => x.prefs.enabled), busy = useControl((x) => x.session === 'running')
  const path = useLocation().pathname
  // named after the screen Bobo is actually looking at, and it follows you as you move around
  const CHESS = /^\/(play|versus|puzzles|openings|learn|coach|games|analysis)(\/|$)/
  const name = CHESS.test(path) ? 'Chess' : path.startsWith('/g/') ? (GAME_NAMES[path.slice(3)] ?? 'Game') : path.startsWith('/streaming') ? 'Streaming' : path.startsWith('/workflows') ? 'Automations' : (PAGES.find((p) => p[0] === path)?.[1] ?? null)
  const label = name ? `${name} screen` : 'Hobbay screen'
  const state = busy ? 'working' : on ? 'watching, control on' : 'watching, view only'
  return (
    <Link to="/settings?s=control" data-testid="screen-chip" aria-label={`${label}, ${state}`}
      title={on ? 'Bobo is watching this Hobbay screen and can operate it when you ask. Tap for settings.' : 'Bobo is watching this Hobbay screen. Turn on Bobo Control in Settings so it can operate it.'}
      className="flex shrink-0 items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1.5 text-[11.5px] font-medium text-muted hover:text-ink">
      <span className={cx('h-1.5 w-1.5 rounded-full', busy ? 'animate-pulse bg-cyan-400' : on ? 'bg-emerald-400' : 'bg-muted')} /><MonitorCog size={13} /><span className="max-[480px]:hidden" data-testid="screen-chip-label">{label}</span>
    </Link>
  )
}

function AssistantPicker() {
  const { assistants, currentId } = useStudio(); const on = assistants.filter((a) => a.active)
  const cur = assistants.find((a) => a.id === currentId)
  if (!on.length) return <BoboIcon />
  return (
    <label className="relative shrink-0">
      {cur ? <Avatar a={cur} size={32} /> : <BoboIcon />}
      <select aria-label="Choose assistant" value={currentId} onChange={(e) => useStudio.getState().use(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0"><option value={BOBO_ID}>Bobo</option>{on.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
    </label>
  )
}

function Panel({ full, onFull, onShrink }: { full: boolean; onFull: () => void; onShrink: () => void }) {
  const chat = useChat(); const lock = useLock(); const hidden = historyHidden(lock)
  // what was said before something was locked stays out of sight until it is unlocked
  const messages = hidden ? chat.messages.filter((m) => m.at >= lock.lockedAt) : chat.messages
  const online = useOnline()
  const { settings } = useApp(); const beside = useLocation().pathname === '/browser' && !full      // the website stays in view above it
  const page = useBrowser((s) => entryOf(s.tabs.find((t) => t.id === s.active)).kind === 'page'), own = useSuggestions(), list = beside && page ? ['What is this website?', 'Analyse the full website', 'Where is the contact page?', 'Scroll down'] : own; const workingWith = useWorkingWith()
  const { over, on } = useDrop(); const studio = useStudio()
  useEffect(() => { void useChat.getState().open() }, [])
  useEffect(() => { if (!studio.loaded) void studio.load() }, [studio])
  const status = <>{workingWith && <div className="truncate text-[11px] text-muted" data-testid="working-with">Working with: {workingWith}</div>}{!online && <div className="flex items-center gap-1 text-[11px] text-[#b8913f]" role="status"><WifiOff size={11} />Offline — everything local still works</div>}</>
  const suggestions = <div className={cx('flex flex-wrap gap-1.5', full ? 'justify-center' : 'pt-1')} role="group" aria-label="Suggestions">{list.map((s) => <button key={s} onClick={() => say(s)} className="rounded-full border border-line bg-surface-1 px-3 py-1.5 text-[12.5px] hover:bg-surface-2">{s}</button>)}</div>
  const hiddenNote = hidden && messages.length < chat.messages.length ? <p className="rounded-xl bg-surface-2 p-2.5 text-center text-[12.5px] text-muted">Earlier messages are hidden while a page is locked.</p> : null
  if (full) return <Workspace messages={messages} hidden={hidden} picker={<AssistantPicker />} status={status} suggestions={suggestions} hiddenNote={hiddenNote} onShrink={onShrink} onClose={() => chat.setView('closed')} />
  return (
    <div className={cx('glass glass-strong relative flex flex-col overflow-hidden', beside ? 'max-sm:h-[46dvh] sm:h-[min(620px,78dvh)]' : 'h-[min(620px,78dvh)]', 'w-[min(400px,calc(100vw-24px))] rounded-[26px] shadow-2xl')} role="dialog" aria-label="Hobbay Assistant" {...on}>
      <header className="flex items-center gap-1.5 border-b border-line px-3 pb-2.5 pt-[max(10px,env(safe-area-inset-top))] sm:pt-2.5">
        <AssistantPicker />
        <div className="min-w-0 flex-1 leading-tight"><div className="truncate text-[14.5px] font-semibold">{studio.assistants.find((a) => a.id === studio.currentId)?.name ?? 'Assistant'}</div>{status}</div>
        <ScreenChip />
        <button onClick={() => void chat.newChat()} aria-label="New conversation" className="rounded-full p-2 text-muted hover:bg-surface-2 hover:text-ink"><SquarePen size={16} /></button>
        <button onClick={() => chat.setHistoryOpen(!chat.historyOpen)} disabled={hidden} title={hidden ? 'Unlock your pages to see history' : undefined} aria-label="Conversation history" aria-pressed={chat.historyOpen} className={cx('rounded-full p-2 hover:bg-surface-2', chat.historyOpen ? 'text-ink' : 'text-muted')}><History size={17} /></button>
        <button onClick={onFull} aria-label="Open full screen" title="Open full screen" className="rounded-full p-2 text-muted hover:bg-surface-2 hover:text-ink"><Maximize2 size={16} /></button>
        <button onClick={() => chat.setView('closed')} aria-label="Close assistant" className="rounded-full p-2 text-muted hover:bg-surface-2 hover:text-ink"><X size={18} /></button>
      </header>
      {chat.historyOpen && !hidden ? (
        <div className="flex-1 overflow-y-auto p-3" aria-label="Conversation history">
          <div className="mb-2 flex items-center justify-between px-1"><h2 className="text-[13px] font-semibold">History</h2>{chat.history.length > 0 && <button onClick={() => { void askConfirm('Delete all assistant conversations?', { body: 'They are removed from this device, with the files in them.', yes: 'Delete all', danger: true }).then((ok) => { if (ok) void chat.clearHistory() }) }} className="flex items-center gap-1 text-[12px] text-[#b4506a]"><Trash2 size={12} />Delete all</button>}</div>
          {!settings.agentHistory && <p className="mb-2 rounded-xl bg-surface-2 p-2.5 text-[12.5px] text-muted">History is turned off — new conversations are not saved.</p>}
          {chat.history.length ? <ul className="space-y-1">{chat.history.slice(0, 100).map((h) => <li key={h.id} className="flex items-center gap-1"><button onClick={() => void chat.openConversation(h.id)} className={cx('flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2.5 text-left hover:bg-surface-2', h.id === chat.conversationId && 'bg-surface-2')}><Clock3 size={14} className="shrink-0 text-muted" /><span className="min-w-0"><span className="block truncate text-[14px]">{h.title}</span><span className="block text-[11px] text-muted">{new Date(h.updatedAt).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })}</span></span></button><button onClick={() => void askDelete(h)} aria-label={`Delete conversation ${h.title}`} className="rounded-full p-2 text-muted hover:text-[#b4506a]"><Trash2 size={14} /></button></li>)}</ul> : <p className="px-1 text-[13px] text-muted">No saved conversations.</p>}
        </div>
      ) : <MessageList messages={messages} hiddenNote={hiddenNote}>{chat.messages.length <= 1 && !chat.typing && suggestions}</MessageList>}
      <Composer full={false} />
      {over && <DropHint />}
    </div>
  )
}
const useOnline = () => useSyncExternalStore((f) => { window.addEventListener('online', f); window.addEventListener('offline', f); return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f) } }, () => navigator.onLine, () => true)

/** Floating assistant button + compact panel (phones: bottom sheet) + full-screen chat. Mounted once in the Shell. */
export function Assistant() {
  const view = useChat((s) => s.view); const setView = useChat((s) => s.setView); const loc = useLocation()
  const music = usePlayer((s) => !!s.queue[s.index]); const video = useVideo((s) => !!s.video)
  const hasTrack = music || video                              // either mini player: sit above it
  const hidden = /^\/(welcome)$/.test(loc.pathname)
  const inMusic = loc.pathname.startsWith('/music')                  // browsing stays usable beside the chat
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && useChat.getState().view !== 'closed' && !document.querySelector('[aria-modal=true]')) setView('closed') }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [setView])
  useEffect(() => { const h = () => setView('panel'); window.addEventListener('open-assistant', h); return () => window.removeEventListener('open-assistant', h) }, [setView])
  useEffect(() => { const h = () => setView('closed'); window.addEventListener('close-assistant', h); return () => window.removeEventListener('close-assistant', h) }, [setView])
  // Full screen is a step in the browser's history: Back leaves it, and a refresh comes back to it. Going to another page
  // (Bobo opening your notes) puts the chat back in its panel, so the page can be seen.
  const nav = useNavigate(); const asked = (loc.state as { bobo?: string } | null)?.bobo === 'full'; const was = useRef(asked)
  useEffect(() => {
    if (asked && !was.current) setView('full'); else if (asked && useChat.getState().view === 'closed') setView('full'); else if (!asked && useChat.getState().view === 'full') setView('panel')
    was.current = asked
  }, [asked, loc.key, setView])
  const onFull = () => { setView('full'); nav(`${loc.pathname}${loc.search}`, { state: { ...(loc.state as object | null), bobo: 'full' } }) }
  const leave = () => { const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0; if (idx > 0) nav(-1); else nav(`${loc.pathname}${loc.search}`, { replace: true, state: null }) }
  // read from the store: right after a refresh the effect above has only just set it, and this render still has the old value
  useEffect(() => { if (asked && was.current && useChat.getState().view !== 'full') leave() }, [view])   // eslint-disable-line react-hooks/exhaustive-deps
  const inBrowser = loc.pathname === '/browser'                      // its toolbar has Bobo's button, clear of the page
  if (hidden) return null
  return (
    <>
      {view === 'closed' && !inBrowser && (
        <motion.button initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} whileTap={{ scale: 0.93 }} onClick={() => setView('panel')} aria-label="Open assistant"
          className={cx('float-chrome glass glass-strong fixed right-3 z-[57] grid h-12 w-12 place-items-center rounded-full text-ink shadow-lg lg:bottom-6 lg:right-6', hasTrack ? 'bottom-[calc(140px+env(safe-area-inset-bottom))] lg:bottom-[88px]' : 'bottom-[calc(80px+env(safe-area-inset-bottom))]')}>
          <Bot size={21} strokeWidth={1.8} />
        </motion.button>
      )}
      {/* no fading out: for that moment the panel and the full screen would both be live, with two places to type */}
      {view === 'panel' && (
        <>
          {!inMusic && !inBrowser && <motion.div key="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-[58] bg-black/20 sm:hidden" onClick={() => setView('closed')} />}
          <motion.div key="panel" initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            className="fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] z-[59] flex justify-center sm:inset-x-auto sm:bottom-6 sm:right-6"><Panel full={false} onFull={onFull} onShrink={leave} /></motion.div>
        </>
      )}
      {view === 'full' && <motion.div key="full" initial={{ opacity: 0, scale: 0.985 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.2 }} className="fixed inset-0 z-[69] h-dvh bg-bg"><Panel full onFull={onFull} onShrink={() => setView('panel')} /></motion.div>}
    </>
  )
}

