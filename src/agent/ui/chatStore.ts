import { create } from 'zustand'
import type { ChatMessage } from '@/db/types'
import { newId } from '@/lib/game'
import { useApp } from '@/store/app'
import { clearAllConversations, deleteConversation, listConversations, listMessages, newConversation, saveMessage, touchConversation } from '../storage'
import { handleMessage, type Reply } from '../dialogue'
import { dropContextCache, resetContext } from '../context'
import { outbox } from '../outbox'

export type View = 'closed' | 'panel' | 'full'
export interface UiMessage extends ChatMessage { chips?: string[]; failed?: boolean }

interface ChatState {
  view: View
  conversationId: string | null
  messages: UiMessage[]
  typing: boolean
  history: { id: string; title: string; updatedAt: number }[]
  historyOpen: boolean
  setView: (v: View) => void
  open: () => Promise<void>
  send: (text: string, source?: 'chat' | 'voice') => Promise<Reply | null>
  newChat: () => Promise<void>
  openConversation: (id: string) => Promise<void>
  removeConversation: (id: string) => Promise<void>
  clearHistory: () => Promise<void>
  refreshHistory: () => Promise<void>
  setHistoryOpen: (v: boolean) => void
  postFromAssistant: (text: string, cards?: ChatMessage['cards']) => Promise<void>
}

const historyOn = () => useApp.getState().settings.agentHistory
const WELCOME = 'Hi! I can manage your notes, tasks, reminders and calendar, open any game, play chess with you, control your music and run automations — all on this device. What would you like to do?'

export const useChat = create<ChatState>((set, get) => {
  const ensureConversation = async (): Promise<string> => {
    let id = get().conversationId
    if (!id) { id = historyOn() ? (await newConversation()).id : `temp-${newId()}`; set({ conversationId: id }) }
    return id
  }
  const push = async (m: Omit<UiMessage, 'id' | 'at' | 'conversationId'>): Promise<UiMessage> => {
    const conversationId = await ensureConversation()
    const row: UiMessage = historyOn() && !conversationId.startsWith('temp-') ? { ...(await saveMessage({ conversationId, role: m.role, text: m.text, cards: m.cards, source: m.source, pendingConfirm: m.pendingConfirm })), chips: m.chips } : { id: newId(), at: Date.now(), conversationId, ...m }
    set((s) => ({ messages: [...s.messages, row] }))
    return row
  }

  return {
    view: 'closed', conversationId: null, messages: [], typing: false, history: [], historyOpen: false,
    setView: (view) => set({ view }),
    async open() {
      set({ view: get().view === 'closed' ? 'panel' : get().view })
      if (get().conversationId || !historyOn()) { if (!get().messages.length) await push({ role: 'assistant', text: WELCOME, source: 'local' }); return }
      const [latest] = await listConversations()
      if (latest) { set({ conversationId: latest.id, messages: await listMessages(latest.id) }); if (!get().messages.length) await push({ role: 'assistant', text: WELCOME, source: 'local' }) }
      else await push({ role: 'assistant', text: WELCOME, source: 'local' })
      await get().refreshHistory()
    },
    async send(text, source = 'chat') {
      const t = text.trim(); if (!t) return null
      await push({ role: 'user', text: t })
      set({ typing: true })
      await new Promise((r) => setTimeout(r, 180))                 // brief, honest "thinking" beat
      let reply: Reply
      try { reply = await handleMessage(t, { source }) } catch (e) { reply = { text: `Something went wrong: ${e instanceof Error ? e.message : String(e)}`, source: 'local', ok: false } }
      set({ typing: false })
      if (reply.signal === 'new_conversation') { await get().newChat(); return reply }
      await push({ role: 'assistant', text: reply.text, cards: reply.cards, source: reply.source, pendingConfirm: reply.pendingConfirm, chips: reply.chips, failed: reply.ok === false })
      const cid = get().conversationId; if (cid && !cid.startsWith('temp-') && historyOn()) { const first = get().messages.find((m) => m.role === 'user'); await touchConversation(cid, first ? first.text.slice(0, 40) : undefined); void get().refreshHistory() }
      return reply
    },
    async newChat() {
      dropContextCache(); await resetContext()
      set({ conversationId: null, messages: [], historyOpen: false })
      await push({ role: 'assistant', text: WELCOME, source: 'local' }); await get().refreshHistory()
    },
    async openConversation(id) { set({ conversationId: id, messages: await listMessages(id), historyOpen: false }) },
    async removeConversation(id) { await deleteConversation(id); if (get().conversationId === id) await get().newChat(); await get().refreshHistory() },
    async clearHistory() { await clearAllConversations(); dropContextCache(); await resetContext(); set({ conversationId: null, messages: [], history: [] }); await push({ role: 'assistant', text: 'History cleared. ' + WELCOME, source: 'local' }) },
    async refreshHistory() { set({ history: (await listConversations()).map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt })) }) },
    setHistoryOpen: (historyOpen) => set({ historyOpen }),
    async postFromAssistant(text, cards) { await push({ role: 'assistant', text, cards, source: 'app' }) },
  }
})

// Messages the assistant sends by itself (automation results) appear in the chat; history clearing from an action resets the view.
outbox.subscribe((m) => { void useChat.getState().postFromAssistant(m.text, m.cards) })
if (typeof window !== 'undefined') window.addEventListener('agent-history-cleared', () => { useChat.setState({ conversationId: null, messages: [], history: [] }) })
