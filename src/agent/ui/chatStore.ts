import { hideSecrets } from '../secrets'
import { create } from 'zustand'
import type { ChatMessage, Conversation } from '@/db/types'
import { newId } from '@/lib/game'
import { useAuth } from '@/lib/auth'
import { useApp } from '@/store/app'
import { addFiles, attach, openFiles, useFiles, whenRead } from '@/files/store'
import { removeFilesOf } from '@/files/storage'
import { titleOf } from '@/files/analyse'
import { listed, shorten } from '@/files/facts'
import { patchDocs, stateNow } from '@/files/work'
import type { ChatFile } from '@/files/types'
import { clearAllConversations, deleteConversation, deleteMessage, getConversation, listConversations, listMessages, newConversation, patchConversation, saveMessage, touchConversation, updateMessage } from '../storage'
import { handleMessage, type Reply } from '../dialogue'
import { dropContextCache, patchContext, resetContext, switchContext } from '../context'
import { outbox } from '../outbox'
import { finished as workDone, beginTurn, cancelActivity, setActivity, setPart, settle, turnSignal } from '../activity'
import { readUnsaved } from '../chatContext'
import { stream, useStream } from '../stream'

export type View = 'closed' | 'panel' | 'full'
export interface UiMessage extends ChatMessage { chips?: string[] }
export type Row = Pick<Conversation, 'id' | 'title' | 'createdAt' | 'updatedAt' | 'pinned' | 'archived' | 'folder' | 'titleEdited'>

interface ChatState {
  view: View
  conversationId: string | null
  messages: UiMessage[]
  typing: boolean
  history: Row[]
  historyOpen: boolean
  /** Text to put in the composer (a message being edited, or one that is worth another try). */
  draft: { text: string; edit?: string } | null
  setView: (v: View) => void
  open: () => Promise<void>
  send: (text: string, source?: 'chat' | 'voice') => Promise<Reply | null>
  /** Gives up on the reply being worked on. */
  stop: () => void
  /** Answers the last message again, replacing the reply. Only for answers that changed nothing in the app. */
  again: () => Promise<Reply | null>
  /** Sends a changed version of an earlier message. Everything after it is removed. */
  resend: (id: string, text: string) => Promise<Reply | null>
  setDraft: (d: ChatState['draft']) => void
  attachFiles: (files: File[]) => Promise<ChatFile[]>
  rate: (id: string, feedback?: 'up' | 'down') => Promise<void>
  update: (id: string, p: Partial<Conversation>) => Promise<void>
  toggleOut: (key: string) => Promise<void>
  newChat: () => Promise<void>
  openConversation: (id: string) => Promise<void>
  removeConversation: (id: string) => Promise<void>
  clearHistory: () => Promise<void>
  refreshHistory: () => Promise<void>
  setHistoryOpen: (v: boolean) => void
  postFromAssistant: (text: string, cards?: ChatMessage['cards']) => Promise<void>
}

const historyOn = () => useApp.getState().settings.agentHistory
const UNTITLED = 'New conversation'
let giveUp: (() => void) | null = null
let running: Promise<unknown> | null = null
/** Going to another chat takes a moment; a message sent in that moment belongs to the chat being opened, not the one being left. */
let moving: Promise<unknown> | null = null
/** Files just picked are part of the message sent right after, even if they aren't listed yet. */
let adding: Promise<unknown> | null = null
const move = (run: () => Promise<void>): Promise<void> => { const p: Promise<void> = (moving ?? Promise.resolve()).catch(() => undefined).then(run).finally(() => { if (moving === p) moving = null }); moving = p; return p }
export const WELCOME = 'Hi! I can manage your notes, tasks, reminders and calendar, open any game, play chess with you, control your music and run automations — all on this device. What would you like to do?'
const welcome = (text = WELCOME): UiMessage => ({ id: 'welcome', conversationId: '', role: 'assistant', text, at: Date.now(), source: 'local' })
/** Which chat this browser tab had open, so a refresh comes back to it. */
const OPEN = 'hobbay-chat'
const remember = (id: string | null) => { try { sessionStorage.setItem(OPEN, id ?? 'new') } catch { /* private window */ } }
const remembered = () => { try { return sessionStorage.getItem(OPEN) } catch { return null } }

/** A name from what the chat is about: its first file's own title, or the first request without its small talk. */
export function titleFrom(text: string, files: ChatFile[]): string {
  const f = files.find((x) => x.status === 'ready' && x.content); const inside = f && titleOf(f.content!)
  if (f) return shorten(f.origin === 'upload' && inside && inside.length > 5 ? inside : f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '), 60)
  const t = text.trim().replace(/\s+/g, ' ').replace(/^(?:(?:hi|hey|hello|bobo|please|can you|could you|would you)[,!\s]+)+/i, '').replace(/[?!.\s]+$/, ''); const use = t || text.trim()
  return use ? shorten(use.charAt(0).toUpperCase() + use.slice(1), 48) : files.length ? listed(files.slice(0, 2).map((x) => x.name)) : UNTITLED
}
/** Doing it again can't repeat an action: only answers and failures qualify. */
export const canRedo = (m?: UiMessage) => !!m && m.role === 'assistant' && m.id !== 'welcome' && !m.pendingConfirm && !m.files?.length && !m.cards?.some((c) => c.kind !== 'web') && (!!m.failed || !!m.partial || !!m.engine || m.source === 'online' || m.source === 'knowledge')

export const useChat = create<ChatState>((set, get) => {
  const ensureConversation = async (): Promise<string> => {
    let id = get().conversationId
    if (!id) {
      id = historyOn() ? (await newConversation(UNTITLED)).id : `temp-${newId()}`; const files = useFiles.getState().files; await switchContext(id)
      useFiles.setState({ conversationId: id, files }); set({ conversationId: id }); remember(id)
    }
    return id
  }
  const keeps = (id: string) => historyOn() && !id.startsWith('temp-')
  const push = async (m: Omit<UiMessage, 'id' | 'at' | 'conversationId'>, to?: string): Promise<UiMessage> => {
    const conversationId = to ?? await ensureConversation(); const { chips, ...rest } = m
    const row: UiMessage = keeps(conversationId) ? { ...(await saveMessage(Object.fromEntries(Object.entries({ ...rest, conversationId }).filter(([, v]) => v !== undefined)) as unknown as ChatMessage)), chips } : { id: newId(), at: Date.now(), conversationId, ...m }
    if (get().conversationId === conversationId) set((s) => ({ messages: [...s.messages, row] }))
    return row
  }
  const name = async (id: string, text: string, files: ChatFile[]) => { if (!keeps(id)) return; const c = await getConversation(id); const untitled = c?.title === UNTITLED; await touchConversation(id, untitled ? titleFrom(text, files) : undefined); await get().refreshHistory() }

  /** Answers a message that is already in the conversation. */
  const answer = async (msg: UiMessage, source: 'chat' | 'voice'): Promise<Reply | null> => {
    const cid = msg.conversationId; const ids = msg.files ?? []; const began = Date.now(); const finished = beginTurn(msg.text || 'Read these files', cid); const signal = turnSignal()
    set({ typing: true })
    let reply: Reply; let stopped = false; let said = ''
    // a stopped request may still settle later; its reply loses this race and is never shown
    const halt = new Promise<Reply>((resolve) => { giveUp = () => { stopped = true; said = useStream.getState().text; cancelActivity(); stream(null); resolve({ text: said || 'Stopped. Anything already finished stays as it is.', source: 'local', ok: true }) } })
    const work = (async () => {
      const busy = () => useFiles.getState().files.filter((f) => ids.includes(f.id) && f.status === 'reading')
      if (busy().length) {
        const tell = () => { const b = busy(); if (!b.length) return; setActivity(`Reading ${b.length === 1 ? b[0].name : `${b.length} files`}…`, { type: 'read_files', stage: 'READING' }); const p = useFiles.getState().progress; setPart(ids.reduce((n, id) => n + (b.some((f) => f.id === id) ? p[id] ?? 0 : 1), 0) / ids.length) }
        tell(); const off = useFiles.subscribe(tell); try { await whenRead(ids, signal) } finally { off(); setPart(null) }
        const all = useFiles.getState().files.filter((f) => ids.includes(f.id)); const read = all.filter((f) => f.status === 'ready'); const pages = read.length === 1 ? read[0].content?.pages : undefined
        setActivity(read.length ? `Read ${read.length === 1 ? read[0].name : `${read.length} files`}…` : 'The file couldn’t be read…', { type: 'read_files', stage: 'READING', done: read.length ? `Read ${read.length === 1 ? read[0].name : `${read.length} files`}${pages ? ` (${pages} page${pages === 1 ? '' : 's'})` : ''}${read.length < all.length ? `; ${all.length - read.length} couldn’t be read` : ''}` : `Couldn’t read ${all.length === 1 ? all[0].name : 'the files'}` })
        if (signal.aborted) throw new Error('Stopped')
        await name(cid, msg.text, useFiles.getState().files.filter((f) => ids.includes(f.id)))
      }
      return handleMessage(msg.text, { source, files: ids.length ? ids : undefined })
    })()
    running = work.catch(() => undefined)
    try { reply = await Promise.race([work, halt]) } catch (e) { reply = { text: `Something went wrong: ${e instanceof Error ? e.message : String(e)}`, source: 'local', ok: false } }
    const took = Date.now() - began                                    // before the hold below, which is not work
    // the answer exists from here on: Stop during the hold below only skips the wait
    if (!stopped) giveUp = () => cancelActivity()
    if (!stopped && reply.signal !== 'new_conversation' && import.meta.env.MODE !== 'test') await settle()
    giveUp = null; finished(reply.pendingConfirm || reply.signal ? 'quiet' : reply.ok === false ? 'failed' : 'ok')
    const did = workDone(); if (get().conversationId === cid) set({ typing: false })
    if (stopped) { await patchContext({ talk: undefined }); await push({ role: 'assistant', text: reply.text, source: said ? 'online' : 'local', partial: true, ...(said ? { engine: 'provider' as const, ...(useApp.getState().settings.agentShareFiles ? { drew: useFiles.getState().files.filter((f) => f.status === 'ready').map((f) => f.id) } : {}) } : {}) }, cid); return null }
    if (reply.signal === 'new_conversation') { await get().newChat(); return reply }
    const row = await push({ role: 'assistant', text: reply.text, cards: reply.cards, source: reply.source, pendingConfirm: reply.pendingConfirm, chips: reply.chips, failed: reply.ok === false || undefined, files: reply.files, sources: reply.sources?.length ? reply.sources.slice(0, 20) : undefined, recalled: reply.recalled?.length ? reply.recalled : undefined, engine: reply.engine, drew: reply.drew, topic: reply.topic, aspect: reply.aspect, acted: reply.acted, ...(did.length ? { did, took } : {}) }, cid)
    // a file made in this reply belongs to it
    for (const id of reply.files ?? []) { const f = useFiles.getState().files.find((x) => x.id === id); if (f && !f.messageId) await attach([id], row.id) }
    if (keeps(cid)) { if (reply.engine === 'provider' && reply.model) await patchConversation(cid, { usage: { model: reply.model, ...reply.usage, at: Date.now() } }); await touchConversation(cid); void get().refreshHistory() }
    return reply
  }
  /** Lets a stopped turn finish what it is writing before its conversation is put away. */
  const settleTurn = async () => { giveUp?.(); if (running) await Promise.race([running, new Promise((r) => setTimeout(r, 1500))]); running = null }
  const cutFrom = async (id: string) => {
    const at = get().messages.findIndex((m) => m.id === id); const gone = get().messages.slice(at); if (at < 0 || !gone.length) return
    for (const m of gone) if (keeps(m.conversationId)) await deleteMessage(m.id)
    await patchContext({ talk: undefined })                 // worked out again from the messages that are left
    set({ messages: get().messages.slice(0, at) }); const s = await stateNow(); const from = gone[0].at
    await patchDocs({ findings: s.findings?.filter((f) => f.at < from), ...((s.at ?? 0) >= from ? { focus: undefined, points: undefined, diffs: undefined, choose: undefined, need: undefined, lastText: undefined, last: undefined } : {}) })
  }
  const load = async (id: string) => { await switchContext(id); const messages = await listMessages(id); await openFiles(id); remember(id); set({ conversationId: id, messages: messages.length ? messages : [welcome()], historyOpen: false, draft: null }) }

  return {
    view: 'closed', conversationId: null, messages: [], typing: false, history: [], historyOpen: false, draft: null,
    setView: (view) => set({ view }),
    async open() {
      set({ view: get().view === 'closed' ? 'panel' : get().view })
      if (get().messages.length) return
      if (!historyOn()) { set({ messages: [welcome()] }); return }
      const was = remembered(); const id = was === 'new' ? null : (was && (await getConversation(was)) ? was : (await listConversations()).find((c) => !c.archived)?.id)
      if (id) await load(id); else set({ messages: [welcome()] })
      await get().refreshHistory()
    },
    stop() { giveUp?.() },
    setDraft: (draft) => set({ draft }),
    async send(text, source = 'chat') {
      while (moving || adding) await (moving ?? adding)!.catch(() => undefined)
      const t = hideSecrets(text.trim()); const waiting = useFiles.getState().files.filter((f) => f.origin === 'upload' && !f.messageId); if ((!t && !waiting.length) || get().typing) return null
      set({ typing: true })                                   // before anything is awaited: a second press in the same moment finds the door closed
      try {
        if (get().messages[0]?.id === 'welcome' && get().messages.length === 1) set({ messages: [] })
        const msg = await push({ role: 'user', text: t, source: undefined, ...(waiting.length ? { files: waiting.map((f) => f.id) } : {}) }); if (waiting.length) await attach(waiting.map((f) => f.id), msg.id)
        await name(msg.conversationId, t, waiting)
        return await answer(msg, source)
      } catch (e) { set({ typing: false }); cancelActivity(); await push({ role: 'assistant', text: `This couldn’t be saved on this device: ${e instanceof Error ? e.message : String(e)}`, source: 'local', failed: true }).catch(() => undefined); return null }
    },
    async again() {
      if (get().typing) return null
      const ms = get().messages; const last = ms[ms.length - 1]; const msg = [...ms].reverse().find((m) => m.role === 'user'); if (!msg || !last || (last.role === 'assistant' && !canRedo(last))) return null
      set({ typing: true }); const next = ms[ms.indexOf(msg) + 1]; if (next) await cutFrom(next.id)
      return answer(msg, 'chat')
    },
    async resend(id, text) {
      const old = get().messages.find((m) => m.id === id); const t = hideSecrets(text.trim()); if (!old || get().typing || (!t && !old.files?.length)) return null
      set({ typing: true, draft: null }); await cutFrom(id); const msg = await push({ role: 'user', text: t, ...(old.files ? { files: old.files } : {}) }); if (old.files) await attach(old.files, msg.id)
      return answer(msg, 'chat')
    },
    async attachFiles(files) {
      while (moving) await moving.catch(() => undefined)
      const p: Promise<ChatFile[]> = (adding ?? Promise.resolve()).catch(() => undefined).then(async () => { const id = await ensureConversation(); if (id.startsWith('temp-')) useFiles.setState({ conversationId: id }); return addFiles(id, files) }).finally(() => { if (adding === p) adding = null })
      adding = p; return p
    },
    async rate(id, feedback) { const m = get().messages.find((x) => x.id === id); if (!m) return; const { chips, ...row } = { ...m, feedback }; if (!feedback) delete row.feedback; if (keeps(m.conversationId)) await updateMessage(row); set({ messages: get().messages.map((x) => (x.id === id ? { ...row, chips } : x)) }) },
    async update(id, p) { await patchConversation(id, p); await get().refreshHistory() },
    async toggleOut(key) { const id = await ensureConversation(); const c = await getConversation(id); if (!c) return; const e = c.excluded ?? []; await patchConversation(id, { excluded: e.includes(key) ? e.filter((x) => x !== key) : [...e, key] }) },
    newChat: () => move(async () => {
      const old = get().conversationId; await settleTurn(); cancelActivity(); if (old?.startsWith('temp-')) await removeFilesOf(old)
      await switchContext(null); await resetContext(); await openFiles(null); remember(null)
      set({ conversationId: null, messages: [welcome()], typing: false, historyOpen: false, draft: null }); await get().refreshHistory()
    }),
    openConversation: (id) => move(async () => { if (id === get().conversationId) { set({ historyOpen: false }); return } await settleTurn(); cancelActivity(); set({ typing: false }); await load(id) }),
    async removeConversation(id) { if (get().conversationId === id) { await settleTurn(); await deleteConversation(id); await get().newChat() } else await deleteConversation(id); await get().refreshHistory() },
    async clearHistory() { await settleTurn(); await clearAllConversations(); await switchContext(null); dropContextCache(); await resetContext(); await openFiles(null); remember(null); set({ conversationId: null, typing: false, messages: [welcome('History cleared. ' + WELCOME)], history: [] }) },
    // a chat that was opened but never used has no name and isn't listed
    async refreshHistory() { set({ history: (await listConversations()).filter((c) => c.title !== UNTITLED || c.titleEdited).map(({ id, title, titleEdited, createdAt, updatedAt, pinned, archived, folder }) => ({ id, title, titleEdited, createdAt, updatedAt, pinned, archived, folder })) }) },
    setHistoryOpen: (historyOpen) => set({ historyOpen }),
    async postFromAssistant(text, cards) { await push({ role: 'assistant', text, cards, source: 'app' }); const id = get().conversationId; if (id) await name(id, text, []) },
  }
})
readUnsaved(() => useChat.getState().messages)

// Messages the assistant sends by itself (automation results) appear in the chat; history clearing from an action resets the view.
outbox.subscribe((m) => { void useChat.getState().postFromAssistant(m.text, m.cards) })
const forget = () => { void switchContext(null).then(() => openFiles(null)); remember(null); useChat.setState({ conversationId: null, messages: [], history: [] }) }
if (typeof window !== 'undefined') window.addEventListener('agent-history-cleared', forget)
// another account's chat never stays on screen
useAuth.subscribe((s, was) => { if (was.user && s.user?.uid !== was.user.uid) { useChat.getState().stop(); forget() } })
