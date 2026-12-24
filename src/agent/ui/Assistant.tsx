import { historyHidden } from '@/privacy/notices'
import { useLock } from '@/privacy/store'
import { askConfirm } from '../../components/Dialogs'
import { useVideo } from '@/streaming/player'
import { memo, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useControl } from '@/control/store'
import { GAME_NAMES, PAGES } from '../nlp/intents'
import { AnimatePresence, motion } from 'framer-motion'
import { MonitorCog, Bot, Check, ChevronRight, Paperclip, Clock3, History, Maximize2, Mic, MicOff, Minimize2, Plus, SendHorizontal, Square, Trash2, WifiOff, X } from 'lucide-react'
import { cx } from '@/components/ui'
import type { ChatCard } from '@/db/types'
import { downloadAttachment } from '@/plugins/zoho'
import { ImageJobCard } from '@/imageStudio/ui/ImageJobCard'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { usePlayer } from '@/music/player'
import { dateKey } from '@/pa/logic'
import { getActiveGame } from '@/db/db'
import { entryOf, useBrowser } from '@/browser/store'
import { useChat, type UiMessage } from './chatStore'
import { AuditCard } from './AuditCard'
import { ActivityIndicator } from './ActivityIndicator'
import { Energy, useFx } from '@/transform/Energy'
import { useAnimation } from '@/transform/manager'
import { useWorkingWith } from '../page/context'
import { Avatar } from '@/studio/ui/AssistantStudio'
import { BOBO_ID, useStudio } from '@/studio/store'
import { isListening, speak, startListening, stopListening, stopSpeaking, sttSupported } from '../voice'

const ICON: Record<string, string> = { note: '📝', task: '✅', tasks: '✅', reminder: '⏰', reminders: '⏰', alarm: '⏰', event: '📅', focus: '🎯', game: '🎮', progress: '📊', navigation: '↗', search: '🔎', music: '🎵', workflow: '⚙️', knowledge: '💡', web: '🌐' }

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

/** A looked-up article: its picture, what it is, and where it came from. The whole card opens the source. */
function WebCard({ c }: { c: ChatCard }) {
  const [broken, setBroken] = useState(false)
  const lines = c.lines ?? []
  return (
    <a href={c.link} target="_blank" rel="noopener noreferrer" data-testid="web-card" className="w-full max-w-[88%] overflow-hidden rounded-2xl border border-line bg-surface-1 transition active:scale-[.99]">
      {c.image && !broken && <img src={c.image} alt={c.title} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="block h-auto max-h-64 w-full border-b border-line object-cover object-top" />}
      <span className="block p-3">
        <span className="block text-[13.5px] font-semibold">{c.title}</span>
        {lines.map((l, i) => <span key={i} className={cx('mt-0.5 block text-[12px]', i === lines.length - 1 ? 'text-muted' : 'text-ink/80')}>{l}</span>)}
        <span className="mt-2 inline-flex items-center gap-0.5 text-[12.5px] font-medium text-accent">Open article<ChevronRight size={13} /></span>
      </span>
    </a>
  )
}

const Bubble = memo(function Bubble({ m, last, onAnswer }: { m: UiMessage; last: boolean; onAnswer: (t: string) => void }) {
  const mine = m.role === 'user'
  const box = useRef<HTMLDivElement>(null)
  // the card under a looked-up answer already links to the article, so the raw address is left out of the bubble
  const body = !mine && m.cards?.some((c) => c.kind === 'web') ? m.text.replace(/\n\nSource: .+ — https?:\/\/\S+$/, '') : m.text
  const [shown, setShown] = useState(mine || !last || Date.now() - m.at > 2000 ? body.length : 0)
  useEffect(() => {
    if (shown >= body.length) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce) { setShown(body.length); return }
    const id = setInterval(() => setShown((n) => Math.min(body.length, n + Math.max(2, Math.ceil(body.length / 40)))), 16)
    return () => clearInterval(id)
  }, [shown, body.length])
  // the newest reply grows as it types out, and its buttons appear under it: keep all of it in view
  useEffect(() => {
    // an older reply can still be typing out under your next message: then it is the working line that must stay in view
    const target = last ? box.current : box.current?.parentElement?.querySelector('[data-testid=activity]')
    target?.scrollIntoView?.({ block: 'end' })
  }, [last, shown])
  return (
    <div ref={box} className={cx('flex flex-col gap-1.5', mine ? 'items-end' : 'items-start')}>
      <div className={cx('max-w-[88%] whitespace-pre-wrap break-words rounded-[20px] px-3.5 py-2.5 text-[14.5px] leading-snug', mine ? 'rounded-br-md bg-ink text-bg' : cx('rounded-bl-md bg-surface-2 text-ink', m.failed && 'ring-1 ring-[#c4808f]/50'))}>
        {body.slice(0, shown)}{shown < body.length && <span className="ml-0.5 inline-block h-3.5 w-[2px] animate-pulse bg-current align-middle" />}
      </div>
      {!mine && m.source && m.source !== 'local' && !(m.source === 'app' && (m.pendingConfirm || m.failed)) && <div className="px-1 text-[10.5px] text-muted">{m.source === 'online' ? 'From the web (you allowed this)' : m.source === 'knowledge' ? 'Offline knowledge' : 'Done in the app'}</div>}
      {m.cards?.map((c, i) => (c.auditId ? <AuditCard key={i} id={c.auditId} /> : c.kind === 'imagejob' && c.link?.startsWith('job:') ? <ImageJobCard key={i} jobId={c.link.slice(4)} /> : c.kind === 'web' && c.link && /^https:/.test(c.link) ? <WebCard key={i} c={c} /> :
        <div key={i} className={cx('w-full max-w-[88%] rounded-2xl border p-3', c.tone === 'warn' ? 'border-[#c4808f]/40 bg-[#c4808f]/8' : 'border-line bg-surface-1')}>
          <div className="flex items-center gap-2 text-[13px] font-semibold"><span aria-hidden>{ICON[c.kind] ?? '•'}</span><span className="truncate">{c.title}</span>{c.tone === 'ok' && <Check size={13} className="ml-auto text-[#4f8a6a]" />}</div>
          {c.lines?.length ? <ul className="mt-1.5 space-y-0.5 text-[12.5px] text-muted">{c.lines.slice(0, 6).map((l, j) => <li key={j} className="truncate">{l}</li>)}</ul> : null}
          {c.attachments?.length ? <div className="mt-2 flex flex-col gap-1.5">{c.attachments.map((a) => <AttachmentButton key={a.ref} a={a} />)}</div> : null}
          {c.link && (/^https?:/.test(c.link) ? <a href={c.link} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-0.5 text-[12.5px] font-medium text-accent">Open<ChevronRight size={13} /></a> : <Link to={c.link} onClick={() => useChat.getState().setView('closed')} className="mt-2 inline-flex items-center gap-0.5 text-[12.5px] font-medium text-accent">Open<ChevronRight size={13} /></Link>)}
        </div>
      ))}
      {last && !mine && m.pendingConfirm && (
        <div role="status" className="flex items-center gap-1.5 px-1 text-[11.5px] text-muted"><Clock3 size={12} aria-hidden />Waiting for confirmation…</div>
      )}
      {last && !mine && m.pendingConfirm && (
        <div className="flex gap-2" role="group" aria-label="Confirm action"><button onClick={() => onAnswer('yes')} className="rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-bg">Yes, do it</button><button onClick={() => onAnswer('no')} className="rounded-full bg-surface-2 px-4 py-2 text-[13px] font-medium">Cancel</button></div>
      )}
      {last && !mine && m.chips?.includes('Yes, allow') && <div role="status" className="flex items-center gap-1.5 px-1 text-[11.5px] text-muted"><Clock3 size={12} aria-hidden />Waiting for permission…</div>}
      {last && !mine && !m.pendingConfirm && m.chips?.length ? <div className="flex flex-wrap gap-1.5">{m.chips.map((c) => <button key={c} onClick={() => onAnswer(c)} className="rounded-full border border-line bg-surface-1 px-3 py-1.5 text-[12.5px] hover:bg-surface-2">{c}</button>)}</div> : null}
    </div>
  )
})

function Panel({ full }: { full: boolean }) {
  const chat = useChat(); const lock = useLock(); const hidden = historyHidden(lock)
  // what was said before something was locked stays out of sight until it is unlocked
  const messages = hidden ? chat.messages.filter((m) => m.at >= lock.lockedAt) : chat.messages
  const online = typeof navigator === 'undefined' ? true : navigator.onLine
  const { settings } = useApp(); const beside = useLocation().pathname === '/browser' && !full      // the website stays in view above it
  const page = useBrowser((s) => entryOf(s.tabs.find((t) => t.id === s.active)).kind === 'page'), own = useSuggestions(), suggestions = beside && page ? ['What is this website?', 'Analyse the full website', 'Where is the contact page?', 'Scroll down'] : own; const workingWith = useWorkingWith()
  const [text, setText] = useState(''); const [listening, setListening] = useState(false); const [voiceMsg, setVoiceMsg] = useState('')
  const endRef = useRef<HTMLDivElement>(null); const inputRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { void chat.open() }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = inputRef.current; if (t && !text) t.style.height = 'auto' }, [text])
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }) }, [chat.messages.length, chat.typing])
  useEffect(() => () => { stopListening(); stopSpeaking() }, [])
  // Voice conversation: what you say is sent, the reply is spoken back, and if the assistant asked a question
  // ("Which song?", "AM or PM?", "Do it?") the microphone opens again by itself so you can just answer.
  const listen = () => {
    setVoiceMsg(''); setListening(true)
    startListening({ lang: settings.agentLang, onText: (t, final) => { setText(t); if (final) { setListening(false); void submit(undefined, t, true) } }, onEnd: () => setListening(false), onError: (m) => { setVoiceMsg(m); setListening(false) } })
  }
  const submit = async (e?: FormEvent, override?: string, viaVoice = false) => {
    e?.preventDefault(); const v = (override ?? text).trim(); if (!v || chat.typing) return
    setText(''); setVoiceMsg(''); const r = await chat.send(v, viaVoice ? 'voice' : 'chat')
    if (!r || r.signal) return
    if (viaVoice || settings.agentSpeak) {
      const lines = r.text.split(String.fromCharCode(10)); const asks = !!r.pendingConfirm || lines[0].trim().endsWith('?') || /\?\s*$/.test(r.text.trim())
      const spoken = lines.length > 2 && /^\s*1[.)]/.test(lines[1]) ? `${lines[0]} ${lines.length - 1} options are on screen.` : r.text
      speak(spoken, settings.agentLang, () => { if (viaVoice && asks) listen() })
    }
  }
  const mic = () => {
    if (isListening()) { stopListening(); stopSpeaking(); setListening(false); return }
    stopSpeaking(); listen()
  }
  const last = messages.length - 1
  const studio = useStudio()
  useEffect(() => { if (!studio.loaded) void studio.load() }, [studio])
  return (
    <div className={cx('glass glass-strong flex flex-col overflow-hidden', full ? 'h-full w-full rounded-none' : (beside ? 'max-sm:h-[46dvh] sm:h-[min(620px,78dvh)]' : 'h-[min(620px,78dvh)]') + ' w-[min(400px,calc(100vw-24px))] rounded-[26px] shadow-2xl')} role="dialog" aria-label="Hobbay Assistant">
      <header className="flex items-center gap-2 border-b border-line px-3.5 pb-2.5 pt-[max(10px,env(safe-area-inset-top))] sm:pt-2.5">
        <AssistantPicker />
        <div className="min-w-0 flex-1 leading-tight"><div className="truncate text-[14.5px] font-semibold">{studio.assistants.find((a) => a.id === studio.currentId)?.name ?? 'Assistant'}</div>
          {workingWith && <div className="truncate text-[11px] text-muted" data-testid="working-with">Working with: {workingWith}</div>}
          {!online && <div className="flex items-center gap-1 text-[11px] text-[#b8913f]" role="status"><WifiOff size={11} />Offline — everything local still works</div>}</div>
        <ScreenChip />
        <button onClick={() => void chat.newChat()} aria-label="New conversation" className="rounded-full p-2 text-muted hover:bg-surface-2 hover:text-ink"><Plus size={17} /></button>
        <button onClick={() => chat.setHistoryOpen(!chat.historyOpen)} disabled={hidden} title={hidden ? 'Unlock your pages to see history' : undefined} aria-label="Conversation history" aria-pressed={chat.historyOpen} className={cx('rounded-full p-2 hover:bg-surface-2', chat.historyOpen ? 'text-ink' : 'text-muted')}><History size={17} /></button>
        <button onClick={() => chat.setView(full ? 'panel' : 'full')} aria-label={full ? 'Shrink to panel' : 'Open full screen'} className="hidden rounded-full p-2 text-muted hover:bg-surface-2 hover:text-ink sm:block">{full ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button>
        <button onClick={() => chat.setView('closed')} aria-label="Close assistant" className="rounded-full p-2 text-muted hover:bg-surface-2 hover:text-ink"><X size={18} /></button>
      </header>

      {chat.historyOpen && !hidden ? (
        <div className="flex-1 overflow-y-auto p-3" aria-label="Conversation history">
          <div className="mb-2 flex items-center justify-between px-1"><h2 className="text-[13px] font-semibold">History</h2>{chat.history.length > 0 && <button onClick={() => { void askConfirm('Delete all assistant conversations?', { body: 'They are removed from this device.', yes: 'Delete all', danger: true }).then((ok) => { if (ok) void chat.clearHistory() }) }} className="flex items-center gap-1 text-[12px] text-[#b4506a]"><Trash2 size={12} />Delete all</button>}</div>
          {!settings.agentHistory && <p className="mb-2 rounded-xl bg-surface-2 p-2.5 text-[12.5px] text-muted">History is turned off — new conversations are not saved.</p>}
          {chat.history.length ? <ul className="space-y-1">{chat.history.map((h) => <li key={h.id} className="flex items-center gap-1"><button onClick={() => void chat.openConversation(h.id)} className={cx('flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2.5 text-left hover:bg-surface-2', h.id === chat.conversationId && 'bg-surface-2')}><Clock3 size={14} className="shrink-0 text-muted" /><span className="min-w-0"><span className="block truncate text-[14px]">{h.title}</span><span className="block text-[11px] text-muted">{new Date(h.updatedAt).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })}</span></span></button><button onClick={() => void chat.removeConversation(h.id)} aria-label={`Delete conversation ${h.title}`} className="rounded-full p-2 text-muted hover:text-[#b4506a]"><Trash2 size={14} /></button></li>)}</ul> : <p className="px-1 text-[13px] text-muted">No saved conversations.</p>}
        </div>
      ) : (
        <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3" role="log" aria-live="polite" aria-label="Conversation">
          {hidden && messages.length < chat.messages.length && <p className="rounded-xl bg-surface-2 p-2.5 text-center text-[12.5px] text-muted">Earlier messages are hidden while a page is locked.</p>}
          {messages.map((m, i) => <Bubble key={m.id} m={m} last={i === last} onAnswer={(t) => void submit(undefined, t)} />)}
          {chat.typing && <ActivityIndicator />}
          {chat.messages.length <= 1 && !chat.typing && <div className="flex flex-wrap gap-1.5 pt-1" aria-label="Suggestions">{suggestions.map((s) => <button key={s} onClick={() => void submit(undefined, s)} className="rounded-full border border-line bg-surface-1 px-3 py-1.5 text-[12.5px] hover:bg-surface-2">{s}</button>)}</div>}
          <div ref={endRef} />
        </div>
      )}

      {voiceMsg && <div role="alert" className="mx-3 mb-1 rounded-xl bg-[#c4808f]/12 px-3 py-1.5 text-[12px]">{voiceMsg}</div>}
      <form onSubmit={(e) => void submit(e)} className="flex items-end gap-2 border-t border-line p-2.5 pb-[max(10px,env(safe-area-inset-bottom))]">
        <textarea ref={inputRef} rows={1} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }}
          onInput={(e) => { const t = e.currentTarget; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 144) + 'px' }} aria-label="Message the assistant" placeholder={listening ? 'Listening…' : 'Ask me anything'} enterKeyHint="send" autoComplete="off" className="max-h-36 min-h-[42px] min-w-0 flex-1 resize-none overflow-y-auto rounded-[21px] border border-line bg-bg px-4 py-2.5 text-[15px] leading-[1.35] outline-none focus:border-accent" />
        {sttSupported() ? <button type="button" onClick={mic} aria-label={listening ? 'Stop listening' : 'Start voice input'} aria-pressed={listening} title="Speak to the assistant (uses your browser’s speech service)" className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-full', listening ? 'animate-pulse bg-[#c4808f] text-white' : 'bg-surface-2 text-muted hover:text-ink')}>{listening ? <MicOff size={17} /> : <Mic size={17} />}</button> : null}
        {chat.typing
          ? <button key="stop" type="button" onClick={() => { stopSpeaking(); chat.stop() }} aria-label="Stop" title="Stop" className="send-swap grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ink text-bg transition active:scale-95"><Square size={14} fill="currentColor" /></button>
          : <button key="send" type="submit" aria-label="Send message" disabled={!text.trim()} className="send-swap grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ink text-bg disabled:opacity-40"><SendHorizontal size={17} /></button>}
      </form>
    </div>
  )
}

/** Floating assistant button + compact panel (phones: bottom sheet) + full-screen chat. Mounted once in the Shell. */
export function Assistant() {
  const view = useChat((s) => s.view); const setView = useChat((s) => s.setView); const loc = useLocation()
  const music = usePlayer((s) => !!s.queue[s.index]); const video = useVideo((s) => !!s.video)
  const hasTrack = music || video                              // either mini player: sit above it
  const hidden = /^\/(welcome)$/.test(loc.pathname)
  const inMusic = loc.pathname.startsWith('/music')                  // browsing stays usable beside the chat
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && useChat.getState().view !== 'closed') setView('closed') }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [setView])
  useEffect(() => { const h = () => setView('panel'); window.addEventListener('open-assistant', h); return () => window.removeEventListener('open-assistant', h) }, [setView])
  useEffect(() => { const h = () => setView('closed'); window.addEventListener('close-assistant', h); return () => window.removeEventListener('close-assistant', h) }, [setView])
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
      <AnimatePresence>
        {view === 'panel' && (
          <>
            {!inMusic && !inBrowser && <motion.div key="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[58] bg-black/20 sm:hidden" onClick={() => setView('closed')} />}
            <motion.div key="panel" initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 24, scale: 0.97 }} transition={{ type: 'spring', stiffness: 380, damping: 36 }}
              className="fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] z-[59] flex justify-center sm:inset-x-auto sm:bottom-6 sm:right-6"><Panel full={false} /></motion.div>
          </>
        )}
        {view === 'full' && <motion.div key="full" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[70] bg-bg"><Panel full /></motion.div>}
      </AnimatePresence>
    </>
  )
}

function AttachmentButton({ a }: { a: { name: string; size?: number; ref: string } }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | string>('idle')
  const kb = a.size ? (a.size > 1048576 ? `${(a.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(a.size / 1024))} KB`) : ''
  return (
    <div>
      <button disabled={state === 'busy'} onClick={async () => { setState('busy'); const r = await downloadAttachment(a.ref); setState(r.ok ? 'done' : r.error) }}
        className="flex w-full items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-left text-[12.5px] font-medium transition active:scale-[.98] disabled:opacity-60"><Paperclip size={14} className="shrink-0 text-accent" /><span className="min-w-0 flex-1 truncate">{a.name}</span><span className="shrink-0 text-muted">{state === 'busy' ? 'Downloading…' : state === 'done' ? 'Saved ✓' : kb}</span></button>
      {state !== 'idle' && state !== 'busy' && state !== 'done' && <p role="alert" className="mt-1 text-[11.5px] text-[#c4808f]">{state}</p>}
    </div>
  )
}
