import type { ChatCard } from '@/db/types'
import { useApp } from '@/store/app'

export interface OutMessage { text: string; cards?: ChatCard[] }
type Listener = (m: OutMessage) => void
const listeners = new Set<Listener>()
const queue: OutMessage[] = []

/** Messages the assistant sends on its own (workflow summaries, reminders). Delivered to the chat if open, else queued + toast. */
export const outbox = {
  post(m: OutMessage) {
    if (listeners.size) listeners.forEach((l) => l(m))
    else queue.push(m)
    try { useApp.getState().notify({ title: 'Hobbay Assistant', body: m.text.split('\n')[0].slice(0, 120), kind: 'info', assistant: true }) } catch { /* store unavailable (tests) */ }
  },
  subscribe(l: Listener): () => void { listeners.add(l); while (queue.length) l(queue.shift()!); return () => listeners.delete(l) },
  pending: () => queue.length,
}
